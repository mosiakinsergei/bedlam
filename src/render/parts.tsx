import { measureText } from "@remotion/layout-utils";
import type { CSSProperties, ReactNode } from "react";
import { Img, OffthreadVideo } from "remotion";
import {
	type TextStyleLike,
	textStyleCss,
} from "../features/automation/text-style-css";
import { brandFontFamily, FALLBACK_FONT, GAME_FONTS } from "./fonts";
import { imageFont } from "./image-font";
import { imageFontCss, textOf } from "./image-text";
import { box, contain } from "./layout";
import {
	type CaseChoice,
	type CopyLook,
	type CopyRole,
	type LineLook,
	LOOK_LIMITS,
	type Rect,
	type RenderImage,
	type RenderProps,
	type StyleRole,
	type TextAlign,
	tweaksOf,
} from "./types";

/** Defaults when a brand has no style for a role yet. */
const DEFAULT_STYLE: TextStyleLike = {
	fontFileId: null,
	fontWeight: 800,
	fontSize: 96,
	color: "#FFFFFF",
	gradient: null,
	letterCase: "upper",
	letterSpacing: 0,
	lineHeight: 1,
	strokeColor: null,
	strokeWidth: 0,
	glowColor: "#000000AA",
	glowBlur: 16,
};

export function styleFor(
	props: Pick<RenderProps, "brand">,
	role: StyleRole,
): TextStyleLike {
	return props.brand.styles[role] ?? DEFAULT_STYLE;
}

const within = (v: number, { min, max }: { min: number; max: number }) =>
	Math.min(max, Math.max(min, v));

/**
 * A brand style as a person set it for one line or text: larger or smaller,
 * tracked wider or tighter, in capitals or as typed. Nothing set: the style
 * itself (the same object, so callers can tell).
 */
export function lookStyle(
	style: TextStyleLike,
	look: {
		size?: number;
		tracking?: number;
		letterCase?: CaseChoice;
	} = {},
): TextStyleLike {
	const size = look.size ?? 1;
	const tracking = look.tracking ?? 0;
	if (size === 1 && tracking === 0 && !look.letterCase) return style;
	return {
		...style,
		fontSize: style.fontSize * within(size, LOOK_LIMITS.size),
		letterSpacing: style.letterSpacing + within(tracking, LOOK_LIMITS.tracking),
		letterCase:
			look.letterCase === "upper"
				? "upper"
				: look.letterCase === "typed"
					? "none"
					: style.letterCase,
	};
}

/** The template's style for each copy line: the subline's, then the headline's. */
export const DEFAULT_COPY_ROLES: [CopyRole, CopyRole] = ["subline", "headline"];

/** The two copy lines' brand styles and how a person changed them. */
export function copyLineStyles(
	props: Pick<RenderProps, "brand">,
	look?: CopyLook | null,
): { role: CopyRole; style: TextStyleLike }[] {
	return DEFAULT_COPY_ROLES.map((fallback, i) => {
		const line: LineLook = look?.lines?.[i] ?? {};
		const role = line.role ?? fallback;
		return { role, style: lookStyle(styleFor(props, role), line) };
	});
}

export function css(style: TextStyleLike, scale = 1): CSSProperties {
	return imageFontCss(
		style,
		textStyleCss(style, brandFontFamily, scale, fallbackOf(style)),
		brandFontFamily,
		scale,
	);
}

export { textOf };

/**
 * The After Effects export reads the offer's lines off this component drawn
 * offscreen (ae-export/offer-measure.tsx); it tags each brand style here so
 * each line says which one it is drawn in. Empty while rendering videos.
 */
export const OFFER_STYLE_TAGS = new WeakMap<TextStyleLike, string>();

/** The tag attribute of a line in `style` (none outside the export). */
export const styleTag = (style: TextStyleLike) => {
	const tag = OFFER_STYLE_TAGS.get(style);
	return tag ? { "data-offer-style": tag } : {};
};

