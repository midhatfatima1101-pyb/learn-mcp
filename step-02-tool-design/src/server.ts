import { McpServer } from "@modelcontextprotocol/server";
import { registerTools } from "./tools.ts";

// The factory. The handler calls it once per request, so two users never share
// a server object.
export function createServer(): McpServer {
	const server = new McpServer({
		name: "learn-mcp-step-02",
		version: "1.0.0",
	});
	registerTools(server);
	return server;
}
