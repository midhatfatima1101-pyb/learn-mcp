import type { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { createAuth } from "./auth.ts";
import { type Identity, withIdentity } from "./identity.ts";
import { handlePage, isPage } from "./pages.ts";
import { tooManyRequests } from "./rate-limit.ts";
import { createServer } from "./server.ts";

// Created once, when the Worker starts. This is safe because the handler holds
// no request data: it calls createServer again for every request, with the
// identity of the person who sent that request.
//
// Step 03 also told every listening app when a note changed. This handler can't
// send that to one person only, so other companies would learn that something
// changed here. We don't send it: apps get the new list the next time they ask.
const handler = createMcpHandler(
	({ authInfo }): McpServer => {
		const identity = authInfo?.extra?.identity as Identity | undefined;
		if (!identity) throw new Error("A request reached the MCP server without an identity.");
		return createServer(identity);
	},
	{ route: "/mcp" },
);

export default {
	async fetch(request, env) {
		const { pathname } = new URL(request.url);
		const refused = await tooManyRequests(request, env);
		if (refused) return refused;

		// Better Auth answers everything about signing in, including the documents
		// that tell an AI app where to sign in.
		if (pathname.startsWith("/api/auth/") || pathname.startsWith("/.well-known/")) {
			return createAuth(env).handler(request);
		}
		if (isPage(pathname)) return handlePage(request, env);
		if (pathname !== "/mcp") return new Response("Not found", { status: 404 });

		// A browser asks this first, without a token, to learn what it may send.
		if (request.method === "OPTIONS") return handler.fetch(request);

		return withIdentity(request, env, (verifiedRequest, identity) =>
			handler.fetch(verifiedRequest, {
				// The token itself is not passed on, because no tool needs it.
				authInfo: { token: "", clientId: "", scopes: [], extra: { identity } },
			}),
		);
	},
} satisfies ExportedHandler<Env>;
