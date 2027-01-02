import { applyD1Migrations, type D1Migration } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { vi } from "vitest";
import { createAuth } from "../src/auth.ts";

export const BASE = "http://localhost:5173";
const CLIENT_ID = "https://claude.ai/oauth/mcp-oauth-client-metadata";
export const CALLBACK = "https://claude.ai/api/mcp/auth_callback";
const VERIFIER = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
const CHALLENGE = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";

export async function prepareDatabase(): Promise<void> {
	const { TEST_MIGRATIONS } = env as unknown as { TEST_MIGRATIONS: D1Migration[] };
	await applyD1Migrations(env.AUTH_DB, TEST_MIGRATIONS);
}

// Answers for claude.ai, so the tests never use the internet.
export function pretendToBeClaude(): void {
	vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
		Response.json({
			client_id: CLIENT_ID,
			client_name: "Claude",
			redirect_uris: [CALLBACK],
			grant_types: ["authorization_code", "refresh_token"],
			response_types: ["code"],
			token_endpoint_auth_method: "none",
		}),
	);
}

// Makes a user as if Google had just signed them in, and returns their cookie.
// Better Auth signs the cookie with the server's secret (HMAC SHA-256).
export async function signIn(name: string): Promise<{ userId: string; cookie: string }> {
	const { internalAdapter, authCookies, secret } = await createAuth(env).$context;
	const user = await internalAdapter.createUser(
		{ name, email: `${crypto.randomUUID()}@example.com`, emailVerified: true },
		{ method: "oauth" },
	);
	const { token } = await internalAdapter.createSession(user.id);
	const key = await crypto.subtle.importKey(
		"raw",
		new TextEncoder().encode(secret),
		{ name: "HMAC", hash: "SHA-256" },
		false,
		["sign"],
	);
	const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(token));
	const value = `${token}.${btoa(String.fromCharCode(...new Uint8Array(signature)))}`;
	return {
		userId: user.id,
		cookie: `${authCookies.sessionToken.name}=${encodeURIComponent(value)}`,
	};
}

export function visit(path: string, cookie = ""): Promise<Response> {
	return exports.default.fetch(new URL(path, BASE).href, {
		headers: { Cookie: cookie },
		redirect: "manual",
	});
}

export function submit(
	path: string,
	cookie: string,
	fields: Record<string, string>,
	origin = BASE,
): Promise<Response> {
	return exports.default.fetch(BASE + path, {
		method: "POST",
		headers: { Cookie: cookie, Origin: origin },
		body: new URLSearchParams(fields),
		redirect: "manual",
	});
}

export function connect(cookie: string): Promise<Response> {
	const query = new URLSearchParams({
		client_id: CLIENT_ID,
		redirect_uri: CALLBACK,
		response_type: "code",
		scope: "openid offline_access",
		state: "test-state",
		resource: `${BASE}/mcp`,
		code_challenge: CHALLENGE,
		code_challenge_method: "S256",
	});
	return visit(`/api/auth/oauth2/authorize?${query}`, cookie);
}

export function next(response: Response): URL {
	return new URL(response.headers.get("Location")!, BASE);
}

export function swapCode(code: string): Promise<Response> {
	return exports.default.fetch(`${BASE}/api/auth/oauth2/token`, {
		method: "POST",
		body: new URLSearchParams({
			grant_type: "authorization_code",
			code,
			client_id: CLIENT_ID,
			redirect_uri: CALLBACK,
			code_verifier: VERIFIER,
			resource: `${BASE}/mcp`,
		}),
	});
}

// The whole way from signing in to a token, as an AI app does it.
export async function getToken(cookie: string): Promise<string> {
	const consent = next(await connect(cookie));
	const allowed = await submit("/consent", cookie, {
		oauth_query: consent.search.slice(1),
		answer: "allow",
	});
	const response = await swapCode(next(allowed).searchParams.get("code")!);
	return ((await response.json()) as { access_token: string }).access_token;
}

// Sends one MCP message in the 2026-07-28 format, with a person's token.
export function callMcp(
	token: string | undefined,
	method: string,
	params: Record<string, unknown> = {},
): Promise<Response> {
	const headers: Record<string, string> = {
		Host: "localhost",
		"Content-Type": "application/json",
		Accept: "application/json, text/event-stream",
		"MCP-Protocol-Version": "2026-07-28",
		"Mcp-Method": method,
	};
	if (token) headers.Authorization = `Bearer ${token}`;
	const target = params.name ?? params.uri;
	if (typeof target === "string") headers["Mcp-Name"] = target;
	return exports.default.fetch(`${BASE}/mcp`, {
		method: "POST",
		headers,
		body: JSON.stringify({
			jsonrpc: "2.0",
			id: 1,
			method,
			params: {
				...params,
				_meta: {
					"io.modelcontextprotocol/protocolVersion": "2026-07-28",
					"io.modelcontextprotocol/clientInfo": { name: "test", version: "1.0.0" },
					"io.modelcontextprotocol/clientCapabilities": {},
				},
			},
		}),
	});
}

// The answer may be plain JSON or a one-message event stream.
export async function readMcp<T>(response: Response): Promise<T> {
	const body = await response.text();
	const data = body.split("\n").find((line) => line.startsWith("data: {"));
	return JSON.parse(data ? data.slice("data: ".length) : body) as T;
}

export interface ToolResult<T> {
	isError?: boolean;
	content: { text: string }[];
	structuredContent?: T;
}
export interface Person {
	userId: string;
	orgId: string;
	call<T>(tool: string, args?: Record<string, unknown>): Promise<ToolResult<T>>;
	ask<T>(method: string, params?: Record<string, unknown>): Promise<{ result?: T; error?: unknown }>;
}

// Signs someone in. With a company, they join it as a member and connect to it.
export async function person(name: string, joins?: string): Promise<Person> {
	const { userId, cookie } = await signIn(name);
	if (joins) {
		await env.AUTH_DB.batch([
			env.AUTH_DB.prepare(
				"UPDATE member SET organizationId = ?, role = 'member' WHERE userId = ?",
			).bind(joins, userId),
			env.AUTH_DB.prepare("UPDATE session SET activeOrganizationId = ? WHERE userId = ?").bind(
				joins,
				userId,
			),
		]);
	}
	const orgId = await env.AUTH_DB.prepare("SELECT organizationId FROM member WHERE userId = ?")
		.bind(userId)
		.first<string>("organizationId");
	const token = await getToken(cookie);
	const ask: Person["ask"] = async (method, params) => readMcp(await callMcp(token, method, params));
	return {
		userId,
		orgId: orgId!,
		ask,
		call: async <T>(tool: string, args = {}) =>
			(await ask<ToolResult<T>>("tools/call", { name: tool, arguments: args })).result!,
	};
}
