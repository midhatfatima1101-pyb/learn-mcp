import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import { withDatabase } from "../src/database.ts";

async function rows(sql: string): Promise<unknown[]> {
	return withDatabase(env, async (db) => (await db.query(sql)).rows);
}

it("1NF: splits every crowded cell, and loses no sale", async () => {
	expect(await rows("SELECT * FROM staging.sales_1nf WHERE product_name LIKE '%,%'")).toEqual([]);
	// Both numbers were worked out from the spreadsheet without this SQL.
	expect(
		await rows("SELECT count(*)::int AS lines, sum(unit_price * quantity)::float AS total FROM staging.sales_1nf"),
	).toEqual([{ lines: 361, total: 2116145 }]);
});

it("1NF: keeps each price and quantity with its own product", async () => {
	expect(
		await rows(
			`SELECT product_name, unit_price::float AS price, quantity FROM staging.sales_1nf
			 WHERE order_no = 1114 ORDER BY product_name`,
		),
	).toEqual([
		{ product_name: "Basmati Rice 5kg", price: 2300, quantity: 1 },
		{ product_name: "Black Tea 1kg", price: 1350, quantity: 5 },
		{ product_name: "Mango Juice 12 pack", price: 1560, quantity: 1 },
	]);
});

it("2NF: gives order 1159 one city, the one on the customer's newest order", async () => {
	expect(await rows("SELECT customer_city FROM staging.orders_2nf WHERE order_no = 1159")).toEqual([
		{ customer_city: "Karachi" },
	]);
});

it("3NF: writes each city once, and keeps the price on the day of the sale", async () => {
	expect(
		await rows("SELECT city FROM customers WHERE org_id = 'demo-company' AND name = 'Al-Noor Traders'"),
	).toEqual([{ city: "Karachi" }]);
	expect(
		await rows(
			`SELECT p.price::float AS today, min(i.unit_price)::float AS lowest_paid
			 FROM products AS p JOIN order_items AS i USING (org_id, product_id)
			 WHERE p.org_id = 'demo-company' AND p.name = 'Basmati Rice 5kg' GROUP BY p.price`,
		),
	).toEqual([{ today: 2300, lowest_paid: 2100 }]);
});

it("3NF: loses no sale on the way", async () => {
	expect(
		await rows(
			"SELECT count(*)::int AS lines, sum(unit_price * quantity)::float AS total FROM order_items WHERE org_id = 'demo-company'",
		),
	).toEqual([{ lines: 361, total: 2116145 }]);
});

it("refuses a quantity of zero, and a second customer with the same email", async () => {
	await expect(
		rows("UPDATE order_items SET quantity = 0 WHERE org_id = 'demo-company' AND order_id = 1001"),
	).rejects.toThrow("quantity");
	await expect(
		rows("INSERT INTO customers (org_id, name, email, city) VALUES ('demo-company', 'Copy', 'orders@alnoor.example', 'Lahore')"),
	).rejects.toThrow("unique");
});
