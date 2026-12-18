/**
 * A game's own UI around the reels (owner, 2026-10-25: "needs to be done for
 * all games"): jackpot plates, multiplier ladders, ways counters, progress
 * meters, feature pots and win-screen frames. Each game's list is its own,
 * written from its facts and reference stills (CLAUDE.md: a game's slot
 * treatment is never a template forced on every game); the kinds are a
 * closed set the engine knows how to draw in the game's look.
 *
 * Pure: the schema, the lenient normaliser the spec validator calls, and
 * what each element shows at a moment of the timeline.
 */
import { z } from "zod";

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const num = (min: number, max: number) => z.number().min(min).max(max);
const FORMATS = ["9:16", "4:5", "1:1", "16:9", "stories"] as const;

const placeShape = {
	dx: num(-1, 1),
	dy: num(-1, 1),
	scale: num(0.2, 3),
};

/** What moves an element along: each landed cascade, each spin, or each win. */
export const HUD_ADVANCE = ["cascade", "spin", "win"] as const;
/** Where it sits by default, around the slot. */
export const HUD_AT = [
	"above",
	"below",
	"left",
	"right",
	"top-left",
	"top-right",
] as const;

const common = {
	/** Stable within the game's list, so placements and toggles survive edits. */
	id: z.string().min(1).max(24),
	/** Shown in the video (on by default, owner 2026-10-25). */
	on: z.boolean().default(true),
	at: z.enum(HUD_AT).default("above"),
	dx: placeShape.dx.default(0),
	dy: placeShape.dy.default(0),
	scale: placeShape.scale.default(1),
	formats: z
		.partialRecord(z.enum(FORMATS), z.object(placeShape).partial())
		.default({}),
};

export const hudElement = z.discriminatedUnion("kind", [
	z.object({
		kind: z.literal("jackpots"),
		...common,
		items: z
			.array(
				z.object({
					label: z.string().min(1).max(14),
					/** In the campaign's money; null: the label alone. */
					value: num(0, 1e9).nullable().default(null),
					color: hex.default("#7a2bd6"),
				}),
			)
			.min(1)
			.max(6),
		/** Side by side, or one above the other. */
		layout: z.enum(["row", "stack"]).default("row"),
		/** A catalog element drawn as each plate; null: drawn in the game's look. */
		art: z.string().nullable().default(null),
	}),
	z.object({
		kind: z.literal("multiplier"),
		...common,
		steps: z.array(num(1, 1000)).min(2).max(10),
		advance: z.enum(HUD_ADVANCE).default("cascade"),
	}),
	z.object({
		kind: z.literal("ways"),
		...common,
		value: z.number().int().min(1).max(1e6),
		label: z.string().max(12).default("WAYS"),
		/** Counts the rows of each spin (Megaways, splits) instead of `value`. */
		grows: z.boolean().default(false),
	}),
	z.object({
		kind: z.literal("meter"),
		...common,
		label: z.string().max(20).default(""),
		segments: z.number().int().min(2).max(12),
		start: z.number().int().min(0).max(12).default(0),
		advance: z.enum(HUD_ADVANCE).default("cascade"),
		/** Catalog elements shown on the segments (Ding Dong Death's character discs). */
		icons: z.array(z.string()).max(12).default([]),
	}),
	z.object({
		kind: z.literal("pots"),
		...common,
		items: z
			.array(z.object({ label: z.string().max(16), color: hex }))
			.min(1)
			.max(5),
		advance: z.enum(HUD_ADVANCE).default("spin"),
	}),
	z.object({
		kind: z.literal("winFrame"),
		...common,
		/** A win-screen element drawn behind the title while the win shows. */
		art: z.string(),
	}),
]);
export type HudElement = z.infer<typeof hudElement>;
export type HudKind = HudElement["kind"];
export const hudList = z.array(hudElement).max(10);

/** What the builder calls each kind. */
export const HUD_LABELS: Record<HudKind, string> = {
	jackpots: "Jackpots",
	multiplier: "Multiplier ladder",
	ways: "Ways",
	meter: "Meter",
	pots: "Feature pots",
	winFrame: "Win-screen frame",
};

/**
 * The spec's `hud`, checked: a spec that never had one takes the game's own
 * list (on by default); elements that don't fit the schema, or point at art
 * the game doesn't have, are dropped or cleared and reported.
 */
