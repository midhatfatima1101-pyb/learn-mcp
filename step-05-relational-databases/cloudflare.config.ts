import { bindings,  defineConfig } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig(({ mode }) => ({
	worker: {
		name: "learn-mcp-step-05",
		// The newest date that the installed test runtime (workerd) supports.
		compatibilityDate: "2026-12-31",
		entrypoint,
		env: {
			AUTH_DB: bindings.d1({ id: "4b791e4c-beff-4b8e-b87d-4fdc58974169" }),
			// The server's own address: this computer while developing (npm run dev),
			// and Cloudflare once it is deployed.
			BETTER_AUTH_URL: bindings.text(
				mode === "development"
					? "http://localhost:5173"
					: "https://learn-mcp-step-05.midhat-builds.workers.dev",
			),
			BETTER_AUTH_SECRET: bindings.secret(),
			GOOGLE_CLIENT_ID: bindings.secret(),
			GOOGLE_CLIENT_SECRET: bindings.secret(),
			// The address and password of the business database in Neon.
			DATABASE_URL: bindings.secret(),
			// How many requests one visitor may send in 60 seconds (src/rate-limit.ts).
			// A namespace is one counter, so every step needs its own numbers.
			SIGN_IN_LIMIT: bindings.rateLimit({
				namespace: "5001",
				simple: { limit: 60, period: 60 },
			}),
			REGISTER_LIMIT: bindings.rateLimit({
				namespace: "5002",
				simple: { limit: 5, period: 60 },
			}),
			APP_LIMIT: bindings.rateLimit({
				namespace: "5003",
				simple: { limit: 300, period: 60 },
			}),
		},
		observability: {
			enabled: true,
			logs: { enabled: true },
			traces: { enabled: true, headSamplingRate: 0.05 },
			issues: { enabled: true },
		},
	},
}));
