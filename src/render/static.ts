import {
	disclaimerBox,
	fitToBand,
	scaleRect,
	squeezeFor,
	zoneBand,
} from "./layout";
import type { OfferLayout, OfferText } from "./offer";
import type { ResizeVideoProps } from "./ResizeVideo";
import type {
	FormatId,
	Rect,
	RenderFormat,
	RenderImage,
	RenderProps,
} from "./types";

/**
 * One static ad: the campaign's art covering the canvas, the brand logo, the
 * two copy lines in the brand's styles, and the market's disclaimer (with the
 * AI label when a person switched it on). Everything is resolved by the
 * Worker before rendering, as for the videos.
 */

/** The image model's size for the art. */
export const ART_SIZE = "1024x1536";
/**
 * YouTube 1920x1080 (the PGM version) uses the picked art expanded to 16:9:
 * the original pixels stay, the scene is painted out around them (fal.ai
 * Bria Expand), with the art at full height near the left. Older campaigns
 * have 1200x628 expansions (2400x1256), which still list and download.
 */
export const WIDE_CANVAS: [number, number] = [2560, 1440];
export const WIDE_ART_LEFT = 0.07;

// A type alias (not an interface) so Remotion accepts it as component props.
export type StaticProps = {
	format: RenderFormat;
	channel: RenderProps["channel"];
	brand: RenderProps["brand"];
	/** The picked art (its 16:9 expansion in YouTube, 1200x628 in older specs). */
	art: RenderImage;
	/** The game's logo, above the copy; null when the manifest has none. */
	gameLogo: RenderImage | null;
	/** First line (subline style), then second line (headline style). */
	copy: [string, string];
	/** PSMM: the welcome offer, drawn instead of the copy. */
	offer: {
		text: OfferText;
		layout: OfferLayout;
		/** The brand's free spins icon; specs from before it have none. */
		icon?: RenderImage | null;
	} | null;
	disclaimer: RenderProps["disclaimer"];
	/** The market's AI label image, or null when the campaign has it off. */
	aiLabel: RenderImage | null;
	/**
	 * A win amount over the art ("1 000 KR"), in the game's own win lettering;
	 * absent where the market shows no win or the person switched it off.
	 */
	win?: { text: string; winStyle?: RenderProps["game"]["winStyle"] } | null;
	tweaks?: Partial<StaticTweaks>;
	/**
	 * The Resizer's YouTube layout: a panel in the brand's colour down one
	 * side, over the art and under the logo, copy and disclaimer.
	 */
	panel?: AdPanel | null;
};

/**
 * A branded panel down one side of a wide ad (owner, 2026-11-10): the brand
 * logo, the copy or offer and the disclaimer sit on it, so the picture only
 * has to cover the other side (about 1:1 to 5:4, never a full 16:9). It
 * fades softly into the picture.
 */
export type AdPanel = {
	side: "left" | "right";
	/** Its share of the canvas width, to the middle of the fade. */
	width: number;
	/** The brand's panel colour (#rrggbb). */
	color: string;
};

export const PANEL = {
	min: 0.33,
	max: 0.5,
	step: 0.01,
	value: 0.4,
	/** The soft edge's width, as a share of the canvas width. */
	fade: 0.15,
	/** Without a brand colour: a neutral near-black that suits any brand. */
	color: "#0b0c10",
} as const;

export const panelWidthOf = (width: number | undefined) =>
	typeof width === "number" && Number.isFinite(width)
		? Math.min(PANEL.max, Math.max(PANEL.min, width))
		: PANEL.value;

/** One ellipse of the shade, in canvas pixels; `alpha` at its centre. */
export interface PanelBlob {
	cx: number;
	cy: number;
	rx: number;
	ry: number;
	alpha: number;
}

export interface PanelGeometry {
	/**
	 * The panel's shade: soft ellipses of the brand's colour, densest behind
	 * the texts and thinning out a long way over the picture, so it has no
	 * edge and no rectangle (owner, 2026-11-11).
	 */
	blobs: PanelBlob[];
	/** What the art has to cover: from where the fade starts to the far edge. */
	window: Rect;
	/** The picture clear of the panel, past the fade. */
	picture: Rect;
	/** Where the logo, copy and disclaimer go: on the panel, inside the safe rows. */
	column: Rect;
}

