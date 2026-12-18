import {
	showsWin,
	type WinRule,
	winAmountProblem,
} from "#/features/automation/win-limits";
import { ENUMS } from "#/render/built-slot/engine/spec";
import type { SceneSpec } from "#/render/built-slot/schema";

/**
 * The market's win in the built slot. The slot is where a win amount
 * actually appears, so the market's rule meets it here (owner, 2026-10-28):
 * a slot made for a market, or carried over from another, starts inside the
 * rule; the person may still set any amount (a warning, never a block).
 * Pure and client-safe.
 */

/** A market's amount format: `amount_pattern` like "{amount} kr" or "€{amount}". */
export interface MarketAmountFormat {
	pattern: string | null;
	thousands: string;
}

/** The slot's currency settings in the market's format; null without a usable pattern. */
export function marketMoney(
	locale: MarketAmountFormat | null,
): Partial<SceneSpec["money"]> | null {
	if (!locale?.pattern?.includes("{amount}")) return null;
	const [before, after] = locale.pattern.split("{amount}");
	const currency = (before.trim() || after.trim()).slice(0, 8);
	const money: Partial<SceneSpec["money"]> = currency
		? {
				text: currency,
				position: before.trim() ? "before" : "after",
				space: before.trim() ? /\s$/.test(before) : /^\s/.test(after),
			}
		: {};
	if ((ENUMS.thousands as readonly string[]).includes(locale.thousands))
		money.thousands = locale.thousands as SceneSpec["money"]["thousands"];
	return money;
}

/**
 * The spec with its win fitted to the market: where no win may show, no
 * amount and no win title ("Big Win" and the like) remain; where one may,
 * an amount outside the rule (or missing) becomes `amount`, and a title
 * removed for a no-win market comes back as `defaultTitle`. Currency
 * follows the market's format when given. Everything else stays.
 */
export function fitSlotWin(
	spec: SceneSpec,
	rule: WinRule | null,
	amount: number,
	options: {
		defaultTitle?: string | null;
		money?: Partial<SceneSpec["money"]> | null;
	} = {},
): SceneSpec {
	const next: SceneSpec = structuredClone(spec);
	if (options.money) next.money = { ...next.money, ...options.money };
	if (!showsWin(rule)) {
		next.win.amount = null;
		next.win.title = null;
		for (const spin of next.spins) spin.amount = null;
		return next;
	}
	if (next.win.amount === null || winAmountProblem(rule, next.win.amount)) {
		if (next.win.amount === null && next.win.title === null)
			next.win.title = options.defaultTitle ?? null;
		next.win.amount = amount;
	}
	return next;
}

/** What the market allows, as the slot studio's AI reads it. */
export function marketWinBrief(
	market: string,
	channel: string,
	rule: WinRule | null,
	currency: string | null,
): string {
	const where = `${market}, ${channel.toUpperCase()}`;
	if (!rule)
		return `MARKET: ${where}. No win rule is set; any win amount may show.`;
	if (!rule.showsWin)
		return `MARKET: ${where}. No win amount may appear: win.amount and every spin's "amount" stay null, and win.title stays null (no "Big Win" or similar lettering). If the designer asks for an amount anyway, do it and say in the summary that this market shows no win.`;
	const range =
		rule.min !== null && rule.max !== null
			? `between ${rule.min} and ${rule.max}`
			: rule.max !== null
				? `of at most ${rule.max}`
				: rule.min !== null
					? `of at least ${rule.min}`
					: "of any size";
	return `MARKET: ${where}. The win on screen (win.amount) must be ${range}${currency ? ` ${currency}` : ""}. Keep it inside that unless the designer names an amount; if they name one outside it, use theirs and say in the summary that it is outside the market's rule.`;
}
