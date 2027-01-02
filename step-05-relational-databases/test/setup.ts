import { exports } from "cloudflare:workers";
import { beforeAll } from "vitest";

// The first request loads the whole server, and Better Auth makes that slow in
// the test runtime. Doing it here keeps that wait out of the first test's time.
beforeAll(async () => {
	await exports.default.fetch("http://localhost/");
}, 60_000);
