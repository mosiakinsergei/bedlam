import { z } from "zod";

/**
 * The per-game manifest the ad automation reads: what each library file
 * shows and how it may be used, and where the spins are in each video. Tags
 * come from fixed vocabularies so the script writer can only pick real
 * actions and real files.
 */

export const ASSET_ROLES = [
	"character",
	"symbol",
	"multiplier",
	"prop",
	"logo",
	"background",
	"frame",
	"win_screen",
	"panel",
	"key_art",
] as const;
export const ASSET_ROLE_LABELS: Record<(typeof ASSET_ROLES)[number], string> = {
	character: "Character",
	symbol: "Symbol",
	multiplier: "Multiplier",
	prop: "Prop",
	logo: "Logo",
	background: "Background",
	frame: "Reel frame",
	win_screen: "Win screen",
	panel: "UI panel",
	key_art: "Key art",
};
export const WIN_FONTS = ["rounded", "serif", "brand"] as const;
const colour = z
	.string()
	.trim()
	.regex(/^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/, "Use a hex colour like #FFD400");
/**
 * How the game itself draws win amounts, so the ad's win counter looks like
 * the game's and not the brand's: a bundled display font close to the game's
 * lettering ("rounded" for cartoon and candy, "serif" for myth and ancient
 * themes), its fill gradient top to bottom, outline and glow.
 */
export const winStyle = z.strictObject({
	font: z.enum(WIN_FONTS),
	gradient: z.array(colour).min(2).max(4),
	stroke: colour,
	glow: colour,
});
export type WinStyle = z.infer<typeof winStyle>;

export const SYMBOL_TIERS = ["high", "low", "special"] as const;
export const POSES = ["idle", "action", "portrait", "reveal"] as const;
export const FRAMINGS = ["full_body", "half_body", "head", "object"] as const;
export const USE_IN = [
	"hook",
	"gameplay_overlay",
	"win_module",
	"transition",
	"packshot",
] as const;
export const USE_IN_LABELS: Record<(typeof USE_IN)[number], string> = {
	hook: "Hook",
	gameplay_overlay: "Gameplay overlay",
	win_module: "Win module",
	transition: "Transition",
	packshot: "Packshot",
};
export const DEVICES = [
	"desktop",
	"mobile_landscape",
	"mobile_portrait",
] as const;
export const DEVICE_LABELS: Record<(typeof DEVICES)[number], string> = {
	desktop: "Desktop",
	mobile_landscape: "Mobile landscape",
	mobile_portrait: "Mobile portrait",
};
export const GAP_LEVELS = ["required", "recommended"] as const;

const slug = z
	.string()
	.trim()
	.regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "Use lowercase words joined by dashes");
const words = (max: number) =>
	z.array(z.string().trim().min(1).max(120)).max(max);
const id = z.string().trim().min(1).max(64);
/** Seconds from the start of the file, to the millisecond. */
const seconds = z
	.number()
	.min(0)
	.max(24 * 3600)
	.transform((v) => Math.round(v * 1000) / 1000);
const unique = <T>(list: T[]) => new Set(list).size === list.length;

export const manifestAsset = z.strictObject({
	assetId: id,
	/** The library filename, for people reading the JSON. */
	file: z.string().max(300),
	role: z.enum(ASSET_ROLES),
	subject: slug,
	tier: z.enum(SYMBOL_TIERS).optional(),
	pose: z.enum(POSES).optional(),
	framing: z.enum(FRAMINGS).optional(),
	alpha: z.boolean(),
	palette: words(4).min(1),
	can_do: words(12),
	must_not: words(12),
	use_in: z.array(z.enum(USE_IN)).max(USE_IN.length).refine(unique, "Repeated"),
	/** Multiplier value shown on the artwork. */
	value: z.number().positive().optional(),
	description: z.string().trim().min(1).max(1000),
	notes: z.string().trim().max(500).optional(),
});
export type ManifestAsset = z.infer<typeof manifestAsset>;

export const manifestWin = z.strictObject({
	/** The game starts presenting the win (lines, counter). */
	start: seconds,
	/** The counter reaches the final amount. */
	count_end: seconds,
	amount: z.number().positive(),
	bet: z.number().positive(),
	unit: z.enum(["coins", "currency"]),
});

export const manifestSegment = z
	.strictObject({
		start: seconds,
		end: seconds,
		quality: z.number().int().min(1).max(5),
		events: z.strictObject({
			spin_start: seconds,
			/** When each reel settles, left to right. */
			reel_stops: z.array(seconds).min(1).max(8),
			reels_stop: seconds,
			/** The stopped grid holds still between these two times. */
			still_grid: z.tuple([seconds, seconds]),
		}),
		win: manifestWin.optional(),
		notes: z.string().trim().max(500).optional(),
	})
	.superRefine((s, ctx) => {
		const e = s.events;
		const issue = (message: string) =>
			ctx.addIssue({ code: "custom", message });
		if (s.end <= s.start) issue("The segment must end after it starts.");
		if (e.spin_start < s.start) issue("The spin starts before the segment.");
		if (e.reel_stops.some((t) => t < e.spin_start))
			issue("A reel stops before the spin starts.");
		if (e.reels_stop !== Math.max(...e.reel_stops))
			issue("Reels stop must equal the last reel stop.");
		if (e.still_grid[0] < e.reels_stop || e.still_grid[1] <= e.still_grid[0])
			issue("The still grid must follow the last reel stop.");
		if (Math.max(e.still_grid[1], s.win?.count_end ?? 0) > s.end)
			issue("Events must fall inside the segment.");
		if (s.win && (s.win.start < e.reels_stop || s.win.count_end < s.win.start))
			issue("The win must start after the reels stop and count up after that.");
	});
