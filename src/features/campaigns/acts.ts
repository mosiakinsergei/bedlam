import { z } from "zod";
import {
	ACT_TRANSITIONS,
	type ActTransition,
	actStartSeconds,
} from "#/render/acts-timing";
import {
	COPY_INS,
	COPY_OUTS,
	type CopyTiming,
	DEFAULT_COPY_TIMING,
} from "#/render/copy-timing";
import { STATIC_TWEAKS } from "#/render/static";
import { imageModelId, videoModelId } from "./ai-models";

/**
 * The script of a video in acts (live casino campaigns; owner, 2026-11-10):
 * one round of the game told in short shots. An LLM writes it from what is
 * known about the game and a person edits it at any time. Each generated
 * act gets a still (the storyboard) and, once the storyboard is approved, a
 * clip; a footage act is a piece of the game's own video.
 */

const id = z.string().trim().min(1).max(64);
const line = (max: number) => z.string().trim().min(1).max(max);
/** Copy on screen: line breaks and odd spaces become one space. */
const copyLine = (max: number) =>
	z
		.string()
		.transform((v) => v.replace(/\s+/gu, " ").trim())
		.pipe(z.string().min(1).max(max));
const seconds = z
	.number()
	.min(0)
	.max(3600)
	.transform((v) => Math.round(v * 1000) / 1000);

export const MIN_ACTS = 3;
export const MAX_ACTS = 8;
export const MIN_ACT_SECONDS = 1;
export const MAX_ACT_SECONDS = 5;
/** The longest piece of the game's video an act plays. */
export const MAX_FOOTAGE_SECONDS = 8;

export const ACT_KINDS = ["generated", "footage"] as const;
export type ActKind = (typeof ACT_KINDS)[number];
export const ACT_KIND_LABELS: Record<ActKind, string> = {
	generated: "Generated",
	footage: "Game footage",
};

/** A piece of one of the game's videos, in seconds. */
export const actFootage = z.strictObject({
	motionFileId: id,
	start: seconds,
	end: seconds,
});
export type ActFootage = z.infer<typeof actFootage>;

export const scriptAct = z.strictObject({
	id,
	/** A few words naming the act, for the storyboard. */
	title: line(80),
	kind: z.enum(ACT_KINDS),
	/** What happens, in plain English. */
	what: line(600),
	/** The framing: "macro", "medium, dealer to camera", "top-down". */
	shot: z.string().trim().max(160).default(""),
	/**
	 * The act's still for an image model. Empty for a footage act, and for
	 * an act a person wrote or changed: its still is made from `what`.
	 */
	stillPrompt: z.string().trim().max(1500).default(""),
	/** Motion and camera for an image-to-video model; empty for footage. */
	videoPrompt: z.string().trim().max(1500).default(""),
	/** How long the act plays in the ad; its clip is longer and trimmed. */
	seconds: z.number().min(MIN_ACT_SECONDS).max(MAX_ACT_SECONDS),
	footage: actFootage.nullable().default(null),
	/**
	 * The cast ids seen in the act. Its still names only these, so a macro
	 * of the wheel doesn't get the presenter painted in. Empty in scripts
	 * from before it: every cast member is named.
	 */
	shows: z.array(id).max(5).default([]),
	/** How the script hands the act over to what follows; a person can change it. */
	transition: z.enum(ACT_TRANSITIONS).optional(),
});
export type ScriptAct = z.infer<typeof scriptAct>;

