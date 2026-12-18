/**
 * A game's package facts (game.txt in tmp/game-assets/<provider>/<slug>/):
 * `key: value` lines such as grid, pays, features, max_win, paytable and
 * pixi_notes. The profile takes mechanic, features, max win and paytable from
 * them, at import and whenever the AI rewrites the profile. Shared by the app
 * and scripts/import-game-package.mjs, so this module imports only types.
 */
import type { GameProfile } from "./describe";

export type GameFacts = Record<string, string>;

/**
 * `key: value` lines of game.txt. Unfilled template lines (an empty value or
 * only a `# e.g. …` hint) are left out, and so is `?`.
 */
export function parseGameTxt(text: string): GameFacts {
	const facts: GameFacts = {};
	for (const line of text.split(/\r?\n/)) {
		const match = /^([a-z_]+):\s*(.*)$/i.exec(line.trim());
		if (!match) continue;
		const value = match[2].trim();
		if (!value || value.startsWith("#") || value === "?") continue;
		facts[match[1].toLowerCase()] = value;
	}
	return facts;
}

/** "IGT (IGT PlayDigital)" → "IGT": a provider's name without the note. */
export function cleanProviderName(value: string | undefined): string | null {
	const name = (value ?? "").replace(/\s*\(.*$/, "").trim();
	return name && name !== "?" ? name : null;
}

/** The maximum win as a multiple of the bet ("5000x (…)" → 5000). */
export function maxWinX(facts: GameFacts): number | null {
	const match = /([\d][\d.,]*)\s*x/i.exec(facts.max_win ?? "");
	const value = match ? Number(match[1].replace(/,/g, "")) : Number.NaN;
	return value > 0 ? value : null;
}

/** game.txt's facts as the profile writes them. */
export function profileFacts(facts: GameFacts): Partial<GameProfile> {
	const out: Partial<GameProfile> = {};
	const mechanic = [facts.grid, facts.pays]
		.filter(Boolean)
		.join(", ")
		.slice(0, 300)
		.trim();
	if (mechanic) out.mechanic = mechanic;
	if (facts.features) {
		const features = facts.features
			.split(/;\s*/)
			.map((s) => s.trim().slice(0, 120).trim())
			.filter(Boolean)
			.slice(0, 12);
		if (features.length) out.features = features;
	}
	const max = maxWinX(facts);
	if (max) out.max_win_x = max;
	const paytable = facts.paytable?.slice(0, 1500).trim();
	if (paytable) out.paytable = paytable;
	return out;
}

/** The profile with game.txt's facts written over the AI's guesses. */
export function mergeProfileFacts(
	profile: GameProfile,
	facts: GameFacts,
): GameProfile {
	return { ...profile, ...profileFacts(facts) };
}

/** Facts worth telling the profile writer, as lines for its prompt. */
export function factsForPrompt(facts: GameFacts): string[] {
	const keys = [
		"grid",
		"pays",
		"features",
		"max_win",
		"characters",
		"presenters",
		"win_screens",
		"mechanic_detail",
		"game_type",
	];
	return keys
		.filter((k) => facts[k])
		.map((k) => `- ${k}: ${facts[k].slice(0, 800)}`);
}
