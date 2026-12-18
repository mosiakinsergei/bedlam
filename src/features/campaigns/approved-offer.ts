import type { OfferInput } from "./static";

const PART_MAX = 60;

/**
 * An approved welcome offer as the ad's parts, read without AI from the way
 * the ADD team writes them: lines before the amounts (or words before a
 * percentage) are the intro, then the first amount ("100%"), the connector
 * ("upp till"), the second amount with its currency ("2500 kr", "$1,100"),
 * and after "+" or "și" the free spins. An offer with one amount and no
 * percentage (Swiper's "Până la 16.000 RON …") leads with that amount,
 * its connector ending the intro, as the layouts then stack intro, amount
 * and free spins. Null when no amount is found or a part doesn't fit.
 */
export function offerParts(text: string): OfferInput | null {
	const lines = text
		.split(/\r?\n/)
		.map((l) => l.replace(/\s+/g, " ").trim())
		.filter(Boolean);
	const amountAt = lines.findIndex((l) => /\d/.test(l));
	if (amountAt < 0) return null;
	const before = lines.slice(0, amountAt).join(" ");
	const rest = lines.slice(amountAt).join(" ");
	const join = (...parts: string[]) =>
		parts
			.map((p) => p.trim())
			.filter(Boolean)
			.join(" ");

	const lead = /^(.*?)(\d[\d.,]*\s?%)\s*(.*)$/.exec(rest);
	const [, main, spins = ""] = /^(.*?)(?:\s*(?:\+|\sși(?=\s))\s*(.+))?$/i.exec(
		lead ? lead[3] : rest,
	) ?? ["", lead ? lead[3] : rest];
	const amounts = /^(.*?)\s*((?:[$€]\s?)?\d[\d.,]*(?:\s?\S+)?)$/.exec(
		main.trim(),
	);
	if (!amounts) return null;
	const offer: OfferInput = lead
		? {
				intro: join(before, lead[1]),
				top: lead[2].replace(/\s/g, ""),
				word: "",
				middle: amounts[1].trim(),
				bottom: amounts[2].trim(),
				spins: spins.trim(),
			}
		: {
				intro: join(before, amounts[1]),
				top: amounts[2].trim(),
				word: "",
				middle: "",
				bottom: "",
				spins: spins.trim(),
			};
	const fits = Object.values(offer).every((p) => p.length <= PART_MAX);
	return fits && (!lead || offer.middle) ? offer : null;
}
