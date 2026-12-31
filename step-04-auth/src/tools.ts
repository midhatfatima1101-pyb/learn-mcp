import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { env } from "cloudflare:workers";
import type { Identity } from "./identity.ts";
import { isAdmin, listMembers } from "./membership.ts";
import { newNoteSchema } from "./note-schema.ts";
import {
	findNote,
	formatNote,
	listNotes,
	noteSchema,
	noteSummarySchema,
	removeNote,
	saveNote,
} from "./notes-store.ts";

const noteId = z
	.string()
	.min(1)
	.max(64)
	.describe("The ID of the note, copied exactly from list_notes or create_note.");

function notFound(id: string) {
	return {
		isError: true,
		content: [{ type: "text" as const, text: `Note "${id}" was not found. Call list_notes to find the right ID, then try again.` }],
	};
}

// Names, descriptions and schemas are written for the model: it reads them to
// decide which tool to call and what to send.
export function registerTools(server: McpServer, identity: Identity): void {
	server.registerTool(
		"create_note",
		{
			title: "Create a note",
                        annotations: { readOnlyHint: false, destructiveHint: false },
			description:
				"Save a new note about a customer. Use it when the user asks to create, write down or remember something about a customer, for example after a visit or a call.",
			inputSchema: newNoteSchema,
			outputSchema: noteSchema,
		},
		async (input) => {
			const note = await saveNote(identity, input);
			return {
				content: [{ type: "text", text: `Saved a note about ${note.customer} (ID ${note.id}).` }],
				structuredContent: note,
			};
		},
	);

	server.registerTool(
		"list_notes",
		{
			title: "List notes",
                        annotations: { readOnlyHint: true, destructiveHint: false },
			description:
				"List saved customer notes, newest first, with the start of each note and its ID. Use it when the user asks to see their notes, or to find the ID of a note. To read a note in full, use get_note.",
			inputSchema: z.object({
				limit: z
					.number()
					.int()
					.min(1)
					.max(50)
					.default(20)
					.describe("How many notes to return, from 1 to 50."),
				cursor: z
					.string()
					.max(1000)
					.optional()
					.describe("Leave it out at first. To get more notes, send nextCursor from the last result."),
			}),
			outputSchema: z.object({
				notes: z.array(noteSummarySchema),
				nextCursor: z.string().optional(),
			}),
		},
		async ({ limit, cursor }) => {
			const result = await listNotes(identity, limit, cursor);
			const lines = result.notes.map(
				(note) => `- ${note.customer}: ${note.preview} (${note.createdAt.slice(0, 10)}, ID ${note.id})`,
			);
			if (result.nextCursor) lines.push("There are more notes. Send nextCursor to get them.");
			return {
				content: [{ type: "text", text: lines.join("\n") || "There are no notes yet." }],
				structuredContent: result,
			};
		},
	);

	server.registerTool(
		"get_note",
		{
			title: "Read one note",
                        annotations: { readOnlyHint: true, destructiveHint: false },
			description:
				"Read one customer note in full. Use it when the user asks to open or read a particular note. It needs the note's ID: if you don't have it, call list_notes first.",
			inputSchema: z.object({ id: noteId }),
			outputSchema: noteSchema,
		},
		async ({ id }) => {
			const note = await findNote(identity, id);
			if (!note) return notFound(id);
			return {
				content: [{ type: "text", text: formatNote(note) }],
				structuredContent: note,
			};
		},
	);

	server.registerTool(
		"delete_note",
		{
			title: "Delete a note",
                        annotations: { readOnlyHint: false, destructiveHint: true },
			description:
				"Delete one customer note for good. Use it only when the user asks to delete or remove a note. It needs the note's ID: if you don't have it, call list_notes first.",
			inputSchema: z.object({ id: noteId }),
			outputSchema: z.object({ id: z.string(), customer: z.string() }),
		},
		async ({ id }) => {
			// KV reports no error when a key is missing, so look first.
			const note = await findNote(identity, id);
			if (!note) return notFound(id);
			await removeNote(identity, id);
			return {
				content: [{ type: "text", text: `Deleted the note about ${note.customer}.` }],
				structuredContent: { id, customer: note.customer },
			};
		},
	);

	server.registerTool(
		"list_company_members",
		{
			title: "List company members",
			annotations: { readOnlyHint: true, destructiveHint: false },
			description:
				"List the people in the user's own company, with their email and role. Only company admins can use it. Use it when the user asks who is in their company or team.",
			inputSchema: z.object({}),
			outputSchema: z.object({
				members: z.array(z.object({ name: z.string(), email: z.string(), role: z.string() })),
			}),
		},
		async () => {
			// Checked here, on the server. Hiding the tool would not stop anybody.
			if (!isAdmin(identity.role)) {
				return {
					isError: true,
					content: [
						{
							type: "text",
							text: "403 Forbidden: only a company admin can list the members. Don't try again. Tell the user to ask an admin of their company.",
						},
					],
				};
			}
			const members = await listMembers(env.AUTH_DB, identity.orgId);
			return {
				content: [
					{
						type: "text",
						text: members.map((m) => `- ${m.name} (${m.email}): ${m.role}`).join("\n"),
					},
				],
				structuredContent: { members },
			};
		},
	);
}