export const actsScript = z.strictObject({
	schema: z.literal(1),
	/** BCP 47 language of the copy, such as "da". */
	language: z
		.string()
		.trim()
		.regex(/^[a-z]{2,3}(-[A-Z]{2})?$/),
	/** The idea in a few sentences, for the people reviewing it. */
	concept: line(800),
	/** The one look every still shares: light, lens, palette, grade. */
	style: line(800),
	/** Recurring people and objects, described once and repeated per still. */
	cast: z
		.array(
			z.strictObject({
				id,
				name: line(60),
				look: line(500),
				/** A person, or a thing or place; scripts from before it have none. */
				kind: z.enum(["person", "object"]).optional(),
			}),
		)
		.max(5),
	/** Facts every act keeps: the number bet and hit, the chips, who deals. */
	continuity: z.string().trim().max(600).default(""),
	acts: z.array(scriptAct).min(MIN_ACTS).max(MAX_ACTS),
	copy: z.strictObject({
		/** First line (brand subline style), then second line (headline style). */
		headline: z.tuple([copyLine(40), copyLine(80)]),
		/** The act the copy comes in at; it stays to the end. */
		fromAct: id,
	}),
	/** The closing: the game's logo over its own background. */
	closing: z.strictObject({ seconds: z.number().min(2).max(4) }),
});
export type ActsScript = z.infer<typeof actsScript>;

export function parseActs(value: string | null | undefined): ActsScript | null {
	if (!value) return null;
	try {
		const parsed = actsScript.safeParse(JSON.parse(value));
		return parsed.success ? parsed.data : null;
	} catch {
		return null;
	}
}

const ACT_FIELDS: Record<string, string> = {
	title: "name",
	what: "what happens",
	shot: "shot",
	stillPrompt: "still prompt",
	videoPrompt: "video prompt",
	seconds: "seconds",
	footage: "game footage",
};
const FIELD_NAMES: Record<string, string> = {
	language: "Language",
	concept: "Concept",
	style: "Look",
	continuity: "What stays the same",
	acts: "Acts",
	"copy.headline.0": "Copy: first line",
	"copy.headline.1": "Copy: second line",
	"closing.seconds": "Closing seconds",
};

/** A schema issue in the acts script, in the words of its editor. */
export function actsIssue(issue: {
	path: PropertyKey[];
	message: string;
	code?: string;
	maximum?: unknown;
	minimum?: unknown;
}) {
	const [root, index, field] = issue.path.map(String);
	const key = issue.path.map(String).join(".");
	let name = FIELD_NAMES[key] ?? "A script field";
	if (root === "acts" && index !== undefined)
		name = `Act ${Number(index) + 1}: ${ACT_FIELDS[field] ?? "a field"}`;
	if (root === "cast" && index !== undefined)
		name = `Cast ${Number(index) + 1}`;
	if (key === "acts" && issue.code === "too_small")
		return `A video needs at least ${MIN_ACTS} acts.`;
	if (key === "acts" && issue.code === "too_big")
		return `A video has ${MAX_ACTS} acts at most.`;
	if (field === "seconds")
		return `${name} should be between ${MIN_ACT_SECONDS} and ${MAX_ACT_SECONDS}.`;
	if (issue.code === "too_big" && typeof issue.maximum !== "undefined")
		return `${name} is too long (${issue.maximum} characters at most).`;
	if (issue.code === "too_small" && issue.minimum === 1)
		return `${name} can't be empty.`;
	return `${name} needs another look.`;
}

/** The video's length: every act, then the closing. */
export function actsSeconds(script: ActsScript) {
	const total =
		script.acts.reduce((sum, a) => sum + a.seconds, 0) + script.closing.seconds;
	return Math.round(total * 10) / 10;
}

/**
 * What is wrong with the script beyond its shape, in readable words; an
 * empty list means the storyboard can be made from it. `motionFileIds` are
 * the game's videos a footage act may use.
 */
export function actsProblems(
	script: ActsScript,
	motionFileIds: readonly string[],
) {
	const problems: string[] = [];
	const seen = new Set<string>();
	script.acts.forEach((act, i) => {
		const label = `Act ${i + 1} (${act.title})`;
		if (seen.has(act.id)) problems.push(`${label} repeats another act's id.`);
		seen.add(act.id);
		// A generated act without prompts is made from what happens in it.
		if (act.kind === "generated") return;
		const f = act.footage;
		if (!f) {
			problems.push(`${label}: pick the game video it plays.`);
			return;
		}
		if (!motionFileIds.includes(f.motionFileId))
			problems.push(`${label}: its game video is gone. Pick another.`);
		const length = f.end - f.start;
		if (length < MIN_ACT_SECONDS - 0.0005)
			problems.push(
				`${label}: the footage should last at least ${MIN_ACT_SECONDS} s.`,
			);
		else if (length > MAX_FOOTAGE_SECONDS + 0.0005)
			problems.push(
				`${label}: the footage should last ${MAX_FOOTAGE_SECONDS} s at most.`,
			);
	});
	if (!script.acts.some((a) => a.id === script.copy.fromAct))
		problems.push("The copy comes in at an act that is gone. Pick its act.");
	return problems;
}

