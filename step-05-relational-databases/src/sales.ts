import type { Client } from "pg";

// Every piece of SQL that the sales tools can run is in this file. The model picks
// a question by its name, and can never send SQL. Values travel apart from the SQL
// ($1, $2, ...), so a value can't change a query. $1 is always the company, and it
// comes from the verified token.

export type Row = Record<string, string | number | null>;

// One row for each product in an order, for one company and one period.
const SALES = `
	WITH sales AS (
		SELECT o.order_id, o.order_date, o.customer_id, c.name AS customer, c.city,
			p.name AS product, g.name AS category,
			i.quantity, i.unit_price, i.quantity * i.unit_price AS amount
		FROM order_items AS i
		JOIN orders AS o ON o.org_id = i.org_id AND o.order_id = i.order_id
		JOIN customers AS c ON c.org_id = o.org_id AND c.customer_id = o.customer_id
		JOIN products AS p ON p.org_id = i.org_id AND p.product_id = i.product_id
		JOIN categories AS g ON g.org_id = p.org_id AND g.category_id = p.category_id
		WHERE i.org_id = $1
			AND ($2::date IS NULL OR o.order_date >= $2::date)
			AND ($3::date IS NULL OR o.order_date <= $3::date)
	)`;

// Postgres sends exact decimals as text, so ::float8 turns the results into numbers.
const QUESTIONS = {
	monthly_revenue: `
		SELECT to_char(order_date, 'YYYY-MM') AS month, sum(amount)::float8 AS revenue,
			count(DISTINCT order_id)::int AS orders
		FROM sales GROUP BY 1 ORDER BY 1`,
	top_products: `
		SELECT product, category, sum(amount)::float8 AS revenue, sum(quantity)::int AS units
		FROM sales GROUP BY product, category ORDER BY revenue DESC, product`,
	best_customers: `
		SELECT customer, city, sum(amount)::float8 AS revenue, count(DISTINCT order_id)::int AS orders
		FROM sales GROUP BY customer_id, customer, city ORDER BY revenue DESC, customer_id`,
	revenue_by_category: `
		SELECT category, sum(amount)::float8 AS revenue, sum(quantity)::int AS units
		FROM sales GROUP BY category ORDER BY revenue DESC, category`,
	revenue_by_city: `
		SELECT city, sum(amount)::float8 AS revenue, count(DISTINCT customer_id)::int AS customers
		FROM sales GROUP BY city ORDER BY revenue DESC, city`,
	average_order_value: `
		SELECT count(DISTINCT order_id)::int AS orders, coalesce(sum(amount), 0)::float8 AS revenue,
			round(sum(amount) / nullif(count(DISTINCT order_id), 0), 2)::float8 AS average_order
		FROM sales`,
	largest_orders: `
		SELECT order_id, to_char(order_date, 'YYYY-MM-DD') AS order_date, customer, city,
			sum(amount)::float8 AS amount
		FROM sales GROUP BY order_id, order_date, customer, city ORDER BY amount DESC, order_id`,
	busiest_weekdays: `
		SELECT to_char(order_date, 'FMDay') AS weekday, count(DISTINCT order_id)::int AS orders,
			sum(amount)::float8 AS revenue
		FROM sales GROUP BY 1 ORDER BY orders DESC, weekday`,
	price_changes: `
		SELECT product, (array_agg(unit_price ORDER BY order_date, order_id))[1]::float8 AS first_price,
			(array_agg(unit_price ORDER BY order_date DESC, order_id DESC))[1]::float8 AS last_price
		FROM sales GROUP BY product HAVING min(unit_price) <> max(unit_price) ORDER BY product`,
	// Starts from customers, so someone who bought nothing in the period is here too.
	quiet_customers: `
		SELECT c.name AS customer, c.city, to_char(max(s.order_date), 'YYYY-MM-DD') AS last_order_date
		FROM customers AS c LEFT JOIN sales AS s ON s.customer_id = c.customer_id
		WHERE c.org_id = $1
		GROUP BY c.customer_id, c.name, c.city
		ORDER BY max(s.order_date) NULLS FIRST, c.customer_id`,
};

export type Question = keyof typeof QUESTIONS;
export const QUESTION_NAMES = Object.keys(QUESTIONS) as [Question, ...Question[]];

export async function answerQuestion(
	db: Client,
	orgId: string,
	question: Question,
	{ from, to, limit }: { from?: string; to?: string; limit: number },
): Promise<{ rows: Row[]; truncated: boolean }> {
	// One row more than asked, to know whether there are more.
	const { rows } = await db.query<Row>(`${SALES} ${QUESTIONS[question]} LIMIT $4`, [
		orgId,
		from ?? null,
		to ?? null,
		limit + 1,
	]);
	return { rows: rows.slice(0, limit), truncated: rows.length > limit };
}

const TABLES = {
	customers: "One row for each customer, with the city they are in now.",
	categories: "One row for each product category.",
	products: "One row for each product, with its category and its price today.",
	orders: "One row for each order: who bought, and when.",
	order_items:
		"One row for each product in an order. unit_price is a copy on purpose: the price on the day of the sale.",
	"staging.flat_sales":
		"The old spreadsheet as it arrived, with every customer and product typed again on each row. Kept to compare, not to answer questions.",
};

