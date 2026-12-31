import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

// A prompt is chosen by a person from a menu. It only prepares a message.
export function registerPrompts(server: McpServer): void {
	server.registerPrompt(
		"summarize_notes",
		{
			title: "Summarize my notes",
			description: "A short summary of the last 7 days of customer notes.",
			argsSchema: z.object({
				customer: z.string().trim().max(100).optional().describe("One shop's name. Leave it empty for all shops."),
			}),
		},
		({ customer }) => {
			const who = customer ? `only the customer "${customer}"` : "all customers";
			const text = `Summarize my notes from the last 7 days for ${who}.
Use list_notes to find them, and get_note to read each one in full.
If I attached notes to this chat, use those too.
Write one or two lines for each customer, and show bad feedback separately.
If there are no notes, say so. Do not guess.`;
			return { messages: [{ role: "user", content: { type: "text", text } }] };
		},
	);
}