/** A new act id that none of the script's acts has. */
export function newActId(script: Pick<ActsScript, "acts">) {
	const taken = new Set(script.acts.map((a) => a.id));
	let n = script.acts.length + 1;
	while (taken.has(`act-${n}`)) n++;
	return `act-${n}`;
}

/** An empty generated act, for a person to write. */
export function blankAct(script: Pick<ActsScript, "acts">): ScriptAct {
	return {
		id: newActId(script),
		title: "New act",
		kind: "generated",
		what: "",
		shot: "",
		stillPrompt: "",
		videoPrompt: "",
		seconds: 2,
		footage: null,
		shows: [],
	};
}

/** The script with a new act after `afterId` (at the end without it). */
export function addAct(script: ActsScript, afterId?: string): ActsScript {
	if (script.acts.length >= MAX_ACTS) return script;
	const at = script.acts.findIndex((a) => a.id === afterId);
	const acts = [...script.acts];
	acts.splice(at < 0 ? acts.length : at + 1, 0, blankAct(script));
	return { ...script, acts };
}

/** The script without the act; the copy moves to the first act left. */
export function removeAct(script: ActsScript, actId: string): ActsScript {
	if (script.acts.length <= MIN_ACTS) return script;
	const acts = script.acts.filter((a) => a.id !== actId);
	if (acts.length === script.acts.length) return script;
	return {
		...script,
		acts,
		copy:
			script.copy.fromAct === actId
				? { ...script.copy, fromAct: acts[0].id }
				: script.copy,
	};
}

/** The act one place earlier (-1) or later (1). */
export function moveAct(
	script: ActsScript,
	actId: string,
	by: -1 | 1,
): ActsScript {
	const from = script.acts.findIndex((a) => a.id === actId);
	const to = from + by;
	if (from < 0 || to < 0 || to >= script.acts.length) return script;
	const acts = [...script.acts];
	[acts[from], acts[to]] = [acts[to], acts[from]];
	return { ...script, acts };
}

/**
 * Whether an edit changes what the storyboard shows, which reopens an
 * approved storyboard: the acts and their order, what a still is made from
 * (its prompt, shot, the look, the cast, what stays the same) or an act's
 * footage. Names, copy, lengths and video prompts leave it approved.
 */
export function changesStoryboard(before: ActsScript, after: ActsScript) {
	const picture = (s: ActsScript) =>
		JSON.stringify({
			style: s.style,
			cast: s.cast,
			continuity: s.continuity,
			acts: s.acts.map((a) => [
				a.id,
				a.kind,
				a.kind === "generated" ? [a.stillPrompt, a.shot, a.shows] : a.footage,
			]),
		});
	return picture(before) !== picture(after);
}

const ref = z.object({ id, revision: z.number().int().positive() });
export const actsRef = ref;
/** Validated in full on the server, so it travels unparsed. */
export const actsSave = ref.extend({ script: z.unknown() });
export const actStillInput = z.object({
	campaignId: id,
	actId: id,
	/** The image model for this take; the campaign's without it. */
	model: imageModelId.optional(),
});
export const actJobInput = z.object({ campaignId: id, jobId: id });
export const actStillEdit = actJobInput.extend({
	request: z.string().trim().min(1).max(500),
	model: imageModelId.optional(),
});
export const actClipsInput = z.object({
	campaignId: id,
	/**
	 * A person's direction for the take (one act): what should happen in
	 * the video, in their words, in place of the act's own.
	 */
	direction: z.string().trim().min(1).max(600).optional(),
	/** The video model for this take (one act); the campaign's without it. */
	model: videoModelId.optional(),
	/** The acts to make one more video of; without it, every act that has none. */
	actIds: z.array(id).max(MAX_ACTS).optional(),
});