export interface TableInfo {
	table: string;
	purpose: string;
	rows: number;
	columns: { name: string; type: string; required: boolean }[];
	keys: string[];
}

// Reads the design from Postgres itself, so the answer can't be out of date. The
// row counts are only for the caller's company.
export async function describeSchema(db: Client, orgId: string): Promise<TableInfo[]> {
	const names = Object.keys(TABLES);
	const columns = await db.query<{ table: string; name: string; type: string; required: boolean }>(
		`SELECT t.name AS table, a.attname AS name, format_type(a.atttypid, a.atttypmod) AS type,
			a.attnotnull AS required
		 FROM unnest($1::text[]) AS t (name)
		 JOIN pg_attribute AS a ON a.attrelid = t.name::regclass AND a.attnum > 0 AND NOT a.attisdropped
		 ORDER BY t.name, a.attnum`,
		[names],
	);
	const keys = await db.query<{ table: string; key: string }>(
		`SELECT t.name AS table, pg_get_constraintdef(k.oid) AS key
		 FROM unnest($1::text[]) AS t (name)
		 JOIN pg_constraint AS k ON k.conrelid = t.name::regclass AND k.contype IN ('p', 'f', 'u', 'c')
		 ORDER BY t.name, position(k.contype::text IN 'pfuc'), k.conname`,
		[names],
	);
	const counts = await db.query<Record<string, number>>(
		// The names come from TABLES above, never from a caller.
		`SELECT ${names.map((name) => `(SELECT count(*)::int FROM ${name} WHERE org_id = $1) AS "${name}"`).join(", ")}`,
		[orgId],
	);
	return Object.entries(TABLES).map(([table, purpose]) => ({
		table,
		purpose,
		rows: counts.rows[0]?.[table] ?? 0,
		columns: columns.rows
			.filter((column) => column.table === table)
			.map(({ name, type, required }) => ({ name, type, required })),
		keys: keys.rows.filter((key) => key.table === table).map(({ key }) => key),
	}));
}

// The same question, asked of both designs. The spreadsheet can only add up a row
// whose cells hold one number, so it has to leave its crowded rows out.
const PLAIN_ROW = "f.org_id = $1 AND f.quantity ~ '^[0-9]+$' AND f.unit_price ~ '^[0-9.]+$'";
const COMPARISONS = {
	revenue_by_city: {
		flat: `SELECT f.customer_city AS name, sum(f.quantity::int * f.unit_price::numeric) AS value
			FROM staging.flat_sales AS f WHERE ${PLAIN_ROW} GROUP BY 1`,
		tables: "SELECT city AS name, sum(amount) AS value FROM sales GROUP BY 1",
	},
	units_by_product: {
		flat: `SELECT f.product_name AS name, sum(f.quantity::int) AS value
			FROM staging.flat_sales AS f WHERE ${PLAIN_ROW} GROUP BY 1`,
		tables: "SELECT product AS name, sum(quantity) AS value FROM sales GROUP BY 1",
	},
	customers_by_city: {
		flat: `SELECT f.customer_city AS name, count(DISTINCT f.customer_email) AS value
			FROM staging.flat_sales AS f WHERE f.org_id = $1 GROUP BY 1`,
		tables: "SELECT city AS name, count(*) AS value FROM customers WHERE org_id = $1 GROUP BY 1",
	},
};

export type Comparison = keyof typeof COMPARISONS;
export const COMPARISON_NAMES = Object.keys(COMPARISONS) as [Comparison, ...Comparison[]];

export async function compareDesigns(db: Client, orgId: string, question: Comparison) {
	const { flat, tables } = COMPARISONS[question];
	const compared = await db.query<{ name: string; spreadsheet: number | null; tables: number | null }>(
		`${SALES}, flat AS (${flat}), clean AS (${tables})
		 SELECT name, flat.value::float8 AS spreadsheet, clean.value::float8 AS tables
		 FROM flat FULL JOIN clean USING (name) ORDER BY clean.value DESC NULLS LAST, name`,
		[orgId, null, null],
	);
	const cities = await db.query<{ customer: string; city: string; rows: number; last_order_date: string }>(
		`SELECT customer_name AS customer, customer_city AS city, count(*)::int AS rows,
			to_char(max(order_date), 'YYYY-MM-DD') AS last_order_date
		 FROM staging.flat_sales
		 WHERE org_id = $1 AND customer_email IN (
			SELECT customer_email FROM staging.flat_sales WHERE org_id = $1
			GROUP BY customer_email HAVING count(DISTINCT customer_city) > 1)
		 GROUP BY customer_email, customer_name, customer_city
		 ORDER BY customer_email, rows DESC LIMIT 20`,
		[orgId],
	);
	const crowded = await db.query<{ order_no: number; product_name: string }>(
		`SELECT order_no, product_name FROM staging.flat_sales
		 WHERE org_id = $1 AND product_name LIKE '%,%' ORDER BY order_no LIMIT 20`,
		[orgId],
	);
	return {
		results: compared.rows.map((row) => ({ ...row, same: row.spreadsheet === row.tables })),
		customersWithSeveralCities: cities.rows,
		rowsWithSeveralProducts: crowded.rows,
	};
}
