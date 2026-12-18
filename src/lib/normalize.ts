/** Shared normalization used by validation, storage, and search. */

export function normalizeName(value: string): string {
	return value.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
}

export function slugify(value: string): string {
	return value
		.normalize("NFKD")
		.replace(/[̀-ͯ]/g, "")
		.toLowerCase()
		.replace(/['’]/g, "")
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "")
		.slice(0, 80);
}

const JIRA_PATTERN = /^([a-z][a-z0-9]*?)[\s_-]*(\d+)$/i;

/** `add14590`, `ADD-14590`, ` add 14590 ` → `ADD-14590`; anything else → null. */
export function normalizeJiraKey(value: string): string | null {
	const match = JIRA_PATTERN.exec(value.trim());
	if (!match) return null;
	return `${match[1].toUpperCase()}-${match[2]}`;
}

/** Normalizes a partial Jira query (`add 145`) for prefix matching. */
export function normalizeJiraPrefix(value: string): string | null {
	const match = /^([a-z][a-z0-9]*?)[\s_-]*(\d*)$/i.exec(value.trim());
	if (!match || (!match[2] && !/[\s_-]$/.test(value.trim()))) {
		return normalizeJiraKey(value);
	}
	return `${match[1].toUpperCase()}-${match[2]}`;
}

export function normalizeEmail(value: string): string {
	return value.trim().toLowerCase();
}

export function parseList(value: string | undefined | null): string[] {
	if (!value) return [];
	return value
		.split(/[,\n]/)
		.map((part) => part.trim())
		.filter(Boolean);
}
