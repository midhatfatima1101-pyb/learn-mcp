import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import { withDatabase } from "../src/database.ts";

it("reaches a real Postgres from the Worker, with a value passed apart from the SQL", async () => {
	const answer = await withDatabase(env, async (db) => {
		const { rows } = await db.query<{ answer: number }>("SELECT $1::int + 1 AS answer", [41]);
		return rows[0]?.answer;
	});
	expect(answer).toBe(42);
});

it("has the table that remembers the migrations", async () => {
	const found = await withDatabase(env, (db) =>
		db.query("SELECT to_regclass('public.schema_migrations') IS NOT NULL AS found"),
	);
	expect(found.rows).toEqual([{ found: true }]);
});

it("passes a database error on", async () => {
	await expect(withDatabase(env, (db) => db.query("SELECT * FROM no_such_table"))).rejects.toThrow(
		"no_such_table",
	);
});
