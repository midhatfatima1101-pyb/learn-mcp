import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";
import { TEST_DATABASE_URL } from "./test/postgres.ts";

// Runs the tests inside the Workers runtime, using cloudflare.config.ts. The
// values below are made up, so the tests never need the real Google keys.
export default defineConfig({
	test: {
		setupFiles: ["test/setup.ts"],
		globalSetup: ["test/postgres.ts"],
	},
	plugins: [
		cloudflareTest(async () => ({
			config: true,
			miniflare: {
				bindings: {
					BETTER_AUTH_URL: "http://localhost:5173",
					BETTER_AUTH_SECRET: "a-made-up-secret-that-only-the-tests-use",
					GOOGLE_CLIENT_ID: "test-google-id",
					GOOGLE_CLIENT_SECRET: "test-google-secret",
					DATABASE_URL: TEST_DATABASE_URL,
					TEST_MIGRATIONS: await readD1Migrations("migrations"),
				},
			},
		})),
	],
});
