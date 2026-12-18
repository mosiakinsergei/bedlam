import type { Version } from "#/features/automation/formats";

/** One approved disclaimer text: a channel and language of a market or brand. */
export interface DisclaimerText {
	channel: Version;
	variant: string;
	body: string;
}

/**
 * The disclaimer languages an ad shows: the channel's own texts (PGM's from
 * its table), else OSMM's, with the brand's text replacing the market's in
 * the same channel and language (0057). PGM's own texts have no brand
 * versions. "default" first, then by name.
 */
export function resolveVariants(
	channel: Version,
	market: DisclaimerText[],
	pgmOwn: { variant: string; body: string }[],
	brand: DisclaimerText[],
) {
	const merged = (c: Version) => {
		const list = new Map<string, string>();
		for (const v of market) if (v.channel === c) list.set(v.variant, v.body);
		for (const v of brand) if (v.channel === c) list.set(v.variant, v.body);
		return [...list].map(([variant, body]) => ({ variant, body }));
	};
	const own =
		channel === "pgm"
			? pgmOwn.map(({ variant, body }) => ({ variant, body }))
			: merged(channel);
	const variants = own.length ? own : merged("osmm");
	return variants.sort(
		(a, b) =>
			Number(b.variant === "default") - Number(a.variant === "default") ||
			(a.variant < b.variant ? -1 : a.variant > b.variant ? 1 : 0),
	);
}
