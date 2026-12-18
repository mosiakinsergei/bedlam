/**
 * The big-win title a built slot starts with (owner, 2026-10-25): the
 * game's top regular win tier, so Wolf Fury says BIG WIN, not NICE WIN.
 * Tiers come from the game's learned look (`look.tiers`, from game.txt's
 * win screens) in no reliable order beyond "lowest first", so the top one
 * is the last regular tier. Jackpots, bonus totals, "Congratulations" and
 * the like aren't tiers of a regular win.
 */
const NOT_A_TIER = /jackpot|congratulation|total|maximum|feature|\d/i;

const plain = (s: string) =>
	s
		.toUpperCase()
		.replace(/[^A-Z ]/g, "")
		.trim();

export function topWinTier(tiers: readonly string[]): string | null {
	const regular = tiers.filter((t) => t.trim() && !NOT_A_TIER.test(t));
	const top = regular.at(-1);
	return top ? top.trim().toUpperCase() : null;
}

/**
 * The default title moved to the top regular tier, when the default is one
 * of the game's tiers. A title that isn't a tier (a custom one) and no title
 * at all (the amount alone) stay as they are.
 */
export function withTopWinTier(
	title: string | null,
	tiers: readonly string[],
): string | null {
	if (!title) return title;
	const top = topWinTier(tiers);
	if (!top) return title;
	return tiers.some((t) => plain(t) === plain(title)) ? top : title;
}
