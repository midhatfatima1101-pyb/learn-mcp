import { exports } from "cloudflare:workers";
import { expect, it } from "vitest";

interface RpcResponse {
	id: number;
	result: {
		isError?: boolean;
		tools?: { name: string }[];
		content?: { type: string; text: string }[];
		structuredContent?: Record<string, string>;
	};
}

// Sends one MCP message in the 2026-07-28 format: the protocol version and the
// client's details travel with every request, so there is no handshake first.
async function rpc(
	id: number,
	method: string,
	params: Record<string, unknown> = {},
): Promise<RpcResponse> {
	const headers: Record<string, string> = {
		// Real clients always send Host. The handler checks it to block DNS rebinding.
		Host: "localhost",
		"Content-Type": "application/json",
		Accept: "application/json, text/event-stream",
		"MCP-Protocol-Version": "2026-07-28",
		"Mcp-Method": method,
	};
	if (typeof params.name === "string") headers["Mcp-Name"] = params.name;

	const response = await exports.default.fetch("http://localhost/mcp", {
		method: "POST",
		headers,
		body: JSON.stringify({
			jsonrpc: "2.0",
			id,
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
	const body = await response.text();
	expect(response.status, body).toBe(200);

	// The server may answer with plain JSON or with a one-message event stream.
	const data = body.split("\n").find((line) => line.startsWith("data: {"));
	return JSON.parse(data ? data.slice("data: ".length) : body) as RpcResponse;
}

function callTool(id: number, name: string, args: Record<string, string>) {
	return rpc(id, "tools/call", { name, arguments: args });
}

it("lists exactly the two tools", async () => {
	const { result } = await rpc(1, "tools/list");
	expect(result.tools?.map((tool) => tool.name).sort()).toEqual(["get_time", "greet"]);
});

it("keeps 20 concurrent greet calls apart", async () => {
	const names = Array.from({ length: 20 }, (_, i) => `Person-${i}-end`);
	const responses = await Promise.all(names.map((name, i) => callTool(i, "greet", { name })));

	responses.forEach((response, i) => {
		expect(response.id).toBe(i);
		expect(response.result.structuredContent?.greeting).toBe(
			`Hello, ${names[i]}! Welcome to Stockroom.`,
		);
	});
});

it("rejects an empty name", async () => {
	const { result } = await callTool(1, "greet", { name: "  " });
	expect(result.isError).toBe(true);
});

it("uses UTC when no timezone is given", async () => {
	const { result } = await callTool(1, "get_time", {});
	expect(result.structuredContent?.timezone).toBe("UTC");
	expect(Date.parse(result.structuredContent?.utcTime ?? "")).not.toBeNaN();
});

it("returns the local time for a given timezone", async () => {
	const { result } = await callTool(1, "get_time", { timezone: "Asia/Karachi" });
	const { localTime = "", utcTime = "" } = result.structuredContent ?? {};
	// Karachi is five hours ahead of UTC all year.
	const expectedHour = String((new Date(utcTime).getUTCHours() + 5) % 24).padStart(2, "0");
	expect(localTime).toContain(` ${expectedHour}:`);
});

it("explains how to fix an unknown timezone", async () => {
	const { result } = await callTool(1, "get_time", { timezone: "Mars/Base" });
	expect(result.isError).toBe(true);
	expect(result.content?.[0]?.text).toContain("Asia/Karachi");
});
