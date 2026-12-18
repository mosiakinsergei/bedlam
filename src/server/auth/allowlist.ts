import { normalizeEmail } from "#/lib/normalize";

/**
 * Who may sign in: listed addresses, addresses at listed domains, and admins.
 * Domains match exactly (no subdomains unless listed). An empty allowlist
 * admits only the admins, so a missing setting fails closed.
 */
export interface Allowlist {
	emails: readonly string[];
	domains: readonly string[];
	adminEmails: readonly string[];
}

/**
 * A deliberately narrow address shape: one @, a dotted domain, and no quotes,
 * spaces, comments or IP literals that mail parsers disagree on.
 */
const EMAIL =
	/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;

/** The normalized address, or null when it isn't one we accept at all. */
export function parseEmail(value: unknown): string | null {
	if (typeof value !== "string" || value.length > 254) return null;
	const email = normalizeEmail(value);
	return EMAIL.test(email) ? email : null;
}

function normalizeDomain(value: string) {
	return value.trim().toLowerCase().replace(/^@/, "");
}

export function isAllowedEmail(value: string, list: Allowlist): boolean {
	const email = parseEmail(value);
	if (!email) return false;
	const domain = email.slice(email.lastIndexOf("@") + 1);
	return (
		list.emails.some((e) => normalizeEmail(e) === email) ||
		list.adminEmails.some((e) => normalizeEmail(e) === email) ||
		list.domains.some((d) => normalizeDomain(d) === domain)
	);
}
