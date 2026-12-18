import {
	type MarketRules,
	NO_RULES,
	rulesPromptBlock,
} from "#/features/compliance/rules";
import type { ManifestBody } from "#/features/manifest/schema";
import type { ChatContent, ChatMessage } from "../ai/openrouter.server";

/**
 * The request behind a static campaign's first results: three art directions
 * for the image model and three copy options, written in one go from the
 * game's manifest, the brand's copy examples and the market's language.
 */

export interface StaticContext {
	game: { name: string; provider: string };
	manifest: ManifestBody;
	brand: { name: string; styleRoles: string[] };
	market: { code: string; name: string; language: string | null };
	channel: "osmm" | "psmm";
	/** Nobody chose OSMM or PSMM yet: the art serves both. */
	channelOpen?: boolean;
	/** The market's regulation, which the art ideas and copy follow. */
	rules?: MarketRules;
	/** False where the market allows no win amount on screen. */
	showsWin: boolean;
	brief: string;
	/** The hero's asset and the world art, as data URLs. */
	hero: { assetId: string; url: string } | null;
	/**
	 * Slot-led art: the game's slot image, which the image model edits (its
	 * first reference); the hero, if any, stands beside the slot.
	 */
	slot?: { assetId: string; url: string } | null;
	/** The game's symbol cut-outs the image model also gets. */
	symbols?: { assetId: string; url: string }[];
	world: string | null;
	copyExamples: string[];
	/** PSMM: the market's approved disclaimer, which states the offer terms. */
	offerTerms: string | null;
	/** PSMM: the approved offer as the ADD team writes it, when there is one. */
	approvedOffer?: string | null;
}

const SYSTEM = `You art-direct and write a static (single image) social ad for a regulated online casino slot game. An image model paints the art from your prompts, seeing the game's hero asset as its reference. A template then lays the brand logo at the top, two lines of copy in the lower part and the legal disclaimer at the very bottom on top of the art, so the art itself carries no text.
Answer with one JSON object only:
{
  "stills": [ { "idea": string, "prompt": string }, x3 ],   // ENGLISH
  "copy": [ [string, string], x3 ]                         // MARKET LANGUAGE
}

Art rules for every prompt:
- The game's hero from the reference asset, keeping its identity, colours, costume, emblems and shapes. If the hero is a head, a face, a cartoon object or glossy 3D mascot, keep it EXACTLY as drawn: same shape, proportions and render style, no added body or limbs. Never the symbol tile itself, its frame, border or pedestal.
- Set it in the game's own world as the world art shows it (architecture, colours, light, atmosphere), in the game's own art style. Never switch style (cartoon stays cartoon, painterly stays painterly).
- One striking moment that sells the game: the hero interacting with its signature symbol, prop or reward from the symbol references (catching it, holding it, reaching for it), dramatic light, depth, energy. Key art quality, not a passport photo.
- Bring in the game's other assets as its designers do: one or two of its symbols from the references, oversized at the edges of the picture and partly out of frame, with depth blur and glow.
- Vertical 2:3 composition for a phone ad: the hero's face in the upper-middle of the frame; the top tenth and the lower third calm and readable (darker, less detail) because the logo and the copy go there; room on every side because the same image is also cropped to square and wide formats.
- No text, logos, numbers, currency, UI or watermarks other than the game's own letter and number symbols.
- 70-140 words each, in English. The three stills are clearly DIFFERENT takes: camera distance and angle, pose, composition and dominant light all differ. "idea" names each take in a few words.

Copy rules:
- Three different options, each two lines: line 1 in the brand's smaller subline style (2-4 words), line 2 in its larger headline style (1-3 words) that lands the idea, e.g. ["Find dit nye", "favorit-spin!"]. The template applies the brand's styles and uppercase, so write only the words.
- In the market's language, in the brand's voice as its copy examples show it. Name the game when it fits.
- Compliant: no promises of winning, no "risk free", no urgency pressure, nothing aimed at minors, no currency amounts or win amounts, no bonus offers unless the brief gives one. When the brief gives exact copy, use it word for word as one option.`;

