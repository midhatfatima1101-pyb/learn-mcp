import { env, exports } from "cloudflare:workers";
import { beforeAll, beforeEach, expect, it } from "vitest";
import type { Note, NoteSummary } from "../src/notes-store.ts";
import { BASE, getToken, prepareDatabase, pretendToBeClaude, signIn } from "./helpers.ts";

// /mcp is locked, so these tests first sign in as Ali.
let token: string;
beforeAll(async () => {
	await prepareDatabase();
	pretendToBeClaude();
	token = await getToken((await signIn("Ali")).cookie);
});

interface RpcResponse<T = unknown> {
	id: number;
	result: {
		isError?: boolean;
		tools?: { name: string; annotations?: Record<string, boolean> }[];
		content?: { type: string; text: string }[];
		structuredContent?: T;
		resources?: { uri: string; name: string; title?: string; description?: string }[];
		resourceTemplates?: { uriTemplate: string }[];
		prompts?: { name: string; arguments?: { name: string; required?: boolean }[] }[];
		messages?: { role: string; content: { type: string; text: string } }[];
		contents?: { uri: string; mimeType?: string; text: string }[];
	};
}

// Sends one MCP message in the 2026-07-28 format: the protocol version and the
// client's details travel with every request, so there is no handshake first.
async function rpc<T = unknown>(
	id: number,
	method: string,
	params: Record<string, unknown> = {},
): Promise<RpcResponse<T>> {
	const headers: Record<string, string> = {
		// Real clients always send Host. The handler checks it to block DNS rebinding.
		Host: "localhost",
		Authorization: `Bearer ${token}`,
		"Content-Type": "application/json",
		Accept: "application/json, text/event-stream",
		"MCP-Protocol-Version": "2026-07-28",
		"Mcp-Method": method,
	};
	// Names what is being used: a tool's name, or the address of a resource.
	const target = params.name ?? params.uri;
	if (typeof target === "string") headers["Mcp-Name"] = target;

	const response = await exports.default.fetch(`${BASE}/mcp`, {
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
	return JSON.parse(data ? data.slice("data: ".length) : body) as RpcResponse<T>;
}

async function callTool<T>(name: string, args: Record<string, unknown>) {
	return (await rpc<T>(1, "tools/call", { name, arguments: args })).result;
}

async function createNote(args: Record<string, unknown>): Promise<Note> {
	const result = await callTool<Note>("create_note", args);
	expect(result.isError, result.content?.[0]?.text).toBeFalsy();
	return result.structuredContent as Note;
}

// Start every test with an empty store. This is a local copy of KV, not the real one.
beforeEach(async () => {
	const { keys } = await env.NOTES.list();
	await Promise.all(keys.map((key) => env.NOTES.delete(key.name)));
});

it("lists exactly the notes tools and the member list", async () => {
	const { result } = await rpc(1, "tools/list");
	expect(result.tools?.map((tool) => tool.name).sort()).toEqual([
		"create_note",
		"delete_note",
		"get_note",
		"list_company_members",
		"list_notes",
	]);
});

it("marks which tools only read and which one deletes", async () => {
	const { result } = await rpc(1, "tools/list");
	const hints = Object.fromEntries(
		result.tools?.map((tool) => [
			tool.name,
			[tool.annotations?.readOnlyHint, tool.annotations?.destructiveHint],
		]) ?? [],
	);
	expect(hints).toEqual({
		create_note: [false, false],
		list_notes: [true, false],
		get_note: [true, false],
		list_company_members: [true, false],
		delete_note: [false, true],
	});
});

it("saves a note and reads it back in full", async () => {
	const input = {
		customer: "Karachi Foods",
		text: "Wants a price list",
		contact: "Ali",
		followUpDate: "2027-01-01",
		feedback: "good",
	};
	const saved = await createNote(input);
	const { structuredContent } = await callTool<Note>("get_note", { id: saved.id });
	expect(structuredContent).toEqual(saved);
	expect(structuredContent).toMatchObject(input);
});

it("saves a note with only the required fields", async () => {
	const saved = await createNote({ customer: "Karachi Foods", text: "Packets arrived broken" });
	expect(saved.contact).toBeUndefined();
});

it.each([
	["no customer", { text: "Wants a price list" }],
	["an empty text", { customer: "Karachi Foods", text: "  " }],
	["a day instead of a date", { customer: "Karachi Foods", text: "Call", followUpDate: "Friday" }],
	["unknown feedback", { customer: "Karachi Foods", text: "Call", feedback: "nice" }],
])("refuses a note with %s and saves nothing", async (_case, args) => {
	expect((await callTool("create_note", args)).isError).toBe(true);
	expect((await env.NOTES.list()).keys).toHaveLength(0);
});

it("lists the newest notes first, one page at a time", async () => {
	for (const customer of ["First", "Second", "Third"]) {
		await createNote({ customer, text: "x".repeat(200) });
		await new Promise((resolve) => setTimeout(resolve, 5));
	}
	type Page = { notes: NoteSummary[]; nextCursor?: string };
	const page1 = (await callTool<Page>("list_notes", { limit: 2 })).structuredContent;
	expect(page1?.notes.map((note) => note.customer)).toEqual(["Third", "Second"]);
	expect(page1?.notes[0]?.preview.length).toBeLessThan(100);

	const page2 = (await callTool<Page>("list_notes", { limit: 2, cursor: page1?.nextCursor }))
		.structuredContent;
	expect(page2?.notes.map((note) => note.customer)).toEqual(["First"]);
	expect(page2?.nextCursor).toBeUndefined();
});

it("deletes only the chosen note", async () => {
	const kept = await createNote({ customer: "Kept", text: "Keep me" });
	const gone = await createNote({ customer: "Gone", text: "Delete me" });
	expect((await callTool("delete_note", { id: gone.id })).isError).toBeFalsy();
	expect((await callTool("get_note", { id: gone.id })).isError).toBe(true);
	expect((await callTool("get_note", { id: kept.id })).isError).toBeFalsy();
});

it.each(["get_note", "delete_note"])("%s says what to do when a note does not exist", async (tool) => {
	const result = await callTool(tool, { id: "missing" });
	expect(result.isError).toBe(true);
	expect(result.content?.[0]?.text).toContain("Call list_notes");
});

it("says which field is wrong when a date is invalid", async () => {
	const args = { customer: "Karachi Foods", text: "Call", followUpDate: "Friday" };
	const text = (await callTool("create_note", args)).content?.[0]?.text;
	expect(text).toContain("followUpDate");
});

it("keeps 20 notes saved at the same time apart", async () => {
	const names = Array.from({ length: 20 }, (_, i) => `Shop ${i}`);
	const saved = await Promise.all(names.map((customer) => createNote({ customer, text: "Hello" })));
	expect(saved.map((note) => note.customer)).toEqual(names);
	expect(new Set(saved.map((note) => note.id)).size).toBe(20);
});

it("offers a note as a resource that can be listed and read", async () => {
	const note = await createNote({ customer: "Ali Store", contact: "Ali", text: "Wants a price list" });
	const { resources } = (await rpc(1, "resources/list")).result;
	expect(resources).toHaveLength(1);
	expect(resources?.[0]?.uri).toBe(`note://${note.id}`);

	const { contents } = (await rpc(2, "resources/read", { uri: resources?.[0]?.uri })).result;
	expect(contents?.[0]?.text).toBe("Customer: Ali Store\nContact: Ali\nNote: Wants a price list");
});

it("publishes the address pattern for notes", async () => {
	const { resourceTemplates } = (await rpc(1, "resources/templates/list")).result;
	expect(resourceTemplates?.map((template) => template.uriTemplate)).toEqual(["note://{id}"]);
});

it("shows the customer and the date in a note's menu name", async () => {
	const note = await createNote({ customer: "Ali Store", text: "Wants a price list" });
	const { resources } = (await rpc(1, "resources/list")).result;
	expect(resources?.[0]?.title).toContain("Ali Store");
	expect(resources?.[0]?.title).toContain(note.createdAt.slice(0, 10));
});

it("offers one prompt, with an optional customer", async () => {
	const { prompts } = (await rpc(1, "prompts/list")).result;
	expect(prompts?.map((prompt) => prompt.name)).toEqual(["summarize_notes"]);
	expect(prompts?.[0]?.arguments?.[0]?.name).toBe("customer");
	expect(prompts?.[0]?.arguments?.[0]?.required).toBeFalsy();
});

it("prepares a message for all customers, or for one", async () => {
	const getText = async (args: Record<string, string>) => {
		const { result } = await rpc(1, "prompts/get", { name: "summarize_notes", arguments: args });
		return result.messages?.[0]?.content.text;
	};
	expect(await getText({})).toContain("all customers");
	expect(await getText({})).toContain("list_notes");
	expect(await getText({ customer: "Ali Store" })).toContain('only the customer "Ali Store"');
});
