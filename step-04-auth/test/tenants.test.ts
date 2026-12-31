import { env } from "cloudflare:workers";
import { beforeAll, beforeEach, expect, it } from "vitest";
import type { Note, NoteSummary } from "../src/notes-store.ts";
import {
	callMcp,
	getToken,
	prepareDatabase,
	pretendToBeClaude,
	readMcp,
	signIn,
} from "./helpers.ts";

interface ToolResult<T> {
	isError?: boolean;
	content: { text: string }[];
	structuredContent?: T;
}
interface Person {
	userId: string;
	orgId: string;
	call<T>(tool: string, args?: Record<string, unknown>): Promise<ToolResult<T>>;
	ask<T>(method: string, params?: Record<string, unknown>): Promise<{ result?: T; error?: unknown }>;
}

beforeAll(prepareDatabase);
beforeEach(pretendToBeClaude);

// Signs someone in. With a company, they join it as a member and connect to it.
async function person(name: string, joins?: string): Promise<Person> {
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

// Ali and Sara are in different companies. Bilal is a member of Ali's company.
it.each(["another company", "the same company"])("keeps a note from someone in %s", async (where) => {
	const ali = await person("Ali");
	const other = await person("Other", where === "the same company" ? ali.orgId : undefined);
	expect(other.orgId === ali.orgId).toBe(where === "the same company");

	const args = { customer: "Ali Store", text: "Secret price: 500" };
	const note = (await ali.call<Note>("create_note", args)).structuredContent!;

	const list = await other.call<{ notes: NoteSummary[] }>("list_notes");
	expect(list.structuredContent?.notes).toEqual([]);
	const read = await other.call("get_note", { id: note.id });
	expect(read.isError).toBe(true);
	expect(JSON.stringify(read)).not.toContain("Secret price");
	expect((await other.call("delete_note", { id: note.id })).isError).toBe(true);

	const menu = await other.ask<{ resources: unknown[] }>("resources/list");
	expect(menu.result?.resources).toEqual([]);
	const attached = await other.ask("resources/read", { uri: `note://${note.id}` });
	expect(attached.error).toBeDefined();
	expect(JSON.stringify(attached)).not.toContain("Secret price");

	// Ali's note is still there after all that.
	expect((await ali.call<Note>("get_note", { id: note.id })).structuredContent).toEqual(note);
});

it("cannot be tricked with a key, or with a company or user sent as input", async () => {
	const ali = await person("Ali");
	const sara = await person("Sara");
	const args = { customer: "Ali Store", text: "Secret price: 500" };
	const note = (await ali.call<Note>("create_note", args)).structuredContent!;

	const key = `org:${ali.orgId}:user:${ali.userId}:note:${note.id}`;
	expect(await env.NOTES.get(key)).toContain("Secret price");
	for (const input of [{ id: key }, { id: note.id, orgId: ali.orgId, userId: ali.userId }]) {
		expect((await sara.call("get_note", input)).isError).toBe(true);
	}
});

it("marks a person's own lists as private, so no shared cache keeps them", async () => {
	const ali = await person("Ali");
	const menu = await ali.ask<{ cacheScope: string }>("resources/list");
	expect(menu.result?.cacheScope).toBe("private");
});

it("shows the members to an admin, only of their own company, and refuses a member", async () => {
	const ali = await person("Ali");
	const bilal = await person("Bilal", ali.orgId);
	await person("Sara");

	const seen = await ali.call<{ members: { name: string }[] }>("list_company_members");
	expect(seen.structuredContent?.members.map((m) => m.name)).toEqual(["Ali", "Bilal"]);

	const refused = await bilal.call("list_company_members");
	expect(refused.isError).toBe(true);
	expect(refused.content[0]?.text).toContain("403");
	expect(refused.structuredContent).toBeUndefined();

	// Losing the admin role counts from the very next call, with the same token.
	await env.AUTH_DB.prepare("UPDATE member SET role = 'member' WHERE userId = ?")
		.bind(ali.userId)
		.run();
	expect((await ali.call("list_company_members")).isError).toBe(true);
});