/** The rows of the format's largest safe box (YouTube: between the corner chips). */
function safeRows(
	format: Pick<RenderFormat, "height"> & {
		safe?: Rect[];
		warning?: RenderFormat["warning"];
	},
) {
	const main = [...(format.safe ?? [])].sort(
		(a, b) => b[2] * b[3] - a[2] * a[3],
	)[0];
	const [top, bottom] = main
		? [main[1], main[1] + main[3]]
		: [0, format.height];
	// A warning box takes the foot of the safe rows.
	return [top, Math.min(bottom, format.warning?.box[1] ?? bottom)];
}

const PANEL_MARGIN = 64;

export function panelGeometry(
	format: Pick<RenderFormat, "width" | "height"> & {
		safe?: Rect[];
		warning?: RenderFormat["warning"];
	},
	panel: Pick<AdPanel, "side" | "width">,
): PanelGeometry {
	const W = format.width;
	const H = format.height;
	const edge = panelWidthOf(panel.width) * W;
	const fade = PANEL.fade * W;
	const solidEnd = edge - fade / 2;
	const fadeEnd = edge + fade / 2;
	const [top, bottom] = safeRows(format);
	const columnWidth = edge - PANEL_MARGIN * 1.75;
	// Mirrored for a panel on the right.
	const flip = ([x, y, w, h]: Rect): Rect =>
		panel.side === "left" ? [x, y, w, h] : [W - x - w, y, w, h];
	return {
		blobs: [
			// Behind the texts, reaching well past the panel as it thins.
			{
				cx: edge * 0.35,
				cy: H * 0.5,
				rx: edge * 1.22,
				ry: H * 0.85,
				alpha: 0.78,
			},
			// Two lighter ones, off-centre, so the shape isn't a plain oval:
			// behind the logo, and behind the disclaimer.
			{
				cx: edge * 0.15,
				cy: H * 0.2,
				rx: edge * 0.9,
				ry: H * 0.5,
				alpha: 0.45,
			},
			{ cx: edge * 0.5, cy: H * 0.85, rx: edge, ry: H * 0.45, alpha: 0.5 },
		].map((b) => ({ ...b, cx: panel.side === "left" ? b.cx : W - b.cx })),
		window: flip([solidEnd, 0, W - solidEnd, H]),
		picture: flip([fadeEnd, 0, W - fadeEnd, H]),
		column: flip([
			PANEL_MARGIN,
			top + 16,
			columnWidth,
			Math.max(1, bottom - top - 32),
		]),
	};
}

/** What the art has to cover: the canvas, or the side the panel leaves. */
export const artWindow = (
	format: Pick<RenderFormat, "width" | "height">,
	panel: Pick<AdPanel, "side" | "width"> | null | undefined,
): Rect =>
	panel
		? panelGeometry(format, panel).window
		: [0, 0, format.width, format.height];

/**
 * The boxes of a panel layout: the brand logo at the top of the panel, the
 * copy or offer in its middle and the disclaimer at its foot, all between
 * the player's chips; the game logo over the picture.
 */
function panelLayout(
	format: RenderFormat,
	panel: Pick<AdPanel, "side" | "width">,
): StaticLayout {
	const g = panelGeometry(format, panel);
	const [cx, cy, cw, ch] = g.column;
	const gap = 24;
	const logoH = Math.round(ch * 0.19);
	const logoW = Math.min(cw, 480);
	const disclaimerH = Math.round(ch * 0.2);
	const copyY = cy + logoH + gap;
	const [px, , pw] = g.picture;
	const gameW = Math.min(pw * 0.6, 620);
	return {
		logo: [cx + (cw - logoW) / 2, cy, logoW, logoH],
		copy: [cx, copyY, cw, cy + ch - disclaimerH - gap - copyY],
		disclaimer: [cx, cy + ch - disclaimerH, cw, disclaimerH],
		gameLogo: [px + (pw - gameW) / 2, cy, gameW, 190],
		win: WIN_BOXES[format.id],
	};
}

/**
 * What a person can adjust. Positions move a block by a share of the canvas
 * (wide enough to reach any edge; the canvas keeps a drag inside the frame);
 * sizes multiply the template's own; the art scale is relative to covering
 * the canvas (below 1 the whole picture shows, over a blurred copy of it);
 * the shadows behind the logo, the copy and the disclaimer are opacities.
 */