const OFFER_RULES = `
This is a PSMM (paid) ad: instead of the copy, it carries the brand's welcome offer, in this order: an optional short intro line, the first amount set very large with one word as large beside it, a short connector, the second amount set very large. For example ["", "100%", "bonus", "op til", "1000 kr"] or ["Kika på stjärnor!", "100%", "bonus", "upp till", "2500 kr"]. Also answer:
  "offer": { "intro": string, "top": string, "word": string, "middle": string, "bottom": string },  // MARKET LANGUAGE
  "intros": [string, x3]                                                           // MARKET LANGUAGE
- Take the amounts and wording ONLY from the offer terms below (the market's approved disclaimer); never invent or round them. Amounts without a space inside, e.g. "2500 kr". Leave "intro" empty in "offer". "word" names what the first amount is, in one word ("bonus"); "middle" is only the short connector ("op til", "upp till").
- "intros" are three short, compliant lines that fit the game (2-4 words each), for example "Kika på stjärnor!".
- "copy" is still required, as if the ad had no offer.`;

/** The character-led art rules, swapped for these in slot-led art. */
const HERO_ART_RULES = SYSTEM.slice(
	SYSTEM.indexOf("Art rules for every prompt:"),
	SYSTEM.indexOf("Copy rules:"),
);

/**
 * Slot-led art, as the game's designers make it (owner, 2026-10-15): the
 * reels rebuilt as key art from the game's own symbols in its world, with
 * symbols bursting out of the picture, not a game screen with UI. The
 * screenshot only guides which symbols and how the reels look.
 */
function slotArtRules(withHero: boolean) {
	return `Art rules for every prompt (slot-led, like the game's own key art; the image model sees the slot screenshot, the world, the game's symbols${withHero ? " and the character" : ""} as references):
- Rebuild the game's reels as key art from its symbols, not as a game screen: a loose grid of 3 to 5 columns and 2 to 3 rows of the game's own symbols, exactly as drawn in the symbol references (shapes, colours, style), with the game's reel dividers between the columns when they are given, set in the game's world. The screenshot only shows which symbols and how the reels look: never copy its UI, bars, buttons, numbers, amounts or text.
- Two or three symbols oversized in the foreground, bursting past the edges of the picture and partly out of frame, with glow, light trails and slight motion blur; depth of field behind.${withHero ? "\n- The character, keeping its identity, plays a part in the scene: reaching into the reels, pulling a symbol out of them, leaning on the grid, reeling in a symbol. Never standing apart beside the slot." : ""}
- Vertical 2:3 for a phone ad: the reels and the action in the top two thirds (below the top tenth, where the brand logo goes); the lower third calm and darker with no symbols, because the game logo, the offer or copy and the disclaimer go there.
- No text, logos, numbers, currency, UI or watermarks other than the game's own letter and number symbols.
- 70-140 words each, in English. The three stills are clearly DIFFERENT takes: angle or tilt, light, which symbols burst out, and effects all differ. "idea" names each take in a few words.

`;
}

