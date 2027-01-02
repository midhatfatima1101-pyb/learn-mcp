import { cimd } from "@better-auth/cimd";
import { mcp } from "@better-auth/mcp";
import { betterAuth } from "better-auth";
import { APIError } from "better-auth/api";
import { jwt, organization } from "better-auth/plugins";
import { fetchClientDocument, isKnownApp } from "./client-documents.ts";
import { createPersonalCompany, findRole, listCompanies } from "./membership.ts";

export interface AuthEnv {
	AUTH_DB: D1Database;
	BETTER_AUTH_URL: string;
	BETTER_AUTH_SECRET: string;
	GOOGLE_CLIENT_ID: string;
	GOOGLE_CLIENT_SECRET: string;
}

// The address a token is made for. A token made for another server is refused.
export function mcpResource(env: Pick<AuthEnv, "BETTER_AUTH_URL">): string {
	return `${env.BETTER_AUTH_URL}/mcp`;
}

// Call this once per request. On Workers, a database connection made in one
// request can't be used in another, so the auth object must not be shared.
export function createAuth(env: AuthEnv) {
	const db = env.AUTH_DB;

	return betterAuth({
		database: db,
		baseURL: env.BETTER_AUTH_URL,
		// Signs the login cookies and encrypts the private key that signs tokens.
		secret: env.BETTER_AUTH_SECRET,

		// Google checks who the person is. We never see or store a password.
		socialProviders: {
			google: {
				clientId: env.GOOGLE_CLIENT_ID,
				clientSecret: env.GOOGLE_CLIENT_SECRET,
				prompt: "select_account",
			},
		},

		// jwt() has a route that gives out a different kind of token, signed with
		// the same key. We don't use it, so it is switched off.
		disabledPaths: ["/token"],

		// Better Auth counts requests in memory, which every copy of a Worker has for
		// itself. src/rate-limit.ts counts at Cloudflare instead.
		rateLimit: { enabled: false },

		// Better Auth would check the tables once and share that check between
		// requests. On Workers, if the first request ends early, every later one
		// waits for it forever. Our migrations already keep the tables right.
		advanced: { database: { validateSchema: false } },

		databaseHooks: {
			session: {
				create: {
					// Runs at every sign-in. Someone without a company gets a personal
					// one and becomes its admin. The session then remembers a company.
					before: async (session) => {
						const [company] = await listCompanies(db, session.userId);
						const activeOrganizationId =
							company?.id ?? (await createPersonalCompany(db, session.userId));
						return { data: { ...session, activeOrganizationId } };
					},
				},
			},
		},

		plugins: [
			// Makes the key pair that signs tokens, and publishes the public half.
			jwt({ disableSettingJwtHeader: true }),

			// Companies, members and roles.
			organization({ creatorRole: "admin" }),

			// Turns this server into the OAuth server that Claude and ChatGPT talk to.
			mcp({
				resource: mcpResource(env),
				loginPage: "/sign-in",
				consentPage: "/consent",

				// After login, someone in several companies picks one for this connection.
				postLogin: {
					page: "/select-company",
					shouldRedirect: async ({ user, session, isContinuation }) => {
						const companies = await listCompanies(db, user.id);
						const picked = companies.some((c) => c.id === session.activeOrganizationId);
						return !picked || (!isContinuation && companies.length > 1);
					},
					consentReferenceId: ({ session }) =>
						session.activeOrganizationId as string | undefined,
				},

				// Writes the company into the token. This runs for every new token, also
				// at a refresh, so someone who left the company gets no more tokens.
				customAccessTokenClaims: async ({ user, referenceId }) => {
					if (!user || !referenceId || !(await findRole(db, referenceId, user.id))) {
						throw new APIError("BAD_REQUEST", {
							error: "invalid_grant",
							error_description: "This user is not a member of the company.",
						});
					}
					return { org_id: referenceId };
				},

				// The older way for an app to introduce itself (Dynamic Client
				// Registration), kept only for apps that can't use a client document.
				allowDynamicClientRegistration: true,
				allowUnauthenticatedClientRegistration: true,
				clientRegistrationDefaultApplicationType: "infer",
			}),

			// The newer way: the app's ID is the address of its own document.
			cimd({
				fetchClientMetadataResource: fetchClientDocument,
				isMetadataDocumentUrlAllowed: isKnownApp,
				metadataProfile: "mcp-2026-07-28",
			}),
		],
	});
}