export type ManifestSegment = z.infer<typeof manifestSegment>;

export const manifestMotion = z.strictObject({
	motionFileId: id,
	file: z.string().max(300),
	device: z.enum(DEVICES),
	width: z.number().int().positive(),
	height: z.number().int().positive(),
	fps: z.number().positive().max(240),
	duration: seconds,
	segments: z.array(manifestSegment).max(50),
	/** What must be cropped, masked or avoided when this footage is used. */
	cautions: z.array(z.string().trim().min(1).max(300)).max(10),
	/**
	 * The part of the frame ads show: x, y, width, height in pixels. Keeps
	 * the reels and game logo and leaves out balance bars and demo text.
	 * Without it the whole frame is shown.
	 */
	crop: z
		.tuple([
			z.number().int().min(0),
			z.number().int().min(0),
			z.number().int().positive(),
			z.number().int().positive(),
		])
		.optional(),
});
export type ManifestMotion = z.infer<typeof manifestMotion>;

/**
 * What the video models get to remake one game's reels: its empty frame,
 * symbols, look and win banners. Worked out from the game's assets for every
 * campaign; a stored one (game_slot_recipes) overrides that. A flat
 * recording needs no recipe: any video with a crop around its reels is
 * offered as it is.
 */
export const manifestSlot = z.strictObject({
	/** The game's empty reel frame (a transparent window for the reels). */
	frameAssetId: id.optional(),
	/** Cut-out symbols the models see as references, besides the frame. */
	elementAssetIds: z.array(id).max(8).refine(unique, "Repeated"),
	/** How this game shows its reels and wins, in plain words, for the models. */
	look: z.string().trim().max(1000),
	/** Win banners the game shows ("SENSATIONAL!"), removed where no win may show. */
	winWords: words(8),
});
export type ManifestSlot = z.infer<typeof manifestSlot>;

export const manifestGap = z.strictObject({
	item: z.string().trim().min(1).max(200),
	level: z.enum(GAP_LEVELS),
	note: z.string().trim().max(500),
});

export const manifestBody = z.strictObject({
	schema: z.literal(1),
	game: z.strictObject({
		slug,
		description: z.string().trim().min(1).max(1500),
		theme: words(6).min(1),
		mechanic: z.string().trim().min(1).max(300),
		features: words(12),
		max_win_x: z.number().positive().optional(),
		/** The pay order from the game's package (game.txt `paytable`). */
		paytable: z.string().trim().min(1).max(1500).optional(),
		default_treatment: z.string().trim().max(80).optional(),
		win_style: winStyle.optional(),
	}),
	assets: z.array(manifestAsset).max(500),
	motion: z.array(manifestMotion).max(100),
	gaps: z.array(manifestGap).max(50),
});
export type ManifestBody = z.infer<typeof manifestBody>;

export interface LibraryFiles {
	slug: string;
	assets: Map<string, { filename: string }>;
	motion: Map<string, { filename: string }>;
}

/**
 * Problems that block import and approval: entries for files that aren't
 * this game's, repeats, and timings past the end of the footage.
 */
export function manifestProblems(body: ManifestBody, files: LibraryFiles) {
	const problems: string[] = [];
	if (body.game.slug !== files.slug)
		problems.push(`The manifest is for ${body.game.slug}, not ${files.slug}.`);
	const seen = new Set<string>();
	for (const a of body.assets) {
		if (!files.assets.has(a.assetId))
			problems.push(`${a.file}: not one of this game's static assets.`);
		if (seen.has(a.assetId)) problems.push(`${a.file}: described twice.`);
		seen.add(a.assetId);
		if (a.role === "multiplier" && a.value === undefined)
			problems.push(`${a.file}: a multiplier needs its value.`);
	}
	const seenMotion = new Set<string>();
	for (const m of body.motion) {
		if (!files.motion.has(m.motionFileId))
			problems.push(`${m.file}: not one of this game's motion files.`);
		if (seenMotion.has(m.motionFileId))
			problems.push(`${m.file}: described twice.`);
		seenMotion.add(m.motionFileId);
		m.segments.forEach((s, i) => {
			if (s.end > m.duration + 0.05)
				problems.push(`${m.file}: segment ${i + 1} ends after the video.`);
		});
	}
	return problems;
}

/** Library files the manifest doesn't describe yet. Shown, but not blocking. */
export function undescribed(body: ManifestBody, files: LibraryFiles) {
	const assets = new Set(body.assets.map((a) => a.assetId));
	const motion = new Set(body.motion.map((m) => m.motionFileId));
	return [
		...[...files.assets].filter(([id]) => !assets.has(id)),
		...[...files.motion].filter(([id]) => !motion.has(id)),
	].map(([, f]) => f.filename);
}

export const manifestRef = z.object({
	id,
	revision: z.number().int().positive(),
});
/** The body is validated in full on the server, so it travels unparsed. */
export const manifestSave = manifestRef.extend({ body: z.unknown() });

/** Assets a stored slot recipe names that the approved manifest doesn't describe. */
export function slotProblems(slot: ManifestSlot, body: ManifestBody) {
	const problems: string[] = [];
	const described = new Map(body.assets.map((a) => [a.assetId, a]));
	if (slot.frameAssetId && !described.has(slot.frameAssetId))
		problems.push("The frame isn't a described asset of this game.");
	if (slot.elementAssetIds.some((id) => !described.has(id)))
		problems.push("A symbol isn't a described asset of this game.");
	return problems;
}
