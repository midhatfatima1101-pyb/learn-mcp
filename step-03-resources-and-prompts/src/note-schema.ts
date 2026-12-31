import { z } from "zod";

// What a sales rep can save about one visit or call.
export const newNoteSchema = z.object({
	customer: z.string().trim().min(1).max(100).describe("The shop or company the note is about. If the user did not name it, ask which one. Do not guess."),
	text: z.string().trim().min(1).max(1000).describe("What happened or what the customer asked for, in one or two sentences."),
	contact: z.string().trim().min(1).max(100).optional().describe("The person the user spoke to, for example Ali. Leave it out if no name was given."),
	followUpDate: z.iso.date().optional().describe("The date to follow up, as YYYY-MM-DD. Turn a day such as Friday into a full date."),
	feedback: z.enum(["good", "bad"]).optional().describe("What the customer thinks of our product. Leave it out if they gave no opinion."),
});