import { verifyOAuthQueryParams } from "@better-auth/oauth-provider";
import { type AuthEnv, createAuth } from "./auth.ts";
import { listCompanies } from "./membership.ts";

// The pages a person sees in the browser while connecting an AI app. They are
// plain HTML forms with no JavaScript. Better Auth does the real work.

type Auth = ReturnType<typeof createAuth>;

// Names can come from strangers, so they must never be read as HTML.
function escape(text: string): string {
	return text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
}

function page(title: string, body: string, status = 200): Response {
	const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(title)} · Stockroom Notes</title>
<style>
	:root { color-scheme: light dark; }
	body { font: 16px/1.5 system-ui, sans-serif; max-width: 26rem; margin: 12vh auto; padding: 0 1.25rem; }
	h1 { font-size: 1.4rem; }
	button { font: inherit; width: 100%; padding: .7rem; margin-top: .6rem; border: 1px solid #8888; border-radius: .5rem; cursor: pointer; }
	button.main { background: #1f5fd0; border-color: #1f5fd0; color: #fff; }
	small { opacity: .75; }
</style>
</head>
<body>
<h1>${escape(title)}</h1>
${body}
</body>
</html>`;
	return new Response(html, {
		status,
		headers: {
			"Content-Type": "text/html; charset=utf-8",
			"Cache-Control": "no-store",
			// No scripts, and no other site may show this page inside its own.
			// form-action also covers the trip back to the AI app after a form.
			"Content-Security-Policy":
				"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'self' https: http://localhost:* http://127.0.0.1:*",
			"Referrer-Policy": "same-origin",
			"X-Content-Type-Options": "nosniff",
		},
	});
}

// A hidden copy of the app's request travels through every form. Better Auth
// signed it, so nobody can change it on the way.
function form(action: string, query: string, buttons: string): string {
	return `<form method="post" action="${action}">
<input type="hidden" name="oauth_query" value="${escape(query)}">
${buttons}
</form>`;
}

// Checks that signature. Returns null when the request was changed or is too old.
async function readRequest(auth: Auth, query: string): Promise<URLSearchParams | null> {
	const { secret } = await auth.$context;
	return (await verifyOAuthQueryParams(query, secret)) ? new URLSearchParams(query) : null;
}

const expired = () =>
	page("This link has expired", "<p>Go back to your AI app and connect again.</p>", 400);

// Sends a form's answer to Better Auth, with the person's own cookies.
function callAuth(
	auth: Auth,
	env: AuthEnv,
	request: Request,
	path: string,
	body: Record<string, unknown>,
): Promise<Response> {
	return auth.handler(
		new Request(`${env.BETTER_AUTH_URL}/api/auth${path}`, {
			method: "POST",
			headers: {
				"Content-Type": "application/json",
				Origin: env.BETTER_AUTH_URL,
				Cookie: request.headers.get("Cookie") ?? "",
			},
			body: JSON.stringify(body),
		}),
	);
}

// Better Auth answers with the next address. Send the browser there.
async function goToNext(response: Response): Promise<Response> {
	const next = response.ok ? ((await response.json()) as { url?: string }).url : undefined;
	if (!next) return expired();
	const headers = new Headers({ Location: next, "Cache-Control": "no-store" });
	for (const cookie of response.headers.getSetCookie()) headers.append("Set-Cookie", cookie);
	return new Response(null, { status: 303, headers });
}

async function showPage(request: Request, env: AuthEnv): Promise<Response> {
	const url = new URL(request.url);
	const query = url.search.slice(1);

	if (url.pathname === "/sign-in") {
		return page(
			"Sign in to Stockroom Notes",
			form("/sign-in", query, `<button class="main">Sign in with Google</button>`),
		);
	}

	const auth = createAuth(env);
	const session = await auth.api.getSession({ headers: request.headers });
	if (!session) return page("Please sign in", `<p><a href="/sign-in">Sign in</a> first.</p>`, 401);
	const companies = await listCompanies(env.AUTH_DB, session.user.id);
	const company = companies.find((c) => c.id === session.session.activeOrganizationId);

	if (url.pathname === "/signed-in") {
		return page(
			"You are signed in",
			`<p>${escape(session.user.name)}<br><small>${escape(session.user.email)}</small></p>
<p>Company: ${escape(company?.name ?? "none")}</p>`,
		);
	}

	const appRequest = await readRequest(auth, query);
	if (!appRequest) return expired();

	if (url.pathname === "/select-company") {
		const buttons = companies.map(
			(c) => `<button name="company" value="${escape(c.id)}">${escape(c.name)}</button>`,
		);
		return page("Choose a company", form("/select-company", query, buttons.join("\n")));
	}

	const clientId = appRequest.get("client_id") ?? "";
	const app = await auth.api.getOAuthClientPublic({
		query: { client_id: clientId },
		headers: request.headers,
	});
	// An app picks its own name, so also show the addresses, which it can't fake.
	const identity = URL.parse(clientId)?.host;
	const redirect = appRequest.get("redirect_uri") ?? "";
	const returnsTo = URL.parse(redirect)?.host || redirect;
	return page(
		`Allow ${app.client_name ?? "this app"} to use your notes?`,
		`<p>It will be able to read, create and delete your notes in <strong>${escape(company?.name ?? "")}</strong>.</p>
<p><small>${identity ? `App: ${escape(identity)}<br>` : ""}You will go back to: ${escape(returnsTo)}<br>
Signed in as: ${escape(session.user.email)}</small></p>
${form(
	"/consent",
	query,
	`<button class="main" name="answer" value="allow">Allow</button>
<button name="answer" value="deny">Deny</button>`,
)}`,
	);
}

async function handleForm(request: Request, env: AuthEnv): Promise<Response> {
	// Only our own pages may send these forms. Otherwise another site could press
	// Allow for a person who is signed in here.
	if (request.headers.get("Origin") !== env.BETTER_AUTH_URL) {
		return page("Not allowed", "<p>This form was sent from another site.</p>", 403);
	}
	const data = await request.formData();
	const oauth_query = String(data.get("oauth_query") ?? "");
	const auth = createAuth(env);
	const send = (path: string, body: Record<string, unknown>) =>
		callAuth(auth, env, request, path, body);

	switch (new URL(request.url).pathname) {
		case "/sign-in":
			return goToNext(
				await send("/sign-in/social", {
					provider: "google",
					callbackURL: "/signed-in",
					...(oauth_query && { oauth_query }),
				}),
			);
		case "/select-company": {
			// Better Auth refuses a company this person does not belong to.
			const picked = await send("/organization/set-active", {
				organizationId: String(data.get("company") ?? ""),
			});
			if (!picked.ok) return page("Not allowed", "<p>You are not in that company.</p>", 403);
			return goToNext(await send("/oauth2/continue", { postLogin: true, oauth_query }));
		}
		case "/consent":
			return goToNext(
				await send("/oauth2/consent", { accept: data.get("answer") === "allow", oauth_query }),
			);
		default:
			return new Response("Not found", { status: 404 });
	}
}

const PATHS = ["/sign-in", "/signed-in", "/select-company", "/consent"];

export function isPage(pathname: string): boolean {
	return PATHS.includes(pathname);
}

export async function handlePage(request: Request, env: AuthEnv): Promise<Response> {
	if (request.method === "GET") return showPage(request, env);
	if (request.method === "POST") return handleForm(request, env);
	return new Response("Method not allowed", { status: 405, headers: { Allow: "GET, POST" } });
}
