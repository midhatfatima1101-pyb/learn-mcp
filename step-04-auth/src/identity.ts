import { requireMcpAuth } from "@better-auth/mcp";
import { type AuthEnv, createAuth, mcpResource } from "./auth.ts";
import { findRole } from "./membership.ts";

// Who is calling. The user and the company come from the token, which we signed,
// so nobody can change them. No tool ever asks for them as input.
export interface Identity {
	userId: string;
	orgId: string;
	role: string;
}

// The lock on /mcp. Without a valid token, Better Auth answers 401 and says where
// to sign in. With one, serve gets the request and the person's identity.
export function withIdentity(
	request: Request,
	env: AuthEnv,
	serve: (request: Request, identity: Identity) => Promise<Response>,
): Promise<Response> {
	const guarded = requireMcpAuth(
		createAuth(env),
		async (verifiedRequest, claims) => {
			const userId = claims.sub;
			const orgId = claims.org_id;
			// The role is not in the token, because a token lives for a while. Asking
			// the database each time means a removed person is stopped at once.
			const role =
				typeof userId === "string" && typeof orgId === "string"
					? await findRole(env.AUTH_DB, orgId, userId)
					: null;
			if (!role) {
				return Response.json(
					{
						jsonrpc: "2.0",
						id: null,
						error: { code: -32003, message: "You are not a member of this company any more." },
					},
					{ status: 403 },
				);
			}
			return serve(verifiedRequest, { userId: userId as string, orgId: orgId as string, role });
		},
		// Refuses a token that was made for a different server.
		{ resource: mcpResource(env) },
	);
	return guarded(request);
}
