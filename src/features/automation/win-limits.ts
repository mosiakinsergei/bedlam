import type { Channel } from "./formats";

/**
 * How large a win an ad may show on screen in one market and channel. Pure
 * and client-safe: the create form, the server and the renders share it.
 */
export interface WinLimit {
	marketId: string;
	channel: Channel;
	/** False: no win amount may appear at all. */
	showsWin: boolean;
	min: number | null;
	max: number | null;
	revision: number;
	updatedAt: string;
	updatedBy: string;
}

/** The parts of a rule the checks need. */
export type WinRule = Pick<WinLimit, "showsWin" | "min" | "max">;

/** Whether a campaign may show a win; markets without a rule may. */
export const showsWin = (limit: WinRule | null) => limit?.showsWin ?? true;

/** Why `amount` breaks the rule, or null when it fits. */
export function winAmountProblem(
	limit: WinRule | null,
	amount: number,
	market = "This market",
): string | null {
	if (!limit) return null;
	if (!limit.showsWin) return null;
	if (limit.min !== null && amount < limit.min)
		return `${market} needs a win of at least ${limit.min} on screen.`;
	if (limit.max !== null && amount > limit.max)
		return `${market} allows a win of at most ${limit.max} on screen.`;
	return null;
}

/** "900-1000", "up to 100", "no win shown" or "any amount". */
export function describeWinLimit(limit: WinRule | null) {
	if (!limit) return "no rule yet";
	if (!limit.showsWin) return "no win shown";
	if (limit.min !== null && limit.max !== null)
		return `${limit.min}-${limit.max}`;
	if (limit.max !== null) return `up to ${limit.max}`;
	if (limit.min !== null) return `at least ${limit.min}`;
	return "any amount";
}

/**
 * A starting amount inside the rule: a random whole number within a range
 * (900-1000 gives e.g. 947, so wins look natural), else the maximum.
 * `seed` (0-1) makes it repeatable in tests.
 */
export function suggestWinAmount(
	limit: WinRule | null,
	seed = Math.random(),
): number {
	if (!limit?.showsWin) return 1000;
	const max = limit.max ?? Math.max(1000, limit.min ?? 0);
	const min = limit.min ?? max;
	if (min === max) return max;
	return Math.min(max, Math.max(min, Math.round(min + seed * (max - min))));
}