/** Font family for a style without a brand font file. */
export function fallbackOf(style: TextStyleLike) {
	return (style as GameStyle).gameFont ?? FALLBACK_FONT;
}

/** A text style drawn in one of the bundled game display faces. */
type GameStyle = TextStyleLike & { gameFont?: string };

/** Slot-machine gold, for games whose manifest has no win style yet. */
const SLOT_GOLD = {
	font: "brand",
	gradient: ["#FFFBE6", "#FFE27A", "#FFB627", "#E07B00"],
	stroke: "#4A1E00",
	glow: "#FF9A00AA",
} as const;

/** The game's win colours and glow, or the slot gold look. */
export function winPalette(props: RenderProps) {
	return props.game.winStyle ?? SLOT_GOLD;
}

/**
 * The win counter in the game's own look (its manifest win style): the
 * game's lettering, fill, outline and glow. Only "brand" borrows the brand's
 * counter font, never its colours.
 */
export function gameWinStyle(props: RenderProps): TextStyleLike {
	const win = props.game.winStyle ?? SLOT_GOLD;
	const brand = styleFor(props, "win_counter");
	const style: GameStyle = {
		...brand,
		fontFileId: win.font === "brand" ? brand.fontFileId : null,
		gameFont: win.font === "brand" ? undefined : GAME_FONTS[win.font],
		fontWeight: win.font === "rounded" ? 400 : 900,
		color: win.gradient[win.gradient.length - 1],
		gradient: [...win.gradient],
		letterCase: "upper",
		letterSpacing: win.font === "serif" ? 0.02 : 0.01,
		lineHeight: 1,
		strokeColor: win.stroke,
		strokeWidth: 7,
		glowColor: win.glow,
		glowBlur: 26,
	};
	return style;
}

/** Text-clipped highlight band for a glare sweep at position `p`. */
function shineCss(p: number): CSSProperties {
	return {
		backgroundImage: `linear-gradient(110deg, transparent ${(p - 0.18) * 100}%, rgba(255,255,255,0.95) ${p * 100}%, transparent ${(p + 0.18) * 100}%)`,
		WebkitBackgroundClip: "text",
		backgroundClip: "text",
		color: "transparent",
		WebkitTextFillColor: "transparent",
		WebkitTextStroke: "0",
		textShadow: "none",
		filter: "none",
	};
}

export function caseOf(style: TextStyleLike, text: string) {
	return style.letterCase === "upper"
		? text.toUpperCase()
		: style.letterCase === "lower"
			? text.toLowerCase()
			: text;
}

export function wordWidth(style: TextStyleLike, word: string, scale: number) {
	return measureText({
		text: caseOf(style, word),
		fontFamily: style.fontFileId
			? brandFontFamily(style.fontFileId)
			: fallbackOf(style),
		fontSize: style.fontSize * scale,
		fontWeight: String(style.fontWeight),
		letterSpacing: `${style.letterSpacing}em`,
	}).width;
}

/** Metrics for fonts not loaded yet, or outside a browser. */
const FALLBACK_METRICS = { cap: 0.72, ascent: 0.92, descent: 0.24 };
type FontMetrics = typeof FALLBACK_METRICS;
const metricsCache = new Map<string, FontMetrics>();

/**
 * The style's capital height, ascent and descent as shares of its font size,
 * measured on a canvas ("H" above the baseline; the font's line box), so text
 * in different sizes can line up on its capitals. Kept once the font loaded.
 */
export function fontMetrics(style: TextStyleLike): FontMetrics {
	// An image font's outlines are empty; its pictures give the capitals.
	const image = imageFont(style.fontFileId);
	if (image)
		return { cap: image.cap, ascent: image.ascent, descent: image.descent };
	const family = style.fontFileId
		? brandFontFamily(style.fontFileId)
		: fallbackOf(style);
	const font = `${style.fontWeight} 100px "${family}"`;
	const known = metricsCache.get(font);
	if (known) return known;
	if (typeof document === "undefined") return FALLBACK_METRICS;
	const context = document.createElement("canvas").getContext("2d");
	if (!context) return FALLBACK_METRICS;
	context.font = font;
	const m = context.measureText("H");
	const measured = {
		cap: m.actualBoundingBoxAscent / 100,
		ascent: m.fontBoundingBoxAscent / 100,
		descent: m.fontBoundingBoxDescent / 100,
	};
	if (
		!(measured.cap > 0.3 && measured.cap < 1) ||
		!(measured.ascent > 0) ||
		!(measured.descent >= 0)
	)
		return FALLBACK_METRICS;
	if (document.fonts?.check(font)) metricsCache.set(font, measured);
	return measured;
}