export const STATIC_TWEAKS = {
	logoX: {
		label: "Logo, left/right",
		min: -0.9,
		max: 0.9,
		step: 0.01,
		value: 0,
	},
	logoY: {
		label: "Logo, up/down",
		min: -0.9,
		max: 0.9,
		step: 0.01,
		value: 0,
	},
	logoSize: { label: "Logo size", min: 0.5, max: 1.8, step: 0.05, value: 1 },
	logoShadowOpacity: {
		label: "Logo shadow",
		min: 0,
		max: 1,
		step: 0.01,
		value: 0.3,
	},
	/** None by default: game logos have their own outlines and glows. */
	gameLogoShadowOpacity: {
		label: "Game logo shadow",
		min: 0,
		max: 1,
		step: 0.01,
		value: 0,
	},
	copyShadowOpacity: {
		label: "Copy shadow",
		min: 0,
		max: 1,
		step: 0.01,
		value: 0.38,
	},
	disclaimerShadowOpacity: {
		label: "Disclaimer shadow",
		min: 0,
		max: 1,
		step: 0.01,
		value: 0.55,
	},
	textX: {
		label: "Copy, left/right",
		min: -0.9,
		max: 0.9,
		step: 0.01,
		value: 0,
	},
	textY: {
		label: "Copy, up/down",
		min: -0.9,
		max: 0.9,
		step: 0.01,
		value: 0,
	},
	textSize: { label: "Copy size", min: 0.5, max: 1.6, step: 0.05, value: 1 },
	gameLogoSize: {
		label: "Game logo size",
		min: 0.4,
		max: 1.8,
		step: 0.05,
		value: 1,
	},
	/** From its place above the copy; it still follows the copy. */
	gameLogoX: {
		label: "Game logo, left/right",
		min: -0.9,
		max: 0.9,
		step: 0.01,
		value: 0,
	},
	gameLogoY: {
		label: "Game logo, up/down",
		min: -0.9,
		max: 0.9,
		step: 0.01,
		value: 0,
	},
	artX: { label: "Art, left/right", min: -0.5, max: 0.5, step: 0.01, value: 0 },
	artY: { label: "Art, up/down", min: -0.5, max: 0.5, step: 0.01, value: 0 },
	artScale: { label: "Art size", min: 0.3, max: 2.5, step: 0.05, value: 1 },
	winX: {
		label: "Win, left/right",
		min: -0.9,
		max: 0.9,
		step: 0.01,
		value: 0,
	},
	winY: { label: "Win, up/down", min: -0.9, max: 0.9, step: 0.01, value: 0 },
	winSize: { label: "Win size", min: 0.4, max: 2, step: 0.05, value: 1 },
} as const;
export type StaticTweakKey = keyof typeof STATIC_TWEAKS;
export type StaticTweaks = Record<StaticTweakKey, number>;
export const STATIC_TWEAK_KEYS = Object.keys(STATIC_TWEAKS) as StaticTweakKey[];

/** The tweaks over the defaults, each kept inside its range. */
export function staticTweaksOf(
	tweaks: Partial<StaticTweaks> | undefined,
): StaticTweaks {
	const out = {} as StaticTweaks;
	for (const key of STATIC_TWEAK_KEYS) {
		const t = STATIC_TWEAKS[key];
		const v = tweaks?.[key];
		out[key] =
			typeof v === "number" && Number.isFinite(v)
				? Math.min(t.max, Math.max(t.min, v))
				: t.value;
	}
	return out;
}

export interface StaticLayout {
	logo: Rect;
	/**
	 * The game logo: directly above the copy unless a person moved it, and
	 * it follows the copy either way.
	 */
	gameLogo: Rect;
	copy: Rect;
	disclaimer: Rect;
	/** The win amount, over the middle of the art (the slot, in slot-led art). */
	win: Rect;
}

/** Where the win amount sits by default: across the art's middle. */
const WIN_BOXES: Record<FormatId, Rect> = {
	square: [190, 300, 700, 200],
	portrait: [140, 360, 800, 230],
	landscape: [60, 220, 470, 170],
	youtube: [96, 380, 750, 290],
	reels: [140, 600, 800, 250],
	stories: [140, 600, 800, 250],
};

/**
 * Default boxes per format, inside the channel's safe zones: the brand logo
 * at the top, the game logo and the copy in the lower part above the
 * disclaimer; in the wide formats they sit in a right-hand column, as in the
 * designers' wide ads.
 */
