import { McpServer } from "@modelcontextprotocol/server";
import { registerPrompts } from "./prompts.ts";
import { registerResources } from "./resources.ts";
import { registerTools } from "./tools.ts";

// The factory. The handler calls it once per request, so two users never share
// a server object. onNotesChanged is called after a note is created or deleted.
export function createServer(onNotesChanged: () => void): McpServer {
	const server = new McpServer({
		name: "learn-mcp-step-03",
		version: "1.0.0",
	});
	registerTools(server, onNotesChanged);
	registerResources(server);
	registerPrompts(server);
	return server;
}