/** The style's capital height as a share of its font size. */
export const capRatio = (style: TextStyleLike) => fontMetrics(style).cap;

/**
 * How far below the middle of its line box (line height = font size) a
 * style's capitals are centred, as a share of the font size; move text up
 * by this times its size to centre it on its capitals.
 */
export function capCentreOffset(style: TextStyleLike) {
	const { cap, ascent, descent } = fontMetrics(style);
	return (ascent - descent - cap) / 2;
}

type Word = { text: string; style: TextStyleLike; breakBefore?: boolean };

/**
 * Word wrap at the largest scale (up to `maxScale` times the style's size)
 * that fits the box, so short lines grow to fill it and long Danish lines
 * shrink instead of overflowing. `breakBefore` forces a new line.
 */
function fitWords(
	words: Word[],
	width: number,
	height: number,
	maxScale: number,
	spacing = 0,
) {
	for (let scale = maxScale; scale >= 0.3; scale -= 0.04) {
		const lines: Word[][] = [[]];
		let lineWidth = 0;
		let fits = true;
		for (const w of words) {
			const ww = wordWidth(w.style, w.text, scale);
			const space =
				wordWidth(w.style, " ", scale) + spacing * w.style.fontSize * scale;
			const next = lineWidth === 0 ? ww : lineWidth + space + ww;
			if ((next > width || w.breakBefore) && lineWidth > 0) {
				lines.push([w]);
				lineWidth = ww;
			} else {
				lines[lines.length - 1].push(w);
				lineWidth = next;
			}
			if (ww > width) fits = false;
		}
		const lineHeight = Math.max(
			...words.map((w) => w.style.fontSize * w.style.lineHeight * scale),
		);
		if (fits && lines.length * lineHeight <= height)
			return { lines, scale, lineHeight };
	}
	return {
		lines: [words],
		scale: 0.3,
		lineHeight: words[0]?.style.fontSize ?? 40,
	};
}

/**
 * The lines exactly as given (a new line only at `breakBefore`), at the
 * largest scale that fits the box: a slightly longer line gets slightly
 * smaller text and never moves a word to another line.
 */
function fitKept(
	words: Word[],
	width: number,
	height: number,
	maxScale: number,
	spacing = 0,
) {
	const lines: Word[][] = [];
	for (const w of words) {
		if (w.breakBefore || lines.length === 0) lines.push([w]);
		else lines[lines.length - 1].push(w);
	}
	const lineWidth = (line: Word[], scale: number) =>
		line.reduce(
			(sum, w, i) =>
				sum +
				wordWidth(w.style, w.text, scale) +
				(i
					? wordWidth(w.style, " ", scale) + spacing * w.style.fontSize * scale
					: 0),
			0,
		);
	const unit = Math.max(
		...words.map((w) => w.style.fontSize * w.style.lineHeight),
	);
	const widest = Math.max(1, ...lines.map((line) => lineWidth(line, 1)));
	let scale = Math.min(
		maxScale,
		width / widest,
		height / (lines.length * unit),
	);
	// Text doesn't scale perfectly evenly (hinting, tracking): settle it.
	while (
		scale > 0.1 &&
		Math.max(...lines.map((line) => lineWidth(line, scale))) > width
	)
		scale -= 0.01;
	return { lines, scale, lineHeight: unit * scale };
}

/**
 * A soft, semi-transparent dark pool behind text or a logo so it reads over
 * busy art. It spreads past `rect` and fades out, with no visible edge.
 */
