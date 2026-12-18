import { createFileRoute } from "@tanstack/react-router";
import { SECURITY_HEADERS } from "#/server/auth/http.server";
import { getAuth } from "#/server/auth/instance.server";
import { handleAuthRequest } from "#/server/auth/sign-in.server";
import { getAuthConfig, getDb } from "#/server/config.server";

/** Email sign-in endpoints; the only API reachable without a session. */
async function handle({ request }: { request: Request }) {
	const auth = getAuth(request);
	const config = getAuthConfig(request);
	// The Turnstile site key is public by design; the page needs it to render.
	if (
		request.method === "GET" &&
		new URL(request.url).pathname === "/api/auth/settings"
	) {
		return new Response(
			JSON.stringify({ turnstileSiteKey: config.turnstileSiteKey }),
			{
				headers: {
					...SECURITY_HEADERS,
					"content-type": "application/json",
					"cache-control": "no-store",
				},
			},
		);
	}
	if (!auth || !config.turnstileSecret) {
		return new Response(
			JSON.stringify({ error: "Email sign-in isn't set up yet." }),
			{
				status: 503,
				headers: { ...SECURITY_HEADERS, "content-type": "application/json" },
			},
		);
	}
	return handleAuthRequest(request, {
		auth,
		db: getDb(),
		allowlist: config.allowlist,
		turnstileSecret: config.turnstileSecret,
		hostname: new URL(config.origin).hostname,
	});
}

export const Route = createFileRoute("/api/auth/$")({
	server: { handlers: { GET: handle, POST: handle } },
});
