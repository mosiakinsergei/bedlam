import {
	type ActsScript,
	MAX_ACTS,
	type ScriptAct,
} from "#/features/campaigns/acts";
import {
	type MarketRules,
	NO_RULES,
	offerAllowed,
	rulesPromptBlock,
	visualRulesSentence,
} from "#/features/compliance/rules";
import type { ManifestBody } from "#/features/manifest/schema";
import type { ChatContent, ChatMessage } from "../ai/openrouter.server";

/**
 * The requests behind a video in acts (live casino campaigns): the script
 * an LLM writes as one round of the game in short shots, and the prompt
 * each act's still is made from, which repeats the script's one look, cast
 * and continuity so the storyboard reads as one film.
 */

export interface ActsContext {
	game: { name: string; provider: string };
	/** The game's profile and described files; null for a game without them. */
	manifest: ManifestBody | null;
	brand: { name: string };
	market: { code: string; name: string; language: string | null };
	channel: "osmm" | "psmm";
	/** False where the market allows no win amount on screen. */
	showsWin: boolean;
	rules?: MarketRules;
	brief: string;
	/** The game's own art as data URLs: studio, table, wheel, presenter, key art. */
	gameArt: { assetId: string; url: string }[];
	/** Data URLs, already limited in count and size. */
	copyExamples: string[];
}

