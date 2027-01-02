import { connect, createServer, type Socket } from "node:net";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { Client } from "pg";
import { migrate } from "../db/migrate.ts";

const HOST = "127.0.0.1";
const DATABASE_PORT = 54328;
const DOOR_PORT = 54329;
export const TEST_DATABASE_URL = `postgresql://postgres@${HOST}:${DOOR_PORT}/postgres?sslmode=disable`;

// Starts a real Postgres on this computer, only for this test run, and applies
// the migrations to it. It lives in memory, so every run starts empty and the
// tests never touch Neon.
export default async function setup() {
	const postgres = await PGlite.create();
	const server = new PGLiteSocketServer({ db: postgres, host: HOST, port: DATABASE_PORT, maxConnections: 20 });
	await server.start();
	const door = oneAtATime();
	await new Promise<void>((ready) => door.listen(DOOR_PORT, HOST, ready));

	const db = new Client({ connectionString: TEST_DATABASE_URL });
	await db.connect();
	await migrate(db);
	// A second time must find nothing to do, as every file runs only once.
	if ((await migrate(db)).length > 0) throw new Error("A migration ran twice.");
	await db.end();
	return async () => {
		door.close();
		await server.stop();
		await postgres.close();
	};
}

// This small Postgres has one session, and all connections share it, so two test
// files at the same time would mix up each other's queries. This door lets one
// connection in, and the next one waits until it has closed.
function oneAtATime() {
	let last: Promise<void> = Promise.resolve();
	return createServer({ pauseOnConnect: true }, (visitor) => {
		const closed = new Promise<void>((done) => visitor.once("close", () => done()));
		visitor.on("error", () => visitor.destroy());
		const mine = last;
		last = mine.then(() => letIn(visitor, closed));
	});
}

async function letIn(visitor: Socket, closed: Promise<void>): Promise<void> {
	if (visitor.destroyed) return;
	const database = connect(DATABASE_PORT, HOST);
	database.on("error", () => visitor.destroy());
	visitor.pipe(database);
	database.pipe(visitor);
	await closed;
	database.destroy();
}
