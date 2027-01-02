import { env } from "cloudflare:workers";
import { beforeAll, beforeEach, expect, it } from "vitest";
import {
	BASE,
	CALLBACK,
	connect,
	next,
	prepareDatabase,
	pretendToBeClaude,
	signIn,
	submit,
	swapCode,
	visit,
} from "./helpers.ts";

beforeAll(prepareDatabase);
beforeEach(pretendToBeClaude);

it("sends the person to Google", async () => {
	expect(await (await visit("/sign-in")).text()).toContain("Sign in with Google");
	const response = await submit("/sign-in", "", { oauth_query: "" });
	expect(next(response).host).toBe("accounts.google.com");
	expect(next(response).searchParams.get("redirect_uri")).toBe(`${BASE}/api/auth/callback/google`);
});

it("goes from Allow to a token that names the user and their company", async () => {
	const { userId, cookie } = await signIn("Ali");
	const consent = next(await connect(cookie));
	expect(consent.pathname).toBe("/consent");

	const html = await (await visit(consent.href, cookie)).text();
	expect(html).toContain("Allow Claude to use your sales data?");
	expect(html).toContain("Ali (personal)");

	const allowed = await submit("/consent", cookie, {
		oauth_query: consent.search.slice(1),
		answer: "allow",
	});
	expect(next(allowed).origin + next(allowed).pathname).toBe(CALLBACK);

	const response = await swapCode(next(allowed).searchParams.get("code")!);
	const { access_token } = (await response.json()) as { access_token: string };
	const claims = JSON.parse(atob(access_token.split(".")[1]!.replace(/-/g, "+").replace(/_/g, "/")));
	const orgId = await env.AUTH_DB.prepare("SELECT organizationId FROM member WHERE userId = ?")
		.bind(userId)
		.first("organizationId");
	expect(claims).toMatchObject({ sub: userId, org_id: orgId });
	expect([claims.aud].flat()).toContain(`${BASE}/mcp`);
});

it("gives no token when the person is removed from the company first", async () => {
	const { userId, cookie } = await signIn("Bilal");
	const consent = next(await connect(cookie));
	const allowed = await submit("/consent", cookie, {
		oauth_query: consent.search.slice(1),
		answer: "allow",
	});
	await env.AUTH_DB.prepare("DELETE FROM member WHERE userId = ?").bind(userId).run();
	const response = await swapCode(next(allowed).searchParams.get("code")!);
	expect(response.status).toBe(400);
	expect(await response.json()).toMatchObject({ error: "invalid_grant" });
});

it("gives no code when the person presses Deny", async () => {
	const { cookie } = await signIn("Sara");
	const consent = next(await connect(cookie));
	const denied = await submit("/consent", cookie, {
		oauth_query: consent.search.slice(1),
		answer: "deny",
	});
	expect(next(denied).searchParams.get("error")).toBe("access_denied");
	expect(next(denied).searchParams.has("code")).toBe(false);
});

it("asks someone in two companies to choose, and refuses a company they are not in", async () => {
	const { userId, cookie } = await signIn("Zara");
	const stranger = await signIn("Omar");
	await env.AUTH_DB.batch([
		env.AUTH_DB.prepare(
			"INSERT INTO organization (id, name, slug, createdAt) VALUES ('org-shop', 'Ali Store', 'ali-store', ?)",
		).bind(new Date().toISOString()),
		env.AUTH_DB.prepare(
			"INSERT INTO member (id, organizationId, userId, role, createdAt) VALUES ('m-1', 'org-shop', ?, 'member', ?)",
		).bind(userId, new Date().toISOString()),
	]);
	const choose = next(await connect(cookie));
	expect(choose.pathname).toBe("/select-company");
	expect(await (await visit(choose.href, cookie)).text()).toContain("Ali Store");

	const oauth_query = choose.search.slice(1);
	const strangerOrg = await env.AUTH_DB.prepare("SELECT organizationId FROM member WHERE userId = ?")
		.bind(stranger.userId)
		.first<string>("organizationId");
	expect(
		(await submit("/select-company", cookie, { oauth_query, company: strangerOrg! })).status,
	).toBe(403);

	const picked = await submit("/select-company", cookie, { oauth_query, company: "org-shop" });
	expect(next(picked).pathname).toBe("/consent");
	expect(await (await visit(next(picked).href, cookie)).text()).toContain("Ali Store");
});

it("refuses a changed request and a form from another site", async () => {
	const { cookie } = await signIn("Hina");
	const consent = next(await connect(cookie));
	const changed = consent.href.replace("test-state", "other-state");
	expect((await visit(changed, cookie)).status).toBe(400);

	const fields = { oauth_query: consent.search.slice(1), answer: "allow" };
	expect((await submit("/consent", cookie, fields, "https://evil.example")).status).toBe(403);
});
