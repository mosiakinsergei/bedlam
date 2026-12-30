import {
	createCsrfMiddleware,
	createMiddleware,
	createStart,
} from "@tanstack/react-start";
import { AIR_HOSTS } from "#/features/projects/links";

/** Turnstile renders its check in a frame from this host on the sign-in page. */
const TURNSTILE_HOST = "challenges.cloudflare.com";

import {
	identityFor,
	SECURITY_HEADERS,
	sessionCookiesFor,
} from "#/server/auth/guards.server";

/** The sign-in page and its endpoints are the only things reachable signed out. */
function isPublic(request: Request) {
	const { pathname } = new URL(request.url);
	if (pathname.startsWith("/api/auth/")) return true;
	// The drive import checks its own token (import-token.server.ts).
	if (pathname.startsWith("/api/import/")) return true;
	return pathname === "/sign-in" && request.method === "GET";
}

function wantsPage(request: Request) {
	return (
		request.method === "GET" &&
		(request.headers.get("Accept") ?? "").includes("text/html") &&
		request.headers.get("Sec-Fetch-Dest") !== "empty"
	);
}

/**
 * Global request boundary: rejects unauthenticated requests before any route
 * loader, server function, or media handler runs (pages redirect to the
 * sign-in page), and applies security headers. Individual handlers still
 * call requireUser/requireAdmin.
 */
const accessMiddleware = createMiddleware().server(
	async ({ request, next }) => {
		const identity = isPublic(request) ? null : await identityFor(request);
		if (!identity && !isPublic(request)) {
			if (wantsPage(request)) {
				const { pathname, search } = new URL(request.url);
				const target = new URL("/sign-in", request.url);
				if (pathname !== "/")
					target.searchParams.set("next", pathname + search);
				return new Response(null, {
					status: 302,
					headers: {
						...SECURITY_HEADERS,
						Location: target.pathname + target.search,
						"Cache-Control": "no-store",
					},
				});
			}
			return new Response("Unauthorized. Sign in first.", {
				status: 401,
				headers: { ...SECURITY_HEADERS, "Cache-Control": "no-store" },
			});
		}
		const result = await next();
		const response = new Response(result.response.body, result.response);
		for (const cookie of sessionCookiesFor(request)) {
			response.headers.append("Set-Cookie", cookie);
		}
		for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
			if (!response.headers.has(name)) response.headers.set(name, value);
		}
		// Authenticated content must never be cached publicly.
		if (!response.headers.has("Cache-Control")) {
			response.headers.set("Cache-Control", "private, no-store");
		}
		const type = response.headers.get("Content-Type") ?? "";
		if (type.includes("text/html")) {
			// Narrow frame policy: only Air share embeds; nobody may frame Bedlam.
			response.headers.set(
				"Content-Security-Policy",
				`frame-src ${[...AIR_HOSTS, TURNSTILE_HOST].map((h) => `https://${h}`).join(" ")}; frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'`,
			);
		}
		return { ...result, response };
	},
);

const csrfMiddleware = createCsrfMiddleware({
	filter: ({ request }) => !["GET", "HEAD", "OPTIONS"].includes(request.method),
});

export const startInstance = createStart(() => ({
	requestMiddleware: [csrfMiddleware, accessMiddleware],
}));
