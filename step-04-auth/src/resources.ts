import { type McpServer, ResourceNotFoundError, ResourceTemplate } from "@modelcontextprotocol/server";
import type { Identity } from "./identity.ts";
import { findNote, formatNote, listNotes } from "./notes-store.ts";

// A menu with hundreds of notes is hard to use, so it shows only the newest.
// An older note can still be read by its address, or found with the tools.
const MENU_SIZE = 50;

// Tools are chosen by the model. Resources are chosen by a person (or the app),
// so this file only answers two questions: what is there, and what does it say?
export function registerResources(server: McpServer, identity: Identity): void {
	server.registerResource(
		"note",
		new ResourceTemplate("note://{id}", {
			// resources/list: the notes a person can pick from.
			list: async () => {
				const { notes } = await listNotes(identity, MENU_SIZE);
				return {
					resources: notes.map((note) => {
						// The name a person sees in the menu.
						const menuName = `${note.customer} - ${note.createdAt.slice(0, 10)}`;
						return {
							uri: `note://${note.id}`,
							name: menuName,
							title: menuName,
							description: note.preview,
						};
					}),
				};
			},
		}),
		{
			title: "Customer note",
			description: "One saved note about a customer.",
			mimeType: "text/plain",
		},
		// resources/read: the full text of the note that was picked.
		async (uri, { id }) => {
			const note = await findNote(identity, String(id));
			if (!note) throw new ResourceNotFoundError(uri.href);
			return { contents: [{ uri: uri.href, mimeType: "text/plain", text: formatNote(note) }] };
		},
	);
}
