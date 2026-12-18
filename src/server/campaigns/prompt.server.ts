import type { CampaignScript } from "#/features/campaigns/script";
import {
	type MarketRules,
	NO_RULES,
	offerAllowed,
	rulesPromptBlock,
} from "#/features/compliance/rules";
import type { ManifestBody } from "#/features/manifest/schema";
import type { ChatContent, ChatMessage } from "../ai/openrouter.server";

/**
 * Builds the script-writing request: rules, the approved manifest, the
 * campaign's requirements, and the brand's copy examples and reference ads as
 * images so the model can see how copy is laid out and treated.
 */

export interface ScriptContext {
	game: { name: string; provider: string };
	manifest: ManifestBody;
	brand: { name: string; styleRoles: string[] };
	market: { code: string; name: string; language: string | null };
	channel: "osmm" | "psmm";
	/** Null where the market allows no win on screen. */
	winAmount: number | null;
	/** The market's regulation, which every part of the script follows. */
	rules?: MarketRules;
	brief: string;
	/** The hook candidates and world art from the manifest, as data URLs. */
	gameArt?: { assetId: string; url: string }[];
	/** The character a person picked to lead the ad. */
	hero?: { assetId: string; subject: string };
	/**
	 * The person's own art (a data URL), uploaded in New campaign: the
	 * opening still itself, which the video model animates directly.
	 */
	ownArt?: string;
	/** Data URLs, already limited in count and size. */
	copyExamples: string[];
	referenceAds: string[];
}

