import { z } from "zod";

// A bad version of create_note, made on purpose. The server never uses it.
export const badTool = {
	name: "tool2",
	description: "",
	inputSchema: z.object({
		data: z.string().optional(),
	}),
};