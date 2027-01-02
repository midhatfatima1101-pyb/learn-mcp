import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import { withDatabase } from "../src/database.ts";

async function one(sql: string): Promise<unknown> {
	return withDatabase(env, async (db) => (await db.query(sql)).rows[0]);
}

it("holds a whole year of sales", async () => {
	const year = await one(
		"SELECT count(DISTINCT date_trunc('month', order_date))::int AS months FROM staging.flat_sales",
	);
	expect(year).toEqual({ months: 12 });
});

it("keeps the spreadsheet's faults, so that we can see and repair them", async () => {
	const crowded = await one(
		"SELECT count(*)::int AS cells FROM staging.flat_sales WHERE product_name LIKE '%,%'",
	);
	expect(crowded).toEqual({ cells: 4 });
	const cities = await one(
		`SELECT count(DISTINCT customer_city)::int AS cities FROM staging.flat_sales
		 WHERE customer_email = 'orders@alnoor.example' AND order_date >= '2026-08-01'`,
	);
	expect(cities).toEqual({ cities: 2 });
});
