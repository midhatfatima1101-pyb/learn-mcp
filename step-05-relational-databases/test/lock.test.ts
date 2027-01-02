import { env } from "cloudflare:workers";
import { beforeAll, beforeEach, expect, it } from "vitest";
import { BASE, callMcp, getToken, prepareDatabase, pretendToBeClaude, signIn } from "./helpers.ts";

beforeAll(prepareDatabase);
beforeEach(pretendToBeClaude);

const listTools = (token?: string) => callMcp(token, "tools/list");

it("answers 401 without a token, and says where to sign in", async () => {
	const response = await listTools();
	expect(response.status).toBe(401);
	expect(response.headers.get("WWW-Authenticate")).toContain(
		`resource_metadata="${BASE}/.well-known/oauth-protected-resource/mcp"`,
	);
	expect(await response.text()).not.toContain("describe_schema");
});

it("opens for a real token, and refuses the same token with one part changed", async () => {
	const { cookie } = await signIn("Ali");
	const token = await getToken(cookie);
	expect((await listTools(token)).status).toBe(200);

	// Sara's user ID in Ali's token: the signature no longer matches.
	const [header, body, signature] = token.split(".") as [string, string, string];
	const claims = JSON.parse(atob(body.replace(/-/g, "+").replace(/_/g, "/")));
	const forged = btoa(JSON.stringify({ ...claims, sub: "sara" }))
		.replace(/\+/g, "-")
		.replace(/\//g, "_")
		.replace(/=/g, "");
	expect((await listTools(`${header}.${forged}.${signature}`)).status).toBe(401);
	expect((await listTools("made-up")).status).toBe(401);
});

it("stops a person at once when they are removed from the company", async () => {
	const { userId, cookie } = await signIn("Bilal");
	const token = await getToken(cookie);
	expect((await listTools(token)).status).toBe(200);
	await env.AUTH_DB.prepare("DELETE FROM member WHERE userId = ?").bind(userId).run();
	expect((await listTools(token)).status).toBe(403);
});
