import { z } from "zod";
import type { ManifestBody, ManifestMotion } from "#/features/manifest/schema";

/**
 * The script the LLM writes for a campaign and a person edits at any time:
 * the hook, its copy and the packshot copy, from the game's manifest. The
 * gameplay moment is not the script's (owner, 2026-10-15: "the script is for
 * the hook"): it is picked from the described videos when the video is made,
 * and changed in the working area (`resolveGameplay`).
 */

const id = z.string().trim().min(1).max(64);
const seconds = z
	.number()
	.min(0)
	.max(3600)
	.transform((v) => Math.round(v * 1000) / 1000);
const line = (max: number) => z.string().trim().min(1).max(max);
/** Copy on screen: line breaks and odd spaces (such as U+2028) become one space. */
const copyLine = (max: number) =>
	z
		.string()
		.transform((v) => v.replace(/\s+/gu, " ").trim())
		.pipe(z.string().min(1).max(max));
/** First line (brand subline style), then second line (headline style). */
const twoTone = z.tuple([copyLine(40), copyLine(80)]);

/** A moment of a described gameplay video, in seconds. */
export const gameplayMoment = z.strictObject({
	motionFileId: id,
	start: seconds,
	end: seconds,
	/** Why this moment; older scripts carry one. */
	reason: line(400).optional(),
});
export type GameplayMoment = z.infer<typeof gameplayMoment>;

/**
 * How the hook treats its hero, chosen per game from its art: a figure
 * re-imagined as a cinematic character, a mascot kept exactly as drawn, or a
 * game moment built from props and the world. Older scripts lack it.
 */
export const HOOK_APPROACHES = ["cinematic", "mascot", "scene"] as const;
export type HookApproach = (typeof HOOK_APPROACHES)[number];

export const scriptCharacter = z.discriminatedUnion("source", [
	z.strictObject({
		source: z.literal("asset"),
		assetId: id,
	}),
	z.strictObject({
		source: z.literal("generated"),
		/** Who the character is and how it looks, for the image model. */
		description: line(800),
		/** A manifest asset the image model uses as its style reference. */
		styleAssetId: id,
	}),
]);
export type ScriptCharacter = z.infer<typeof scriptCharacter>;

export const campaignScript = z.strictObject({
	schema: z.literal(1),
	/** BCP 47 language of the copy, such as "da". */
	language: z
		.string()
		.trim()
		.regex(/^[a-z]{2,3}(-[A-Z]{2})?$/),
	/** The idea in a few sentences, for the people reviewing it. */
	concept: line(800),
	hook: z.strictObject({
		approach: z.enum(HOOK_APPROACHES).optional(),
		/**
		 * What in this game the hook is built on: world, hero, signature
		 * feature or prop, mood. Older scripts lack it.
		 */
		inspiration: line(800).optional(),
		character: scriptCharacter,
		/** What the character does on screen, in plain words. */
		action: line(600),
		/**
		 * The concept still: the character re-imagined in a scene from the
		 * game's world, its pose, setting and light. Older scripts lack it.
		 */
		stillPrompt: line(1200).optional(),
		/** Prompt for the image-to-video model: motion, camera, mood. */
		videoPrompt: line(1500),
		seconds: z.number().min(2).max(6),
		headline: twoTone,
	}),
	/**
	 * The gameplay moment scripts chose before 2026-10-15. Kept, so their
	 * campaigns keep their moment (and its slot takes); new scripts have none.
	 */
	gameplay: gameplayMoment.optional(),
	packshot: z.strictObject({
		headline: twoTone,
	}),
	/** Glare, glow, sparkle and layout notes, drawn from the copy examples. */
	/** A note older scripts carry; the render uses the brand's text styles. */
	textTreatment: line(600).optional(),
});
export type CampaignScript = z.infer<typeof campaignScript>;

