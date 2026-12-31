import { DatabaseSync } from "node:sqlite";
import { createAuth } from "./auth.ts";

// Used only by Better Auth's command-line tool (npm run auth:generate). The tool
// can't open a D1 database, so it gets an empty one in memory and writes the SQL
// for every table our plugins need. The Worker never loads this file.
export const auth = createAuth({
	AUTH_DB: new DatabaseSync(":memory:") as unknown as D1Database,
	BETTER_AUTH_URL: "http://localhost:5173",
	BETTER_AUTH_SECRET: "only-for-generating-the-schema-not-a-real-secret",
	GOOGLE_CLIENT_ID: "unused",
	GOOGLE_CLIENT_SECRET: "unused",
});