export function Scrim({
	rect,
	strength = 0.55,
	spread = 0.35,
	style,
}: {
	rect: Rect;
	strength?: number;
	spread?: number;
	style?: CSSProperties;
}) {
	const [x, y, w, h] = rect;
	const dx = w * spread;
	const dy = h * spread;
	return (
		<div
			style={{
				...box([x - dx, y - dy, w + dx * 2, h + dy * 2]),
				background: `radial-gradient(closest-side, rgba(4,3,16,${strength}) 0%, rgba(4,3,16,${strength * 0.8}) 55%, rgba(4,3,16,0) 100%)`,
				...style,
			}}
		/>
	);
}

/**
 * The two copy parts on their own lines: the first in the brand's subline
 * style, the second in its headline style, sized up to fill `rect`, over a
 * soft scrim.
 */
/**
 * Room around each word's box so a gradient clipped to the text also covers
 * accents above the capitals (Å, Ä, Ö) and descenders, without moving it.
 */
export const GLYPH_ROOM = {
	display: "inline-block",
	paddingInline: "0.04em",
	paddingBlock: "0.3em",
	marginBlock: "-0.3em",
} as const;

/**
 * How the two copy parts break into lines and how large they are drawn in
 * `rect`: the layout TwoTone draws, shared with the After Effects export so
 * both set the same lines at the same size. Measures with the loaded fonts.
 */
/**
 * Typed lines are kept while they fit at this share of the largest size or
 * more; below it the copy is long enough that wrapping may read better.
 */
const KEEP_LINES_ABOVE = 0.45;

export function twoToneLines(
	props: Pick<RenderProps, "brand" | "tweaks">,
	text: [string, string],
	rect: Rect,
	maxScale = 2,
	/** A person's typography for this block; the template's without it. */
	look?: CopyLook | null,
) {
	const styles = copyLineStyles(props, look);
	const sub = styles[0].style;
	const head = styles[1].style;
	const align: TextAlign = look?.align ?? "center";
	const gap = within(look?.lineGap ?? 1, LOOK_LIMITS.lineGap);
	// Line spacing is room in the box: the text is fitted into what is left.
	const fitHeight = rect[3] / gap;
	const words: Word[] = [
		...text[0]
			.split(/\s+/)
			.filter(Boolean)
			.map((t) => ({ text: t, style: sub })),
		...text[1]
			.split(/\s+/)
			.filter(Boolean)
			.map((t, i) => ({ text: t, style: head, breakBefore: i === 0 })),
	];
	const spacing = tweaksOf(props).wordSpacing;
	// The person's own two lines stay two lines: text that got a little
	// longer (an added "!") is drawn a little smaller, never re-wrapped.
	const kept = fitKept(words, rect[2], fitHeight, maxScale, spacing);
	// Only copy far too long for one line each wraps, where wrapping keeps
	// it readable (long Danish lines): the words then flow freely and the
	// styles follow the lines, subline first, headline after.
	const wrapped = () => {
		const split = fitWords(words, rect[2], fitHeight, maxScale, spacing);
		const flowed = fitWords(
			words.map((w) => ({ ...w, breakBefore: false })),
			rect[2],
			fitHeight,
			maxScale,
			spacing,
		);
		return split.lines.length > 2 &&
			flowed.lines.length === 2 &&
			flowed.scale > split.scale * 1.1
			? {
					...flowed,
					lines: flowed.lines.map((line, i) =>
						line.map((w) => ({ ...w, style: i === 0 ? sub : head })),
					),
				}
			: split;
	};
	const loose = kept.scale < KEEP_LINES_ABOVE * maxScale ? wrapped() : null;
	const fitted = loose && loose.scale > kept.scale * 1.6 ? loose : kept;
	const { lines, scale } = fitted;
	const lineHeight = fitted.lineHeight * gap;
	const widths = lines.map((line) =>
		line.reduce(
			(sum, w, i) =>
				sum +
				wordWidth(w.style, w.text, scale) +
				(i
					? wordWidth(w.style, " ", scale) + spacing * w.style.fontSize * scale
					: 0),
			0,
		),
	);
	const widest = Math.max(...widths);
	const used = lines.length * lineHeight;
	/** Where a line `width` wide starts, by the block's alignment. */
	const startOf = (width: number) =>
		align === "left"
			? rect[0]
			: align === "right"
				? rect[0] + rect[2] - width
				: rect[0] + (rect[2] - width) / 2;
	const scrim: Rect = [
		startOf(widest),
		rect[1] + (rect[3] - used) / 2,
		widest,
		used,
	];
	return {
		lines,
		scale,
		lineHeight,
		widest,
		scrim,
		align,
		/** Each line's width and the x of its middle, for the export. */
		widths,
		centres: widths.map((w) => startOf(w) + w / 2),
		styles,
	};
}

