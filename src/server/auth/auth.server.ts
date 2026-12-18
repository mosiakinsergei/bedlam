import { clientIpHeader } from "./client-ip";
import { betterAuth } from "better-auth";
import { emailOTP } from "better-auth/plugins";
import { type Allowlist, isAllowedEmail } from "./allowlist";

/**
 * better-auth configured for one thing: signing allowlisted people in with a
 * one-time code (sent with a link) and keeping a session cookie. No
 * passwords, no social providers, no sign-up form. The routes that reach it
 * are limited in `sign-in.server.ts`; everything else better-auth can do is
 * never routed.
 */

export const CODE_MINUTES = 10;
const DAY = 24 * 3600;

export interface AuthOptions {
	db: D1Database;
	secret: string;
	/** The app's origin; links and cookies are issued for it alone. */
	origin: string;
	allowlist: Allowlist;
	sendCode: (email: string, code: string) => Promise<void>;
}

export function createAuth(options: AuthOptions) {
	return betterAuth({
		appName: "Games Library",
		baseURL: options.origin,
		basePath: "/api/auth",
		secret: options.secret,
		database: options.db,
		trustedOrigins: [options.origin],
		telemetry: { enabled: false },
		// Rate limits live in our own handler, keyed by IP and by address.
		rateLimit: { enabled: false },
		user: { modelName: "auth_users" },
		session: {
			modelName: "auth_sessions",
			expiresIn: 14 * DAY,
			updateAge: DAY,
			// A signed copy of the session in a cookie spares D1 a lookup on
			// every image request. Deleting a session takes effect within 5
			// minutes; removing an address from the allowlist takes effect on
			// the next request, because guards re-check it every time.
			cookieCache: { enabled: true, maxAge: 5 * 60 },
		},
		account: { modelName: "auth_accounts" },
		verification: { modelName: "auth_verifications" },
		advanced: {
			cookiePrefix: "games-library",
			useSecureCookies: options.origin.startsWith("https://"),
			ipAddress: { ipAddressHeaders: [clientIpHeader()] },
		},
		databaseHooks: {
			user: {
				create: {
					// Last line of defence: no account for an address outside the
					// allowlist, whatever route tried to create it.
					before: async (user) =>
						isAllowedEmail(user.email, options.allowlist) ? undefined : false,
				},
			},
		},
		plugins: [
			emailOTP({
				otpLength: 6,
				expiresIn: CODE_MINUTES * 60,
				allowedAttempts: 3,
				storeOTP: "hashed",
				async sendVerificationOTP({ email, otp, type }) {
					if (type !== "sign-in") return;
					await options.sendCode(email, otp);
				},
			}),
		],
	});
}

export type Auth = ReturnType<typeof createAuth>;
