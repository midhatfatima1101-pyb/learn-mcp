import { env, exports } from "cloudflare:workers";
import { signJWT } from "better-auth/plugins";
import { beforeAll, expect, it } from "vitest";
import { createAuth, mcpResource } from "../src/auth.ts";
import { BASE, callMcp, prepareDatabase, signIn } from "./helpers.ts";

beforeAll(prepareDatabase);

// Signs a token with our own real key, so only the part under test is wrong.
async function signToken(userId: string, changes: Record<string, unknown> = {}): Promise<string> {
	const orgId = await env.AUTH_DB.prepare("SELECT organizationId FROM member WHERE userId = ?")
		.bind(userId)
		.first<string>("organizationId");
	const now = Math.floor(Date.now() / 1000);
	const context = await createAuth(env).$context;
	return signJWT({ context } as unknown as Parameters<typeof signJWT>[0], {
		// Marks it as an access token, as Better Auth does for the real ones.
		header: { typ: "at+jwt" },
		payload: {
			sub: userId,
			org_id: orgId,
			iss: `${BASE}/api/auth`,
			aud: mcpResource(env),
			azp: "https://claude.ai/oauth/mcp-oauth-client-metadata",
			iat: now,
			exp: now + 600,
			...changes,
		},
	});
}

const status = async (token: string) => (await callMcp(token, "tools/list")).status;

it("accepts only a token that is in date, from us and for this server", async () => {
	const { userId } = await signIn("Ali");
	const now = Math.floor(Date.now() / 1000);
	expect(await status(await signToken(userId))).toBe(200);
	expect(await status(await signToken(userId, { iat: now - 7200, exp: now - 3600 }))).toBe(401);
	expect(await status(await signToken(userId, { aud: "https://other.example/mcp" }))).toBe(401);
	expect(await status(await signToken(userId, { iss: "https://other.example" }))).toBe(401);
});

it("refuses a real token that names a company the person is not in", async () => {
	const ali = await signIn("Ali");
	const sara = await signIn("Sara");
	const other = await env.AUTH_DB.prepare("SELECT organizationId FROM member WHERE userId = ?")
		.bind(sara.userId)
		.first<string>("organizationId");
	expect(await status(await signToken(ali.userId, { org_id: other }))).toBe(403);
});

// Sends the same request many times from one address, and counts the 429 answers.
async function refusals(path: string, times: number, ip: string): Promise<number> {
	let refused = 0;
	for (let i = 0; i < times; i++) {
		const response = await exports.default.fetch(BASE + path, {
			headers: { "CF-Connecting-IP": ip },
		});
		await response.body?.cancel();
		if (response.status === 429) refused++;
	}
	return refused;
}

it("stops one visitor who tries to sign in too often, but not the others", async () => {
	expect(await refusals("/sign-in", 65, "203.0.113.1")).toBe(5);
	expect(await refusals("/sign-in", 1, "203.0.113.2")).toBe(0);
	// The next door has its own, larger count.
	expect(await refusals("/api/auth/jwks", 1, "203.0.113.1")).toBe(0);
});

it("lets one visitor register only a few apps a minute", async () => {
	expect(await refusals("/api/auth/oauth2/register", 8, "203.0.113.3")).toBe(3);
});

it("counts a whole IPv6 block as one visitor", async () => {
	expect(await refusals("/api/auth/oauth2/register", 5, "2001:db8:1:2::1")).toBe(0);
	expect(await refusals("/api/auth/oauth2/register", 1, "2001:db8:1:2:9:9:9:9")).toBe(1);
	expect(await refusals("/api/auth/oauth2/register", 1, "2001:db8:1:3::1")).toBe(0);
});