/** The editor's names for script fields, so a failed save names the field. */
const FIELD_NAMES: Record<string, string> = {
	language: "Language",
	concept: "Concept",
	"hook.approach": "Hook approach",
	"hook.inspiration": "What the hook is built on",
	"hook.character": "Character",
	"hook.character.description": "Who the character is",
	"hook.character.styleAssetId": "Art style from",
	"hook.action": "What the character does",
	"hook.stillPrompt": "Concept still prompt",
	"hook.videoPrompt": "Video prompt",
	"hook.seconds": "Seconds",
	"hook.headline.0": "Opening: first line",
	"hook.headline.1": "Opening: second line",
	"packshot.headline.0": "Closing: first line",
	"packshot.headline.1": "Closing: second line",
};

/** A schema issue in the script, in the words of the script editor. */
export function scriptIssue(issue: {
	path: PropertyKey[];
	message: string;
	code?: string;
	maximum?: unknown;
	minimum?: unknown;
}) {
	const key = issue.path.map(String).join(".");
	const field = FIELD_NAMES[key] ?? "A script field";
	if (issue.code === "too_big" && typeof issue.maximum !== "undefined")
		return `${field} is too long (${issue.maximum} characters at most).`;
	if (issue.code === "too_small" && issue.minimum === 1)
		return `${field} can't be empty.`;
	if (key === "hook.seconds") return "Seconds should be between 2 and 6.";
	return `${field} needs another look.`;
}

/** Seconds the template needs after the win starts: count up, land, hold. */
export const WIN_TAIL_SECONDS = 2.2;
export const MIN_GAMEPLAY_SECONDS = 2.5;
export const MAX_GAMEPLAY_SECONDS = 6;

/**
 * Checks the script's hook against the game's manifest. Returns readable
 * problems; an empty list means the templates can use it as is. The
 * gameplay moment is checked on its own (gameplayProblems).
 */
export function scriptProblems(script: CampaignScript, manifest: ManifestBody) {
	const problems: string[] = [];
	const assets = new Map(manifest.assets.map((a) => [a.assetId, a]));
	const character = script.hook.character;
	if (character.source === "asset") {
		const asset = assets.get(character.assetId);
		if (!asset)
			problems.push(
				"The hook's character isn't one of this game's described pictures. Pick another character.",
			);
		else if (!asset.use_in.includes("hook") && asset.role !== "character")
			problems.push(
				`${asset.file} can't star in the hook. Pick another character.`,
			);
	} else if (!assets.has(character.styleAssetId)) {
		problems.push(
			"The picture the character's look is based on is no longer one of this game's described pictures. Write the script again.",
		);
	}
	return problems;
}

/**
 * Checks a gameplay moment against the game's videos and the market's win
 * rule. Returns readable problems; an empty list means the video can use it.
 */
export function gameplayProblems(
	manifest: ManifestBody,
	gameplay: GameplayMoment,
	showsWin = true,
) {
	const problems: string[] = [];
	const motion = manifest.motion.find(
		(m) => m.motionFileId === gameplay.motionFileId,
	);
	const { start, end } = gameplay;
	if (!motion) {
		problems.push(
			"This gameplay video hasn't been described by the AI yet, so it can't be used. Pick another video.",
		);
		return problems;
	}
	const length = end - start;
	if (length < MIN_GAMEPLAY_SECONDS || length > MAX_GAMEPLAY_SECONDS)
		problems.push(
			`The gameplay part should last ${MIN_GAMEPLAY_SECONDS}–${MAX_GAMEPLAY_SECONDS} seconds; it's ${length.toFixed(1)} now.`,
		);
	// A moment without a win is fine (owner, 2026-10-23): the video plays it
	// without the count-up. Only a win amount where none may show is wrong.
	const fit = suggestGameplay(manifest, motion.motionFileId, showsWin);
	const hint = fit ? ` ${fit.start}–${fit.end} s would work.` : "";
	if (!showsWin && showsWinAmount(manifest, gameplay))
		problems.push(
			`${start}–${end} s of ${motion.file} shows a win amount, which this market doesn't allow on screen: stop before the amount appears.${hint}`,
		);
	else if (showsWin && !winSegment(manifest, gameplay, showsWin))
		problems.push(
			`${start}–${end} s of ${motion.file} shows no whole win, so the video plays it without the win count-up.${fit ? ` For a win, ${fit.start}–${fit.end} s.` : ""}`,
		);
	return problems;
}

