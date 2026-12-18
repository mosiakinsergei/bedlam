/**
 * Snapping for every move and resize on a preview (owner, 2026-10-25: "snap
 * to grid/center functionality, not just freely move them around"). Pure,
 * in shares of the canvas (0..1), so the slot builder and the working
 * area's ad handles snap the same way.
 *
 * A dragged box snaps one of its edges or its centre to a target line (the
 * canvas edges and centre lines, the safe zones' edges, the other elements'
 * edges and centres) when it comes within `near`; otherwise it lands on the
 * grid. Each axis snaps on its own, and the lines it snapped to come back
 * as guides to draw.
 */

/** A box in shares of the canvas. */
export type Box = { x0: number; y0: number; x1: number; y1: number };
export type Guide = { axis: "x" | "y"; at: number };
export type Point = { x: number; y: number };

export interface SnapRules {
	/** Lines to snap to, per axis. */
	targets: { x: number[]; y: number[] };
	/** The grid's step per axis; null: no grid. */
	grid: Point | null;
	/** How close counts as touching a line, per axis. */
	near: Point;
}

/** Every drag lands on a grid of this many canvas pixels (the slot builder and the ad's handles). */
export const GRID_PX = 8;
/** How close, in screen pixels, counts as touching a line. */
export const NEAR_PX = 6;

/** Shares of the canvas a grid of `px` canvas pixels is. */
export const gridOf = (px: number, width: number, height: number): Point => ({
	x: px / width,
	y: px / height,
});

/** The canvas's edges and centre lines, the safe zones' edges and the other elements' edges and centres. */
export function snapTargets({
	safe = [],
	others = [],
}: {
	safe?: Box[];
	others?: Box[];
}): SnapRules["targets"] {
	const x = [0, 0.5, 1];
	const y = [0, 0.5, 1];
	for (const b of safe) {
		x.push(b.x0, b.x1);
		y.push(b.y0, b.y1);
	}
	for (const b of others) {
		x.push(b.x0, (b.x0 + b.x1) / 2, b.x1);
		y.push(b.y0, (b.y0 + b.y1) / 2, b.y1);
	}
	const unique = (list: number[]) =>
		[...new Set(list.map((v) => Math.round(v * 1e5) / 1e5))].sort(
			(a, b) => a - b,
		);
	return { x: unique(x), y: unique(y) };
}

/** A rect in canvas pixels ([x, y, w, h]) as a box in shares. */
export const boxOfRect = (
	[x, y, w, h]: readonly number[],
	width: number,
	height: number,
): Box => ({
	x0: x / width,
	y0: y / height,
	x1: (x + w) / width,
	y1: (y + h) / height,
});

const EPS = 1e-6;

/**
 * One axis of a move: the shift that puts one of `anchors` (edge, centre,
 * edge, after moving by `d`) on a target, else the first anchor on the grid.
 */
function snapShift(
	anchors: number[],
	d: number,
	targets: number[],
	grid: number | null,
	near: number,
): { d: number; at: number[] } {
	let best: { gap: number; shift: number } | null = null;
	for (const a of anchors)
		for (const t of targets) {
			const gap = Math.abs(t - (a + d));
			if (gap <= near && (!best || gap < best.gap - EPS))
				best = { gap, shift: t - (a + d) };
		}
	if (best) {
		const moved = d + best.shift;
		// Every line an anchor now sits on is a guide (an edge and a centre can both touch).
		const at = targets.filter((t) =>
			anchors.some((a) => Math.abs(a + moved - t) < EPS),
		);
		return { d: moved, at };
	}
	if (grid) {
		const a = anchors[0] + d;
		return { d: d + Math.round(a / grid) * grid - a, at: [] };
	}
	return { d, at: [] };
}

/** A box moved by `d`, snapped: the shift to apply and the guides to draw. */
export function snapMove(
	box: Box,
	d: Point,
	rules: SnapRules,
): Point & { guides: Guide[] } {
	const sx = snapShift(
		[box.x0, (box.x0 + box.x1) / 2, box.x1],
		d.x,
		rules.targets.x,
		rules.grid?.x ?? null,
		rules.near.x,
	);
	const sy = snapShift(
		[box.y0, (box.y0 + box.y1) / 2, box.y1],
		d.y,
		rules.targets.y,
		rules.grid?.y ?? null,
		rules.near.y,
	);
	return {
		x: sx.d,
		y: sy.d,
		guides: [
			...sx.at.map((at) => ({ axis: "x" as const, at })),
			...sy.at.map((at) => ({ axis: "y" as const, at })),
		],
	};
}

/**
 * A resize with the shape kept: `corner` moves away from `fixed` (the
 * opposite corner, or the centre for a resize about the centre) by `ratio`.
 * The moving corner snaps on whichever axis is nearer a target, else its x
 * lands on the grid.
 */
export function snapResize(input: {
	fixed: Point;
	corner: Point;
	ratio: number;
	rules: SnapRules;
	/** Smallest and largest ratio allowed. */
	range?: [number, number];
}): { ratio: number; guides: Guide[] } {
	const { fixed, corner, ratio, rules } = input;
	const [lo, hi] = input.range ?? [0.05, 20];
	const span = { x: corner.x - fixed.x, y: corner.y - fixed.y };
	let best: { gap: number; ratio: number; guide: Guide } | null = null;
	for (const axis of ["x", "y"] as const) {
		if (Math.abs(span[axis]) < EPS) continue;
		const p = fixed[axis] + span[axis] * ratio;
		for (const t of rules.targets[axis]) {
			const r = (t - fixed[axis]) / span[axis];
			// Normalised by `near`, so the two axes compare fairly.
			const gap = Math.abs(t - p) / rules.near[axis];
			if (gap <= 1 && r >= lo && r <= hi && (!best || gap < best.gap))
				best = { gap, ratio: r, guide: { axis, at: t } };
		}
	}
	if (best) return { ratio: best.ratio, guides: [best.guide] };
	const axis = Math.abs(span.x) >= Math.abs(span.y) ? "x" : "y";
	const g = rules.grid?.[axis];
	if (g && Math.abs(span[axis]) > EPS) {
		const p = fixed[axis] + span[axis] * ratio;
		const r = (Math.round(p / g) * g - fixed[axis]) / span[axis];
		if (r >= lo && r <= hi) return { ratio: r, guides: [] };
	}
	return { ratio, guides: [] };
}

/**
 * The modifier that turns snapping off for one drag: ⌥ Option on a Mac,
 * Alt elsewhere (the same key).
 */
export const FREE_MOVE_KEY = "altKey" as const;
