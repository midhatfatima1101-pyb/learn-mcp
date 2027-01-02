import type { McpServer } from "@modelcontextprotocol/server";
import { env } from "cloudflare:workers";
import type { Client } from "pg";
import { z } from "zod";
import { withDatabase } from "./database.ts";
import type { Identity } from "./identity.ts";
import { isAdmin, listMembers } from "./membership.ts";
import {
	answerQuestion,
	COMPARISON_NAMES,
	compareDesigns,
	describeSchema,
	QUESTION_NAMES,
	type Row,
} from "./sales.ts";

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, openWorldHint: false };

// Runs one tool's work on the database. If that fails, the model gets a sentence it
// can act on, and the real reason goes only to our own log.
async function read<T extends Record<string, unknown>>(
	work: (db: Client) => Promise<T>,
	summarize: (result: T) => string,
) {
	try {
		const result = await withDatabase(env, work);
		return {
			content: [{ type: "text" as const, text: summarize(result) }],
			structuredContent: result,
		};
	} catch (error) {
		console.error("Sales database:", error instanceof Error ? error.message : error);
		return {
			isError: true,
			content: [
				{
					type: "text" as const,
					text: "The sales database did not answer. Try once more. If it fails again, tell the user that the sales data can't be reached right now, and don't guess any numbers.",
				},
			],
		};
	}
}

const toLines = (rows: Row[]) =>
	rows.map((row) => `- ${Object.entries(row).map(([name, value]) => `${name}: ${value ?? "none"}`).join(", ")}`);

// Names, descriptions and schemas are written for the model: it reads them to
// decide which tool to call and what to send. No tool takes a company or a user as
// input, because both come from the verified token.
export function registerTools(server: McpServer, identity: Identity): void {
	const { orgId } = identity;

	server.registerTool(
		"describe_schema",
		{
			title: "Describe the sales database",
			annotations: READ_ONLY,
			description:
				"Show the tables of the company's sales database, with their columns, keys and number of rows. Use it when the user asks how the data is organized, what is stored, or how the tables are linked. For figures about sales, use answer_business_question.",
			inputSchema: z.object({}),
			outputSchema: z.object({
				tables: z.array(
					z.object({
						table: z.string(),
						purpose: z.string(),
						rows: z.number().int(),
						columns: z.array(z.object({ name: z.string(), type: z.string(), required: z.boolean() })),
						keys: z.array(z.string()),
					}),
				),
			}),
		},
		() =>
			read(
				async (db) => ({ tables: await describeSchema(db, orgId) }),
				({ tables }) =>
					tables
						.map(
							(t) =>
								`${t.table} (${t.rows} rows): ${t.purpose}\n  columns: ${t.columns.map((c) => `${c.name} ${c.type}`).join(", ")}\n  keys: ${t.keys.join("; ")}`,
						)
						.join("\n"),
			),
	);

	server.registerTool(
		"answer_business_question",
		{
			title: "Answer a question about sales",
			annotations: READ_ONLY,
			description: `Answer one question about the company's own sales, with exact figures in Pakistani rupees. Use it for anything about revenue, products, customers, cities, orders or prices. Pick the closest question:
- monthly_revenue: revenue and orders for each month
- top_products: products by revenue, with units sold
- best_customers: customers by revenue ("who bought the most?")
- revenue_by_category, revenue_by_city: revenue split by category, or by the customer's city today
- average_order_value: number of orders, revenue and the average order
- largest_orders: the biggest single orders
- busiest_weekdays: orders for each day of the week
- price_changes: products sold at more than one price, with the first and the last price
- quiet_customers: every customer's last order, longest ago first, to find who stopped buying
For a period such as "last month", send from and to. If no question fits, say so, and don't work out a figure yourself.`,
			inputSchema: z.object({
				question: z.enum(QUESTION_NAMES).describe("The question to answer."),
				from: z.iso.date().optional().describe("First day to count, as YYYY-MM-DD. Leave it out to start at the first sale."),
				to: z.iso.date().optional().describe("Last day to count, as YYYY-MM-DD. Leave it out to go up to the newest sale."),
				limit: z.number().int().min(1).max(50).default(12).describe("The most rows to return, from 1 to 50."),
			}),
			outputSchema: z.object({
				question: z.string(),
				currency: z.literal("PKR"),
				rows: z.array(z.record(z.string(), z.union([z.string(), z.number(), z.null()]))),
				truncated: z.boolean().describe("True when there are more rows than the limit."),
			}),
		},
		async ({ question, from, to, limit }) => {
			if (from && to && from > to) {
				return {
					isError: true,
					content: [{ type: "text", text: "\"from\" is later than \"to\". Swap the two dates and call again." }],
				};
			}
			return read(
				async (db) => ({
					question,
					currency: "PKR" as const,
					...(await answerQuestion(db, orgId, question, { from, to, limit })),
				}),
				({ rows, truncated }) => {
					if (rows.length === 0) return "No sales were found for this company in this period.";
					const lines = toLines(rows);
					if (truncated) lines.push("There are more rows. Send a higher limit to see them.");
					return lines.join("\n");
				},
			);
		},
	);

	server.registerTool(
		"compare_designs",
		{
			title: "Compare the old spreadsheet with the new tables",
			annotations: READ_ONLY,
			description:
				"Ask one question of both the old sales spreadsheet and the new tables, and show where the answers differ and which faults in the spreadsheet cause it. Use it when the user asks why the spreadsheet was wrong, why a customer had two cities, or why the data was split into tables. For normal questions about sales, use answer_business_question.",
			inputSchema: z.object({
				question: z
					.enum(COMPARISON_NAMES)
					.describe("revenue_by_city and customers_by_city show customers with two cities. units_by_product shows cells that hold several products."),
			}),
			outputSchema: z.object({
				question: z.string(),
				results: z.array(
					z.object({
						name: z.string(),
						spreadsheet: z.number().nullable(),
						tables: z.number().nullable(),
						same: z.boolean(),
					}),
				),
				customersWithSeveralCities: z.array(
					z.object({ customer: z.string(), city: z.string(), rows: z.number(), last_order_date: z.string() }),
				),
				rowsWithSeveralProducts: z.array(z.object({ order_no: z.number(), product_name: z.string() })),
			}),
		},
		({ question }) =>
			read(
				async (db) => ({ question, ...(await compareDesigns(db, orgId, question)) }),
				(result) => {
					if (result.results.length === 0) return "This company has no sales to compare yet.";
					return [
						"Answers (the spreadsheet leaves out rows with several products in one cell):",
						...toLines(result.results.map(({ name, spreadsheet, tables }) => ({ name, spreadsheet, tables }))),
						"Customers with more than one city in the spreadsheet:",
						...toLines(result.customersWithSeveralCities),
						"Spreadsheet rows with several products in one cell:",
						...toLines(result.rowsWithSeveralProducts),
					].join("\n");
				},
			),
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
