import { env } from "cloudflare:workers";
import { beforeAll, beforeEach, expect, it } from "vitest";
import { copyDemoSales } from "../db/seed.ts";
import { withDatabase } from "../src/database.ts";
import { COMPARISON_NAMES, QUESTION_NAMES } from "../src/sales.ts";
import { type Person, person, prepareDatabase, pretendToBeClaude } from "./helpers.ts";

beforeAll(prepareDatabase);
beforeEach(pretendToBeClaude);

const sql = (text: string, values: unknown[] = []) =>
	withDatabase(env, async (db) => (await db.query(text, values)).rows);

// A company with one sale that nobody else may ever see.
async function addSecretSale({ orgId }: Person): Promise<void> {
	await sql("INSERT INTO customers (org_id, customer_id, name, email, city) VALUES ($1, 1, 'Secret Shop', 's@example.com', 'Secret City')", [orgId]);
	await sql("INSERT INTO categories (org_id, category_id, name) VALUES ($1, 1, 'Secret Goods')", [orgId]);
	await sql("INSERT INTO products (org_id, product_id, category_id, name, price) VALUES ($1, 1, 1, 'Secret Box', 777)", [orgId]);
	await sql("INSERT INTO orders (org_id, order_id, customer_id, order_date) VALUES ($1, 1, 1, '2026-06-15')", [orgId]);
	await sql("INSERT INTO order_items (org_id, order_id, product_id, quantity, unit_price) VALUES ($1, 1, 1, 1, 777)", [orgId]);
	await sql("INSERT INTO staging.flat_sales VALUES ($1, 1, 1, '2026-06-15', 'Secret Shop', 's@example.com', 'Secret City', 'Secret Box, Other', 'Secret Goods, Other', '777, 1', '1, 1'), ($1, 2, 1, '2026-06-15', 'Secret Shop', 's@example.com', 'Secret Town', 'Secret Box', 'Secret Goods', '777', '1')", [orgId]);
}

// Everything that the sales tools can say to one person.
async function askEverything(who: Person, extra: Record<string, unknown> = {}): Promise<string> {
	const answers = [await who.call("describe_schema", extra)];
	for (const question of QUESTION_NAMES) {
		answers.push(await who.call("answer_business_question", { question, limit: 50, ...extra }));
	}
	for (const question of COMPARISON_NAMES) {
		answers.push(await who.call("compare_designs", { question, ...extra }));
	}
	for (const answer of answers) expect(answer.isError, answer.content[0]?.text).toBeFalsy();
	return JSON.stringify(answers);
}

it("never shows one company's sales to another, whatever is asked", async () => {
	const ali = await person("Ali");
	const sara = await person("Sara");
	await addSecretSale(ali);
	await withDatabase(env, (db) => copyDemoSales(db, sara.orgId));

	const seenByAli = await askEverything(ali);
	expect(seenByAli).toContain("Secret Shop");
	expect(seenByAli).not.toContain("Karachi Foods");

	const seenBySara = await askEverything(sara);
	expect(seenBySara).toContain("Karachi Foods");
	expect(seenBySara).not.toMatch(/Secret|777/);

	// Sending Ali's company as an input changes nothing.
	expect(await askEverything(sara, { orgId: ali.orgId, org_id: ali.orgId })).toBe(seenBySara);
}, 30_000);

it("shows the same sales to two people of one company", async () => {
	const ali = await person("Ali");
	const bilal = await person("Bilal", ali.orgId);
	await addSecretSale(ali);
	expect(await askEverything(bilal)).toBe(await askEverything(ali));
}, 30_000);

it("lets no row point at another company's row", async () => {
	const ali = await person("Ali");
	const sara = await person("Sara");
	await addSecretSale(ali);
	await expect(
		sql("INSERT INTO orders (org_id, customer_id, order_date) VALUES ($1, 1, '2026-06-15')", [sara.orgId]),
	).rejects.toThrow("foreign key");
});

it("copies the demo sales into a company once, and never twice", async () => {
	const sara = await person("Sara");
	expect(await withDatabase(env, (db) => copyDemoSales(db, sara.orgId))).toBe(183);
	await expect(withDatabase(env, (db) => copyDemoSales(db, sara.orgId))).rejects.toThrow("already has orders");
	expect(await sql("SELECT count(*)::int AS orders FROM orders WHERE org_id = $1", [sara.orgId])).toEqual([{ orders: 183 }]);
});

it("marks the tool list as private, so no shared cache keeps it", async () => {
	const ali = await person("Ali");
	const menu = await ali.ask<{ cacheScope: string }>("tools/list");
	expect(menu.result?.cacheScope).toBe("private");
});

it("shows the members to an admin, only of their own company, and refuses a member", async () => {
	const ali = await person("Ali");
	const bilal = await person("Bilal", ali.orgId);
	await person("Sara");

	const seen = await ali.call<{ members: { name: string }[] }>("list_company_members");
	expect(seen.structuredContent?.members.map((m) => m.name)).toEqual(["Ali", "Bilal"]);

	const refused = await bilal.call("list_company_members");
	expect(refused.isError).toBe(true);
	expect(refused.content[0]?.text).toContain("403");
	expect(refused.structuredContent).toBeUndefined();

	// Losing the admin role counts from the very next call, with the same token.
	await env.AUTH_DB.prepare("UPDATE member SET role = 'member' WHERE userId = ?")
		.bind(ali.userId)
		.run();
	expect((await ali.call("list_company_members")).isError).toBe(true);
});
