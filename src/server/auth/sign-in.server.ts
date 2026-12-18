import { clientIpHeader } from "./client-ip";
import { type Allowlist, isAllowedEmail, parseEmail } from "./allowlist";
import type { Auth } from "./auth.server";
import { isSameOrigin, SECURITY_HEADERS } from "./http.server";
import { consume, LIMITS, pruneRateLimits } from "./rate-limit.server";
import { verifyTurnstile } from "./turnstile.server";

/**
 * The only auth endpoints the app exposes. Everything else better-auth
 * offers (sign-up, password reset, email change, account deletion) answers
 * 404 because it is never routed.
 *
 * - `POST /api/auth/email-otp/send-verification-otp` { email, turnstileToken }
 *   Turnstile, then per-IP and per-address limits, then the allowlist. The
 *   answer is the same whether or not the address is allowed, so the form
 *   can't be used to find out who has access.
 * - `POST /api/auth/sign-in/email-otp` { email, otp } → session cookie.
 * - `POST /api/auth/sign-out`
 */

export interface SignInDeps {
	auth: Auth;
	db: D1Database;
	allowlist: Allowlist;
	turnstileSecret: string;
	/** The hostname Turnstile tokens must have been issued for. */
	hostname: string;
	fetcher?: typeof fetch;
	now?: () => number;
}

type AuthEvent =
	| "code_sent"
	| "code_refused"
	| "signed_in"
	| "sign_in_failed"
	| "rate_limited"
	| "captcha_failed";

const MAX_BODY = 4096;

function json(status: number, body: unknown, headers: HeadersInit = {}) {
	return new Response(JSON.stringify(body), {
		status,
		headers: {
			...SECURITY_HEADERS,
			"content-type": "application/json",
			"cache-control": "no-store",
			...headers,
		},
	});
}

async function readJson(
	request: Request,
): Promise<Record<string, unknown> | null> {
	if (!(request.headers.get("content-type") ?? "").includes("application/json"))
		return null;
	if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY)
		return null;
	const text = await request.text();
	if (text.length > MAX_BODY) return null;
	try {
		const body = JSON.parse(text);
		return body && typeof body === "object" && !Array.isArray(body)
			? body
			: null;
	} catch {
		return null;
	}
}

async function record(
	db: D1Database,
	kind: AuthEvent,
	email: string | null,
	ip: string | null,
) {
	await db
		.prepare("INSERT INTO auth_events (kind, email, ip) VALUES (?, ?, ?)")
		.bind(kind, email, ip)
		.run();
}

export async function handleAuthRequest(request: Request, deps: SignInDeps) {
	const { pathname } = new URL(request.url);
	const path = pathname.replace(/^\/api\/auth/, "");
	if (request.method !== "POST") return json(404, { error: "Not found" });
	if (!isSameOrigin(request))
		return json(403, { error: "Cross-origin request rejected" });

	if (path === "/email-otp/send-verification-otp")
		return sendCode(request, deps);
	if (path === "/sign-in/email-otp") return signIn(request, deps);
	if (path === "/sign-out") return deps.auth.handler(request);
	return json(404, { error: "Not found" });
}

const NOT_SENT = "Something went wrong. Wait a moment and try again.";

async function sendCode(request: Request, deps: SignInDeps) {
	const now = deps.now?.() ?? Date.now();
	const ip = request.headers.get(clientIpHeader());
	const body = await readJson(request);
	if (!body) return json(400, { error: "Enter your work email." });

	if (
		!(await consume(
			deps.db,
			`send:ip:${ip ?? "unknown"}`,
			LIMITS.sendPerIp,
			now,
		))
	) {
		await record(deps.db, "rate_limited", null, ip);
		return json(429, {
			error: "Too many attempts. Try again in a few minutes.",
		});
	}
	const human = await verifyTurnstile(
		{
			secret: deps.turnstileSecret,
			token: typeof body.turnstileToken === "string" ? body.turnstileToken : "",
			ip,
			hostname: deps.hostname,
		},
		deps.fetcher,
	);
	if (!human) {
		await record(deps.db, "captcha_failed", null, ip);
		return json(400, {
			error: "The security check didn't pass. Try again.",
			captcha: true,
		});
	}
	const email = parseEmail(body.email);
	if (!email) return json(400, { error: "Enter a valid email address." });

	const sent = json(200, { success: true });
	if (!isAllowedEmail(email, deps.allowlist)) {
		await record(deps.db, "code_refused", email, ip);
		return sent;
	}
	if (
		!(await consume(deps.db, `send:email:${email}`, LIMITS.sendPerEmail, now))
	) {
		await record(deps.db, "rate_limited", email, ip);
		return sent;
	}
	try {
		await deps.auth.api.sendVerificationOTP({
			body: { email, type: "sign-in" },
		});
	} catch (error) {
		console.error(
			"Sign-in code not sent:",
			error instanceof Error ? error.message : error,
		);
		return json(502, { error: NOT_SENT });
	}
	await record(deps.db, "code_sent", email, ip);
	if (Math.random() < 0.05) await pruneRateLimits(deps.db, now);
	return sent;
}

const BAD_CODE = "That code isn't valid or has expired. Request a new one.";

async function signIn(request: Request, deps: SignInDeps) {
	const now = deps.now?.() ?? Date.now();
	const ip = request.headers.get(clientIpHeader());
	if (
		!(await consume(
			deps.db,
			`verify:ip:${ip ?? "unknown"}`,
			LIMITS.verifyPerIp,
			now,
		))
	) {
		await record(deps.db, "rate_limited", null, ip);
		return json(429, {
			error: "Too many attempts. Try again in a few minutes.",
		});
	}
	const body = await readJson(request);
	const email = parseEmail(body?.email);
	const otp = typeof body?.otp === "string" ? body.otp.replace(/\s+/g, "") : "";
	if (!email || !/^\d{6}$/.test(otp)) return json(400, { error: BAD_CODE });
	if (!isAllowedEmail(email, deps.allowlist)) {
		await record(deps.db, "sign_in_failed", email, ip);
		return json(400, { error: BAD_CODE });
	}

	// Forward only the two fields: better-auth would otherwise accept a name
	// and image for a new account from the request body.
	const headers = new Headers(request.headers);
	headers.set("content-type", "application/json");
	headers.delete("content-length");
	const response = await deps.auth.handler(
		new Request(request.url, {
			method: "POST",
			headers,
			body: JSON.stringify({ email, otp }),
		}),
	);
	if (!response.ok) {
		await record(deps.db, "sign_in_failed", email, ip);
		const tooMany = response.status === 403 || response.status === 429;
		return json(400, {
			error: tooMany ? "Too many wrong codes. Request a new one." : BAD_CODE,
		});
	}
	await record(deps.db, "signed_in", email, ip);
	const out = json(200, { success: true });
	for (const cookie of response.headers.getSetCookie())
		out.headers.append("set-cookie", cookie);
	return out;
}
