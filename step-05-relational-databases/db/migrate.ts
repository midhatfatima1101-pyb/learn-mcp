import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { Client } from "pg";

const FOLDER = join(import.meta.dirname, "migrations");

// Runs the numbered .sql files in db/migrations/ in order. The table
// schema_migrations remembers which ones ran, so each file runs only once.
export async function migrate(db: Client): Promise<string[]> {
	await db.query(`
		CREATE TABLE IF NOT EXISTS schema_migrations (
			name   text PRIMARY KEY,
			ran_at timestamptz NOT NULL DEFAULT now()
		)`);
	const { rows } = await db.query<{ name: string }>("SELECT name FROM schema_migrations");
	const done = new Set(rows.map((row) => row.name));
	const files = (await readdir(FOLDER)).filter((name) => name.endsWith(".sql")).sort();

	const ran: string[] = [];
	for (const name of files) {
		if (done.has(name)) continue;
		// All or nothing: if one statement fails, nothing from this file stays.
		await db.query("BEGIN");
		try {
			await db.query(await readFile(join(FOLDER, name), "utf8"));
			await db.query("INSERT INTO schema_migrations (name) VALUES ($1)", [name]);
			await db.query("COMMIT");
		} catch (error) {
			await db.query("ROLLBACK");
			throw new Error(`Migration ${name} failed, and nothing from it was kept.`, { cause: error });
		}
		ran.push(name);
	}
	return ran;
}

// This part runs only for `npm run db:migrate`, not when a test imports the file.
if (import.meta.main) {
	const url = process.env.DATABASE_URL;
	if (!url) throw new Error("DATABASE_URL is missing. Put it in .dev.vars.");
	const db = new Client({ connectionString: url });
	db.on("error", (error) => console.error("Database connection lost:", error.message));
	await db.connect();
	try {
		// The address without the password, so you can see which branch this is.
		console.log(`Database: ${new URL(url).hostname}`);
		const ran = await migrate(db);
		console.log(ran.length ? `Ran: ${ran.join(", ")}` : "Nothing new to run.");
	} finally {
		await db.end();
	}
}
