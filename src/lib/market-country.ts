/**
 * The ISO 3166-1 country a market's flag shows. Market codes are a country
 * code ("dk", "se") or a country and region ("ca-on" for Ontario, "us-nj" for
 * New Jersey), which show the country's flag. A few common non-ISO spellings
 * are mapped; anything else (a region such as "latam") has no flag.
 */
const ALIASES: Record<string, string> = { uk: "GB", el: "GR" };

export function marketCountry(code: string): string | null {
	const first = code.trim().toLowerCase().split(/[-_]/)[0] ?? "";
	if (ALIASES[first]) return ALIASES[first];
	return /^[a-z]{2}$/.test(first) ? first.toUpperCase() : null;
}