/**
 * A gameplay range in this video that passes the check, from its best
 * winning spin, so a rejected pick can say what would work instead.
 */
export function suggestGameplay(
	manifest: ManifestBody,
	motionFileId: string,
	showsWin = true,
) {
	const motion = manifest.motion.find((m) => m.motionFileId === motionFileId);
	if (!motion) return null;
	const round = (v: number) => Math.round(v * 10) / 10;
	const fits = motion.segments.flatMap((s) => {
		if (!s.win) return [];
		const last = Math.min(s.end, motion.duration);
		const end = round(
			showsWin
				? Math.min(last, s.win.start + WIN_TAIL_SECONDS + 1)
				: s.win.start,
		);
		// No amount on screen: the clip may start before the spin, back to
		// where an earlier spin's win stops showing.
		const earliest = showsWin ? s.start : leadInStart(motion, s, end);
		const start = Math.max(
			Math.ceil(earliest * 10) / 10,
			round(
				Math.max(
					Math.min(s.events.spin_start, end - MIN_GAMEPLAY_SECONDS),
					end - MAX_GAMEPLAY_SECONDS,
				),
			),
		);
		const gameplay = { motionFileId, start, end, reason: "" };
		const length = end - start;
		const ok =
			length >= MIN_GAMEPLAY_SECONDS - 0.0005 &&
			length <= MAX_GAMEPLAY_SECONDS + 0.0005 &&
			winSegment(manifest, gameplay, showsWin) === s;
		return ok ? [{ start, end, segment: s }] : [];
	});
	fits.sort((a, b) => b.segment.quality - a.segment.quality);
	return fits[0] ?? null;
}

/** How long the landed winning grid shows before a no-win ad cuts away. */
const NO_WIN_HOLD_SECONDS = 0.4;

type Segment = ManifestMotion["segments"][number];

/**
 * Where a no-win clip ending at `end` may start at the earliest: after every
 * other spin whose win shows before then (a spin's win shows until its
 * segment ends). Fast spins land their win well under the clip's minimum
 * length, so the clip leads in with the footage before the spin (owner,
 * 2026-10-23: Sugar Rush, Denmark PSMM).
 */
function leadInStart(motion: ManifestMotion, s: Segment, end: number) {
	return Math.max(
		0,
		...motion.segments
			.filter((o) => o !== s && o.win && o.win.start < end)
			.map((o) => o.end),
	);
}

/**
 * The spin the chosen gameplay moment comes from, if it fits: it shows the
 * win, or, where a market allows no win on screen (`showsWin` false), it
 * shows a winning spin's reels landing and ends before the win starts, so
 * the combination shows but no amount does.
 */

export function winSegment(
	manifest: ManifestBody,
	gameplay: GameplayMoment,
	showsWin = true,
) {
	const motion = manifest.motion.find(
		(m) => m.motionFileId === gameplay.motionFileId,
	);
	return (
		motion?.segments.find((s) => {
			const inside =
				gameplay.start >= s.start &&
				gameplay.end <= Math.min(s.end, motion.duration) + 0.05;
			// No amount on screen: a winning spin that cuts away once the reels
			// have landed on the winning combination, before the game presents
			// the win (owner, 2026-10-15: Denmark PSMM). It may lead in with the
			// footage before the spin while no other win shows there.
			if (!showsWin)
				return (
					gameplay.start >= leadInStart(motion, s, gameplay.end) - 0.0005 &&
					gameplay.end <= Math.min(s.end, motion.duration) + 0.05 &&
					s.win !== undefined &&
					gameplay.start < s.events.reels_stop &&
					gameplay.end >=
						s.events.reels_stop +
							Math.min(
								NO_WIN_HOLD_SECONDS,
								s.win.start - s.events.reels_stop,
							) &&
					gameplay.end <= s.win.start + 0.05
				);
			return (
				inside &&
				s.win &&
				gameplay.start < s.win.start &&
				// Times are kept to the millisecond, so allow float error in the
				// subtraction: 12.1 - 9.9 is 2.1999999999999993, not 2.2.
				gameplay.end - s.win.start >= WIN_TAIL_SECONDS - 0.0005
			);
		}) ?? null
	);
}

