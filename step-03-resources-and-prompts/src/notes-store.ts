import { env } from "cloudflare:workers";
import { z } from "zod";
import { newNoteSchema } from "./note-schema.ts";

// Everything that reads or writes the KV store is in this file. The tools never
// touch KV themselves, so the store can change later without changing the tools.

const PREFIX = "note:";
const PREVIEW_LENGTH = 80;

// A saved note is what the rep gave us, plus two fields the server adds.
export const noteSchema = newNoteSchema.extend({
	id: z.string(),
	createdAt: z.string(),
});
export type NewNote = z.infer<typeof newNoteSchema>;
export type Note = z.infer<typeof noteSchema>;

// The short version of a note that a list shows.
export const noteSummarySchema = z.object({
	id: z.string(),
	customer: z.string(),
	preview: z.string(),
	createdAt: z.string(),
});
export type NoteSummary = z.infer<typeof noteSummarySchema>;

// KV sorts keys from A to Z. Counting down from a large number gives newer notes
// smaller IDs, so a list starts with the newest note. The random part keeps two
// notes saved in the same millisecond apart.
function newId(now: Date): string {
	const countdown = String(9_999_999_999_999 - now.getTime()).padStart(13, "0");
	return `${countdown}-${crypto.randomUUID().slice(0, 8)}`;
}

export async function saveNote(input: NewNote): Promise<Note> {
	const now = new Date();
	const note: Note = { ...input, id: newId(now), createdAt: now.toISOString() };
	const summary: NoteSummary = {
		id: note.id,
		customer: note.customer,
		preview:
			note.text.length > PREVIEW_LENGTH ? `${note.text.slice(0, PREVIEW_LENGTH)}…` : note.text,
		createdAt: note.createdAt,
	};
	// The summary is saved as metadata, which KV returns with a list. A list is
	// then one read, not one read for every note.
	await env.NOTES.put(PREFIX + note.id, JSON.stringify(note), { metadata: summary });
	return note;
}

export async function findNote(id: string): Promise<Note | null> {
	return env.NOTES.get<Note>(PREFIX + id, "json");
}

export async function listNotes(
	limit: number,
	cursor?: string,
): Promise<{ notes: NoteSummary[]; nextCursor?: string }> {
	const page = await env.NOTES.list<NoteSummary>({ prefix: PREFIX, limit, cursor });
	return {
		notes: page.keys.flatMap((key) => (key.metadata ? [key.metadata] : [])),
		nextCursor: page.list_complete ? undefined : page.cursor,
	};
}

export async function removeNote(id: string): Promise<void> {
	await env.NOTES.delete(PREFIX + id);
}

// The full note as plain text, for the get_note tool and the note resource.
export function formatNote(note: Note): string {
	const lines = [
		`Customer: ${note.customer}`,
		note.contact && `Contact: ${note.contact}`,
		note.followUpDate && `Follow up on: ${note.followUpDate}`,
		note.feedback && `Feedback: ${note.feedback}`,
		`Note: ${note.text}`,
	];
	return lines.filter(Boolean).join("\n");
}