const SYSTEM = `You are a commercial director and editor writing a short vertical video ad for a live casino game (live roulette, blackjack, baccarat, a game show) of a regulated online casino. The ad must feel like a trailer cut by a motion designer: kinetic, physical, every shot different, never a slideshow of a presenter standing beside a prop.
The ad is a sequence of ACTS: short, realistic shots that together show ONE round of the game, ending on the game's logo. An image model paints one still per act (the act's first frame), a person approves that storyboard, an image-to-video model animates each still into a clip, and an editor cuts the clips together with a transition after each act.
Answer with one JSON object only, matching this TypeScript type exactly:

{
  "schema": 1,
  "language": string,          // BCP 47 code of the copy, e.g. "da"
  "concept": string,           // ENGLISH: the idea in 2-4 sentences for the reviewer
  "style": string,             // ENGLISH: the ONE look every act shares (see rules)
  "cast": [ { "id": string, "name": string, "kind": "person" | "object", "look": string } ], // ENGLISH: what recurs, 2-4 entries
  "continuity": string,        // ENGLISH: the facts every act keeps (see rules)
  "acts": [ {
    "id": string,              // "act-1", "act-2", ...
    "title": string,           // ENGLISH: 2-5 words
    "kind": "generated",
    "what": string,            // ENGLISH: the one action of this act, one sentence with a strong verb
    "shot": string,            // ENGLISH: framing and angle, e.g. "extreme macro, lens almost touching the wheel rim", "low-angle medium, presenter to camera", "top-down on the table"
    "shows": string[],         // the cast ids visible in this act, and no others
    "stillPrompt": string,     // ENGLISH: the act's first frame for an image model (see rules)
    "videoPrompt": string,     // ENGLISH: the motion, as timed beats, for an image-to-video model (see rules)
    "seconds": number,         // 1.5 to 3: how long the act is on screen
    "transition": "whip" | "zoom" | "fade" | "dip" | "burst" | "cut", // into what follows (see rules)
    "footage": null
  } ],
  "copy": { "headline": [string, string], "fromAct": string }, // MARKET LANGUAGE; fromAct is an act id
  "closing": { "seconds": number } // 2.5 to 3.5; the game's logo over its own background (the template draws it)
}

The story:
- Write 4 to 6 acts (never more than ${MAX_ACTS}), each 1.5 to 3 seconds, 10-15 seconds in all with the closing. Fewer, stronger acts beat many weak ones: an act earns its place only if something happens in it.
- The acts tell ONE round of THIS game in order, as its real rules play, compressed like a trailer: the invitation, the game's own moment of suspense, the result. Read the game's description, mechanic and features first and build on what is unique to it (its wheel and flapper, its ball and pockets, its cards, its multipliers, its bonus). If an act could be moved to another game's ad unchanged, rewrite it.
- The first act is the hook: movement already under way in the first frame, readable in half a second.
- Each act is ONE decisive, physical action with a visible consequence, complete within its seconds: a wheel thrown into a spin with the whole arm, a ball fired around the track, a card snapped face up, a pointer clattering over pegs, a hand slamming a button. Never "gestures toward", "stands beside", "smiles at", "holds", "waits", "glows".

The shots:
- Every act has a different framing AND a different subject filling the frame from the acts before and after it. Mix them like an editor: at most half the acts show a person; the rest are macros and point-of-view shots of the game's objects in motion (the lens riding the wheel rim as segments blur past, the pointer in extreme close-up, the ball seen from inside the track, a top-down of the spinning wheel). These object shots are what make the ad feel real and fast.
- A presenter or dealer is a performer, not a model: when on screen they do something big with their whole body (heave the wheel, spin round to the camera, point straight down the lens, throw both arms up at the result). Never a static pose with a microphone.
- "shows" lists exactly which cast ids are visible in the act. An object macro lists only the object; the image model then paints no person into it. Never list the presenter in an act that is about an object.
- "style" is one paragraph that fixes the look of every still: photorealistic, shot on a cinema camera, the lens feel, the lighting, the colour palette and the grade, and the game's own studio (its colours, materials and set as the attached art shows them). Every still prompt is completed with it, so do not repeat it inside the acts.
- "cast" lists what recurs, each described once so it looks the same wherever it appears: the presenter or dealer (kind "person": age, hair, face, attire; always clearly an adult of 25 or older, professionally dressed), and the game's wheel, table, ball or cards as this game draws them (kind "object").
- "continuity" states the facts no act may contradict: the number or card bet on and the one that wins (the same), which hand deals, the mood.
- stillPrompt describes the act's FIRST frame for an image model that also sees the game's art. Start with the framing and what fills the frame, then where things sit, the state the motion starts from (already mid-action, never at rest), and the background. Name only what "shows" lists. Vertical frame. 40-100 words. No text, captions, logos, watermarks or UI; numbers only where they are physically on the table, wheel, cards or chips.

The motion:
- videoPrompt is a timed shot list for an image-to-video model that starts from the still. The model makes about five seconds; the editor uses only the act's first seconds, played fast. So the action starts in the very first frame and peaks inside the act's own seconds, then continues naturally: "0-1s: ...; 1-2s: ...; then: ...". Each beat names what moves and how hard.
- Every act has exactly ONE energetic camera move that suits it: whip pan, crash zoom, fast push in, snap rack focus, quick orbit, handheld follow, tilt up with the action. Locked-off only for an extreme macro where the object itself moves fast through the frame. Never "gentle", "subtle", "slow", "steady", "soft", "brief" or "slight".
- Objects move at real speed: a spun wheel is a blur of colour, a ball races, pegs clatter. When the round's result lands, it lands with weight.
- Realistic means real: no cartoon, illustration or game UI overlays, no floating graphics or magic effects, except in the last act, where the result may burst into light or the game's own reward as the hand-over to the logo.

The cut:
- "transition" is how the act hands over to what follows, chosen so the cut means something: "whip" when the camera or the action is travelling sideways and the next shot continues it; "zoom" when the camera pushes into a detail the next shot shows; "fade" (a crossfade) at most once, for a change of pace; "dip" (to black) for a beat of suspense before the result; "burst" (the game's reward flying out) only from the last act into the closing; "cut" at most once, on a hard impact. Do not use the same transition twice in a row.

Rules that always hold:
- No real people, celebrities or look-alikes. Nobody looks under 25. No players' faces; hands at most.
- When winAmountShown is "no", no amount of money and no win size appears anywhere, in pictures or copy ("big win", "huge win", "stor gevinst"); show the result itself (the pointer on its segment, the ball in its pocket, the card turned).
- The copy is one two-line headline in the market's language, shown from the act you name (usually the second) to the end: line 1 (the brand's subline style) 2-4 words, line 2 (the larger headline style) 1-3 words that land the idea, e.g. ["Spil live når du vil", "hvor du vil"]. The template applies the brand's text styles and uppercase, so write only the words.
- Compliant copy: no promises of winning, no "risk free", no urgency pressure, nothing aimed at minors, no currency amounts, no bonus offers unless the brief gives one. When the brief gives exact copy, use it word for word.
- Only the copy is in the market's language. Everything else is in English for the reviewers.`;

