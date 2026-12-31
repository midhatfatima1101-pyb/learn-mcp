// An AI app tells us who it is with a web address (its client ID). The document
// at that address says the app's name and where users go after signing in. This
// is called a Client ID Metadata Document (CIMD).

// We only read documents from apps we know. Without this list, a stranger could
// make our server fetch any address they like (an attack called SSRF). A Worker
// can't check the exact computer it connects to, so the list has to be strict.
const KNOWN_HOSTS = ["claude.ai", "chatgpt.com"];

export function isKnownApp(clientId: string): boolean {
	const url = URL.parse(clientId);
	return url !== null && url.protocol === "https:" && KNOWN_HOSTS.includes(url.host);
}

export async function fetchClientDocument(
	input: RequestInfo | URL,
	init?: RequestInit,
): Promise<Response> {
	const url = input instanceof Request ? input.url : String(input);
	if (!isKnownApp(url)) {
		throw new TypeError("Client documents are only read from known apps over HTTPS.");
	}
	// Better Auth asks for redirect: "error", which Workers don't support. With
	// "manual" a redirect is handed back without being followed, and we refuse it.
	const response = await fetch(input, { ...init, redirect: "manual" });
	// 304 is not a redirect. It means "the copy you already have is still right".
	if (response.status >= 300 && response.status < 400 && response.status !== 304) {
		throw new TypeError("A client document must not redirect.");
	}
	return response;
}
