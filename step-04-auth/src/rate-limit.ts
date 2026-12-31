import { isPage } from "./pages.ts";

export interface LimitEnv {
	SIGN_IN_LIMIT: RateLimit;
	REGISTER_LIMIT: RateLimit;
	APP_LIMIT: RateLimit;
}

// Which counter a request belongs to. The numbers are in cloudflare.config.ts.
function limiterFor(pathname: string, env: LimitEnv): RateLimit | null {
	// Anyone may register an app here, so this is the strictest one.
	if (pathname === "/api/auth/oauth2/register") return env.REGISTER_LIMIT;
	// Claude and ChatGPT call these from their own servers for many people at once,
	// so all those people share a few addresses and need more room.
	if (
		pathname === "/api/auth/oauth2/token" ||
		pathname === "/api/auth/jwks" ||
		pathname.startsWith("/.well-known/")
	) {
		return env.APP_LIMIT;
	}
	// Everything else about signing in comes from one person's browser.
	if (pathname.startsWith("/api/auth/") || isPage(pathname)) return env.SIGN_IN_LIMIT;
	// /mcp is not counted here, because it already needs a token.
	return null;
}

// One home or office gets a whole block of IPv6 addresses. Counting the block
// (the first four groups) stops someone from using a new address every time.
function visitor(ip: string): string {
	if (!ip.includes(":")) return ip;
	return (ip.split("::")[0] ?? "").split(":").slice(0, 4).join(":");
}

// Returns a 429 answer when this visitor has asked too often, or null to go on.
// Cloudflare keeps the count, so all copies of this Worker in one place share it.
export async function tooManyRequests(request: Request, env: LimitEnv): Promise<Response | null> {
	const limiter = limiterFor(new URL(request.url).pathname, env);
	// Cloudflare always adds this header, and a visitor can't fake it. It is only
	// missing off Cloudflare, for example in most of the tests.
	const ip = request.headers.get("CF-Connecting-IP");
	if (!limiter || !ip) return null;
	const { success } = await limiter.limit({ key: visitor(ip) });
	if (success) return null;
	return Response.json(
		{ error: "too_many_requests", error_description: "Too many tries. Wait a minute, then try again." },
		{ status: 429, headers: { "Retry-After": "60", "Cache-Control": "no-store" } },
	);
}
