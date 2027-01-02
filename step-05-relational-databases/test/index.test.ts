import { env } from "cloudflare:workers";
import { beforeAll, beforeEach, expect, it } from "vitest";
import { copyDemoSales } from "../db/seed.ts";
import { withDatabase } from "../src/database.ts";
import { QUESTION_NAMES } from "../src/sales.ts";
import { type Person, person, prepareDatabase, pretendToBeClaude } from "./helpers.ts";

// Every figure below was worked out from the spreadsheet in a separate script,
// without the server's SQL, so these tests can catch a wrong query.
let ali: Person;
beforeAll(async () => {
	await prepareDatabase();
	pretendToBeClaude();
	ali = await person("Ali");
	await withDatabase(env, (db) => copyDemoSales(db, ali.orgId));
});
beforeEach(pretendToBeClaude);

type Answer = { rows: Record<string, unknown>[]; truncated: boolean };
async function ask(question: string, args: Record<string, unknown> = {}): Promise<Answer> {
	const result = await ali.call<Answer>("answer_business_question", { question, ...args });
	expect(result.isError, result.content[0]?.text).toBeFalsy();
	return result.structuredContent!;
}

it("lists exactly the sales tools and the member list, and all of them only read", async () => {
	const { result } = await ali.ask<{
		tools: { name: string; annotations?: Record<string, boolean> }[];
	}>("tools/list");
	expect(result?.tools.map((tool) => tool.name).sort()).toEqual([
		"answer_business_question",
		"compare_designs",
		"describe_schema",
		"list_company_members",
	]);
	for (const { annotations } of result!.tools) {
		expect([annotations?.readOnlyHint, annotations?.destructiveHint]).toEqual([true, false]);
	}
});