const BOXES: Record<FormatId, Omit<StaticLayout, "disclaimer" | "win">> = {
	square: {
		logo: [390, 40, 300, 105],
		gameLogo: [290, 560, 500, 145],
		copy: [150, 710, 780, 220],
	},
	portrait: {
		logo: [390, 160, 300, 105],
		gameLogo: [290, 760, 500, 165],
		copy: [80, 935, 920, 265],
	},
	landscape: {
		logo: [690, 120, 320, 80],
		gameLogo: [618, 205, 500, 110],
		copy: [568, 320, 600, 128],
	},
	// YouTube (PGM): the wide layout at 1920x1080, inside the band between
	// the player's corner chips and the disclaimer.
	youtube: {
		logo: [1104, 200, 512, 135],
		gameLogo: [990, 355, 800, 190],
		copy: [910, 555, 960, 220],
	},
	reels: {
		logo: [390, 175, 300, 110],
		gameLogo: [290, 860, 500, 155],
		copy: [170, 1025, 740, 300],
	},
	stories: {
		logo: [390, 175, 300, 110],
		gameLogo: [240, 855, 600, 160],
		copy: [90, 1020, 900, 380],
	},
};

/**
 * PSMM ads carry the welcome offer instead of the copy: a taller block in
 * the same place (in Reels the copy and offer zones together), with the game
 * logo above it.
 */
const OFFER_BOXES: Record<
	FormatId,
	Omit<StaticLayout, "disclaimer" | "win">
> = {
	square: {
		logo: BOXES.square.logo,
		gameLogo: [290, 480, 500, 130],
		copy: [150, 615, 780, 320],
	},
	portrait: {
		logo: BOXES.portrait.logo,
		gameLogo: [290, 660, 500, 150],
		copy: [80, 820, 920, 385],
	},
	landscape: {
		logo: BOXES.landscape.logo,
		gameLogo: [618, 200, 500, 90],
		copy: [568, 295, 600, 155],
	},
	youtube: {
		logo: BOXES.youtube.logo,
		gameLogo: [990, 345, 800, 155],
		copy: [910, 510, 960, 270],
	},
	reels: {
		logo: BOXES.reels.logo,
		gameLogo: [290, 860, 500, 150],
		copy: [170, 1019, 740, 398],
	},
	stories: {
		logo: BOXES.stories.logo,
		gameLogo: [240, 935, 600, 145],
		copy: [90, 1090, 900, 345],
	},
};

export function staticLayoutFor(
	format: RenderFormat,
	withOffer = false,
	panel?: Pick<AdPanel, "side" | "width"> | null,
): StaticLayout {
	if (panel) return panelLayout(format, panel);
	// A warning box leaves fewer rows: the boxes keep their proportions.
	const squeeze = squeezeFor(format);
	const boxes = (withOffer ? OFFER_BOXES : BOXES)[format.id];
	const base = {
		logo: squeeze(boxes.logo),
		gameLogo: squeeze(boxes.gameLogo),
		copy: squeeze(boxes.copy),
	};
	const band = zoneBand(format);
	const copy = fitToBand(base.copy, band, "clip");
	// The game logo keeps its place above the copy.
	const dy = copy[1] - base.copy[1];
	const [gx, gy, gw, gh] = base.gameLogo;
	return {
		logo: fitToBand(base.logo, band, "move"),
		gameLogo: fitToBand([gx, gy + dy, gw, gh], band, "move"),
		copy,
		disclaimer: disclaimerBox(format),
		win: squeeze(WIN_BOXES[format.id]),
	};
}

/** The format's layout with the person's sizes and positions applied. */
export function staticLayoutOf(
	props: Pick<StaticProps, "format" | "tweaks"> &
		Partial<Pick<StaticProps, "offer">> & {
			panel?: Pick<AdPanel, "side" | "width"> | null;
		},
) {
	const t = staticTweaksOf(props.tweaks);
	const base = staticLayoutFor(props.format, Boolean(props.offer), props.panel);
	const { width: w, height: h } = props.format;
	const move = (r: Rect, x: number, y: number): Rect => [
		r[0] + x * w,
		r[1] + y * h,
		r[2],
		r[3],
	];
	const copy = move(scaleRect(base.copy, t.textSize), t.textX, t.textY);
	// The game logo keeps its bottom edge just above the copy as both resize,
	// then moves by its own offset.
	const [gx, gy, gw, gh] = base.gameLogo;
	const k = t.gameLogoSize;
	const gap = base.copy[1] - (gy + gh);
	// Beside a panel it is over the picture, on its own.
	const gameLogo: Rect = props.panel
		? move(scaleRect(base.gameLogo, k), t.gameLogoX, t.gameLogoY)
		: [
				gx + (gw * (1 - k)) / 2 + (t.textX + t.gameLogoX) * w,
				copy[1] - gap - gh * k + t.gameLogoY * h,
				gw * k,
				gh * k,
			];
	return {
		...base,
		logo: move(scaleRect(base.logo, t.logoSize), t.logoX, t.logoY),
		gameLogo,
		copy,
		win: move(scaleRect(base.win, t.winSize), t.winX, t.winY),
	};
}

