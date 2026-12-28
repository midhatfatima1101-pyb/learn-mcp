import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

// Names, descriptions and schemas are written for the model: it reads them to
// decide which tool to call and what to send.
export function registerTools(server: McpServer): void {
	server.registerTool(
		"greet",
		{
			title: "Greet a person",
			description:
				"Return a friendly greeting for one person. Use it when the user asks to greet or say hello to someone by name.",
			inputSchema: z.object({
				name: z
					.string()
					.trim()
					.min(1)
					.max(100)
					.describe("The name of the person to greet, for example 'Ali'."),
			}),
			outputSchema: z.object({ greeting: z.string() }),
			annotations: {
				readOnlyHint: true,
				destructiveHint: false,
				openWorldHint: false,
			},
		},
		async ({ name }) => {
			const greeting = `Hello, ${name}! Welcome to Stockroom.`;
			return {
				content: [{ type: "text", text: greeting }],
				structuredContent: { greeting },
			};
		},
	);

	server.registerTool(
		"get_time",
		{
			title: "Get the current time",
			description:
				"Return the current date and time in one timezone. Use it when the user asks what time or date it is now, in general or in a particular place.",
			inputSchema: z.object({
				timezone: z
					.string()
					.min(1)
					.max(64)
					.default("UTC")
					.describe(
						"An IANA timezone name, for example 'Asia/Karachi' or 'Europe/London'. Defaults to 'UTC'.",
					),
			}),
			outputSchema: z.object({
				timezone: z.string(),
				localTime: z.string(),
				utcTime: z.string(),
			}),
			annotations: {
				readOnlyHint: true,
				destructiveHint: false,
				openWorldHint: false,
			},
		},
		async ({ timezone }) => {
			const now = new Date();
			let localTime: string;
			try {
				localTime = new Intl.DateTimeFormat("en-GB", {
					dateStyle: "full",
					timeStyle: "long",
					timeZone: timezone,
				}).format(now);
			} catch {
				// Intl throws on an unknown timezone. Say how to fix it, so the
				// model can correct the name and try again.
				return {
					isError: true,
					content: [
						{
							type: "text",
							text: `Unknown timezone "${timezone}". Use an IANA name such as "Asia/Karachi" or "UTC".`,
						},
					],
				};
			}
			return {
				content: [{ type: "text", text: `${localTime} (${timezone})` }],
				structuredContent: {
					timezone,
					localTime,
					utcTime: now.toISOString(),
				},
			};
		},
	);
}
