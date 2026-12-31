import { applyD1Migrations, type D1Migration } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { createAuth } from "../src/auth.ts";
import { fetchClientDocument } from "../src/client-documents.ts";
import { findRole, listCompanies } from "../src/membership.ts";

const BASE = "http://localhost:5173";

beforeAll(async () => {
	const { TEST_MIGRATIONS } = env as unknown as { TEST_MIGRATIONS: D1Migration[] };
	await applyD1Migrations(env.AUTH_DB, TEST_MIGRATIONS);
});
afterEach(() => vi.restoreAllMocks());

// The documents Claude and ChatGPT publish, copied on 2026-12-31.
const claude = {
	client_id: "https://claude.ai/oauth/mcp-oauth-client-metadata",
	client_name: "Claude",
	client_uri: "https://claude.ai",
	redirect_uris: ["https://claude.ai/api/mcp/auth_callback"],
	grant_types: ["authorization_code", "refresh_token", "urn:ietf:params:oauth:grant-type:jwt-bearer"],
	response_types: ["code"],
	token_endpoint_auth_method: "none",
};
const chatgpt = {
	client_id: "https://chatgpt.com/oauth/client.json",
	client_uri: "https://chatgpt.com/",
	client_name: "ChatGPT",
	redirect_uris: ["https://chatgpt.com/connector_platform_oauth_redirect"],
	token_endpoint_auth_method: "private_key_jwt",
	token_endpoint_auth_methods_supported: ["none", "private_key_jwt"],
	grant_types: ["authorization_code", "refresh_token", "urn:ietf:params:oauth:grant-type:jwt-bearer"],
	response_types: ["code"],
	token_endpoint_auth_signing_alg: "RS256",
	jwks_uri: "https://chatgpt.com/oauth/jwks.json",
};

// What an app does first: send the user's browser to our server to sign in.
function startSignIn(clientId: string, redirectUri: string): Promise<Response> {
	const query = new URLSearchParams({
		client_id: clientId,
		redirect_uri: redirectUri,
		response_type: "code",
		scope: "openid offline_access",
		state: "test-state",
		resource: `${BASE}/mcp`,
		code_challenge: "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
		code_challenge_method: "S256",
	});
	return exports.default.fetch(`${BASE}/api/auth/oauth2/authorize?${query}`, {
		redirect: "manual",
	});
}

it("tells an app where to sign in", async () => {
	const resource = await exports.default.fetch(`${BASE}/.well-known/oauth-protected-resource/mcp`);
	expect(await resource.json()).toMatchObject({
		resource: `${BASE}/mcp`,
		authorization_servers: [`${BASE}/api/auth`],
	});

	const server = await exports.default.fetch(
		`${BASE}/.well-known/oauth-authorization-server/api/auth`,
	);
	expect(await server.json()).toMatchObject({
		issuer: `${BASE}/api/auth`,
		client_id_metadata_document_supported: true,
	});
});

it.each([claude, chatgpt])("sends a $client_name user to the login page", async (document) => {
	vi.spyOn(globalThis, "fetch").mockImplementation(async () => Response.json(document));
	const response = await startSignIn(document.client_id, document.redirect_uris[0]!);
	expect(response.status).toBe(302);
	const location = new URL(response.headers.get("Location")!, BASE);
	expect(location.origin + location.pathname).toBe(`${BASE}/sign-in`);
});

it("never fetches a document from a host that is not on our list", async () => {
	const fetchSpy = vi.spyOn(globalThis, "fetch");
	const response = await startSignIn("https://evil.example/client.json", "https://evil.example/cb");
	expect(response.headers.get("Location") ?? "").not.toContain("/sign-in");
	expect(fetchSpy).not.toHaveBeenCalled();
});

it.each([301, 302, 303, 307, 308])("refuses a client document that redirects (%i)", async (status) => {
	vi.spyOn(globalThis, "fetch").mockResolvedValue(
		new Response(null, { status, headers: { Location: "https://evil.example/" } }),
	);
	await expect(fetchClientDocument(claude.client_id)).rejects.toThrow("must not redirect");
});

it("lets 304 Not Modified through", async () => {
	vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 304 }));
	expect((await fetchClientDocument(claude.client_id)).status).toBe(304);
});

it("gives a new user one personal company, with them as its admin", async () => {
	const { internalAdapter } = await createAuth(env).$context;
	const user = await internalAdapter.createUser(
		{ name: "Ali", email: "ali@example.com", emailVerified: true },
		{ method: "oauth" },
	);
	const session = await internalAdapter.createSession(user.id);
	await internalAdapter.createSession(user.id);

	const companies = await listCompanies(env.AUTH_DB, user.id);
	expect(companies).toHaveLength(1);
	expect(companies[0]!.name).toBe("Ali (personal)");
	expect(session).toMatchObject({ activeOrganizationId: companies[0]!.id });
	expect(await findRole(env.AUTH_DB, companies[0]!.id, user.id)).toBe("admin");
});
