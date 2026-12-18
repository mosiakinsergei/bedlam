import {
	closingCopyOf,
	type FormatId,
	type Rect,
	type RenderFormat,
	type RenderProps,
	tweaksOf,
} from "./types";

/**
 * Where each element sits per format, in canvas pixels. Text and logos stay
 * inside the channel's safe zones; the game frame and backgrounds may bleed
 * past them, as in Betinia's reference ads.
 */
export interface Layout {
	logo: Rect;
	stage: Rect;
	headline: Rect;
	/** Packshot: game logo and closing line. */
	packLogo: Rect;
	packHeadline: Rect;
	disclaimer: Rect;
	/**
	 * Where the character art goes. `null`: full-bleed, cropped around the
	 * character's head. A rect (wide formats): the art covers that column,
	 * cropped around the head, and fades into a blurred copy at its inner
	 * edge, so the copy column beside it stays clean.
	 */
	hero: Rect | null;
	/** Where the slot plays: the stage, sized and moved by the person. */
	slot: Rect;
}

const LAYOUTS: Record<FormatId, Omit<Layout, "disclaimer" | "slot">> = {
	square: {
		logo: [390, 28, 300, 105],
		stage: [60, 135, 960, 600],
		headline: [135, 745, 810, 195],
		packLogo: [190, 370, 700, 370],
		packHeadline: [135, 735, 810, 205],
		hero: null,
	},
	portrait: {
		logo: [390, 150, 300, 105],
		stage: [30, 270, 1020, 660],
		headline: [80, 945, 920, 260],
		packLogo: [170, 420, 740, 470],
		packHeadline: [80, 905, 920, 300],
		hero: null,
	},
	reels: {
		logo: [390, 175, 300, 110],
		stage: [20, 300, 1040, 715],
		headline: [170, 1025, 740, 385],
		packLogo: [140, 540, 800, 460],
		packHeadline: [170, 1030, 740, 380],
		hero: null,
	},
	stories: {
		logo: [390, 175, 300, 110],
		stage: [20, 380, 1040, 715],
		headline: [90, 1115, 900, 400],
		packLogo: [140, 610, 800, 500],
		packHeadline: [90, 1120, 900, 400],
		hero: null,
	},
	// As the designers' wide ads: art and slot on the left, the brand logo
	// and copy in a column on the right above the disclaimer.
	landscape: {
		logo: [690, 128, 320, 95],
		stage: [18, 26, 530, 576],
		headline: [568, 236, 600, 210],
		packLogo: [60, 290, 470, 310],
		packHeadline: [568, 236, 600, 210],
		hero: [0, 0, 640, 628],
	},
	// YouTube in-stream (PGM): the wide layout above at 1920x1080, kept
	// inside the band between the player's corner chips and the disclaimer.
	youtube: {
		logo: [1104, 200, 512, 150],
		stage: [30, 45, 850, 990],
		headline: [910, 380, 960, 340],
		packLogo: [96, 300, 750, 520],
		packHeadline: [910, 380, 960, 340],
		hero: [0, 0, 1024, 1080],
	},
};

/**
 * The disclaimer's box: the format's own, else the bottom of the first safe
 * area (OSMM Stories and the PSMM posts, whose disclaimer may sit anywhere
 * inside the safe zone).
 */
export function disclaimerBox(format: RenderFormat): Rect {
	if (format.disclaimer) return format.disclaimer;
	const [x, y, w, h] = format.safe[0];
	return [x + 40, y + h - 135, w - 80, 135];
}

/**
 * The rows text and logos may use: from the top of the safe area down to
 * the disclaimer, or to the bottom of the safe area when the disclaimer
 * sits below it (PSMM Stories' red band).
 */
export function zoneBand(format: RenderFormat): [top: number, bottom: number] {
	const top = Math.min(...format.safe.map((r) => r[1]));
	const safeBottom = Math.max(...format.safe.map((r) => r[1] + r[3]));
	const disclaimer = disclaimerBox(format)[1];
	return [
		top,
		disclaimer > top ? Math.min(safeBottom, disclaimer) : safeBottom,
	];
}

/**
 * `r` kept inside the band. Text (`clip`) loses what runs past it, as long
 * as most of it stays, since text shrinks to its box; pictures (`move`)
 * move in whole, shrinking only when taller than the band.
 */
export function fitToBand(
	[x, y, w, h]: Rect,
	[top, bottom]: [number, number],
	mode: "move" | "clip",
): Rect {
	if (y >= top && y + h <= bottom) return [x, y, w, h];
	if (mode === "clip") {
		const y0 = Math.max(y, top);
		const y1 = Math.min(y + h, bottom);
		if (y1 - y0 >= h * 0.6) return [x, y0, w, y1 - y0];
	}
	const height = Math.min(h, bottom - top);
	return [x, Math.min(Math.max(y, top), bottom - height), w, height];
}

/**
 * With a warning box the rows above it are fewer than the template was drawn
 * for: every box keeps its place in proportion, squeezed towards the top of
 * the band, so nothing overlaps. Without one, boxes stay as they are.
 */
