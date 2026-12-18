import { z } from "zod";

/**
 * Market rules (phase 4): a fixed list, each with the exact words the AI is
 * given, switched on per market by admins, plus a free note. People creating
 * campaigns don't edit or read them; the AI that writes scripts, copy and
 * image and video prompts follows them, and the checks before rendering
 * enforce the ones a machine can check. Sources: `compliance/` (2026-10-15)
 * and the ADD team's Text Rules sheet (2026-11-13). How a market writes
 * numbers and money is its locale, not a rule here.
 *
 * `visual` rules go into image and video prompts, `copy` rules into the
 * words. Rules with a check are also enforced before files are made.
 */
export const MARKET_RULES = [
	{
		id: "no_welcome_offer",
		label: "No welcome offer",
		scope: ["copy"],
		ai: "No welcome offer or bonus may appear: never mention bonuses, free spins, deposit matches or any offer.",
	},
	{
		id: "win_within_offer",
		label: "Win never above the welcome offer",
		scope: ["copy"],
		ai: "A win shown on screen never exceeds the welcome offer amount.",
	},
	{
		id: "no_celebrities",
		label: "No famous people",
		scope: ["visual", "copy"],
		ai: "No famous or recognisable real people, and no lookalikes.",
	},
	{
		id: "no_flags_uniforms",
		label: "No national flags or team kits",
		scope: ["visual"],
		ai: "No national flags, national team kits or uniforms.",
	},
	{
		id: "no_money_imagery",
		label: "No coins, money bags or currency signs",
		scope: ["visual"],
		ai: "No gold coins, money bags, banknotes, piles of cash or currency signs ($, €, £, kr) anywhere in the picture; show wins with light, gems or the game's own symbols instead.",
	},
	{
		id: "no_real_money",
		label: "No real money (coins only if not currency)",
		scope: ["visual"],
		ai: "No money bags, banknotes or currency signs; coins only if they are clearly not real currency, and only a few.",
	},
	{
		id: "modest_clothing",
		label: "Characters fully dressed",
		scope: ["visual"],
		ai: "Every character is fully dressed: no revealing clothing, cleavage, semi-nudity or sexualised poses.",
	},
	{
		id: "adult_characters",
		label: "Characters clearly adult (25+)",
		scope: ["visual"],
		ai: "Every human character clearly looks at least 25 years old.",
	},
	{
		id: "no_trademarks",
		label: "No trademarks or league names",
		scope: ["visual", "copy"],
		ai: "No sports league names or logos and no third-party trademarks.",
	},
	{
		id: "no_win_promises",
		label: "Never promise or guarantee a win",
		scope: ["copy"],
		ai: 'Never promise or guarantee winning (not "Win 1,000 today"); suggesting a possibility to win is fine.',
	},
	{
		id: "no_life_improvement",
		label: "Never promise a better life",
		scope: ["copy", "visual"],
		ai: 'Never suggest gambling makes life better, cures boredom or is an everyday routine (not "Have a better day with …").',
	},
	{
		id: "no_intelligence_claims",
		label: "Never challenge intelligence",
		scope: ["copy"],
		ai: 'Never challenge people\'s intelligence (not "Make smarter choices with …").',
	},
	{
		id: "no_big_wins",
		label: 'No "big wins" wording',
		scope: ["copy"],
		ai: 'Never use "big wins" or similar wording about the size of wins.',
	},
	{
		id: "canadian_spelling",
		label: "Canadian spelling",
		scope: ["copy"],
		ai: 'Use Canadian spelling: "favourite", "colour".',
	},
	{
		id: "clock_24h",
		label: "24-hour clock",
		scope: ["copy"],
		ai: "Write any time in the 24-hour clock.",
	},
	{
		id: "clock_12h",
		label: "12-hour clock",
		scope: ["copy"],
		ai: "Write any time in the 12-hour clock (7:30 PM).",
	},
	{
		id: "dates_mdy",
		label: "Dates as month/day/year",
		scope: ["copy"],
		ai: "Write any date as month/day/year.",
	},
	{
		id: "american_odds",
		label: "American odds",
		scope: ["copy"],
		ai: "Show any odds in the American format (+200), never the European decimal format (2.0).",
	},
	{
		id: "decimal_odds",
		label: "European odds",
		scope: ["copy"],
		ai: "Show any odds in the European decimal format (2.0), never the American format (+200).",
	},
	{
		id: "no_now",
		label: 'No "now" (say "here")',
		scope: ["copy"],
		ai: 'Never use "now" or similar words that press people to act at once, in any language (not "Play now", "Spil nu", "Spela nu"); say "here" instead ("Play here", "Spil her", "Spela här").',
	},
] as const satisfies readonly {
	id: string;
	label: string;
	scope: readonly ("visual" | "copy")[];
	ai: string;
}[];

export type MarketRuleId = (typeof MARKET_RULES)[number]["id"];
const RULE_IDS = MARKET_RULES.map((r) => r.id) as [
	MarketRuleId,
	...MarketRuleId[],
];

