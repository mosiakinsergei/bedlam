/**
 * Moving and resizing the built slot's elements on the preview (Slot Lab's
 * handles, 2026-10-25, ported): every element's placement in the format
 * being looked at, written to that format's entry so the other formats keep
 * theirs. Pure; the editor's overlay feeds it pointer moves.
 */
import { type Guide, type SnapRules, snapMove, snapResize } from "../snap";
import { placeFor } from "./engine/spec";
import type { SlotPlaceFormat as SlotFormat } from "./formats";
import { HUD_LABELS, hudPlace } from "./hud";
import type { SceneSpec } from "./schema";

export type PlaceKey =
	| "logo"
	| "slot"
	| "title"
	| "plaque"
	| "counter"
	| "header";
/** An element on the preview: a place key, `char:<index>`, or `hud:<index>` (the game's own UI). */
export type ElementKey = PlaceKey | `char:${number}` | `hud:${number}`;
export type CharPlacement = { x: number; y: number; height: number };
export type Placement = { dx: number; dy: number; scale: number };
export type AnyPlacement = CharPlacement | Placement;
/** Canvas fractions (0..1). */
export type Box = { x0: number; y0: number; x1: number; y1: number };

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const r3 = (v: number) => Math.round(v * 1000) / 1000;
export const isChar = (key: ElementKey): key is `char:${number}` =>
	key.startsWith("char:");
export const isHud = (key: ElementKey): key is `hud:${number}` =>
	key.startsWith("hud:");
const hudOf = (spec: SceneSpec, key: `hud:${number}`) =>
	spec.hud[Number(key.slice(4))];

/** What each element is called on the preview. */
export function elementLabel(spec: SceneSpec, key: ElementKey) {
	if (isHud(key)) {
		const el = hudOf(spec, key);
		return el ? HUD_LABELS[el.kind] : "Game UI";
	}
	if (isChar(key)) {
		const id = spec.characters[Number(key.slice(5))]?.id ?? "";
		return `Character ${(id.split("/").pop() ?? id).replace(/\.(png|gif|frames)$/i, "")}`;
	}
	return {
		logo: "Game logo",
		slot: "Slot",
		title: "Win title",
		plaque: "Plaque and amount",
		counter: "Counters",
		header: "Header characters",
	}[key];
}

/**
 * Topmost first, as the scene stacks them (Slot Lab's hit order). The slot
 * itself comes last: it is the largest box, so everything on it stays
 * reachable. Only Slot Lab moves it: in an ad the reels fit the ad's slot
 * box, which the video editor places (owner, 2026-10-26).
 */
export function hitOrder(spec: SceneSpec): ElementKey[] {
	const chars = (layer: string) =>
		spec.characters.flatMap((c, i) =>
			c.layer === layer ? [`char:${i}` as const] : [],
		);
	return [
		...chars("over-win"),
		"title",
		"plaque",
		...chars("over-reels"),
		"counter",
		...spec.hud.flatMap((h, i) => (h.on ? [`hud:${i}` as const] : [])),
		"logo",
		"header",
		...chars("behind-reels"),
		"slot",
	];
}

/** The placement now in a format: a character's {x, y, height} where the engine put it, else place's {dx, dy, scale}. */
export function placementOf(
	spec: SceneSpec,
	key: ElementKey,
	format: SlotFormat,
	charPlace: (CharPlacement | undefined)[],
): AnyPlacement {
	if (isHud(key)) {
		const el = hudOf(spec, key);
		return el ? hudPlace(el, format) : { dx: 0, dy: 0, scale: 1 };
	}
	if (isChar(key)) {
		const i = Number(key.slice(5));
		const cp = charPlace[i];
		return cp
			? { x: cp.x, y: cp.y, height: cp.height }
			: { x: 0.5, y: 1, height: spec.characters[i]?.height ?? 0.6 };
	}
	return placeFor(spec.place[key], format);
}