it("describes the five tables, with the company in every key", async () => {
	type Table = { table: string; rows: number; keys: string[] };
	const { structuredContent } = await ali.call<{ tables: Table[] }>("describe_schema");
	const tables = structuredContent!.tables;
	expect(Object.fromEntries(tables.map(({ table, rows }) => [table, rows]))).toEqual({
		customers: 10,
		categories: 4,
		products: 12,
		orders: 183,
		order_items: 361,
		"staging.flat_sales": 354,
	});
	const keys = tables.flatMap((table) => table.keys).filter((key) => /KEY|UNIQUE/.test(key));
	expect(keys.length).toBeGreaterThan(10);
	for (const key of keys) expect(key).toMatch(/^(PRIMARY KEY|FOREIGN KEY|UNIQUE) \(org_id, /);
});

it("has ten questions, and answers each one", async () => {
	expect(QUESTION_NAMES).toHaveLength(10);
	for (const question of QUESTION_NAMES) expect((await ask(question)).rows.length).toBeGreaterThan(0);
});

it("gives the right monthly revenue", async () => {
	const { rows } = await ask("monthly_revenue");
	expect(rows.map((row) => [row.month, row.revenue])).toEqual([
		["2026-01", 137720], ["2026-02", 123860], ["2026-03", 160340], ["2026-04", 206490],
		["2026-05", 219400], ["2026-06", 138150], ["2026-07", 116655], ["2026-08", 146420],
		["2026-09", 115840], ["2026-10", 211090], ["2026-11", 220050], ["2026-12", 320130],
	]);
});

it("gives the right products, customers, categories and cities", async () => {
	expect((await ask("top_products", { limit: 2 })).rows).toMatchObject([
		{ product: "Basmati Rice 5kg", revenue: 412000 },
		{ product: "Cooking Oil 5L", revenue: 369450 },
	]);
	expect((await ask("best_customers", { limit: 2 })).rows).toMatchObject([
		{ customer: "Karachi Foods", revenue: 730155 },
		{ customer: "Al-Noor Traders", city: "Karachi", revenue: 551145 },
	]);
	expect((await ask("revenue_by_category")).rows.map((row) => [row.category, row.revenue])).toEqual([
		["Grocery", 893945], ["Drinks", 699000], ["Snacks", 331920], ["Cleaning", 191280],
	]);
	expect((await ask("revenue_by_city")).rows[0]).toEqual({ city: "Karachi", revenue: 1281300, customers: 2 });
});

it("gives the right orders, weekdays, prices and quiet customers", async () => {
	expect((await ask("average_order_value")).rows).toEqual([
		{ orders: 183, revenue: 2116145, average_order: 11563.63 },
	]);
	expect((await ask("largest_orders", { limit: 1 })).rows).toMatchObject([{ order_id: 1140, amount: 45510 }]);
	expect((await ask("busiest_weekdays", { limit: 1 })).rows).toMatchObject([{ weekday: "Saturday", orders: 43 }]);
	const prices = (await ask("price_changes")).rows;
	expect(prices).toHaveLength(7);
	expect(prices).toContainEqual({ product: "Sugar 1kg", first_price: 160, last_price: 175 });
	expect((await ask("quiet_customers", { limit: 1 })).rows).toEqual([
		{ customer: "Gilgit Corner Shop", city: "Gilgit", last_order_date: "2026-05-31" },
	]);
});

it("keeps two shops with the same name apart", async () => {
	const shops = (await ask("best_customers")).rows.filter((row) => row.customer === "Madina Store");
	expect(shops.map((shop) => shop.city).sort()).toEqual(["Multan", "Sialkot"]);
});

it("counts only the days that were asked for", async () => {
	expect((await ask("top_products", { from: "2026-10-01", to: "2026-12-31", limit: 1 })).rows).toMatchObject([
		{ product: "Basmati Rice 5kg", revenue: 174800 },
	]);
	expect((await ask("monthly_revenue", { from: "2026-12-01", to: "2026-12-31" })).rows).toMatchObject([
		{ month: "2026-12", revenue: 320130 },
	]);
	expect((await ask("top_products", { from: "2030-01-01" })).rows).toEqual([]);
});

it("says when there are more rows than the limit", async () => {
	expect((await ask("top_products", { limit: 3 })).truncated).toBe(true);
	expect((await ask("top_products", { limit: 50 })).truncated).toBe(false);
});

it.each([
	["SQL instead of a question", { question: "SELECT * FROM customers" }],
	["a date that isn't a date", { question: "top_products", from: "last month" }],
	["SQL hidden in a date", { question: "top_products", from: "2026-01-01'; DROP TABLE orders; --" }],
	["too many rows", { question: "top_products", limit: 5000 }],
	["dates the wrong way round", { question: "top_products", from: "2026-12-31", to: "2026-01-01" }],
])("refuses %s", async (_case, args) => {
	expect((await ali.call("answer_business_question", args)).isError).toBe(true);
});

it("shows what the spreadsheet gets wrong, and why", async () => {
	type Result = {
		results: { name: string; spreadsheet: number | null; tables: number | null; same: boolean }[];
		customersWithSeveralCities: { customer: string; city: string }[];
		rowsWithSeveralProducts: { order_no: number }[];
	};
	const compare = async (question: string) =>
		(await ali.call<Result>("compare_designs", { question })).structuredContent!;

	const cities = await compare("revenue_by_city");
	expect(cities.results).toContainEqual({ name: "Karachi", spreadsheet: 935580, tables: 1281300, same: false });
	expect(cities.results).toContainEqual({ name: "Lahore", spreadsheet: 307840, tables: null, same: false });
	expect(cities.customersWithSeveralCities.map((row) => [row.customer, row.city]).sort()).toEqual([
		["Al-Noor Traders", "Karachi"],
		["Al-Noor Traders", "Lahore"],
	]);
	expect(cities.rowsWithSeveralProducts.map((row) => row.order_no)).toEqual([1025, 1074, 1114, 1144]);

	const units = await compare("units_by_product");
	expect(units.results).toContainEqual({ name: "Black Tea 1kg", spreadsheet: 188, tables: 207, same: false });
});
