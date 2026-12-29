import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { newNoteSchema } from "./note-schema.ts";
import {
	findNote,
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
export function registerTools(server: McpServer): void {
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
			const note = await saveNote(input);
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
				"List saved customer notes, newest first, with the start of each note and its ID. Use it when the user asks to see their notes, or to find the ID of a note. To  in full, use get_note.",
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
			const result = await listNotes(limit, cursor);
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
			const note = await findNote(id);
			if (!note) return notFound(id);
			const details = [
				`Customer: ${note.customer}`,
				note.contact && `Contact: ${note.contact}`,
				note.followUpDate && `Follow up on: ${note.followUpDate}`,
				note.feedback && `Feedback: ${note.feedback}`,
				`Note: ${note.text}`,
			];
			return {
				content: [{ type: "text", text: details.filter(Boolean).join("\n") }],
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
			const note = await findNote(id);
			if (!note) return notFound(id);
			await removeNote(id);
			return {
				content: [{ type: "text", text: `Deleted the note about ${note.customer}.` }],
				structuredContent: { id, customer: note.customer },
			};
		},
	);
}