export function clampPlacement(key: ElementKey, p: AnyPlacement): AnyPlacement {
	if (isChar(key)) {
		const c = p as CharPlacement;
		return {
			x: clamp(c.x, -0.25, 1.25),
			y: clamp(c.y, -0.25, 1.25),
			height: clamp(c.height, 0.1, 1.6),
		};
	}
	const q = p as Placement;
	return {
		dx: clamp(q.dx, -1, 1),
		dy: clamp(q.dy, -1, 1),
		scale: clamp(q.scale, 0.2, 3),
	};
}

/** A copy of the spec with the element placed at p in this format only. */
export function withPlacement(
	spec: SceneSpec,
	key: ElementKey,
	p: AnyPlacement,
	format: SlotFormat,
): SceneSpec {
	const s = structuredClone(spec);
	if (isHud(key)) {
		const q = p as Placement;
		const el = hudOf(s, key);
		if (el)
			el.formats = {
				...el.formats,
				[format]: { dx: r3(q.dx), dy: r3(q.dy), scale: r3(q.scale) },
			};
		return s;
	}
	if (isChar(key)) {
		const c = p as CharPlacement;
		const ch = s.characters[Number(key.slice(5))];
		if (ch)
			ch.formats = {
				...ch.formats,
				[format]: { x: r3(c.x), y: r3(c.y), height: r3(c.height) },
			};
	} else {
		const q = p as Placement;
		const o = s.place[key];
		o.formats = {
			...o.formats,
			[format]: { dx: r3(q.dx), dy: r3(q.dy), scale: r3(q.scale) },
		};
	}
	return s;
}

/** Whether the element has its own placement in this format. */
export function hasPlacement(
	spec: SceneSpec,
	key: ElementKey,
	format: SlotFormat,
) {
	const target = isHud(key)
		? hudOf(spec, key)
		: isChar(key)
			? spec.characters[Number(key.slice(5))]
			: spec.place[key];
	return Boolean(
		(target?.formats as Record<string, unknown> | undefined)?.[format],
	);
}

/**
 * A placement made on a video: Reels and Stories share the 9:16
 * composition, so before the first move on Reels, Stories is given the
 * placement it shows now and stays where it is (owner, 2026-11-10).
 */
export function withVideoPlacement(
	spec: SceneSpec,
	key: ElementKey,
	p: AnyPlacement,
	format: SlotFormat,
	charPlace: (CharPlacement | undefined)[],
): SceneSpec {
	const kept =
		format === "9:16" && !hasPlacement(spec, key, "stories")
			? withPlacement(
					spec,
					key,
					placementOf(spec, key, "stories", charPlace),
					"stories",
				)
			: spec;
	return withPlacement(kept, key, p, format);
}

/** Back to the automatic spot and size in this format. */
export function resetPlacement(
	spec: SceneSpec,
	key: ElementKey,
	format: SlotFormat,
): SceneSpec {
	const s = structuredClone(spec);
	const target = isHud(key)
		? hudOf(s, key)
		: isChar(key)
			? s.characters[Number(key.slice(5))]
			: s.place[key];
	if (target?.formats) delete target.formats[format];
	return s;
}

/**
 * A drag on the preview turned into a placement: move by the pointer's shift,
 * or resize from a corner about the opposite one (aspect kept). Fractions of
 * the canvas in, placement out; `mps` is master pixels per canvas fraction
 * and `frame` the visible frame's size in master pixels.
 */