const FLEX_ALIGN = {
	left: "flex-start",
	center: "center",
	right: "flex-end",
} as const;

export function TwoTone({
	props,
	text,
	rect,
	style,
	shine = null,
	maxScale = 2,
	shade = tweaksOf(props).copyShadowOpacity,
	look = null,
	rotate = 0,
}: {
	props: Pick<RenderProps, "brand" | "tweaks">;
	text: [string, string];
	rect: Rect;
	/** A person's typography for this block. */
	look?: CopyLook | null;
	/** Degrees, about the middle of `rect`. */
	rotate?: number;
	style?: CSSProperties;
	/** Glare position across the text (-0.6 to 1.6), or null for none. */
	shine?: number | null;
	maxScale?: number;
	/** The scrim's opacity behind the copy (0 for none). */
	shade?: number;
}) {
	const { lines, scale, lineHeight, scrim, align } = twoToneLines(
		props,
		text,
		rect,
		maxScale,
		look,
	);
	const spacing = tweaksOf(props).wordSpacing;
	const origin = `${rect[0] + rect[2] / 2}px ${rect[1] + rect[3] / 2}px`;
	const block = (
		<div
			style={{
				position: "absolute",
				inset: 0,
				transformOrigin: origin,
				...style,
			}}
		>
			{shade > 0 && <Scrim rect={scrim} spread={0.3} strength={shade} />}
			<div
				style={{
					...box(rect),
					display: "flex",
					flexDirection: "column",
					alignItems: FLEX_ALIGN[align],
					justifyContent: "center",
				}}
			>
				{lines.map((line, i) => (
					<div
						// biome-ignore lint/suspicious/noArrayIndexKey: lines are positional.
						key={i}
						style={{
							height: lineHeight,
							display: "flex",
							// The line's own word space, less the words' glyph padding.
							gap: Math.max(
								0,
								wordWidth(line[0].style, " ", scale) +
									(spacing - 0.08) * line[0].style.fontSize * scale,
							),
							whiteSpace: "nowrap",
						}}
					>
						{line.map((w) => (
							<span
								key={`${w.text}-${line.indexOf(w)}`}
								style={{ position: "relative", display: "inline-block" }}
							>
								<span
									style={{
										...css(w.style, scale),
										...GLYPH_ROOM,
										lineHeight: `${lineHeight}px`,
									}}
								>
									{textOf(w.style, w.text)}
								</span>
								{shine !== null && (
									<span
										aria-hidden
										style={{
											...css(w.style, scale),
											...shineCss(shine),
											...GLYPH_ROOM,
											position: "absolute",
											inset: "-0.3em 0",
											margin: 0,
											lineHeight: `${lineHeight}px`,
										}}
									>
										{w.text}
									</span>
								)}
							</span>
						))}
					</div>
				))}
			</div>
		</div>
	);
	// The person's rotation outside the entrance's own transform.
	return rotate ? (
		<Rotated degrees={rotate} origin={origin}>
			{block}
		</Rotated>
	) : (
		block
	);
}

