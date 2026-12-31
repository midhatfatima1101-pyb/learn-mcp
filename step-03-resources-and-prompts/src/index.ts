import type { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { createServer } from "./server.ts";

// Created once, when the Worker starts. This is safe because the handler holds
// no request data: it calls createServer again for every request.
//
// When a note is created or deleted, notify tells every client that is listening
// (an open subscriptions/listen stream on this handler) to read the list again.
const handler = createMcpHandler(
	(): McpServer => createServer(() => handler.notify.resourcesChanged()),
	{ route: "/mcp" },
);

export default {
	fetch(request, env, ctx) {
		return handler(request, env, ctx);
	},
} satisfies ExportedHandler;