export function dragPlacement(input: {
	key: ElementKey;
	spec: SceneSpec;
	start: AnyPlacement;
	box: Box;
	from: { x: number; y: number };
	to: { x: number; y: number };
	/** 0..3 from the top-left, clockwise; null: a move. */
	corner: number | null;
	mps: { x: number; y: number };
	frame: { w: number; h: number };
	/** Canvas size in pixels, for the aspect of a resize. */
	canvas: { w: number; h: number };
}): AnyPlacement {
	const { box: b, from, to, mps, frame } = input;
	let ratio = 1;
	let cdx = to.x - from.x;
	let cdy = to.y - from.y;
	if (input.corner !== null) {
		const cs = [
			[b.x0, b.y0],
			[b.x1, b.y0],
			[b.x1, b.y1],
			[b.x0, b.y1],
		];
		const c0 = cs[input.corner];
		const opp = cs[(input.corner + 2) % 4];
		const vx = (c0[0] - opp[0]) * input.canvas.w;
		const vy = (c0[1] - opp[1]) * input.canvas.h;
		const px = (to.x - opp[0]) * input.canvas.w;
		const py = (to.y - opp[1]) * input.canvas.h;
		ratio = clamp(
			(px * vx + py * vy) / Math.max(1, vx * vx + vy * vy),
			0.15,
			6,
		);
		const cx0 = (b.x0 + b.x1) / 2;
		const cy0 = (b.y0 + b.y1) / 2;
		cdx = opp[0] + (cx0 - opp[0]) * ratio - cx0;
		cdy = opp[1] + (cy0 - opp[1]) * ratio - cy0;
	}
	// canvas fractions -> master px -> fractions of the visible frame
	const mx = (cdx * mps.x) / frame.w;
	const my = (cdy * mps.y) / frame.h;
	if (isChar(input.key)) {
		const s = input.start as CharPlacement;
		const ch = input.spec.characters[Number(input.key.slice(5))];
		// the anchor moves with the box: its centre, or its bottom edge
		const bh = ((b.y1 - b.y0) * mps.y) / frame.h;
		const ay = ch?.anchor === "center" ? 0 : (bh / 2) * (ratio - 1);
		return clampPlacement(input.key, {
			x: s.x + mx,
			y: s.y + my + ay,
			height: s.height * ratio,
		});
	}
	const s = input.start as Placement;
	return clampPlacement(input.key, {
		dx: s.dx + mx,
		dy: s.dy + my,
		scale: s.scale * ratio,
	});
}

/**
 * A drag that snaps (owner, 2026-10-25): a move snaps the box's edges or
 * centre to the rules' lines, else to the grid; a resize snaps the moving
 * corner. Returns the placement and the guides to draw. Without `snap` it is
 * `dragPlacement`.
 */
export function snapDragPlacement(
	input: Parameters<typeof dragPlacement>[0] & { snap: SnapRules | null },
): { placement: AnyPlacement; guides: Guide[] } {
	const { snap, ...drag } = input;
	if (!snap) return { placement: dragPlacement(drag), guides: [] };
	const { box: b, from, to } = drag;
	if (drag.corner === null) {
		const s = snapMove(b, { x: to.x - from.x, y: to.y - from.y }, snap);
		return {
			placement: dragPlacement({
				...drag,
				to: { x: from.x + s.x, y: from.y + s.y },
			}),
			guides: s.guides,
		};
	}
	const cs = [
		{ x: b.x0, y: b.y0 },
		{ x: b.x1, y: b.y0 },
		{ x: b.x1, y: b.y1 },
		{ x: b.x0, y: b.y1 },
	];
	const corner = cs[drag.corner];
	const fixed = cs[(drag.corner + 2) % 4];
	// The ratio dragPlacement would take: the pointer projected on the diagonal.
	const vx = (corner.x - fixed.x) * drag.canvas.w;
	const vy = (corner.y - fixed.y) * drag.canvas.h;
	const px = (to.x - fixed.x) * drag.canvas.w;
	const py = (to.y - fixed.y) * drag.canvas.h;
	const ratio = (px * vx + py * vy) / Math.max(1, vx * vx + vy * vy);
	const s = snapResize({ fixed, corner, ratio, rules: snap, range: [0.15, 6] });
	return {
		placement: dragPlacement({
			...drag,
			to: {
				x: fixed.x + (corner.x - fixed.x) * s.ratio,
				y: fixed.y + (corner.y - fixed.y) * s.ratio,
			},
		}),
		guides: s.guides,
	};
}