const SYSTEM = `You write short vertical-video slot ads for regulated online casinos.
Answer with one JSON object only, matching this TypeScript type exactly:

{
  "schema": 1,
  "language": string,            // BCP 47 code of the copy, e.g. "da"
  "concept": string,             // ENGLISH: the idea in 2-4 sentences for the reviewer
  "hook": {
    "approach": "cinematic" | "mascot" | "scene", // see rules
    "inspiration": string,       // ENGLISH: what in THIS game the hook is built on (see rules)
    "character": { "source": "asset", "assetId": string }
               | { "source": "generated", "description": string, "styleAssetId": string },
    "action": string,            // ENGLISH: the hook's story in one or two sentences: setup, strike, payoff
    "stillPrompt": string,       // ENGLISH: the opening still for an image model (see rules)
    "videoPrompt": string,       // ENGLISH: timed beats with camera moves for an image-to-video model (see rules)
    "seconds": number,           // 4 to 6, usually 5
    "headline": [string, string] // MARKET LANGUAGE: first line (subline style), second line (headline style)
  },
  "packshot": { "headline": [string, string] } // MARKET LANGUAGE
}

Rules:
- The ad runs: hook (4-6 s) → gameplay moment with a win popup → packshot with the game logo. You write the hook and the copy; the gameplay moment is picked from the game's recorded spins separately.
- What is universal: the hook is a tiny action story with excitement, like a motion designer's opening shot, never a hero posing, hopping, winking or drifting toward the camera. The action starts within the first half second, something physical happens with a visible consequence, the camera is always moving, and the last second hands off to the slot. It has three beats:
  1. Setup (about the first second): the hero and the prop or force the action needs, already in anticipation.
  2. Strike (the middle): one big, readable action with impact.
  3. Payoff (the last second or so): the consequence bursts toward the camera and fills the frame; the ad cuts to the slot inside it.
- What is NOT universal: what happens, where, with what, and how the camera moves. Every game gets its own hook, so never reuse a stock idea. First read the game from the manifest (description, theme, mechanic, features, asset subjects) and the attached art, and write hook.inspiration in 1-3 sentences: the world and its setting, the hero and its form, the game's signature feature or prop (its bonus, special symbol or mechanic), and its mood. Then build all three beats from that read:
  - The strike is the game's own signature feature made physical: what the game's bonus or special symbol does on the reels happens for real in its world.
  - The payoff is this game's own reward or consequence, in its own materials (what its special symbols, multipliers or treasure actually are), not generic coins unless coins are the game.
  - The setting is a real place from the game's world art, and the camera language fits the game's mood: dread builds into a sudden shock for dark or horror themes, sweeping orbits and thunderous crash zooms for epic myth, snappy whip pans with squash and stretch for cartoon fun, slick fast moves for money and heist themes.
  - Test: if the hero could be swapped for another slot's hero and the hook still made sense, it is too generic; rewrite it.
- Illustrations of how different games give different hooks (never reuse them; they show the level of action and specificity expected): a piggy-bank slot whose bonus cracks banks open: a pig tycoon tosses a gold piggy bank and swings his cane through it like a golf club as the camera whips and tilts with the swing, the bank shatters in a white flash and coins blast past the lens. An Egyptian tomb slot whose expanding symbol is a pharaoh: in a torch-lit tomb the camera creeps toward a sarcophagus, the lid explodes outward, the pharaoh lunges at the lens as the camera jolts back, and golden light floods out of the coffin. A Greek-gods slot with multiplier orbs: Zeus raises his arm as storm clouds swirl, the camera orbits up past his shoulder, he hurls a lightning bolt straight down the lens and glowing multiplier orbs burst outward from the strike.
- Look at the attached game art before choosing. Each game is different: decide from the art itself what the hero is, what form it has and what style it is drawn in, then pick ONE hook approach and set hook.approach:
  - "cinematic": the hero is a figure with a body (a god, hero, mummy, warrior, animal with a full body) and the game's art is painterly or realistic. Re-imagine it as a full cinematic character standing in a scene from the game's world, like key art: e.g. a mummy pharaoh symbol becomes the pharaoh bursting out of a carved, torch-lit tomb doorway as stone breaks and dust swirls.
  - "mascot": the hero is a head, a face, a cute mascot or a character object without a full body (a pig head, a fruit with a face, a gem creature), or the art is cartoon or glossy 3D. Keep it EXACTLY as drawn: same shape and proportions, same render style, no added body, arms, legs or realistic textures it doesn't have. It still drives a big action, using only what its form allows: it rams, head-butts, spins like a wrecking ball or bursts out of something from its game, or the game's props act around it. Bouncing and winking alone is not a hook. It plays in the game's own world from its background art.
  - "scene": no asset works as a hero. The hook is a game moment built from props and the world (its signature feature happening for real in its world), with a camera move that fits its mood.
  Never use "cinematic" for a head-only or cartoon asset: a jelly pig head standing on a street with an invented body looks wrong.
- Prefer a manifest asset with role "character" or tagged "hook". Use source "generated" only when the game has no usable hero; then pick the asset that best shows the art style as styleAssetId.
- The asset's must_not list is binding (e.g. "redraw or restyle the artwork" or "change the face" means approach "mascot" with the art unchanged). Never show the symbol tile itself, its frame or border.
- Match the game's own art style in every prompt: glossy cartoon 3D stays glossy cartoon 3D, painterly realism stays painterly realism. Never turn cartoon art into photorealism or the reverse.
- stillPrompt describes that opening still for an image model that also sees the asset: the hero (identity, colours, shapes and emblems kept), the setting from the game's background art, the starting pose, the light and atmosphere, and materials in the game's own style. Vertical 2:3: the whole hero centred, its face about a fifth to a quarter from the top, with room on every side because the still is also cropped to square and wide formats. No text, logos, numbers or UI.
- videoPrompt is a timed shot list for an image-to-video model that starts from that still, one line per beat, e.g. "0-1s: ...; 1-3s: ...; 3-5s: ...". Each beat names what the hero and props do (how the body moves within its form: wings snap open, a jelly head squashes and rebounds, a cane swings in a full arc) AND a specific camera move that fits the game's mood: whip pan, fast orbit, crash zoom, dolly in with a Dutch tilt, low-angle rise, camera shake on impact, objects flying past the lens. Exactly one camera move per beat, and never two rotations, orbits or spins back to back (a double rotation at the start makes a clip unusable). The camera never stays still and never just slowly zooms. Real-time speed, fast and energetic: never slow motion, no idle floating or swaying. Keep the hero's look unchanged. No text, logos, numbers or UI.
- When winAmountShown is "none", no win amount appears in the ad: no copy may mention an amount or describe a win's size ("big win", "huge win", "sensational win", "stor gevinst").
- The win popup shows the campaign's amount; do not mention it in the copy.
- Only the two headlines are in the market's language. Everything else (concept, inspiration, action, stillPrompt, videoPrompt) is in English for the reviewers, even when the brief or copy is in another language.
- When the brief gives exact copy, use it word for word in the headline it fits best; the packshot headline should still invite people to play the game, by name if it fits.
- Copy is in the market's language. Each headline is two lines of similar length, set large: part 1 (the brand's subline style) 2-3 words, part 2 (the brand's larger headline style) 1-3 words that land the idea, e.g. ["Find dit nye", "favorit-spin!"]. The template applies the brand's own text styles and uppercase, so write only the words.
- Compliant copy: no promises of winning, no "risk free", no urgency pressure, nothing aimed at minors, no currency amounts, no bonus offers unless the brief gives one.
- Use the copy examples and reference ads only for tone, layout and text effects; never copy another game's name.
- Use only ids that appear in the manifest.`;

