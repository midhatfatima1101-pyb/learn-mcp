import { Client } from "pg";

const DEMO = "demo-company";

// Copies the demo company's sales into another company. Each statement reads only
// the demo company and writes only to `orgId`. It runs as one transaction, so a
// failure leaves nothing half done. Returns how many orders it copied.
export async function copyDemoSales(db: Client, orgId: string): Promise<number> {
	if (!orgId || orgId === DEMO) throw new Error("Give the ID of your own company.");
	await db.query("BEGIN");
	try {
		const { rowCount } = await db.query("SELECT 1 FROM orders WHERE org_id = $1 LIMIT 1", [orgId]);
		if (rowCount) throw new Error("This company already has orders, so nothing was copied.");

		const ids = [orgId, DEMO];
		await db.query(
			`INSERT INTO staging.flat_sales
			 SELECT $1, row_no, order_no, order_date, customer_name, customer_email, customer_city,
				product_name, category, unit_price, quantity
			 FROM staging.flat_sales WHERE org_id = $2`,
			ids,
		);
		await db.query(
			`INSERT INTO customers (org_id, name, email, city)
			 SELECT $1, name, email, city FROM customers WHERE org_id = $2 ORDER BY customer_id`,
			ids,
		);
		await db.query(
			`INSERT INTO categories (org_id, name)
			 SELECT $1, name FROM categories WHERE org_id = $2 ORDER BY category_id`,
			ids,
		);
		// The copies have new IDs, so each link is found again by a name or an email.
		await db.query(
			`INSERT INTO products (org_id, category_id, name, price)
			 SELECT $1, mine.category_id, p.name, p.price
			 FROM products AS p
			 JOIN categories AS demo ON demo.org_id = p.org_id AND demo.category_id = p.category_id
			 JOIN categories AS mine ON mine.org_id = $1 AND mine.name = demo.name
			 WHERE p.org_id = $2 ORDER BY p.product_id`,
			ids,
		);
		const orders = await db.query(
			`INSERT INTO orders (org_id, order_id, customer_id, order_date)
			 SELECT $1, o.order_id, mine.customer_id, o.order_date
			 FROM orders AS o
			 JOIN customers AS demo ON demo.org_id = o.org_id AND demo.customer_id = o.customer_id
			 JOIN customers AS mine ON mine.org_id = $1 AND mine.email = demo.email
			 WHERE o.org_id = $2`,
			ids,
		);
		await db.query(
			`INSERT INTO order_items (org_id, order_id, product_id, quantity, unit_price)
			 SELECT $1, i.order_id, mine.product_id, i.quantity, i.unit_price
			 FROM order_items AS i
			 JOIN products AS demo ON demo.org_id = i.org_id AND demo.product_id = i.product_id
			 JOIN products AS mine ON mine.org_id = $1 AND mine.name = demo.name
			 WHERE i.org_id = $2`,
			ids,
		);
		await db.query("COMMIT");
		return orders.rowCount ?? 0;
	} catch (error) {
		await db.query("ROLLBACK");
		throw error;
	}
}

// This part runs only for `npm run db:seed -- <company ID>`.
if (import.meta.main) {
	const [orgId] = process.argv.slice(2);
	const url = process.env.DATABASE_URL;
	if (!orgId) throw new Error("Use it like this: npm run db:seed -- <your company ID>");
	if (!url) throw new Error("DATABASE_URL is missing. Put it in .dev.vars.");
	const db = new Client({ connectionString: url });
	db.on("error", (error) => console.error("Database connection lost:", error.message));
	await db.connect();
	try {
		console.log(`Database: ${new URL(url).hostname}`);
		console.log(`Copied ${await copyDemoSales(db, orgId)} orders.`);
	} finally {
		await db.end();
	}
}
