import { McpServer } from "@modelcontextprotocol/server";
import type { Identity } from "./identity.ts";
import { registerPrompts } from "./prompts.ts";
import { registerResources } from "./resources.ts";
import { registerTools } from "./tools.ts";

// The factory. The handler calls it once per request with that person's identity,
// so two users never share a server object.
export function createServer(identity: Identity): McpServer {
	const server = new McpServer({
		name: "learn-mcp-step-04",
		version: "1.0.0",
	});
	registerTools(server, identity);
	registerResources(server, identity);
	registerPrompts(server);
	return server;
}
