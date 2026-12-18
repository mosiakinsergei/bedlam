/**
 * Cloudflare Turnstile server-side check for the sign-in form. A token is
 * accepted only when Cloudflare confirms it, it was issued for our hostname
 * and the sign-in action, and it hasn't been used before (siteverify rejects
 * replays). Network or configuration problems fail closed.
 */

export const TURNSTILE_ACTION = "sign-in";
const SITEVERIFY = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

export interface TurnstileCheck {
	secret: string;
	token: string;
	ip: string | null;
	hostname: string;
}

export async function verifyTurnstile(
	check: TurnstileCheck,
	fetcher: typeof fetch = fetch,
): Promise<boolean> {
	if (!check.secret || !check.token || check.token.length > 2048) return false;
	const form = new FormData();
	form.set("secret", check.secret);
	form.set("response", check.token);
	if (check.ip) form.set("remoteip", check.ip);
	try {
		const response = await fetcher(SITEVERIFY, { method: "POST", body: form });
		if (!response.ok) return false;
		const body = (await response.json()) as {
			success?: boolean;
			hostname?: string;
			action?: string;
		};
		if (body.success !== true) return false;
		// Cloudflare's test keys answer with hostname "example.com" and no action.
		if (isTestSecret(check.secret)) return true;
		return body.hostname === check.hostname && body.action === TURNSTILE_ACTION;
	} catch {
		return false;
	}
}

/** Cloudflare's documented always-pass test pair, used only in local dev. */
export const TEST_TURNSTILE = {
	siteKey: "1x00000000000000000000AA",
	secret: "1x0000000000000000000000000000000AA",
};

function isTestSecret(secret: string) {
	return secret === TEST_TURNSTILE.secret;
}
