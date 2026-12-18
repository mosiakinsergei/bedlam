import { zoneBand } from "./layout";
import type { FormatId, Rect, RenderFormat } from "./types";

/**
 * A regulator's warning box (Spain, from 13.11.2026): a white band across the
 * ad with a black border, carrying one of the market's harm warnings in
 * Helvetica Bold and, smaller, the minors line and the regulator's address.
 * Measured from the owner's examples of 2026-11-16 (docs/safe-zones.md):
 * the full width, 15% of the height, sitting on the bottom of the safe area
 * (the posts, whose margin is thinner than the border, dock to the canvas
 * edge), its text inside the safe column. The ad's own disclaimer line moves
 * to just above it. A market has the box when it has approved disclaimer
 * texts named `warning-…`.
 */

export const WARNING_PREFIX = "warning-";
export const isWarningVariant = (variant: string) =>
	variant.startsWith(WARNING_PREFIX);

/** One warning: the harm message, and the smaller line under it. */
export interface WarningText {
	message: string;
	footer: string;
}

/** A stored text: its first line is the message, the rest the small line. */
export function warningTextOf(body: string): WarningText {
	const [message = "", ...rest] = body
		.split(/\r?\n/)
		.map((l) => l.trim())
		.filter(Boolean);
	return { message, footer: rest.join(" · ") };
}

/** The box's share of the canvas height, and its border in pixels. */
export const WARNING_HEIGHT = 0.15;
export const WARNING_BORDER = 18;
/** In a video, how long each warning shows before the next. */
export const WARNING_SECONDS = 3;
/** The smaller line's size as a share of the message's. */
export const WARNING_FOOTER_SCALE = 0.6;

/** The posts: a 33 px margin, so the box docks to the canvas edge. */
const DOCKED: FormatId[] = ["square", "portrait", "landscape"];
const TEXT_PAD = 10;
/** Between the ad's disclaimer line and the box. */
const STRIP_GAP = 8;

export interface WarningGeometry {
	/** The whole box, border included. */
	box: Rect;
	/** Where its text goes: inside the border and the safe column. */
	text: Rect;
	/** The rows text and logos had before the box took its place. */
	band: [top: number, bottom: number];
}

function geometry(format: RenderFormat): Omit<WarningGeometry, "band"> {
	const { width: W, height: H, safe } = format;
	const h = Math.round(H * WARNING_HEIGHT);
	// The safe box that reaches lowest is the column the text stays in.
	const column = [...safe].sort(
		(a, b) => b[1] + b[3] - (a[1] + a[3]) || b[2] - a[2],
	)[0] ?? [0, 0, W, H];
	// The rows text may use end with the safe boxes, or with the disclaimer's
	// own zone where it carries the column on below them (Reels).
	const d = format.disclaimer;
	const columnBottom = column[1] + column[3];
	const safeBottom =
		d && d[0] === column[0] && d[2] === column[2] && d[1] === columnBottom
			? d[1] + d[3]
			: safe.length
				? Math.max(...safe.map((r) => r[1] + r[3]))
				: H;
	const bottom = DOCKED.includes(format.id) ? H : safeBottom;
	const inset = WARNING_BORDER + TEXT_PAD;
	const x0 = Math.max(column[0], inset);
	const x1 = Math.min(column[0] + column[2], W - inset);
	const y0 = bottom - h + inset;
	const y1 = Math.min(bottom - inset, safeBottom);
	return {
		box: [0, bottom - h, W, h],
		text: [x0, y0, x1 - x0, y1 - y0],
	};
}

/**
 * The format with the warning box in place: the disclaimer's own box becomes
 * a strip just above it, so every layout keeps clear of both.
 */
export function withWarningBox(format: RenderFormat): RenderFormat {
	if (format.warning) return format;
	const g = geometry(format);
	const stripHeight = Math.max(64, Math.round(format.height * 0.042));
	return {
		...format,
		disclaimer: [
			g.text[0],
			g.box[1] - STRIP_GAP - stripHeight,
			g.text[2],
			stripHeight,
		],
		warning: { ...g, band: zoneBand(format) },
	};
}

/** The warning shown `seconds` into a video (or the still's own, at 0). */
export const warningAt = (count: number, seconds: number, start = 0): number =>
	count > 0 ? (start + Math.floor(seconds / WARNING_SECONDS)) % count : 0;

export interface WarningFit {
	/** The message's font size; the smaller line is WARNING_FOOTER_SCALE of it. */
	size: number;
	/** How many lines the message takes at that size. */
	lines: number;
	/** The smaller line, split at its dots when it doesn't fit on one line. */
	footer: string[];
}

export const WARNING_LINE_HEIGHT = 1.1;
const FOOTER_LINE_HEIGHT = 1.2;

/** Lines a text takes in `width`, broken at spaces. */
function wrapCount(
	text: string,
	width: number,
	measure: (text: string) => number,
) {
	let lines = 1;
	let line = "";
	for (const word of text.split(/\s+/).filter(Boolean)) {
		const next = line ? `${line} ${word}` : word;
		if (line && measure(next) > width) {
			lines += 1;
			line = word;
		} else line = next;
	}
	return { lines, fits: measure(line) <= width || lines > 1 };
}

/**
 * The largest size at which the warning fits its text area: the message as
 * large as the examples have it (5.4% of the width) or smaller, wrapped; the
 * small line on one line, or one line per part.
 */
export function fitWarning(
	text: WarningText,
	area: Rect,
	canvasWidth: number,
	measure: (text: string, size: number) => number,
): WarningFit {
	const [, , w, h] = area;
	const parts = text.footer
		.split("·")
		.map((p) => p.trim())
		.filter(Boolean);
	const attempt = (size: number): WarningFit | null => {
		const small = size * WARNING_FOOTER_SCALE;
		const words = text.message.split(/\s+/).filter(Boolean);
		if (words.some((word) => measure(word, size) > w)) return null;
		const { lines } = wrapCount(text.message, w, (t) => measure(t, size));
		const oneLine = measure(text.footer, small) <= w;
		if (!oneLine && parts.some((p) => measure(p, small) > w)) return null;
		const footer = !text.footer ? [] : oneLine ? [text.footer] : parts;
		const height =
			lines * size * WARNING_LINE_HEIGHT +
			footer.length * small * FOOTER_LINE_HEIGHT;
		return height <= h ? { size, lines, footer } : null;
	};
	for (let size = Math.round(canvasWidth * 0.054); size > 10; size -= 1) {
		const fit = attempt(size);
		if (fit) return fit;
	}
	return { size: 10, lines: 1, footer: text.footer ? [text.footer] : [] };
}

/**
 * What a render of a market with warnings adds: the format with the box in
 * place, and the texts for its disclaimer. `index` is the ad's number in its
 * pack, so the stills of a pack carry the warnings in turn (each video shows
 * them all, starting there). Without warnings, the format as it is.
 */
export function boxedFormat(
	format: RenderFormat,
	warnings: WarningText[],
	index = 0,
): {
	format: RenderFormat;
	disclaimer: { warnings?: WarningText[]; warningIndex?: number };
} {
	return warnings.length
		? {
				format: withWarningBox(format),
				disclaimer: { warnings, warningIndex: index % warnings.length },
			}
		: { format, disclaimer: {} };
}