/** Its children turned about a point of the canvas. */
export function Rotated({
	degrees,
	origin,
	children,
}: {
	degrees: number;
	/** CSS transform-origin, in canvas pixels. */
	origin: string;
	children: ReactNode;
}) {
	return (
		<div
			style={{
				position: "absolute",
				inset: 0,
				transform: `rotate(${degrees}deg)`,
				transformOrigin: origin,
			}}
		>
			{children}
		</div>
	);
}

export function Picture({
	image,
	rect,
	style,
	shine = null,
}: {
	image: RenderImage;
	rect: Rect;
	style?: CSSProperties;
	/** Glare position across the artwork (-0.6 to 1.6), or null for none. */
	shine?: number | null;
}) {
	const [tx, ty, tw, th] = image.trim ?? [0, 0, image.width, image.height];
	const r = contain(rect, tw / th);
	const s = r[2] / tw;
	const place: CSSProperties = {
		position: "absolute",
		left: -tx * s,
		top: -ty * s,
		width: image.width * s,
		height: image.height * s,
		maxWidth: "none",
	};
	const mask = `url("${image.url}")`;
	return (
		<div style={{ ...box(r), ...style }}>
			<Img src={image.url} style={place} />
			{shine !== null && (
				<div
					style={{
						...place,
						maskImage: mask,
						WebkitMaskImage: mask,
						maskSize: "100% 100%",
						WebkitMaskSize: "100% 100%",
						background: `linear-gradient(115deg, transparent ${(shine - 0.15) * 100}%, rgba(255,255,240,0.9) ${shine * 100}%, transparent ${(shine + 0.15) * 100}%)`,
						mixBlendMode: "screen",
					}}
				/>
			)}
		</div>
	);
}

/** Full-bleed image, cropped to cover the canvas. */
export function Cover({
	image,
	width,
	height,
	style,
}: {
	image: RenderImage;
	width: number;
	height: number;
	style?: CSSProperties;
}) {
	return (
		<Img
			src={image.url}
			style={{
				position: "absolute",
				inset: 0,
				width,
				height,
				objectFit: "cover",
				...style,
			}}
		/>
	);
}

/** The cropped gameplay footage, scaled to fill `rect` exactly. */
export function Footage({
	footage,
	rect,
}: {
	footage: RenderProps["footage"];
	rect: Rect;
}) {
	const [cx, cy, cw, ch] = footage.crop;
	const s = rect[2] / cw;
	return (
		<div style={{ ...box(rect), overflow: "hidden", borderRadius: 6 }}>
			<OffthreadVideo
				src={footage.url}
				startFrom={Math.round(footage.start * 30)}
				playbackRate={footage.playbackRate}
				muted
				style={{
					position: "absolute",
					left: -cx * s,
					top: -cy * s,
					width: footage.width * s,
					height: footage.height * s,
					maxWidth: "none",
				}}
			/>
			<div
				style={{
					position: "absolute",
					inset: 0,
					boxShadow: `inset 0 0 ${ch * s * 0.06}px rgba(0,0,0,0.55)`,
				}}
			/>
		</div>
	);
}

/**
 * Exact approved disclaimer text with the market's licence badge on its left
 * (and the AI label image beside it when a campaign switched it on), centred
 * as one group in its box.
 */
/** The AI label's height as a share of the badges'. */
export const AI_LABEL_SCALE = 0.5;

/**
 * The disclaimer's sizes in `rect`: the badge row (the AI label first, then
 * every badge of the market) at one height, and the text's size and widest
 * line so it fits beside them. What Disclaimer draws, shared with the After
 * Effects export.
 */