/**
 * Where the art goes: `artScale` times the size that covers the canvas,
 * centred, then moved by `artX`/`artY` (a share of the room it has to move,
 * positive right or down). Larger than the canvas it never uncovers an edge;
 * smaller, it stays inside the canvas. With a `window` (the side a panel
 * leaves) the art covers and stays inside that instead of the canvas.
 */
export function artPlacement(
	art: Pick<RenderImage, "width" | "height">,
	format: Pick<RenderFormat, "width" | "height">,
	tweaks: Partial<StaticTweaks> | undefined,
	window?: Rect,
): Rect {
	const t = staticTweaksOf(tweaks);
	const [wx, wy, W, H] = window ?? [0, 0, format.width, format.height];
	const w = art.width || W;
	const h = art.height || H;
	const s = Math.max(W / w, H / h) * t.artScale;
	const dw = w * s;
	const dh = h * s;
	const axis = (canvas: number, size: number, move: number) => {
		const lo = Math.min(0, canvas - size);
		const hi = Math.max(0, canvas - size);
		const at = (canvas - size) / 2 + move * (hi - lo);
		return Math.min(hi, Math.max(lo, at));
	};
	return [wx + axis(W, dw, t.artX), wy + axis(H, dh, t.artY), dw, dh];
}

/** Whether the placed art leaves part of the canvas (or `window`) uncovered. */
export function leavesGaps(
	[x, y, w, h]: Rect,
	format: Pick<RenderFormat, "width" | "height">,
	window?: Rect,
) {
	const [wx, wy, ww, wh] = window ?? [0, 0, format.width, format.height];
	return (
		x > wx + 0.5 ||
		y > wy + 0.5 ||
		x + w < wx + ww - 0.5 ||
		y + h < wy + wh - 0.5
	);
}

/**
 * Painting out art that leaves gaps in a format (owner, 2026-10-28: "if I
 * make art smaller, I need an option to expand it with AI"). The new
 * picture covers the canvas and every part of the art that overhangs it,
 * so nothing the person placed is cut: `canvas` is its size in canvas
 * pixels, `art` where the old art sits in it. `tweaks` put the new
 * picture back exactly over the canvas as it was. With a `window` (the
 * side a panel leaves) only that is painted: about 1:1 to 5:4, not 16:9.
 */
export function expansionFor(
	placed: Rect,
	format: Pick<RenderFormat, "width" | "height">,
	window?: Rect,
): {
	canvas: [number, number];
	art: Rect;
	tweaks: Pick<StaticTweaks, "artX" | "artY" | "artScale">;
} {
	const [wx, wy, W, H] = window ?? [0, 0, format.width, format.height];
	const art: Rect = [placed[0] - wx, placed[1] - wy, placed[2], placed[3]];
	const x0 = Math.min(0, art[0]);
	const y0 = Math.min(0, art[1]);
	const bw = Math.max(W, art[0] + art[2]) - x0;
	const bh = Math.max(H, art[1] + art[3]) - y0;
	// artPlacement's move, solved for the picture's left (top) edge.
	const move = (edge: number, size: number, canvas: number) =>
		size - canvas > 0.5 ? (edge - (canvas - size) / 2) / (size - canvas) : 0;
	return {
		canvas: [bw, bh],
		art: [art[0] - x0, art[1] - y0, art[2], art[3]],
		tweaks: {
			artScale: Math.min(bw / W, bh / H),
			artX: move(x0, bw, W),
			artY: move(y0, bh, H),
		},
	};
}

/**
 * What the app queues for one Resizer video (kind "resize-video"): the
 * static ad's props with the design as a video, its length and the copy's
 * timing. The container renders the ResizeVideo composition as an MP4 with
 * the video's own sound.
 */
export interface ResizeVideoSpec {
	kind: "resize-video";
	formatId: FormatId;
	props: ResizeVideoProps;
	files: Record<string, { key: string; mime: string; bytes: number }>;
	trim: string[];
	filename: string;
}

/** What the app queues for one static ad and the render container consumes. */
export interface StaticRenderSpec {
	kind: "still";
	formatId: FormatId;
	props: StaticProps;
	files: Record<string, { key: string; mime: string; bytes: number }>;
	/** Images whose transparent padding the container trims (the logos). */
	trim: string[];
	imageFormat: "png" | "jpeg";
	filename: string;
}