export function buildScriptMessages(
	ctx: ScriptContext,
	problems: string[] = [],
	previous?: string,
): ChatMessage[] {
	const m = ctx.manifest;
	const data = {
		game: { name: ctx.game.name, provider: ctx.game.provider, ...m.game },
		assets: m.assets.map((a) => ({
			assetId: a.assetId,
			file: a.file,
			role: a.role,
			subject: a.subject,
			pose: a.pose,
			use_in: a.use_in,
			can_do: a.can_do,
			must_not: a.must_not,
			description: a.description,
		})),
		campaign: {
			brand: ctx.brand.name,
			brandTextStyles: ctx.brand.styleRoles,
			market: `${ctx.market.name} (${ctx.market.code.toUpperCase()})`,
			language: ctx.market.language ?? "the market's main language",
			channel:
				ctx.channel === "osmm"
					? "OSMM: organic social, no paid offer"
					: offerAllowed(ctx.channel, ctx.rules ?? NO_RULES)
						? "PSMM: paid social"
						: "PSMM: paid social, no welcome offer allowed in this market",
			winAmountShown:
				ctx.winAmount ??
				"none: this market and channel allow no win amount on screen",
			brief: ctx.brief || "(none)",
			...(ctx.ownArt && {
				openingStill:
					"Supplied by the designer (the first attached image): the hook's opening still is this exact image, and the video model animates it directly. Read the hero, setting, pose and art style from it, and build hook.inspiration, action and videoPrompt as what happens next from this exact frame; the strike and payoff grow out of what is in it. stillPrompt describes the image as it is. hook.character is the manifest asset that shows the same hero (source asset), else source generated describing it, with the closest style asset.",
			}),
			...(ctx.hero && {
				hero: `Picked by the person: the hook's character is assetId ${ctx.hero.assetId} (${ctx.hero.subject}), as { "source": "asset" }. Build the inspiration, action and prompts around it.`,
			}),
		},
	};
	const content: Exclude<ChatContent, string> = [
		{
			type: "text",
			text: `Campaign data:\n${JSON.stringify(data, null, 1)}`,
		},
	];
	if (ctx.ownArt)
		content.push(
			{
				type: "text",
				text: "The designer's own art, the opening still the hook starts from:",
			},
			{ type: "image_url", image_url: { url: ctx.ownArt } },
		);
	if (ctx.gameArt?.length) {
		content.push({
			type: "text",
			text: "The game's own art (look at each hero's form and the art style before choosing the hook approach):",
		});
		for (const art of ctx.gameArt)
			content.push(
				{ type: "text", text: `assetId ${art.assetId}:` },
				{ type: "image_url", image_url: { url: art.url } },
			);
	}
	if (ctx.copyExamples.length) {
		content.push({
			type: "text",
			text: "The brand's copy examples (text layout and effects):",
		});
		for (const url of ctx.copyExamples)
			content.push({ type: "image_url", image_url: { url } });
	}
	if (ctx.referenceAds.length) {
		content.push({
			type: "text",
			text: "The brand's approved reference ads (overall look):",
		});
		for (const url of ctx.referenceAds)
			content.push({ type: "image_url", image_url: { url } });
	}
	const messages: ChatMessage[] = [
		{
			role: "system",
			content:
				SYSTEM + rulesPromptBlock(ctx.market.name, ctx.rules ?? NO_RULES),
		},
		{ role: "user", content },
	];
	if (previous && problems.length) {
		messages.push({ role: "assistant", content: previous });
		messages.push({
			role: "user",
			content: `Fix these problems and answer with the full corrected JSON:\n- ${problems.join("\n- ")}`,
		});
	}
	return messages;
}

export function toDataUrl(bytes: Uint8Array, mime: string) {
	let binary = "";
	for (let i = 0; i < bytes.length; i += 0x8000)
		binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
	return `data:${mime};base64,${btoa(binary)}`;
}