export function normHud(
	raw: unknown,
	ctx: { hud?: unknown; elements?: string[] | null },
	errors: string[],
): HudElement[] {
	const input = raw === undefined ? (ctx.hud ?? []) : raw;
	if (!Array.isArray(input)) {
		errors.push("hud: must be a list of the game's UI elements");
		return [];
	}
	const has = (id: string) => !ctx.elements || ctx.elements.includes(id);
	const seen = new Set<string>();
	const out: HudElement[] = [];
	input.slice(0, 10).forEach((item, i) => {
		const parsed = hudElement.safeParse(item);
		if (!parsed.success) {
			const issue = parsed.error.issues[0];
			errors.push(
				`hud[${i}]${issue?.path.length ? `.${issue.path.join(".")}` : ""}: ${issue?.message ?? "invalid"} (dropped)`,
			);
			return;
		}
		const el = parsed.data;
		if (seen.has(el.id)) {
			errors.push(`hud[${i}].id: "${el.id}" is used twice (dropped)`);
			return;
		}
		if (el.kind === "winFrame" && !has(el.art)) {
			errors.push(`hud[${i}].art: the game has no "${el.art}" (dropped)`);
			return;
		}
		if (el.kind === "jackpots" && el.art && !has(el.art)) {
			errors.push(`hud[${i}].art: the game has no "${el.art}" (cleared)`);
			el.art = null;
		}
		if (el.kind === "meter")
			el.icons = el.icons.filter((id) => {
				const ok = has(id);
				if (!ok) errors.push(`hud[${i}].icons: the game has no "${id}"`);
				return ok;
			});
		seen.add(el.id);
		out.push(el);
	});
	if (input.length > 10) errors.push("hud: at most 10 elements (rest dropped)");
	return out;
}

type Phase = { kind: string; i?: number; t0: number; t1: number };
type SpinLike = {
	cascade?: boolean;
	win?: unknown;
	reelRows?: number[] | null;
};
type SpecLike = {
	grid: { cols: number; rows: number; reelRows: number[] | null };
	spins: SpinLike[];
};

/**
 * How far an element has moved along at time t: the cascades landed in the
 * current chain (a fresh spin starts it again), the spins landed, or the
 * winning spins landed.
 */
export function advanced(
	spec: SpecLike,
	phases: Phase[],
	t: number,
	advance: (typeof HUD_ADVANCE)[number],
): number {
	const landed = phases
		.filter((p) => p.kind === "spin" && p.i !== undefined && t >= p.t1)
		.map((p) => p.i as number);
	if (advance === "spin") return landed.length;
	if (advance === "win")
		return landed.filter((i) => spec.spins[i]?.win !== "none").length;
	let n = 0;
	for (let k = landed.length - 1; k >= 0; k--) {
		if (!spec.spins[landed[k]]?.cascade) break;
		n++;
	}
	return n;
}

/** The spin on screen at t (the last one started), or -1 before the first. */
export function spinAt(phases: Phase[], t: number): number {
	let i = -1;
	for (const p of phases)
		if (p.kind === "spin" && p.i !== undefined && t >= p.t0) i = p.i;
	return i;
}

/** The ways a spin shows: each reel's rows multiplied (Megaways, splits). */
export function waysOf(spec: SpecLike, spin: number): number {
	const rr = spec.spins[spin]?.reelRows ?? spec.grid.reelRows;
	if (rr) return rr.reduce((a, b) => a * b, 1);
	return spec.grid.rows ** spec.grid.cols;
}

/** What an element shows at t: the lit step, the filled segments, the ways. */
export function hudValue(
	el: HudElement,
	spec: SpecLike,
	phases: Phase[],
	t: number,
): { lit: number; filled: number; ways: number } {
	const adv = "advance" in el ? advanced(spec, phases, t, el.advance) : 0;
	switch (el.kind) {
		case "multiplier":
			return { lit: Math.min(el.steps.length - 1, adv), filled: 0, ways: 0 };
		case "meter":
			return {
				lit: 0,
				filled: Math.min(el.segments, el.start + adv),
				ways: 0,
			};
		case "pots":
			return { lit: adv % el.items.length, filled: adv, ways: 0 };
		case "ways":
			return {
				lit: 0,
				filled: 0,
				ways: el.grows
					? waysOf(spec, Math.max(0, spinAt(phases, t)))
					: el.value,
			};
		default:
			return { lit: 0, filled: 0, ways: 0 };
	}
}

/** The element's placement in a format: its own offset, or the format's. */
export function hudPlace(el: HudElement, format: string) {
	const all = el.formats as Record<string, Partial<typeof el>>;
	// Stories: its own placement on top of the 9:16 composition's.
	const f =
		format === "stories"
			? { ...all["9:16"], ...all.stories }
			: (all[format] ?? {});
	return {
		dx: f.dx ?? el.dx,
		dy: f.dy ?? el.dy,
		scale: f.scale ?? el.scale,
	};
}
