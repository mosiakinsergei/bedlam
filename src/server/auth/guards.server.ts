import { getRequest } from "@tanstack/react-start/server";
import { normalizeEmail } from "#/lib/normalize";
import { getAuthConfig, getConfig } from "../config.server";
import { type Identity, resolveIdentity, roleFor } from "./access.server";
import { isAllowedEmail } from "./allowlist";
import { isSameOrigin, SECURITY_HEADERS } from "./http.server";
import { getAuth } from "./instance.server";

export { isSameOrigin, SECURITY_HEADERS };

/**
 * Shared authorization boundary. Every loader, server function, and media
 * endpoint calls `requireUser`. Library-wide settings (providers, markets,
 * brands, compliance, game details, AI models) call `requireAdmin`; changes to
 * one piece of game content call `requireOwnerOrAdmin` (ownership.server.ts).
 * These checks run independently of the UI and of the global request middleware.
 */
const memo = new WeakMap<Request, Promise<Identity | null>>();
const refreshedCookies = new WeakMap<Request, string[]>();

/** Session cookies to add to the response for this request, if renewed. */
export function sessionCookiesFor(request: Request): string[] {
	return refreshedCookies.get(request) ?? [];
}

export function identityFor(request: Request): Promise<Identity | null> {
	let pending = memo.get(request);
	if (!pending) {
		pending = resolve(request);
		memo.set(request, pending);
	}
	return pending;
}

/**
 * The local dev override or a verified Cloudflare Access JWT (while Access
 * still fronts the hostname), else an email sign-in session whose address is
 * still on the allowlist.
 */
async function resolve(request: Request): Promise<Identity | null> {
	const access = await resolveIdentity(request, getConfig());
	if (access) return access;
	return sessionIdentity(request);
}

async function sessionIdentity(request: Request): Promise<Identity | null> {
	const auth = getAuth(request);
	if (!auth) return null;
	const result = await auth.api
		.getSession({ headers: request.headers, returnHeaders: true })
		.catch(() => null);
	const session = result?.response;
	if (!result || !session) return null;
	// Renewed session and cache cookies ride on whatever this request answers.
	const cookies = result.headers.getSetCookie();
	if (cookies.length > 0) refreshedCookies.set(request, cookies);
	const email = normalizeEmail(session.user.email);
	const { allowlist } = getAuthConfig(request);
	if (!isAllowedEmail(email, allowlist)) return null;
	return {
		email,
		isAdmin: roleFor(email, allowlist.adminEmails),
		canSignOut: true,
	};
}

export class AuthError extends Error {
	constructor(readonly status: 401 | 403) {
		super(status === 401 ? "Sign-in required" : "Admin access required");
		this.name = "AuthError";
	}
}

export async function requireUser(
	request: Request = getRequest(),
): Promise<Identity> {
	const identity = await identityFor(request);
	if (!identity) throw new AuthError(401);
	return identity;
}

export async function requireAdmin(
	request: Request = getRequest(),
): Promise<Identity> {
	const identity = await requireUser(request);
	if (!identity.isAdmin) throw new AuthError(403);
	return identity;
}

/** For server routes: resolve the caller or return the error response. */
export async function authorize(
	request: Request,
	level: "user" | "admin",
): Promise<Identity | Response> {
	const identity = await identityFor(request);
	if (!identity)
		return new Response("Unauthorized", {
			status: 401,
			headers: SECURITY_HEADERS,
		});
	if (level === "admin" && !identity.isAdmin)
		return new Response("Forbidden", {
			status: 403,
			headers: SECURITY_HEADERS,
		});
	// Every write, at any level, must come from Bedlam's own pages.
	const safe = request.method === "GET" || request.method === "HEAD";
	if (!safe && !isSameOrigin(request)) {
		return new Response("Cross-origin request rejected", {
			status: 403,
			headers: SECURITY_HEADERS,
		});
	}
	return identity;
}