const STILLS_SYSTEM = `You art-direct the opening still of a slot-game video ad. An image model will paint each still, seeing your prompt and the hero's game asset as its only reference. A video model then animates the still into the hook. You also see the game's world art when there is one.
Answer with one JSON object only: { "stills": [ { "idea": string, "prompt": string }, x3 ] }

Rules for every prompt:
- Follow the script's approach:
  - "cinematic": the asset's figure as a full, three-dimensional cinematic character in the scene, keeping its identity, colours, costume and emblems.
  - "mascot": the asset's subject EXACTLY as drawn (same shape, proportions, face and render style), with no added body, arms, legs or realistic textures, placed and lit in the game's world. Describe its pose in terms its form allows (tilted, squashed, mid-spin, peeking out of something from its game).
  - "scene": the game moment from the script, built from the asset and the world, with the asset as the clear focal point.
- Match the game's own art style as the attached art shows it (glossy cartoon 3D stays glossy cartoon 3D; painterly realism stays painterly realism). Never switch style.
- Set the scene EXACTLY where the script places it, using the world art's real architecture, colours, light sources and atmosphere (e.g. inside a torch-lit tomb means enclosed carved stone walls and torches, never open desert or sky unless the script asks).
- Show the FIRST frame of the hook's action, so the motion can start from it: the hero already in anticipation (winding up, gripping, leaning in) with every prop the action needs in frame and within reach (the game's own prop or special symbol it will strike). Dynamic composition, not a centred passport photo.
- Never the symbol tile itself, its frame, border or pedestal.
- Vertical 2:3. No text, letters, logos, numbers or UI.
- 80-160 words, in English.

The three stills must be clearly DIFFERENT takes on the same script, not framing tweaks: differ in camera distance and angle, the hero's starting pose, the composition, and the dominant light. "idea" names each take in a few words.`;

const CLIP_TAKES_SYSTEM = `You direct the hook clip of a slot-game video ad. An image-to-video model animates the attached opening still into a 5-second clip from your prompt. It generates three clips and a person picks the best one, so you write three takes.
Answer with one JSON object only: { "takes": [ { "idea": string, "prompt": string }, x3 ] }

Rules:
- All three takes tell the SAME story as the script: the same hero, the same action, the same setting and the same payoff. Only the execution differs slightly: the choice of camera move on a beat, the angle the strike is seen from, the timing of the beats, how hard the payoff hits.
- Take 1 stays closest to the script's video prompt, cleaned up to the rules below. Takes 2 and 3 are small, distinct variations on it.
- Each prompt is a timed shot list that starts from the attached still: "0-1s: ...; 1-3s: ...; 3-5s: ...". Each beat says what the hero and props do and names exactly ONE camera move.
- Keep camera moves simple and readable: never two rotations, orbits or spins back to back, never a rotation in the first beat followed by another one, and never more than one rotation in the whole clip. Prefer a push, whip pan, crash zoom, tilt or shake where a rotation isn't the point.
- Real-time speed, fast and energetic, never slow motion. The action starts within the first half second and the payoff bursts toward the camera in the last second.
- Keep the hero's look and the game's art style unchanged; the hero moves only as its form allows. No text, logos, numbers or UI.
- "idea" names the variation in a few words, e.g. "low angle strike". Prompts are 50-120 words, in English.`;

/** Asks the script model for three takes on the script's hook clip. */
export function buildClipTakesMessages(
	script: CampaignScript,
	game: string,
	still: string,
	rules: { market: string; rules: MarketRules } | null = null,
): ChatMessage[] {
	const brief = {
		game,
		approach: script.hook.approach ?? "cinematic",
		inspiration: script.hook.inspiration ?? null,
		action: script.hook.action,
		videoPrompt: script.hook.videoPrompt,
	};
	return [
		{
			role: "system",
			content:
				CLIP_TAKES_SYSTEM +
				(rules ? rulesPromptBlock(rules.market, rules.rules, ["visual"]) : ""),
		},
		{
			role: "user",
			content: [
				{ type: "text", text: `Script:\n${JSON.stringify(brief, null, 1)}` },
				{ type: "text", text: "The opening still the clip starts from:" },
				{ type: "image_url", image_url: { url: still } },
			],
		},
	];
}

export function buildStillsMessages(
	script: CampaignScript,
	game: string,
	reference: string,
	world: string | null = null,
	rules: { market: string; rules: MarketRules } | null = null,
): ChatMessage[] {
	const brief = {
		game,
		approach: script.hook.approach ?? "cinematic",
		concept: script.concept,
		character:
			script.hook.character.source === "generated"
				? `A new character: ${script.hook.character.description} (the attached asset shows the art style only)`
				: "The hero in the attached asset",
		inspiration: script.hook.inspiration ?? null,
		action: script.hook.action,
		still: script.hook.stillPrompt ?? null,
		motion: script.hook.videoPrompt,
	};
	const content: Exclude<ChatContent, string> = [
		{ type: "text", text: `Script:\n${JSON.stringify(brief, null, 1)}` },
		{ type: "text", text: "The hero's game asset:" },
		{ type: "image_url", image_url: { url: reference } },
	];
	if (world)
		content.push(
			{ type: "text", text: "The game's world art (setting and style):" },
			{ type: "image_url", image_url: { url: world } },
		);
	return [
		{
			role: "system",
			content:
				STILLS_SYSTEM +
				(rules ? rulesPromptBlock(rules.market, rules.rules, ["visual"]) : ""),
		},
		{ role: "user", content },
	];
}