// The assembled video --------------------------------------------------------

/** One piece of copy on the assembled video, at its own time. */
export const actsText = z.strictObject({
	id: z.string().trim().min(1).max(40),
	/** First line (subline style), then second line (headline style). */
	lines: z.tuple([z.string().trim().max(40), z.string().trim().max(80)]),
	in: z.number().min(0).max(120),
	out: z.number().min(0).max(120).nullable(),
	inAnim: z.enum(COPY_INS),
	outAnim: z.enum(COPY_OUTS),
	/**
	 * Where this piece sits and how large, per format; without it, where
	 * the format's copy sits (`place`).
	 */
	place: z
		.partialRecord(
			z.enum(["reels", "stories", "portrait", "square", "youtube"]),
			z.strictObject({
				x: z.number().min(-0.9).max(0.9),
				y: z.number().min(-0.9).max(0.9),
				size: z.number().min(0.5).max(1.6),
			}),
		)
		.optional(),
});
export type ActsText = z.infer<typeof actsText>;

/** A piece of copy's place in a format: its own, else the format's copy place. */
export function textPlaceOf(
	text: Pick<ActsText, "place">,
	format: string,
	shared: { textX?: number; textY?: number; textSize?: number } = {},
) {
	const own = text.place?.[format as AssemblyFormat];
	return {
		textX: own?.x ?? shared.textX ?? 0,
		textY: own?.y ?? shared.textY ?? 0,
		textSize: own?.size ?? shared.textSize ?? 1,
	};
}

/** What a person places per format: the copy, the logos, the picture. */
export const PLACE_KEYS = [
	"textX",
	"textY",
	"textSize",
	"logoX",
	"logoY",
	"logoSize",
	"artX",
	"artY",
	"artScale",
	// The game's logo in the closing.
	"gameLogoX",
	"gameLogoY",
	"gameLogoSize",
] as const;
export type PlaceKey = (typeof PLACE_KEYS)[number];
const placeValue = (key: PlaceKey) =>
	z.number().min(STATIC_TWEAKS[key].min).max(STATIC_TWEAKS[key].max).optional();
const place = z.strictObject(
	Object.fromEntries(PLACE_KEYS.map((k) => [k, placeValue(k)])) as Record<
		PlaceKey,
		ReturnType<typeof placeValue>
	>,
);
export type ActsPlace = z.infer<typeof place>;

export const ASSEMBLY_FORMATS = [
	"reels",
	"stories",
	"portrait",
	"square",
	"youtube",
] as const;
export type AssemblyFormat = (typeof ASSEMBLY_FORMATS)[number];

export const MIN_SPEED = 0.5;
export const MAX_SPEED = 3;
/**
 * A model's video takes about this long to play its action out. An act
 * shorter than that plays it faster, so the action lands inside the act
 * instead of the act showing only its slow first moments.
 */
const ACTION_SECONDS = 3.5;
export const autoSpeed = (seconds: number) =>
	Math.min(2.5, Math.max(1, Math.round((ACTION_SECONDS / seconds) * 4) / 4));

/** Between acts when neither the script nor a person chose: never a plain cut. */
const DEFAULT_TRANSITIONS: ActTransition[] = ["whip", "zoom", "fade"];

/**
 * How the acts are put together (kept in the campaign's render settings):
 * the transition after each act, where each act's video starts, the copy
 * with its timing, and the placement per format. Everything is optional;
 * `assemblyOf` fills in what the script implies.
 */
