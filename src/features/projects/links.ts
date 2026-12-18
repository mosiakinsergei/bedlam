/**
 * External destinations are validated by parsing and matching an explicit
 * host allowlist. Arbitrary iframe HTML is never accepted.
 */
export const AIR_HOSTS = ["app.air.inc"] as const;
export const DRIVE_HOSTS = ["drive.google.com", "docs.google.com"] as const;

export function isAllowedUrl(raw: string, hosts: readonly string[]): boolean {
	return parseAllowedUrl(raw, hosts) !== null;
}

export function parseAllowedUrl(
	raw: string,
	hosts: readonly string[],
): string | null {
	let url: URL;
	try {
		url = new URL(raw.trim());
	} catch {
		return null;
	}
	if (url.protocol !== "https:" || url.username || url.password || url.port)
		return null;
	if (!hosts.includes(url.hostname.toLowerCase())) return null;
	return url.toString();
}

export const parseAirUrl = (raw: string) => parseAllowedUrl(raw, AIR_HOSTS);
export const parseDriveUrl = (raw: string) => parseAllowedUrl(raw, DRIVE_HOSTS);

export function jiraUrl(baseUrl: string | null, key: string): string | null {
	if (!baseUrl) return null;
	try {
		const url = new URL(`/browse/${encodeURIComponent(key)}`, baseUrl);
		return url.protocol === "https:" ? url.toString() : null;
	} catch {
		return null;
	}
}

export function projectLabel(project: {
	brandName: string;
	marketCodes: readonly string[];
	jiraKeys: readonly string[];
}): string {
	return [
		project.brandName,
		project.marketCodes.map((c) => c.toUpperCase()).join(", "),
		project.jiraKeys.join(", "),
	]
		.filter(Boolean)
		.join(" · ");
}