export function disclaimerMetrics(
	props: Pick<RenderProps, "brand" | "disclaimer">,
	rect: Rect,
	label: RenderImage | null = null,
	/** The text's width at a font size; the loaded font's by default. */
	measure?: (size: number) => number,
) {
	const style = styleFor(props, "disclaimer");
	const { badge, badges, text } = props.disclaimer;
	const scale = Math.min(1.6, Math.max(0.4, props.disclaimer.badgeScale ?? 1));
	const pad = 12;
	const gap = 16;
	// The AI label, then every badge of the market in order. Specs from
	// before badges were a list carry one `badge`.
	const images = [
		...(label ? [label] : []),
		...(badges ?? (badge ? [badge] : [])),
	];
	const ratio = (i: RenderImage) => (i.width || 1) / (i.height || 1);
	// The AI label at half the badges' height (owner, 2026-10-15: it must not
	// outweigh the regulator's badge).
	const scaleOf = (i: RenderImage) => (i === label ? AI_LABEL_SCALE : 1);
	// One height for the badges, each image keeping its proportions; the row
	// shrinks so the text keeps at least 40% of the width (25% when the
	// market made its badges larger).
	const rowShare = Math.min(0.75, 0.6 * Math.max(1, scale));
	const rowRoom = images.length ? rect[2] * rowShare - pad * 2 : 0;
	const widthAt = (h: number) =>
		images.reduce((sum, i) => sum + h * scaleOf(i) * ratio(i), 0) +
		gap * Math.max(0, images.length - 1);
	let imageHeight = Math.min(
		rect[3] - pad * 2,
		Math.min(rect[3] - pad * 2, 96) * scale,
	);
	if (images.length && widthAt(imageHeight) > rowRoom)
		imageHeight *=
			(rowRoom - gap * (images.length - 1)) /
			(widthAt(imageHeight) - gap * (images.length - 1));
	const rowWidth = images.length ? widthAt(imageHeight) : 0;
	const family = style.fontFileId
		? brandFontFamily(style.fontFileId)
		: FALLBACK_FONT;
	const maxText = rect[2] - pad * 2 - (images.length ? rowWidth + gap : 0);
	const width =
		measure ??
		((size: number) =>
			measureText({
				text,
				fontFamily: family,
				fontSize: size,
				fontWeight: String(style.fontWeight),
			}).width);
	// Shrink until the wrapped text fits the box height.
	let size = style.fontSize;
	const lines = (s: number) => Math.ceil(width(s) / maxText);
	while (size > 9 && lines(size) * size * style.lineHeight > rect[3] - pad * 2)
		size -= 0.5;
	return {
		style,
		text,
		pad,
		gap,
		images,
		imageHeight,
		scaleOf,
		ratio,
		rowWidth,
		maxText,
		size,
		lines: lines(size),
		textWidth: Math.min(width(size), maxText),
	};
}

export function Disclaimer({
	props,
	rect,
	label = null,
}: {
	props: Pick<RenderProps, "brand" | "disclaimer">;
	rect: Rect;
	/** The AI label image, shown first, before the badges. */
	label?: RenderImage | null;
}) {
	const {
		style,
		text,
		pad,
		gap,
		images,
		imageHeight,
		scaleOf,
		ratio,
		maxText,
		size,
	} = disclaimerMetrics(props, rect, label);
	return (
		<div
			style={{
				...box(rect),
				display: "flex",
				alignItems: "center",
				justifyContent: "center",
				gap,
				padding: pad,
			}}
		>
			{images.map((image, i) => (
				<Img
					// biome-ignore lint/suspicious/noArrayIndexKey: a fixed row.
					key={i}
					src={image.url}
					style={{
						width: imageHeight * scaleOf(image) * ratio(image),
						height: imageHeight * scaleOf(image),
						objectFit: "contain",
						flex: "none",
					}}
				/>
			))}
			<p
				style={{
					...css(style),
					fontSize: size,
					textTransform: "none",
					margin: 0,
					maxWidth: maxText,
					flex: "0 1 auto",
					textAlign: images.length ? "left" : "center",
				}}
			>
				{textOf(style, text)}
			</p>
		</div>
	);
}

export function formatAmount(n: number, locale: RenderProps["locale"]) {
	const [int, dec] = Math.round(n).toFixed(0).split(".");
	const grouped = int.replace(
		/\B(?=(\d{3})+(?!\d))/g,
		locale.thousandsSeparator,
	);
	return dec ? `${grouped}${locale.decimalSeparator}${dec}` : grouped;
}