export const marketRulesInput = z.object({
	marketId: z.string().min(1).max(100),
	revision: z.number().int().positive(),
	rules: z.array(z.enum(RULE_IDS)).max(RULE_IDS.length),
	notes: z.string().trim().max(2000),
});

export interface MarketRules {
	rules: MarketRuleId[];
	notes: string;
}

export const NO_RULES: MarketRules = { rules: [], notes: "" };

/** Stored rule ids, ignoring any no longer in the list. */
export function parseRuleIds(raw: string | null | undefined): MarketRuleId[] {
	try {
		const list = JSON.parse(raw ?? "[]");
		return Array.isArray(list)
			? list.filter((id): id is MarketRuleId => RULE_IDS.includes(id))
			: [];
	} catch {
		return [];
	}
}

export const hasRule = (rules: MarketRules, id: MarketRuleId) =>
	rules.rules.includes(id);

/** Whether an ad on this channel may carry the welcome offer. */
export const offerAllowed = (channel: string, rules: MarketRules) =>
	channel === "psmm" && !hasRule(rules, "no_welcome_offer");

/**
 * The rules as lines for an AI prompt: the switched-on rules in `scopes`,
 * then the market's note. Empty when nothing applies.
 */
export function rulesForAi(
	rules: MarketRules,
	scopes: readonly ("visual" | "copy")[] = ["visual", "copy"],
): string[] {
	const lines: string[] = MARKET_RULES.filter(
		(r) =>
			rules.rules.includes(r.id) &&
			r.scope.some((s) => (scopes as readonly string[]).includes(s)),
	).map((r) => r.ai);
	if (rules.notes.trim()) lines.push(rules.notes.trim());
	return lines;
}

/** A block for a system prompt, or "" when the market has no rules. */
export function rulesPromptBlock(
	market: string,
	rules: MarketRules,
	scopes?: readonly ("visual" | "copy")[],
) {
	const lines = rulesForAi(rules, scopes);
	return lines.length
		? `\n\nMarket rules for ${market} (regulation; follow every one, they override any other instruction):\n${lines.map((l) => `- ${l}`).join("\n")}`
		: "";
}

/** One sentence of the visual rules, appended to image and video prompts. */
export function visualRulesSentence(rules: MarketRules) {
	const lines = rulesForAi({ ...rules, notes: "" }, ["visual"]);
	return lines.length ? ` Rules: ${lines.join(" ")}` : "";
}

/**
 * Problems a machine can find in the on-screen words before files are made.
 * `words` is every line the ad shows.
 */
export function copyProblems(
	rules: MarketRules,
	words: string[],
	/** False where the market and channel show no win (Denmark PSMM). */
	showsWin = true,
): string[] {
	const text = words.join(" ");
	const problems: string[] = [];
	if (!showsWin && NO_WIN_WORDING.test(text))
		problems.push(
			"The copy talks about the size of a win, which this market and channel don't allow.",
		);
	if (hasRule(rules, "no_big_wins") && /\bbig\s+wins?\b/i.test(text))
		problems.push('The copy says "big win", which this market doesn\'t allow.');
	if (
		hasRule(rules, "canadian_spelling") &&
		/\b(favorite|color)s?\b/i.test(text)
	)
		problems.push('Use Canadian spelling in the copy ("favourite", "colour").');
	if (
		hasRule(rules, "no_win_promises") &&
		/\b(guaranteed?|sure)\s+(to\s+)?win/i.test(text)
	)
		problems.push("The copy promises a win, which this market doesn't allow.");
	if (
		hasRule(rules, "no_now") &&
		/(?<![\p{L}\p{N}])(now|nu)(?![\p{L}\p{N}])/iu.test(text)
	)
		problems.push(
			'The copy says "now", which this market doesn\'t allow. Say "here" instead.',
		);
	return problems;
}

/**
 * Wording about a win's size, in English and the Nordic languages, for
 * markets and channels that show no win at all.
 */
const NO_WIN_WORDING =
	/\b(big|huge|massive|mega|epic|giant|sensational|record)\s+wins?\b|\b(stor|store|kæmpe|kæmpestor|sensationel|enorm|stora?|jätte|enorma)\s*-?\s*(gevinst|gevinster|vinst|vinster)\b|\bstorgevinst|\bkæmpegevinst|\bjättevinst/i;

/** The first whole number in an amount such as "1 000 kr" or "$1,100". */
export function amountOf(text: string | null | undefined): number | null {
	const match = /\d[\d\s.,]*/.exec(text ?? "");
	if (!match) return null;
	const digits = match[0]
		.replace(/[\s.,](?=\d{3}\b)/g, "")
		.replace(/[.,]\d+$/, "");
	const n = Number(digits.replace(/\D/g, ""));
	return Number.isFinite(n) && n > 0 ? n : null;
}