export function squeezeFor(format: RenderFormat): (r: Rect) => Rect {
	const was = format.warning?.band;
	if (!was) return (r) => r;
	const [top, bottom] = zoneBand(format);
	const k = (bottom - top) / Math.max(1, was[1] - was[0]);
	if (k >= 1) return (r) => r;
	return ([x, y, w, h]) => [x, top + (y - was[0]) * k, w, h * k];
}

export function layoutFor(format: RenderFormat): Layout {
	const squeeze = squeezeFor(format);
	const base = LAYOUTS[format.id];
	const band = zoneBand(format);
	const stage = squeeze(base.stage);
	return {
		...base,
		stage,
		logo: fitToBand(squeeze(base.logo), band, "move"),
		headline: fitToBand(squeeze(base.headline), band, "clip"),
		packLogo: fitToBand(squeeze(base.packLogo), band, "move"),
		packHeadline: fitToBand(squeeze(base.packHeadline), band, "clip"),
		slot: stage,
		disclaimer: disclaimerBox(format),
	};
}

/** The format's layout with the person's size and position tweaks applied. */
export function layoutOf(props: RenderProps): Layout {
	const t = tweaksOf(props);
	const closing = closingCopyOf(props);
	const base = layoutFor(props.format);
	const { width: w, height: h } = props.format;
	const move = (r: Rect, x: number, y: number): Rect =>
		x || y ? [r[0] + x * w, r[1] + y * h, r[2], r[3]] : r;
	return {
		...base,
		logo: move(scaleRect(base.logo, t.logoSize), t.logoX, t.logoY),
		headline: move(scaleRect(base.headline, t.textSize), t.textX, t.textY),
		packHeadline: move(
			scaleRect(base.packHeadline, closing.size),
			closing.x,
			closing.y,
		),
		packLogo: move(scaleRect(base.packLogo, t.packLogoSize), t.packX, t.packY),
		slot: move(scaleRect(base.stage, t.slotSize), t.slotX, t.slotY),
	};
}

/** `r` scaled by `k` about its centre. */
export function scaleRect([x, y, w, h]: Rect, k: number): Rect {
	if (k === 1) return [x, y, w, h];
	return [x + (w * (1 - k)) / 2, y + (h * (1 - k)) / 2, w * k, h * k];
}

/** Largest box with the given aspect ratio centred inside `r`. */
export function contain(r: Rect, aspect: number): Rect {
	const [x, y, w, h] = r;
	const width = Math.min(w, h * aspect);
	const height = width / aspect;
	return [x + (w - width) / 2, y + (h - height) / 2, width, height];
}

export const box = (r: Rect) =>
	({
		position: "absolute",
		left: r[0],
		top: r[1],
		width: r[2],
		height: r[3],
	}) as const;

/**
 * Full-bleed placement of a `w`×`h` image on a `W`×`H` canvas, shifted so the
 * point `focus` (fractions of the image) lands at `anchor` (fractions of the
 * canvas) without uncovering an edge. Also returns where that point ends up.
 */
export function focusCover(
	w: number,
	h: number,
	W: number,
	H: number,
	focus: [number, number],
	anchor: [number, number] = [0.5, 0.36],
) {
	const s = Math.max(W / w, H / h);
	const dw = w * s;
	const dh = h * s;
	const left = Math.min(0, Math.max(W - dw, anchor[0] * W - focus[0] * dw));
	const top = Math.min(0, Math.max(H - dh, anchor[1] * H - focus[1] * dh));
	return {
		rect: [left, top, dw, dh] as Rect,
		point: [left + focus[0] * dw, top + focus[1] * dh] as [number, number],
	};
}

/**
 * A placed image moved and sized by a person: `scale` around `head` (so the
 * character stays where it was), then moved by `x`/`y` shares of the canvas,
 * over `frame` (the canvas, or the column it covers in wide formats). It
 * moves freely both ways, uncovering an edge if the person wants
 * (owner, 2026-10-26: an image as tall as the frame couldn't move up or
 * down at all), but keeps at least a quarter of the frame covered.
 * At scale 1 with no move it is the placement as it was.
 */
export function adjustPlacement(
	rect: Rect,
	head: [number, number],
	frame: Rect,
	canvas: [number, number],
	move: { x: number; y: number; scale: number },
): { rect: Rect; head: [number, number] } {
	if (move.scale === 1 && move.x === 0 && move.y === 0) return { rect, head };
	const [hx, hy] = head;
	const w = rect[2] * move.scale;
	const h = rect[3] * move.scale;
	const axis = (at: number, size: number, start: number, length: number) => {
		const keep = Math.min(size, length) / 4;
		const lo = start + keep - size;
		const hi = start + length - keep;
		return Math.min(hi, Math.max(lo, at));
	};
	const x = axis(
		hx - (hx - rect[0]) * move.scale + move.x * canvas[0],
		w,
		frame[0],
		frame[2],
	);
	const y = axis(
		hy - (hy - rect[1]) * move.scale + move.y * canvas[1],
		h,
		frame[1],
		frame[3],
	);
	// The head keeps its place in the image.
	return {
		rect: [x, y, w, h],
		head: [
			x + ((hx - rect[0]) / rect[2]) * w,
			y + ((hy - rect[1]) / rect[3]) * h,
		],
	};
}