/**
 * The best moment across the game's videos: the highest-rated winning spin
 * that fits the market's win rule, a video with a crop around its reels (it
 * can play as recorded) first when spins rate the same.
 */
export function pickGameplay(
	manifest: ManifestBody,
	showsWin = true,
): GameplayMoment | null {
	const fits = manifest.motion.flatMap((m) => {
		const fit = suggestGameplay(manifest, m.motionFileId, showsWin);
		return fit ? [{ fit, crop: Boolean(m.crop), id: m.motionFileId }] : [];
	});
	fits.sort(
		(a, b) =>
			b.fit.segment.quality - a.fit.segment.quality ||
			Number(b.crop) - Number(a.crop),
	);
	const best = fits[0];
	return best
		? { motionFileId: best.id, start: best.fit.start, end: best.fit.end }
		: null;
}

/**
 * Whether any win amount shows during the moment: a spin's win shows from
 * its start until the spin's segment ends. Markets that allow no win on
 * screen can't use such a moment (compliance, not taste).
 */
export function showsWinAmount(
	manifest: ManifestBody,
	gameplay: GameplayMoment,
) {
	const motion = manifest.motion.find(
		(m) => m.motionFileId === gameplay.motionFileId,
	);
	return Boolean(
		motion?.segments.some(
			(s) =>
				s.win &&
				// The same allowance winSegment gives a cut at the win.
				s.win.start < gameplay.end - 0.05 &&
				Math.min(s.end, motion.duration) > gameplay.start + 0.0005,
		),
	);
}

/**
 * A moment when no video has a winning spin that fits: the first spin of a
 * video with a crop around its reels (else of the first video), or its
 * opening seconds; where the market allows no win on screen, it stops
 * before the first win. A video without a win is never a blocker (owner,
 * 2026-10-23): it plays without the win count-up.
 */
export function fallbackGameplay(
	manifest: ManifestBody,
	showsWin = true,
): GameplayMoment | null {
	const motion =
		manifest.motion.find((m) => m.crop) ?? manifest.motion[0] ?? null;
	if (!motion) return null;
	const round = (v: number) => Math.round(v * 10) / 10;
	const firstWin = showsWin
		? motion.duration
		: Math.min(
				motion.duration,
				...motion.segments.flatMap((s) => (s.win ? [s.win.start] : [])),
			);
	const start = showsWin
		? round(
				Math.min(
					motion.segments[0]?.events.spin_start ?? 0,
					Math.max(0, motion.duration - MIN_GAMEPLAY_SECONDS),
				),
			)
		: 0;
	const end =
		Math.floor(Math.min(firstWin, start + MAX_GAMEPLAY_SECONDS - 1) * 10) / 10;
	return {
		motionFileId: motion.motionFileId,
		start,
		end: Math.max(end, start),
	};
}

/**
 * The campaign's gameplay moment: a person's pick from the Video section,
 * else the one an older script chose (so its slot takes stay current), else
 * the best moment in the game's videos, else any moment of them (no win).
 * A pick of null means "automatic": the script's moment is skipped too. A
 * pick whose video is gone falls through. Null only when the game has no
 * described video.
 */
export function resolveGameplay(
	manifest: ManifestBody,
	picked: GameplayMoment | null | undefined,
	script: CampaignScript | null,
	showsWin = true,
): { gameplay: GameplayMoment; automatic: boolean } | null {
	const has = (g: GameplayMoment | null | undefined): g is GameplayMoment =>
		Boolean(
			g && manifest.motion.some((m) => m.motionFileId === g.motionFileId),
		);
	if (picked !== null && has(picked))
		return { gameplay: picked, automatic: false };
	if (picked !== null && has(script?.gameplay))
		return { gameplay: script.gameplay, automatic: false };
	const auto =
		pickGameplay(manifest, showsWin) ?? fallbackGameplay(manifest, showsWin);
	return auto ? { gameplay: auto, automatic: true } : null;
}

export const scriptRef = z.object({
	id,
	revision: z.number().int().positive(),
});
/** Validated in full on the server, so it travels unparsed. */
export const scriptSave = scriptRef.extend({ script: z.unknown() });