export function buildStaticStartMessages(ctx: StaticContext): ChatMessage[] {
	const m = ctx.manifest;
	const data = {
		game: { name: ctx.game.name, provider: ctx.game.provider, ...m.game },
		assets: m.assets.map((a) => ({
			assetId: a.assetId,
			role: a.role,
			subject: a.subject,
			pose: a.pose,
			can_do: a.can_do,
			must_not: a.must_not,
			description: a.description,
		})),
		campaign: {
			brand: ctx.brand.name,
			brandTextStyles: ctx.brand.styleRoles,
			market: `${ctx.market.name} (${ctx.market.code.toUpperCase()})`,
			language: ctx.market.language ?? "the market's main language",
			channel: ctx.channelOpen
				? "not decided yet: the same art serves OSMM (organic social, the copy) and PSMM (paid social, the welcome offer)"
				: ctx.channel === "osmm"
					? "OSMM: organic social, no paid offer"
					: "PSMM: paid social",
			winAmounts: ctx.showsWin
				? "never in the copy"
				: 'none at all: this market and channel allow no win on screen, and no wording about wins ("big win", "sensational win", "stor gevinst")',
			brief: ctx.brief || "(none)",
			heroAssetId: ctx.hero?.assetId ?? null,
			...(ctx.slot && { slotImageAssetId: ctx.slot.assetId }),
		},
	};
	const content: Exclude<ChatContent, string> = [
		{ type: "text", text: `Campaign data:\n${JSON.stringify(data, null, 1)}` },
	];
	if (ctx.offerTerms)
		content.push({
			type: "text",
			text: `${OFFER_RULES}\nOffer terms (the approved disclaimer): ${ctx.offerTerms}${ctx.approvedOffer ? `\nApproved offer (take its words and amounts exactly as written): ${ctx.approvedOffer}` : ""}`,
		});
	if (ctx.slot)
		content.push(
			{
				type: "text",
				text: "The game's slot screenshot (a guide to its reels and symbols; never copy its UI):",
			},
			{ type: "image_url", image_url: { url: ctx.slot.url } },
		);
	if (ctx.hero)
		content.push(
			{
				type: "text",
				text: ctx.slot
					? "The game's character (the image model's second reference, beside the slot):"
					: "The hero's game asset (the image model's reference):",
			},
			{ type: "image_url", image_url: { url: ctx.hero.url } },
		);
	if (ctx.symbols?.length) {
		content.push({
			type: "text",
			text: "The game's symbols (the image model's references too):",
		});
		for (const s of ctx.symbols)
			content.push({ type: "image_url", image_url: { url: s.url } });
	}
	if (ctx.world)
		content.push(
			{ type: "text", text: "The game's world art (setting and style):" },
			{ type: "image_url", image_url: { url: ctx.world } },
		);
	if (ctx.copyExamples.length) {
		content.push({
			type: "text",
			text: "The brand's copy examples (voice, length and layout):",
		});
		for (const url of ctx.copyExamples)
			content.push({ type: "image_url", image_url: { url } });
	}
	return [
		{
			role: "system",
			content:
				(ctx.slot
					? SYSTEM.replace(
							"seeing the game's hero asset as its reference",
							"seeing the game's slot, world and symbols as its references",
						).replace(HERO_ART_RULES, slotArtRules(Boolean(ctx.hero)))
					: SYSTEM) + rulesPromptBlock(ctx.market.name, ctx.rules ?? NO_RULES),
		},
		{ role: "user", content },
	];
}

/** What every slot-led static art prompt ends with. */
export const STATIC_SLOT_ART_RULES =
	"Rebuild the reels as key art from the game's own symbols exactly as drawn in the references, in the game's world; never copy the screenshot's UI, bars, buttons, numbers, amounts or text. Oversized symbols may burst past the edges. The reels and action in the top two thirds below the top tenth; the lower third calm and darker with no symbols. No added text, logos, numbers, currency or UI beyond the game's own symbols.";

/** What every static art prompt ends with, whatever the model wrote. */
export const STATIC_ART_RULES =
	"Keep the reference hero's design (identity, colours, shapes, emblems) and the game's own art style; never show its symbol tile, frame or plain background. Vertical 2:3, the face in the upper-middle, the top tenth and the lower third calm and readable. No text, logos, numbers, currency or UI other than the game's own letter and number symbols.";

/**
 * The welcome offer alone for campaigns without one: from the approved offer
 * when it doesn't split into the ad's parts on its own (approved-offer.ts),
 * else from the market's approved PSMM disclaimer.
 */
export function buildOfferMessages(
	source: { approved: string | null; terms: string | null },
	language: string | null,
	brand: string,
): ChatMessage[] {
	const from = source.approved
		? "Take every word and amount from the approved offer, exactly as written (only its case may change); never add, drop, invent or round anything."
		: "Take amounts and wording only from the terms; never invent or round them.";
	return [
		{
			role: "system",
			content: `You write the welcome-offer block of a paid social casino ad for ${brand}. Answer with one JSON object only: { "intro": string, "top": string, "word": string, "middle": string, "bottom": string, "spins": string }.
- intro: ${source.approved ? 'the approved offer\'s opening words before the amounts, e.g. "Bonus de bun venit"; "" when it has none' : '""'}.
- top: the first amount, set very large, e.g. "100%". Never empty: when the offer has no percentage, the main amount goes here and the connector before it in middle.
- word: one word set as large beside the first amount, naming it, e.g. "bonus"; "" unless the offer has one.
- middle: only the short connector, e.g. "op til" or "upp till".
- bottom: the second amount, set very large, e.g. "2500 kr", without a space inside the number; "" when the offer has only one amount.
- spins: only when the offer includes free spins, that part as one short line without the "+" or "și", e.g. "hasta 50 tiradas gratis"; otherwise "".
- Language: ${language ?? "the language of the offer"}. ${from}`,
		},
		{
			role: "user",
			content: source.approved
				? `Approved offer: ${source.approved}${source.terms ? `\nIts terms, for reference only: ${source.terms}` : ""}`
				: `Offer terms: ${source.terms}`,
		},
	];
}