export const actsAssembly = z.strictObject({
	/** By act id: how the act hands over to what follows. */
	transitions: z.record(id, z.enum(ACT_TRANSITIONS)).optional(),
	/** By act id: the second of the act's video it starts at. */
	trims: z.record(id, z.number().min(0).max(30)).optional(),
	/** By act id: how fast the act's video plays (1 is as made). */
	speeds: z.record(id, z.number().min(MIN_SPEED).max(MAX_SPEED)).optional(),
	texts: z.array(actsText).max(8).optional(),
	/**
	 * The closing shot behind the game's logo: `background` is "game" (the
	 * game's own background) or an act id (that act's still); `blur` and
	 * `dim` are shares of the strongest; `logoSize` multiplies the logo.
	 */
	closing: z
		.strictObject({
			background: id.optional(),
			blur: z.number().min(0).max(1).optional(),
			dim: z.number().min(0).max(1).optional(),
			logoSize: z.number().min(0.4).max(1.6).optional(),
		})
		.optional(),
	place: z
		.strictObject(
			Object.fromEntries(
				ASSEMBLY_FORMATS.map((f) => [f, place.optional()]),
			) as Record<AssemblyFormat, z.ZodOptional<typeof place>>,
		)
		.optional(),
});
export type ActsAssembly = z.infer<typeof actsAssembly>;

/** The assembly with every act's transition and trim and the copy filled in. */
export function assemblyOf(
	assembly: ActsAssembly | undefined,
	script: ActsScript,
) {
	const starts = actStartSeconds(script.acts);
	const total = actsSeconds(script);
	const lastId = script.acts.at(-1)?.id;
	const transitions: Record<string, ActTransition> = {};
	const trims: Record<string, number> = {};
	const speeds: Record<string, number> = {};
	for (const [i, a] of script.acts.entries()) {
		// A person's choice, else the script's, else a burst into the closing
		// and a moving transition between acts (owner, 2026-11-19: not a cut).
		transitions[a.id] =
			assembly?.transitions?.[a.id] ??
			a.transition ??
			(a.id === lastId ? "burst" : DEFAULT_TRANSITIONS[i % 3]);
		trims[a.id] = assembly?.trims?.[a.id] ?? 0;
		speeds[a.id] = assembly?.speeds?.[a.id] ?? autoSpeed(a.seconds);
	}
	const texts: ActsText[] = (
		assembly?.texts ?? [
			{
				id: "main",
				lines: script.copy.headline,
				in: starts[script.copy.fromAct] ?? 0,
				out: null,
				inAnim: DEFAULT_COPY_TIMING.inAnim,
				outAnim: DEFAULT_COPY_TIMING.outAnim,
			},
		]
	).map((t) => {
		const at = Math.min(t.in, Math.max(0, total - 0.5));
		return {
			...t,
			in: at,
			out: t.out === null ? null : Math.min(total, Math.max(at, t.out)),
		};
	});
	return {
		transitions,
		trims,
		speeds,
		closing: assembly?.closing ?? {},
		texts,
		place: assembly?.place ?? {},
		total,
	};
}
export type ResolvedAssembly = ReturnType<typeof assemblyOf>;

export const textTiming = (t: ActsText): CopyTiming => ({
	in: t.in,
	out: t.out,
	inAnim: t.inAnim,
	outAnim: t.outAnim,
});

/**
 * A new piece of copy at `at` seconds; a piece still open then (no out)
 * ends there, so adding copy act by act needs no other change.
 */
export function addTextAt(texts: ActsText[], at: number, textId: string) {
	const closed = texts.map((t) =>
		t.out === null && t.in < at ? { ...t, out: at } : t,
	);
	return [
		...closed,
		{
			id: textId,
			lines: ["", ""] as [string, string],
			in: at,
			out: null,
			inAnim: DEFAULT_COPY_TIMING.inAnim,
			outAnim: DEFAULT_COPY_TIMING.outAnim,
		},
	].sort((a, b) => a.in - b.in);
}
export const actClipsClear = z.object({
	campaignId: id,
	/** The acts whose videos go; without it (and without `jobId`), every act's. */
	actIds: z.array(id).max(MAX_ACTS).optional(),
	/** One take only. */
	jobId: id.optional(),
});
