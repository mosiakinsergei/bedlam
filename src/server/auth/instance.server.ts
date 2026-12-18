import { waitUntil } from "cloudflare:workers";
import { getAuthConfig, getDb } from "../config.server";
import { type Auth, CODE_MINUTES, createAuth } from "./auth.server";
import { EmailError, sendSignInEmail, signInLink } from "./email.server";

/**
 * One instance per request. better-auth sets itself up lazily with promises
 * that belong to the request that first used it; with Workers'
 * cross-request promise rule those can never settle in a later request, so
 * an instance kept for the whole isolate made every sign-in after the first
 * fail ("Sign-in code not sent", 502). The WeakMap only shares an instance
 * between calls within one request.
 */
const perRequest = new WeakMap<Request, Auth>();

/**
 * The Worker's better-auth instance, or null when email sign-in isn't
 * configured (no secret or origin), in which case no session is ever valid.
 */
export function getAuth(request?: Request): Auth | null {
	const config = getAuthConfig(request);
	if (!config.secret || !config.origin) return null;
	const hit = request && perRequest.get(request);
	if (hit) return hit;
	const auth = createAuth({
		db: getDb(),
		secret: config.secret,
		origin: config.origin,
		allowlist: config.allowlist,
		async sendCode(email, code) {
			if (!config.resendKey || !config.emailFrom) {
				if (config.logCodes) {
					console.info(
						`[dev] Sign-in link for ${email}: ${signInLink(email, code, config.origin)}`,
					);
					return;
				}
				throw new EmailError(
					"Sign-in email isn't configured (RESEND_API_KEY, AUTH_EMAIL_FROM).",
				);
			}
			// Sent after the response so allowed and refused addresses answer
			// in about the same time.
			waitUntil(
				sendSignInEmail(
					{ to: email, code, origin: config.origin, minutes: CODE_MINUTES },
					{ apiKey: config.resendKey, from: config.emailFrom },
				).catch((error: unknown) =>
					console.error(
						"Sign-in email failed:",
						error instanceof Error ? error.message : error,
					),
				),
			);
		},
	});
	if (request) perRequest.set(request, auth);
	return auth;
}
