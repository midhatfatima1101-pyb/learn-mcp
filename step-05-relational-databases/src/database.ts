import { Client } from "pg";

// Opens one connection to the business database (Neon), lets `work` use it, and
// always closes it. A Worker can't keep a connection open between requests, so
// each call opens its own. Step 6 makes this faster with Hyperdrive.
export async function withDatabase<T>(
	env: Pick<Env, "DATABASE_URL">,
	work: (db: Client) => Promise<T>,
): Promise<T> {
	const db = new Client({ connectionString: env.DATABASE_URL, connectionTimeoutMillis: 10_000 });
	let closing = false;
	// Without this listener, a dropped connection would crash the whole request.
	// Only the message is logged, never the connection string. Once we close the
	// connection ourselves, its end is no news.
	db.on("error", (error) => {
		if (!closing) console.error("Database connection lost:", error.message);
	});
	try {
		await db.connect();
		return await work(db);
	} finally {
		closing = true;
		// A failure to close must not hide the real result, or the real error.
		await db.end().catch(() => {});
	}
}