export function buildActsMessages(
	ctx: ActsContext,
	problems: string[] = [],
	previous?: string,
): ChatMessage[] {
	const m = ctx.manifest;
	const data = {
		game: {
			name: ctx.game.name,
			provider: ctx.game.provider,
			...(m
				? {
						description: m.game.description,
						theme: m.game.theme,
						mechanic: m.game.mechanic,
						features: m.game.features,
					}
				: {
						note: "No profile is recorded for this game yet: write from what you know of this live casino game and its provider's studio.",
					}),
		},
		assets: (m?.assets ?? []).map((a) => ({
			assetId: a.assetId,
			role: a.role,
			subject: a.subject,
			description: a.description,
			must_not: a.must_not,
		})),
		videos: (m?.motion ?? []).map((v) => ({
			file: v.file,
			seconds: v.duration,
			cautions: v.cautions,
		})),
		campaign: {
			brand: ctx.brand.name,
			market: `${ctx.market.name} (${ctx.market.code.toUpperCase()})`,
			language: ctx.market.language ?? "the market's main language",
			channel:
				ctx.channel === "osmm"
					? "OSMM: organic social, no paid offer"
					: offerAllowed(ctx.channel, ctx.rules ?? NO_RULES)
						? "PSMM: paid social; the welcome offer is shown by the template in place of the copy"
						: "PSMM: paid social, no welcome offer allowed in this market",
			winAmountShown: ctx.showsWin ? "yes" : "no",
			brief: ctx.brief || "(none)",
		},
	};
	const content: Exclude<ChatContent, string> = [
		{ type: "text", text: `Campaign data:\n${JSON.stringify(data, null, 1)}` },
	];
	if (ctx.gameArt.length) {
		content.push({
			type: "text",
			text: "The game's own art (its studio, table or wheel, people and key art): keep them recognisable in the look and the cast.",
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
			text: "The brand's copy examples (tone and length only):",
		});
		for (const url of ctx.copyExamples)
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

/** What every act's still ends with, whatever the script says. */
export const ACT_STILL_RULES =
	"Photorealistic, as if filmed on a cinema camera in a real live casino studio: real materials, natural skin and light, never an illustration, cartoon or 3D render. Every person is clearly an adult of 25 or older in professional attire; no real person or look-alike. Vertical 2:3 with the subject centred and room on every side, because the frame is also cropped to 9:16, 4:5 and square. No text, captions, logos, watermarks or UI; numbers only where they are physically part of the table, wheel, cards or chips.";

/** What the attached images are, in the order they are sent. */
export function referenceNote(refs: { look: boolean; gameArt: number }) {
	const parts: string[] = [];
	if (refs.look)
		parts.push(
			"The first attached image is another shot of this same film. Take from it ONLY the colour grade, the lighting and the set's design (and a person's face, hair and clothes if this shot names that person). This is a DIFFERENT shot: use the framing, subject and composition described here, never the attached image's, and add nothing from it that this shot doesn't name.",
		);
	if (refs.gameArt)
		parts.push(
			`The ${refs.look ? "other attached images are" : refs.gameArt === 1 ? "attached image is" : "attached images are"} the game's own art: keep its studio, table or wheel and colours recognisable, as a real place and real objects; never copy its text, logos or interface.`,
		);
	return parts.join(" ");
}

type StillScript = Pick<ActsScript, "style" | "cast" | "continuity">;

/**
 * The cast a still names: only what the act shows, so a macro of the wheel
 * gets no presenter painted in. Scripts from before `shows` name everyone.
 */
export function castLine(
	script: Pick<ActsScript, "cast">,
	act: Pick<ScriptAct, "shows">,
) {
	const shown = act.shows.length
		? script.cast.filter((c) => act.shows.includes(c.id))
		: script.cast;
	const cast = shown.map((c) => `${c.name}: ${c.look}`).join(" ");
	const noPerson =
		act.shows.length > 0 &&
		script.cast.some((c) => c.kind === "person") &&
		!shown.some((c) => c.kind === "person");
	return [
		cast ? `In this shot: ${cast}` : "",
		noPerson
			? "No person, face or body appears anywhere in this shot, in focus or out of it."
			: "",
	]
		.filter(Boolean)
		.join(" ");
}

/**
 * The prompt an act's still is made from: the act's own words and framing
 * first, then the cast it shows, the script's one look and continuity, so
 * every still belongs to the same film without repeating one composition,
 * then the fixed rules and the market's.
 */
export function actStillPrompt(
	script: StillScript,
	act: Pick<ScriptAct, "stillPrompt" | "shot" | "what" | "shows">,
	refs: { look: boolean; gameArt: number },
	rules: MarketRules = NO_RULES,
) {
	return [
		act.shot ? `${act.shot}.` : "",
		// An act a person wrote or changed has no prompt: its words are it.
		act.stillPrompt || `The first frame of this shot: ${act.what}`,
		castLine(script, act),
		`Look: ${script.style}`,
		script.continuity ? `Keep: ${script.continuity}` : "",
		referenceNote(refs),
		ACT_STILL_RULES,
	]
		.filter(Boolean)
		.join(" ")
		.concat(visualRulesSentence(rules));
}

/** The prompt that changes an act's still as a person asks. */
export function actStillEditPrompt(
	request: string,
	rules: MarketRules = NO_RULES,
) {
	return [
		`Edit the attached image: ${request}.`,
		"Keep everything else exactly as it is: the people, the studio, the composition and framing, the light, the colours and the photorealistic look.",
		"No text, captions, logos, watermarks or UI.",
	]
		.join(" ")
		.concat(visualRulesSentence(rules));
}

/** What every act's video ends with, whatever the script says. */
export const ACT_CLIP_RULES =
	"Photorealistic live-action footage that starts exactly from the attached still and keeps its people, objects, studio, light and colours unchanged. Fast, energetic, real-time motion with weight and momentum: never slow motion, never a held pose, no morphing, no new people or objects appearing, no cuts. People stay clearly adult and professional. No text, captions, logos, watermarks or UI appear.";

/**
 * The prompt an act's video is made from, starting at its picked still:
 * the motion (a person's direction for this take, else the act's prompt,
 * else its plain words), told to happen at once because the ad plays only
 * the act's first seconds, then the continuity, the fixed rules and the
 * market's.
 */
export function actClipPrompt(
	script: Pick<ActsScript, "cast" | "continuity">,
	act: Pick<ScriptAct, "videoPrompt" | "what" | "shot" | "seconds">,
	rules: MarketRules = NO_RULES,
	direction?: string,
) {
	return [
		direction ||
			act.videoPrompt ||
			`${act.what} One energetic camera move that suits it.`,
		`The action starts in the very first frame and is complete within ${Math.max(1, Math.ceil(act.seconds))} seconds.`,
		act.shot ? `Shot: ${act.shot}.` : "",
		script.continuity ? `Keep: ${script.continuity}` : "",
		ACT_CLIP_RULES,
	]
		.filter(Boolean)
		.join(" ")
		.concat(visualRulesSentence(rules));
}

const DIRECT_SYSTEM = `You direct one shot of a video ad. An image-to-video model animates the attached still into a clip. A person on the team has said, in their own words, how this take should go. Turn their direction into the prompt for the video model.
Answer with one JSON object only: { "prompt": string }

Rules:
- The person's direction decides what happens. Where it contradicts the shot's earlier description, the direction wins and the contradicted part is dropped completely, not mentioned.
- Video models follow what is described and ignore what is forbidden: say what DOES happen, in positive terms. "No spinning at the start" becomes a description of the wheel already almost still, creeping its last few centimetres. Never write "no", "not", "without", "don't".
- Start from the attached still exactly as it is: describe motion that is possible from that frame.
- Write timed beats for the seconds given: "0-1s: ...; 1-2s: ...; then: ...". The action starts in the first frame and is complete within those seconds. Each beat says what moves and how fast, and there is exactly one camera move in all (or a locked-off camera if the direction asks for calm).
- 30-80 words, in English. No text, captions, logos or UI appear.`;

/** Asks the script model to turn a person's direction into a take's prompt. */
export function buildDirectionMessages(
	act: Pick<ScriptAct, "what" | "shot" | "seconds" | "videoPrompt">,
	direction: string,
	still: string,
	rules: { market: string; rules: MarketRules } | null = null,
): ChatMessage[] {
	return [
		{
			role: "system",
			content:
				DIRECT_SYSTEM +
				(rules ? rulesPromptBlock(rules.market, rules.rules, ["visual"]) : ""),
		},
		{
			role: "user",
			content: [
				{
					type: "text",
					text: JSON.stringify(
						{
							direction,
							seconds: act.seconds,
							shot: act.shot,
							earlierDescription: act.videoPrompt || act.what,
						},
						null,
						1,
					),
				},
				{ type: "text", text: "The still the video starts from:" },
				{ type: "image_url", image_url: { url: still } },
			],
		},
	];
}

/**
 * A directed take's prompt: the direction as the script model wrote it out
 * (or the person's own words), then the fixed rules and the market's. The
 * act's own prompt and the script's continuity are left out, so nothing
 * argues with the direction.
 */
export function directedClipPrompt(
	motion: string,
	act: Pick<ScriptAct, "seconds">,
	rules: MarketRules = NO_RULES,
) {
	return [
		motion,
		`The action starts in the very first frame and is complete within ${Math.max(1, Math.ceil(act.seconds))} seconds.`,
		ACT_CLIP_RULES,
	]
		.join(" ")
		.concat(visualRulesSentence(rules));
}
