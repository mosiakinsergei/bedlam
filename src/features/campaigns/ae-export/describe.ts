import { Easing, interpolate, spring } from "remotion";
import type { TextStyleLike } from "#/features/automation/text-style-css";
import { formatMoney } from "#/render/built-slot/engine/spec";
import { BUILT_LAYERS, type BuiltLayer } from "#/render/built-slot/layers";
import { GAME_FONTS } from "#/render/fonts";
import {
	adjustPlacement,
	contain,
	focusCover,
	type Layout,
	layoutOf,
} from "#/render/layout";
import { splitTwo } from "#/render/offer";
import {
	AI_LABEL_SCALE,
	caseOf,
	disclaimerMetrics,
	formatAmount,
	gameWinStyle,
	styleFor,
	winPalette,
} from "#/render/parts";
import {
	DIVE_FRAMES,
	FLOOD_FRAMES,
	GLOW_FRAMES,
	type HeroPlace,
	heroPlacement,
	SETTLE_FRAMES,
	slotStage,
	winRect,
} from "#/render/SlotAd";
import { playLevels, soundPlays } from "#/render/sound";
import { textLayerSet } from "#/render/text-layers";
import {
	type CopyLook,
	closingCopyOf,
	DEFAULT_FOCUS,
	type FormatId,
	FPS,
	footageSeconds,
	HOOK_CLIP_RATE,
	hookSeconds,
	isWideFormat,
	packshotSeconds,
	type Rect,
	type RenderImage,
	type RenderProps,
	type StyleRole,
	TWEAKS,
	tweaksOf,
	VIDEO_SECTIONS,
	WIN_COUNT_SECONDS,
} from "#/render/types";
import {
	elementName,
	extensionOf,
	FileNames,
	FORMAT_NAMES,
	hasExtension,
	type LayerGroup,
	layerName,
	nameField,
	resizeName,
	type SourceFolder,
	sectionName,
} from "./naming";
import type {
	AeComp,
	AeEffect,
	AeFile,
	AeFontNote,
	AeLayer,
	AePackage,
	AeText,
	Keyed,
	RGB,
	Shade,
	ShadeStop,
	Vec2,
} from "./types";

/**
 * Text measurement the description needs, from the fonts Bedlam renders
 * with. In the browser it is the render template's own (browser-measure.ts);
 * tests pass an approximation.
 */
export interface AeMeasure {
	/** The copy's lines as TwoTone sets them in `rect`. */
	twoTone(
		props: RenderProps,
		text: [string, string],
		rect: Rect,
		/** A person's typography for this block (styles, sizes, alignment). */
		look?: CopyLook | null,
	): {
		lines: {
			words: string[];
			role: StyleRole;
			/** The line's style as the person changed it; the role's own without. */
			style?: TextStyleLike;
			/** The x of the line's middle; the middle of `rect` without. */
			x?: number;
		}[];
		scale: number;
		lineHeight: number;
		scrim: Rect;
	};
	/** Ascent, descent and capital height as shares of the font size. */
	metrics(style: TextStyleLike): { ascent: number; descent: number };
	/** Width of `text` (cased as the style draws it) at `size` pixels. */
	width(style: TextStyleLike, text: string, size: number): number;
	/** The disclaimer's width at a size, as the template measures it; the template's own when absent. */
	disclaimerWidth?: (
		style: TextStyleLike,
		text: string,
		size: number,
	) => number;
}

/** A brand font file: the name AE needs and how people know it. */
export interface AeFontFile {
	postscript: string;
	label: string;
	url: string;
	fileName: string;
	note?: string;
}

export interface DescribeInput {
	name: string;
	/** Each format's render props, sizes measured (as the preview has them). */
	specs: Partial<Record<FormatId, RenderProps>>;
	/** Bedlam's finished render of a format, as a reference layer. */
	references?: Partial<Record<FormatId, string>>;
	/** Brand fonts by font file id. */
	fonts?: Record<string, AeFontFile>;
	/**
	 * After Effects copies (MOV) of WebM footage, by the WebM's URL: AE
	 * imports no WebM, so the package carries the copy in its place.
	 */
	aeFootage?: Record<string, { url: string }>;
	/** The built slot's layer clips per format (built-layers.ts), when it is the slot. */
	builtLayers?: Partial<Record<FormatId, BuiltExport>>;
	/** The welcome offer's lines as Bedlam sets them (offer-measure.tsx), per format. */
	offers?: Partial<Record<FormatId, MeasuredOffer>>;
	measure: AeMeasure;
}

/** The welcome offer read off the template's Offer component, in comp pixels. */
export interface MeasuredOffer {
	texts: {
		text: string;
		/** The brand style it is drawn in. */
		role: StyleRole;
		size: number;
		lineHeight: number;
		/** The centre of its line box. */
		centre: Vec2;
		/** Degrees, clockwise (the rotated layout's upright connector). */
		rotation: number;
	}[];
	/** The free spins icon's boxes. */
	icons: Rect[];
}

/** One format's built slot for the package: its layer clips and its win timing. */
export interface BuiltExport {
	/** Bottom to top; layers that never draw are left out. */
	clips: {
		layer: BuiltLayer;
		url: string;
		/** Where the clip's file was cut from the canvas it was rendered on. */
		crop: Rect;
		/**
		 * A clip rendered in another format (the slot's own layers): its
		 * centre and scale here. Without one it sits at `crop`.
		 */
		transform?: { position: Keyed<Vec2>; scale: Keyed<Vec2> };
		/** The file serves more than one format: named without one. */
		shared?: boolean;
	}[];
	/** Seconds on the slot's timeline (= the gameplay section's). */
	win: { count: number; countEnd: number } | null;
	/** Where the amount sits, canvas pixels, for the live text. */
	amountAt: Vec2 | null;
}

/** Images After Effects doesn't import: the export redraws them as PNG. */
const RASTER_TO_PNG = new Set(["webp", "avif"]);

/**
 * Formats in the order the export lists them: the owner's (2026-10-23),
 * YouTube for the PGM version, then legacy 1200x628 for a spec that still
 * names it.
 */
const ORDER: FormatId[] = [
	"stories",
	"reels",
	"portrait",
	"square",
	"youtube",
	"landscape",
];

/** Bundled faces the template falls back to, by PostScript name. */
const BUNDLED = {
	regular: { postscript: "Barlow-Regular", label: "Barlow Regular" },
	bold: { postscript: "Barlow-Bold", label: "Barlow Bold" },
	[GAME_FONTS.rounded]: { postscript: "LilitaOne", label: "Lilita One" },
	[GAME_FONTS.serif]: { postscript: "Cinzel-Black", label: "Cinzel Black" },
} as const;

/** AE's Gaussian Blur "Blurriness" for a CSS blur radius (a standard deviation). */
export const BLUR_TO_AE = 2;

const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
const r3 = (n: number) => Math.round(n * 1000) / 1000;
/** A 0-1 amount as AE percent, kept in 0-100: springs overshoot 1. */
const pct = (k: number) => Math.min(100, Math.max(0, 100 * k));
const sec = (frames: number) => r3(frames / FPS);
const v2 = (x: number, y: number): Vec2 => [r3(x), r3(y)];
const centre = ([x, y, w, h]: Rect): Vec2 => [x + w / 2, y + h / 2];

/** CSS colour to 0-1 RGB and alpha. Hex, rgb(), rgba(), transparent. */
export function parseColor(input: string | null | undefined): {
	rgb: RGB;
	alpha: number;
} {
	const c = (input ?? "").trim().toLowerCase();
	if (!c || c === "transparent") return { rgb: [0, 0, 0], alpha: 0 };
	if (c === "white") return { rgb: [1, 1, 1], alpha: 1 };
	if (c === "black") return { rgb: [0, 0, 0], alpha: 1 };
	const hex = /^#([0-9a-f]{3,8})$/.exec(c)?.[1];
	if (hex) {
		const full =
			hex.length <= 4
				? hex
						.split("")
						.map((d) => d + d)
						.join("")
				: hex;
		const n = (i: number) => Number.parseInt(full.slice(i, i + 2), 16) / 255;
		return {
			rgb: [r3(n(0)), r3(n(2)), r3(n(4))],
			alpha: full.length >= 8 ? r3(n(6)) : 1,
		};
	}
	const fn = /^rgba?\(([^)]+)\)$/.exec(c)?.[1];
	if (fn) {
		const parts = fn
			.split(/[\s,/]+/)
			.filter(Boolean)
			.map(Number);
		return {
			rgb: [r3(parts[0] / 255), r3(parts[1] / 255), r3(parts[2] / 255)],
			alpha: parts.length > 3 ? parts[3] : 1,
		};
	}
	return { rgb: [1, 1, 1], alpha: 1 };
}

/** Per-frame keyframes of `fn` over [from, to] frames, at comp time `at + frame`. */
function sample<T extends number | Vec2>(
	from: number,
	to: number,
	fn: (frame: number) => T,
	at = 0,
): { keys: { t: number; v: T }[] } {
	const keys: { t: number; v: T }[] = [];
	for (let f = from; f <= to; f++) {
		const raw = fn(f);
		const v = (
			Array.isArray(raw) ? [r3(raw[0]), r3(raw[1])] : r3(raw as number)
		) as T;
		keys.push({ t: sec(f + at), v });
	}
	// Runs of equal values need only their ends.
	return {
		keys: keys.filter(
			(k, i) =>
				i === 0 ||
				i === keys.length - 1 ||
				JSON.stringify(k.v) !== JSON.stringify(keys[i - 1].v) ||
				JSON.stringify(k.v) !== JSON.stringify(keys[i + 1].v),
		),
	};
}

/** Frames until a spring started at `delay` has settled. */
function springEnd(
	delay: number,
	config: Parameters<typeof spring>[0]["config"],
) {
	for (let f = 0; f < 240; f++) {
		const tail = [0, 1, 2, 3].every(
			(d) => Math.abs(spring({ frame: f + d, fps: FPS, config }) - 1) < 0.002,
		);
		if (tail) return delay + f;
	}
	return delay + 240;
}

/**
 * Where a `w`x`h` source goes so that it covers `full` (comp pixels), with
 * its anchor at `origin` (comp pixels) so scaling happens around that point.
 */
function place(
	full: Rect,
	w: number,
	_h: number,
	origin: Vec2 = centre(full),
	extra = 1,
) {
	const s = full[2] / w;
	return {
		anchor: v2((origin[0] - full[0]) / s, (origin[1] - full[1]) / s),
		position: v2(origin[0], origin[1]),
		scale: s * 100 * extra,
		s,
	};
}

/** A comp rect in a placed layer's own pixels (for masks). */
function toLayer(rect: Rect, full: Rect, s: number): Rect {
	return [
		r3((rect[0] - full[0]) / s),
		r3((rect[1] - full[1]) / s),
		r3(rect[2] / s),
		r3(rect[3] / s),
	];
}

/** The rect a Picture draws the whole image in, and its contained box. */
function pictureRects(image: RenderImage, rect: Rect) {
	const [tx, ty, tw, th] = image.trim ?? [0, 0, image.width, image.height];
	const box = contain(rect, tw / th);
	const s = box[2] / tw;
	const full: Rect = [
		box[0] - tx * s,
		box[1] - ty * s,
		image.width * s,
		image.height * s,
	];
	return { box, full };
}

/** Stops of a CSS gradient given as [colour, at] with `at` 0-1. */
const stops = (...list: [string, number][]): ShadeStop[] =>
	list.map(([color, at]) => ({ color, at: r3(at) }));

/** The radial pool a Scrim draws behind `rect`. */
function scrimShade(rect: Rect, strength: number, spread: number) {
	const [x, y, w, h] = rect;
	const dx = w * spread;
	const dy = h * spread;
	const outer: Rect = [x - dx, y - dy, w + dx * 2, h + dy * 2];
	const shade: Shade = {
		width: Math.max(2, Math.round(outer[2])),
		height: Math.max(2, Math.round(outer[3])),
		gradient: {
			kind: "radial",
			centre: [outer[2] / 2, outer[3] / 2],
			radius: [outer[2] / 2, outer[3] / 2],
			stops: stops(
				[`rgba(4,3,16,${r3(strength)})`, 0],
				[`rgba(4,3,16,${r3(strength * 0.8)})`, 0.55],
				["rgba(4,3,16,0)", 1],
			),
		},
	};
	return { shade, rect: outer };
}

class Builder {
	readonly files: AeFile[] = [];
	readonly comps: AeComp[] = [];
	readonly fonts = new Map<string, AeFontNote>();
	readonly notes = new Set<string>();
	private names = new FileNames();

	constructor(readonly input: DescribeInput) {}

	get measure() {
		return this.input.measure;
	}

	media(
		folder: SourceFolder,
		url: string,
		role: string,
		size?: Vec2,
		/** The extension when the URL has none (a media route). */
		named?: string,
	) {
		const ext = named ?? extensionOf(url);
		const ae = this.input.aeFootage?.[url];
		// AE imports no WebM (nor VP9's alpha): its MOV copy goes in instead.
		// Without one, the file is listed as not importable and a placeholder
		// stands in, rather than AE failing on it.
		const unreadable = !ae && ext === "webm";
		// An image from a media route has no extension (`/media/<id>`): it is
		// redrawn as PNG too, since After Effects won't import a `.bin`.
		const raster =
			RASTER_TO_PNG.has(ext) ||
			(folder === "images" && !named && !hasExtension(url));
		const { path, isNew } = this.names.path(
			folder,
			url,
			role,
			ae ? "mov" : raster ? "png" : named,
		);
		if (isNew) {
			this.files.push({
				id: path,
				path,
				source: ae
					? { kind: "url", url: ae.url }
					: raster
						? { kind: "png", url }
						: { kind: "url", url },
				importable: !unreadable,
				...(unreadable && {
					unreadable:
						"a WebM, which After Effects can't import; its MOV copy wasn't ready, so export again in a few minutes",
				}),
				...(size && { width: size[0], height: size[1] }),
			});
			if (unreadable)
				this.notes.add(
					"A WebM file is left out: After Effects can't import WebM and its MOV copy wasn't ready. Export again in a few minutes.",
				);
		}
		return path;
	}

	shade(role: string, shade: Shade) {
		// Very large pools are drawn smaller and scaled up in AE.
		const k = Math.min(1, 2048 / Math.max(shade.width, shade.height));
		const width = Math.max(2, Math.round(shade.width * k));
		const height = Math.max(2, Math.round(shade.height * k));
		const key = JSON.stringify(shade);
		const { path, isNew } = this.names.path("shades", key, role, "png");
		if (isNew)
			this.files.push({
				id: path,
				path,
				source: { kind: "shade", shade },
				importable: true,
				width,
				height,
			});
		return { file: path, width, height };
	}

	/** The font a style draws in, noted for the README. */
	font(style: TextStyleLike): { font: string; fontLabel: string } {
		const brand = style.fontFileId
			? this.input.fonts?.[style.fontFileId]
			: undefined;
		const game = (style as TextStyleLike & { gameFont?: string }).gameFont;
		const pick = brand
			? { postscript: brand.postscript, label: brand.label }
			: game && game in BUNDLED
				? BUNDLED[game as keyof typeof BUNDLED]
				: style.fontWeight >= 600
					? BUNDLED.bold
					: BUNDLED.regular;
		if (!this.fonts.has(pick.postscript))
			this.fonts.set(pick.postscript, {
				label: pick.label,
				postscript: pick.postscript,
				file: brand ? `Fonts/${brand.fileName}` : null,
				...(brand?.note
					? { note: brand.note }
					: !brand && { note: "Free on Google Fonts." }),
			});
		if (style.fontFileId && !brand)
			this.notes.add(
				"A brand font could not be read; its text layers use Barlow until you pick the brand's font.",
			);
		return { font: pick.postscript, fontLabel: pick.label };
	}

	comp(comp: AeComp) {
		this.comps.push(comp);
		return comp.id;
	}
}

/** Text effects of a brand style: shadow, glow, gradient fill. */
function textEffects(
	style: TextStyleLike,
	k: number,
	span: [number, number],
): { look: AeEffect[]; gradient: AeEffect | null } {
	const look: AeEffect[] = [];
	if (style.shadowColor && (style.shadowY || style.shadowBlur)) {
		const c = parseColor(style.shadowColor);
		look.push({
			type: "shadow",
			color: c.rgb,
			opacity: c.alpha,
			direction: 180,
			distance: r3((style.shadowY ?? 0) * k),
			softness: r3((style.shadowBlur ?? 0) * k),
		});
	}
	if (style.glowColor && style.glowBlur > 0) {
		const c = parseColor(style.glowColor);
		look.push({
			type: "shadow",
			color: c.rgb,
			opacity: c.alpha,
			direction: 180,
			distance: 0,
			softness: r3(style.glowBlur * k),
		});
	}
	const g = style.gradient;
	const gradient: AeEffect | null =
		g && g.length >= 2
			? {
					type: "gradient",
					from: parseColor(g[0]).rgb,
					to: parseColor(g[g.length - 1]).rgb,
					start: [0, r3(span[0])],
					end: [0, r3(span[1])],
				}
			: null;
	return { look, gradient };
}

/**
 * The built slot as a precomp the size of the format: its layer clips
 * (ProRes 4444 with alpha, each cropped to where it draws; the slot's own
 * rendered once and placed in every format) bottom to top at their places, and the amount as a hidden live text layer that counts like
 * the built slot's, for a designer who wants to retype it.
 */
function builtSlotComp(
	b: Builder,
	p: RenderProps,
	built: BuiltExport,
	seconds: number,
): string {
	const { width: W, height: H, id } = p.format;
	const order = new Map(BUILT_LAYERS.map((l, i) => [l.id, i]));
	const layers: AeLayer[] = [...built.clips]
		.sort((a, c) => (order.get(a.layer) ?? 0) - (order.get(c.layer) ?? 0))
		.map((clip) => {
			const info = BUILT_LAYERS.find((l) => l.id === clip.layer);
			const [x, y, w, h] = clip.crop;
			return {
				type: "footage" as const,
				name: layerName(info?.group ?? "SLOT", info?.part ?? clip.layer),
				file: b.media(
					"footage",
					clip.url,
					`Built_Slot_${nameField(info?.part ?? clip.layer).replace(/-/g, "_")}${clip.shared ? "" : `_${nameField(FORMAT_NAMES[id])}`}`,
					[w, h],
					"mov",
				),
				start: 0,
				from: 0,
				to: seconds,
				transform: {
					anchor: v2(w / 2, h / 2),
					...(clip.transform ?? { position: v2(x + w / 2, y + h / 2) }),
				},
			};
		});
	const money = p.footage.built?.spec.money;
	const amount = p.footage.built?.spec.win.amount;
	if (built.win && built.amountAt && money && amount != null) {
		const style = gameWinStyle(p);
		const size = r3(H * 0.06);
		const q = (s: string) => JSON.stringify(s);
		layers.push(
			...textLayers(b, {
				name: group("WIN", "Amount live text"),
				text: formatMoney(amount, money, undefined),
				style,
				size,
				at: built.amountAt,
				from: r3(built.win.count),
				to: seconds,
				span: [-size, 0],
				expression: [
					`var amount = ${amount}, from = ${r3(built.win.count)}, to = ${r3(built.win.countEnd)};`,
					"var t = Math.min(1, Math.max(0, (time - from) / Math.max(0.01, to - from)));",
					`var v = (amount * t).toFixed(${money.decimals});`,
					`var ip = v.split(".")[0], fp = v.split(".")[1] || "";`,
					'var g = "";',
					`for (var i = 0; i < ip.length; i++) { if (i > 0 && (ip.length - i) % 3 == 0) g += ${q(money.thousands)}; g += ip.charAt(i); }`,
					`var n = g + (fp ? ${q(money.decimal)} + fp : "");`,
					`var sp = ${q(money.space ? " " : "")};`,
					`${money.position === "after" ? `n + sp + ${q(money.text)}` : `${q(money.text)} + sp + n`};`,
				].join("\n"),
				comment:
					"Off by default: the WIN Amount clip above is the built slot's own lettering. Switch this on (and that clip off) to retype the amount; it counts like the built slot's (Source Text expression).",
			}).map((l) => ({ ...l, visible: false })),
		);
	}
	return b.comp({
		id: `${id}-built-slot`,
		name: elementName(id, "Built slot"),
		folder: "Elements",
		width: W,
		height: H,
		duration: seconds,
		layers,
	});
}

/**
 * One line of text in a brand style, at `size` px with its baseline at
 * `at` (comp pixels). A gradient style is two layers: the stroke, shadow
 * and glow underneath, the gradient fill on top.
 */
function textLayers(
	b: Builder,
	o: {
		name: string;
		text: string;
		style: TextStyleLike;
		size: number;
		at: Vec2;
		from: number;
		to: number;
		justify?: AeText["justify"];
		box?: Vec2;
		leading?: number;
		/** Where the gradient runs, relative to the baseline. */
		span: [number, number];
		expression?: string;
		anchor?: Vec2;
		scale?: Keyed<Vec2>;
		rotation?: number;
		opacity?: Keyed<number>;
		comment?: string;
	},
): AeLayer[] {
	const { style, size } = o;
	const k = size / style.fontSize;
	const fill = parseColor(style.color);
	const stroke =
		style.strokeColor && style.strokeWidth > 0
			? {
					color: parseColor(style.strokeColor).rgb,
					width: r3(style.strokeWidth * k),
				}
			: null;
	const { look, gradient } = textEffects(style, k, o.span);
	const text: AeText = {
		text: o.text,
		...b.font(style),
		size: r3(size),
		fill: fill.rgb,
		applyFill: true,
		stroke,
		tracking: Math.round(style.letterSpacing * 1000),
		justify: o.justify ?? "center",
		...(o.box && { box: o.box }),
		...(o.leading && { leading: r3(o.leading) }),
		...(o.expression && { expression: o.expression }),
	};
	const transform = {
		...(o.anchor && { anchor: o.anchor }),
		position: v2(o.at[0], o.at[1]),
		...(o.scale !== undefined && { scale: o.scale }),
		...(o.rotation && { rotation: o.rotation }),
		...(o.opacity !== undefined && { opacity: o.opacity }),
	};
	const base = {
		from: o.from,
		to: o.to,
		transform,
		...(o.comment && { comment: o.comment }),
	};
	if (!gradient)
		return [
			{
				...base,
				type: "text",
				name: o.name,
				text,
				...(look.length && { effects: look }),
			},
		];
	const under: AeLayer[] =
		stroke || look.length
			? [
					{
						...base,
						type: "text",
						name: `${o.name} (stroke and glow)`,
						text: { ...text, fill: parseColor(style.gradient?.at(-1)).rgb },
						...(look.length && { effects: look }),
					},
				]
			: [];
	return [
		...under,
		{
			...base,
			type: "text",
			name: o.name,
			text: { ...text, stroke: null },
			effects: [gradient],
			comment: [
				o.comment,
				`Gradient fill ${style.gradient?.join(" > ")} (AE: Gradient Ramp + Set Matte, first and last colour).`,
			]
				.filter(Boolean)
				.join(" "),
		},
	];
}

/** Baseline of a line drawn in a `lineHeight` box at `top`, as CSS sets it. */
function baseline(
	top: number,
	lineHeight: number,
	size: number,
	m: { ascent: number; descent: number },
) {
	return (
		top + (lineHeight - (m.ascent + m.descent) * size) / 2 + m.ascent * size
	);
}

/** The gradient's run for a line box (CSS paints it over the padded word box). */
function lineSpan(
	lineHeight: number,
	size: number,
	m: { ascent: number; descent: number },
): [number, number] {
	const top = -(
		(lineHeight - (m.ascent + m.descent) * size) / 2 +
		m.ascent * size
	);
	return [top - 0.3 * size, top + lineHeight + 0.3 * size];
}

function nullLayer(
	name: string,
	at: Vec2,
	from: number,
	to: number,
	comment: string,
): AeLayer {
	return {
		type: "null",
		name,
		from,
		to,
		transform: { position: v2(at[0], at[1]) },
		comment,
	};
}

function shadeLayer(
	b: Builder,
	name: string,
	role: string,
	shade: Shade,
	rect: Rect,
	from: number,
	to: number,
	extra: { opacity?: Keyed<number>; blend?: "screen"; comment?: string } = {},
): AeLayer {
	const file = b.shade(role, shade);
	const p = place(rect, file.width, file.height);
	return {
		type: "footage",
		name,
		file: file.file,
		start: 0,
		from,
		to,
		transform: {
			anchor: p.anchor,
			position: p.position,
			scale: [r3(p.scale), r3(p.scale)],
			...(extra.opacity !== undefined && { opacity: extra.opacity }),
		},
		...(extra.blend && { blend: extra.blend }),
		...(extra.comment && { comment: extra.comment }),
	};
}

/** A Picture: the image contained (by its visible part) in `rect`. */
function pictureLayer(
	b: Builder,
	name: string,
	role: string,
	image: RenderImage,
	rect: Rect,
	from: number,
	to: number,
	scaleKeys?: (s: number) => Keyed<Vec2>,
): { layer: AeLayer; box: Rect } {
	const { box, full } = pictureRects(image, rect);
	const file = b.media("images", image.url, role, [image.width, image.height]);
	const p = place(full, image.width, image.height, centre(box));
	return {
		box,
		layer: {
			type: "footage",
			name,
			file,
			start: 0,
			from,
			to,
			transform: {
				anchor: p.anchor,
				position: p.position,
				scale: scaleKeys ? scaleKeys(p.scale) : [r3(p.scale), r3(p.scale)],
			},
		},
	};
}

const group = (g: LayerGroup, part: string) => layerName(g, part);

/** Everything one format needs. */
function describeFormat(
	b: Builder,
	id: FormatId,
	p: RenderProps,
	reference: string | undefined,
): string {
	const { width: W, height: H } = p.format;
	const layout = layoutOf(p);
	const tw = tweaksOf(p);
	const hookF = Math.round(hookSeconds(p) * FPS);
	const gameF = Math.round(footageSeconds(p.footage) * FPS);
	const packF = Math.round(packshotSeconds(p) * FPS);
	const totalF = hookF + gameF + packF;
	const cut1 = hookF;
	const cut2 = hookF + gameF;
	const total = sec(totalF);
	const label = FORMAT_NAMES[id];
	const m = b.measure;

	// Shared elements of this format: the copy blocks and the disclaimer.
	const copy = (
		part: "Opening" | "Closing",
		text: [string, string],
		rect: Rect,
	) =>
		b.comp(
			copyComp(
				b,
				id,
				p,
				part,
				text,
				rect,
				total,
				m,
				part === "Opening" ? p.copyLook?.headline : p.copyLook?.packshot,
				part === "Opening" ? tw.textRotate : closingCopyOf(p).rotate,
			),
		);

	// 1 Hook ------------------------------------------------------------------
	const hookLayers: AeLayer[] = [];
	const hookS = sec(hookF);
	const clip = p.hook.clip;
	const opening = p.offer
		? null
		: copy("Opening", p.copy.headline, layout.headline);
	if (clip?.width && clip.height) {
		const placeH = heroPlacement(p, clip);
		const character = b.comp({
			id: `${id}-hook-character`,
			name: elementName(id, "Hook Character"),
			folder: "Elements",
			width: W,
			height: H,
			duration: hookS,
			layers: [
				...heroMedia(b, p, placeH, {
					url: clip.url,
					width: clip.width,
					height: clip.height,
					role: isWideFormat(id) ? "Hook_Clip_Landscape" : "Hook_Clip",
					folder: "footage",
					stretch: r3(100 / HOOK_CLIP_RATE),
					name: group("HOOK", "Clip"),
					duration: hookS,
					comment: `Plays at ${HOOK_CLIP_RATE}x (stretch ${r3(100 / HOOK_CLIP_RATE)}%), as Bedlam plays the generated clip.`,
				}),
				headGlow(b, p, placeH.head, hookF),
			],
		});
		const out = (f: number) =>
			interpolate(f, [hookF - DIVE_FRAMES, hookF], [0, 1], {
				...clamp,
				easing: Easing.in(Easing.quad),
			});
		const diveFrom = hookF - DIVE_FRAMES;
		hookLayers.push({
			type: "comp",
			comp: character,
			name: group("HOOK", "Character"),
			start: 0,
			from: 0,
			to: hookS,
			transform: {
				anchor: v2(placeH.head[0], placeH.head[1]),
				position: v2(placeH.head[0], placeH.head[1]),
				scale: sample(diveFrom, hookF, (f) => {
					const s = 100 * (1 + out(f) * 2.6);
					return [s, s] as Vec2;
				}),
			},
			effects: [
				{
					type: "blur",
					amount: sample(diveFrom, hookF, (f) => out(f) * 10 * BLUR_TO_AE),
				},
				{
					type: "brightness",
					amount: sample(diveFrom, hookF, (f) => 1 + out(f) * 0.9),
				},
			],
			comment:
				"The dive into the character's head before the slot: zoom, blur and brighten towards the cut.",
		});
		hookLayers.push(
			shadeLayer(
				b,
				group("HOOK", "Vignette"),
				`Shade_${label}_Hook_Vignette`,
				{
					width: W,
					height: H,
					gradient: {
						kind: "linear",
						angle: 180,
						stops: stops(
							["rgba(10,8,38,0.45)", 0],
							["rgba(10,8,38,0)", 0.22],
							["rgba(6,5,24,0)", 0.5],
							["rgba(6,5,24,0.7)", 1],
						),
					},
				},
				[0, 0, W, H],
				0,
				hookS,
				{ opacity: sample(diveFrom, hookF, (f) => 100 * (1 - out(f))) },
			),
		);
		// A full-frame wide hook shows only the brand logo; the copy comes in with the slot.
		if (opening && !(layout.hero && !placeH.area))
			hookLayers.push(
				copyEntrance(opening, layout.headline, hookF, "COPY Opening"),
			);
	} else {
		b.notes.add(
			"A format had no hook clip; its hook shows the still without Bedlam's animation.",
		);
		const image = p.hook.image;
		hookLayers.push(
			pictureLayer(
				b,
				group("HOOK", "Still"),
				"Hook_Still",
				image,
				layout.stage,
				0,
				hookS,
			).layer,
		);
		if (opening)
			hookLayers.push(
				copyEntrance(opening, layout.headline, hookF, "COPY Opening"),
			);
	}
	const hook = b.comp({
		id: `${id}-hook`,
		name: sectionName(id, "1 Hook"),
		folder: "Sections",
		width: W,
		height: H,
		duration: hookS,
		layers: hookLayers,
	});

	// 2 Gameplay ----------------------------------------------------------------
	const gameS = sec(gameF);
	const game = gameplay(b, p, gameF);
	if (opening)
		game.layers.push({
			type: "comp",
			comp: opening,
			name: group("COPY", "Opening"),
			start: 0,
			from: 0,
			to: gameS,
			transform: {},
		});
	const gameplayComp = b.comp({
		id: `${id}-gameplay`,
		name: sectionName(id, "2 Gameplay"),
		folder: "Sections",
		width: W,
		height: H,
		duration: gameS,
		layers: game.layers,
	});

	// 3 Packshot ----------------------------------------------------------------
	const packS = sec(packF);
	const closing = p.offer
		? null
		: copy("Closing", p.copy.packshot, layout.packHeadline);
	const packshotComp = b.comp({
		id: `${id}-packshot`,
		name: sectionName(id, "3 Packshot"),
		folder: "Sections",
		width: W,
		height: H,
		duration: packS,
		layers: packshot(b, id, p, packF, layout, closing),
	});

	// The resize ------------------------------------------------------------------
	const main: AeLayer[] = [];
	// The campaign's music and effects, under everything else.
	const sound = soundComp(b, id, p, total);
	if (sound)
		main.push({
			type: "comp",
			comp: sound,
			name: group("SOUND", "Music and Effects"),
			start: 0,
			from: 0,
			to: total,
			transform: {},
			comment:
				"The campaign's music, effects and voice, each on its cue at Bedlam's levels. Open the comp to move, swap or remix them.",
		});
	const bg = p.game.background;
	const cover = Math.max(W / bg.width, H / bg.height);
	const bgFile = b.media("images", bg.url, "Game_Background", [
		bg.width,
		bg.height,
	]);
	main.push({
		type: "footage",
		name: group("BG", "Game Background"),
		file: bgFile,
		start: 0,
		from: 0,
		to: total,
		transform: {
			anchor: v2(bg.width / 2, bg.height / 2),
			position: v2(W / 2, H / 2),
			// A slow push over the whole video.
			scale: {
				keys: [
					{ t: 0, v: [r3(cover * 100), r3(cover * 100)] },
					{ t: total, v: [r3(cover * 114), r3(cover * 114)] },
				],
			},
		},
	});
	main.push({
		type: "solid",
		name: group("BG", "Dim"),
		color: [0, 0, 0],
		size: [W, H],
		from: 0,
		to: total,
		transform: { opacity: 30 },
		comment:
			"Bedlam draws the background at 70% brightness (and 110% saturation).",
	});
	main.push(
		shadeLayer(
			b,
			group("BG", "Shade"),
			`Shade_${label}_Background`,
			{
				width: W,
				height: H,
				gradient: {
					kind: "linear",
					angle: 180,
					stops: stops(
						["rgba(14,10,58,0.92)", 0],
						["rgba(14,10,58,0.25)", 0.28],
						["rgba(10,8,38,0.15)", 0.55],
						["rgba(6,5,24,0.92)", 1],
					),
				},
			},
			[0, 0, W, H],
			0,
			total,
		),
	);
	main.push({
		type: "comp",
		comp: hook,
		name: group("SECTION", "1 Hook"),
		start: 0,
		from: 0,
		to: hookS,
		transform: {},
	});
	main.push({
		type: "comp",
		comp: gameplayComp,
		name: group("SECTION", "2 Gameplay"),
		start: sec(cut1),
		from: sec(cut1),
		to: sec(cut2),
		transform: game.shake ? { position: game.shake(cut1, [W / 2, H / 2]) } : {},
	});
	main.push({
		type: "comp",
		comp: packshotComp,
		name: group("SECTION", "3 Packshot"),
		start: sec(cut2),
		from: sec(cut2),
		to: total,
		transform: {},
	});
	main.push(flood(b, p, label, cut2, layout, W, H));
	if (p.offer) {
		const offer = b.comp(offerComp(b, id, p, layout.headline, total, m));
		main.push({
			type: "comp",
			comp: offer,
			name: group("OFFER", "Welcome Offer"),
			start: 0,
			from: 0,
			to: total,
			transform: {
				opacity: {
					keys: [
						{ t: 0, v: 0 },
						{ t: sec(10), v: 100 },
					],
				},
			},
			comment: `The PSMM welcome offer, the same over the whole video ("${p.offer.layout}" layout in Bedlam).`,
		});
	}
	main.push(...addedTextLayers(b, p, [cut1, cut2, totalF], m));
	if (tw.effects > 0)
		main.push(
			nullLayer(
				group("FX", "Copy Sparkles (not exported)"),
				centre(layout.headline),
				0,
				total,
				"Bedlam twinkles small sparkles over the copy and runs glare sweeps across it. These are drawn in code each frame; see the REF layer.",
			),
		);
	// OSMM Stories carry no brand logo (owner, 2026-10-23).
	const brandLogo = p.format.brandLogo !== false;
	if (brandLogo && tw.logoShadowOpacity > 0) {
		const s = scrimShade(layout.logo, tw.logoShadowOpacity, 0.3);
		main.push(
			shadeLayer(
				b,
				group("LOGO", "Brand Shadow"),
				`Shade_${label}_Logo_Shadow`,
				s.shade,
				s.rect,
				0,
				total,
			),
		);
	}
	if (brandLogo)
		main.push(
			pictureLayer(
				b,
				group("LOGO", "Brand"),
				"Brand_Logo",
				p.brand.logo,
				layout.logo,
				0,
				total,
			).layer,
		);
	if (tw.disclaimerShadowOpacity > 0) {
		const s = scrimShade(layout.disclaimer, tw.disclaimerShadowOpacity, 0.12);
		main.push(
			shadeLayer(
				b,
				group("DISCLAIMER", "Shadow"),
				`Shade_${label}_Disclaimer_Shadow`,
				s.shade,
				s.rect,
				0,
				total,
			),
		);
	}
	const disclaimer = b.comp(
		disclaimerComp(b, id, p, layout.disclaimer, total, m),
	);
	main.push({
		type: "comp",
		comp: disclaimer,
		name: group("DISCLAIMER", "Compliance"),
		start: 0,
		from: 0,
		to: total,
		transform: {},
		comment:
			"The market's approved disclaimer, badges and (when switched on) the AI label, exactly as Bedlam renders them. Do not edit the wording.",
	});
	main.push(
		shadeLayer(
			b,
			group("FX", "Flash"),
			`Shade_${label}_Flash`,
			{
				width: W,
				height: H,
				gradient: {
					kind: "radial",
					centre: [W / 2, H / 2],
					radius: [Math.hypot(W, H) / 2, Math.hypot(W, H) / 2],
					stops: stops(["#fff7d6", 0], ["#ffd36b", 0.6], ["#ffb300", 1]),
				},
			},
			[0, 0, W, H],
			sec(Math.max(0, cut1 - 3)),
			sec(cut1 + 6),
			{
				blend: "screen",
				opacity: {
					keys: [
						{ t: sec(cut1 - 3), v: 0 },
						{ t: sec(cut1), v: 55 },
						{ t: sec(cut1 + 6), v: 0 },
					],
				},
				comment:
					"A quick white-gold flash hides the cut from the hook to the slot.",
			},
		),
	);
	main.push({
		type: "guides",
		name: group("GUIDE", "Safe Zones"),
		from: 0,
		to: total,
		guide: true,
		transform: {},
		rects: [
			...p.format.safe.map((rect, i) => ({
				name: `Safe zone ${i + 1}`,
				rect,
				color: [0.2, 0.9, 0.4] as RGB,
			})),
			// Red, as in the owner's safe-zone guides.
			...(p.format.disclaimer
				? [
						{
							name: "Disclaimer zone",
							rect: p.format.disclaimer,
							color: [0.85, 0.2, 0.25] as RGB,
						},
					]
				: []),
			...(p.format.offer
				? [
						{
							name: "Offer zone",
							rect: p.format.offer,
							color: [0.18, 0.83, 1] as RGB,
						},
					]
				: []),
			// The market's warning box (Spain): its place only; the box
			// itself is not exported yet.
			...(p.format.warning
				? [
						{
							name: "Warning box (add it here)",
							rect: p.format.warning.box,
							color: [1, 1, 1] as RGB,
						},
					]
				: []),
		],
		comment: `The ${p.channel.toUpperCase()} channel's zones for this format (docs/safe-zones.md): text, logos and the offer stay inside the green boxes, the disclaimer inside the red one.${p.format.brandLogo === false ? " No brand logo in this format." : ""}${p.format.warning ? " The market's warning box goes in the white one: it is not part of this export, so add it before delivery." : ""} Guide layer, not rendered.`,
	});
	if (reference)
		main.push({
			type: "footage",
			name: group("REF", "Bedlam Render"),
			// Bedlam's renders are MP4, served from a route without an extension.
			file: b.media(
				"reference",
				reference,
				`Reference_${label}`,
				undefined,
				"mp4",
			),
			start: 0,
			from: 0,
			to: total,
			guide: true,
			visible: false,
			transform: {},
			comment:
				"Bedlam's own render of this format, to compare against. Guide layer, hidden, not rendered.",
		});
	return b.comp({
		id,
		name: resizeName(id, W, H),
		folder: "Resizes",
		width: W,
		height: H,
		duration: total,
		layers: main,
		comment: `${label}: hook ${sec(hookF)} s, slot ${sec(gameF)} s, packshot ${sec(packF)} s at ${FPS} fps.`,
	});
}

/** A gain (0-1 and above) as After Effects' Audio Levels, decibels. */
const decibels = (gain: number) =>
	gain <= 0.004 ? -48 : r3(Math.max(-48, 20 * Math.log10(gain)));

/**
 * The format's sound as its own comp: one layer per play of a file (a loop
 * is one layer per repeat), at the cue's time, with the mix's level as
 * Audio Levels keyframes (fades, the music dipping under the voice).
 */
function soundComp(b: Builder, id: FormatId, p: RenderProps, total: number) {
	const plays = soundPlays(p);
	if (!plays.length) return null;
	const level = playLevels(plays);
	const counts = new Map<string, number>();
	const layers: AeLayer[] = [];
	// The music first, so it sits at the bottom; then every cue in order.
	const ordered = [
		...plays.filter((x) => x.cue.sound === "music"),
		...plays.filter((x) => x.cue.sound !== "music"),
	];
	for (const play of ordered) {
		const role = play.cue.sound;
		const label = role
			.split("_")
			.map((w) => w[0].toUpperCase() + w.slice(1))
			.join(" ");
		const n = (counts.get(role) ?? 0) + 1;
		counts.set(role, n);
		const keyed = sample(play.start, play.stop, (f) =>
			decibels(level(play, f)),
		);
		const steady = keyed.keys.every((k) => k.v === keyed.keys[0].v);
		layers.push({
			type: "audio",
			file: b.media(
				"audio",
				play.file.url,
				role === "music" ? "Music" : `Sound_${label}`,
				undefined,
				hasExtension(play.file.url) ? undefined : "wav",
			),
			name: group("SOUND", n > 1 ? `${label} ${n}` : label),
			start: sec(play.start),
			from: sec(play.start),
			to: sec(play.stop),
			level: steady ? keyed.keys[0].v : keyed,
			transform: {},
		});
	}
	return b.comp({
		id: `${id}-sound`,
		name: elementName(id, "Sound"),
		folder: "Elements",
		width: p.format.width,
		height: p.format.height,
		duration: total,
		layers,
		comment:
			"Music, effects and voice as Bedlam mixes them. Levels are in decibels; 0 dB is the file as made.",
	});
}

/** The copy block coming in: fades up, rises and grows from 90%. */
function copyEntrance(
	comp: string,
	rect: Rect,
	until: number,
	name: string,
): AeLayer {
	const config = { damping: 14 };
	const end = Math.min(until, springEnd(14, config));
	const at = (f: number) => spring({ frame: f - 14, fps: FPS, config });
	const c = centre(rect);
	return {
		type: "comp",
		comp,
		name,
		start: 0,
		from: 0,
		to: sec(until),
		transform: {
			anchor: v2(c[0], c[1]),
			position: sample(0, end, (f) => [c[0], c[1] + (1 - at(f)) * 60] as Vec2),
			scale: sample(0, end, (f) => {
				const s = 100 * (0.9 + at(f) * 0.1);
				return [s, s] as Vec2;
			}),
			opacity: sample(0, end, (f) => pct(at(f))),
		},
	};
}

/** A point turned by `degrees` about `about`, as CSS rotate() turns it. */
function turnAbout(about: Vec2, degrees: number): (at: Vec2) => Vec2 {
	if (!degrees) return (at) => at;
	const a = (degrees * Math.PI) / 180;
	return ([x, y]) => [
		about[0] + (x - about[0]) * Math.cos(a) - (y - about[1]) * Math.sin(a),
		about[1] + (x - about[0]) * Math.sin(a) + (y - about[1]) * Math.cos(a),
	];
}

/**
 * The texts a person added, each line an editable text layer in its brand
 * style, on for the sections ticked (one set of layers per run of sections).
 */
function addedTextLayers(
	b: Builder,
	p: RenderProps,
	cuts: [number, number, number],
	m: AeMeasure,
): AeLayer[] {
	const layers: AeLayer[] = [];
	const starts = [0, cuts[0], cuts[1]];
	(p.texts ?? []).forEach((layer, n) => {
		if (!layer.text.trim()) return;
		const set = textLayerSet(p, layer, (style, text, scale) =>
			m.width(style, caseOf(style, text), style.fontSize * scale),
		);
		const size = set.style.fontSize * set.scale;
		const metrics = m.metrics(set.style);
		const turn = turnAbout(centre(set.rect), layer.rotate);
		// Runs of sections it shows in, as [first frame, last frame).
		const runs: [number, number][] = [];
		VIDEO_SECTIONS.forEach((section, i) => {
			if (!layer.show[section]) return;
			const last = runs.at(-1);
			if (last && last[1] === starts[i]) last[1] = cuts[i];
			else runs.push([starts[i], cuts[i]]);
		});
		for (const [from, to] of runs)
			set.lines.forEach((line, i) => {
				if (!line.trim()) return;
				layers.push(
					...textLayers(b, {
						name: group("TEXT", `Added ${n + 1} Line ${i + 1}`),
						text: caseOf(set.style, line),
						style: set.style,
						size,
						at: turn([
							set.centres[i],
							baseline(
								set.rect[1] + i * set.lineHeight,
								set.lineHeight,
								size,
								metrics,
							),
						]),
						...(layer.rotate && { rotation: layer.rotate }),
						from: sec(from),
						to: sec(to),
						opacity: {
							keys: [
								{ t: sec(from), v: 0 },
								{ t: sec(from + 8), v: 100 },
							],
						},
						span: lineSpan(set.lineHeight, size, metrics),
						comment: `Added in Bedlam, brand ${layer.role} style.`,
					}),
				);
			});
	});
	return layers;
}

/** The copy's two parts as TwoTone sets them, line by line, over its shadow. */
function copyComp(
	b: Builder,
	id: FormatId,
	p: RenderProps,
	part: "Opening" | "Closing",
	text: [string, string],
	rect: Rect,
	total: number,
	m: AeMeasure,
	look: CopyLook | null = null,
	/** Degrees the block is turned about the middle of `rect`. */
	rotate = 0,
): AeComp {
	const { width: W, height: H } = p.format;
	const tw = tweaksOf(p);
	const set = m.twoTone(p, text, rect, look);
	const turn = turnAbout(centre(rect), rotate);
	const layers: AeLayer[] = [];
	if (tw.copyShadowOpacity > 0) {
		const s = scrimShade(set.scrim, tw.copyShadowOpacity, 0.3);
		layers.push(
			shadeLayer(
				b,
				group("COPY", "Shadow"),
				`Shade_${FORMAT_NAMES[id]}_Copy_${part}_Shadow`,
				s.shade,
				s.rect,
				0,
				total,
			),
		);
	}
	const top0 = rect[1] + (rect[3] - set.lines.length * set.lineHeight) / 2;
	set.lines.forEach((line, i) => {
		const style = line.style ?? styleFor(p, line.role);
		const size = style.fontSize * set.scale;
		const metrics = m.metrics(style);
		const y = baseline(
			top0 + i * set.lineHeight,
			set.lineHeight,
			size,
			metrics,
		);
		layers.push(
			...textLayers(b, {
				name: group("COPY", `Line ${i + 1}`),
				text: line.words.map((w) => caseOf(style, w)).join(" "),
				style,
				size,
				at: turn([line.x ?? rect[0] + rect[2] / 2, y]),
				...(rotate && { rotation: rotate }),
				from: 0,
				to: total,
				span: lineSpan(set.lineHeight, size, metrics),
				comment: `Brand ${line.role} style.`,
			}),
		);
	});
	if (tw.wordSpacing !== 0)
		b.notes.add(
			`Word spacing is set to ${tw.wordSpacing > 0 ? "+" : ""}${tw.wordSpacing} em in Bedlam; AE text uses normal word spaces, so adjust the copy's spaces if it must match exactly.`,
		);
	return {
		id: `${id}-copy-${part.toLowerCase()}`,
		name: elementName(id, `Copy ${part}`),
		folder: "Elements",
		width: W,
		height: H,
		duration: total,
		layers,
	};
}

/**
 * The hook clip or a still at its placement; in wide formats it covers its
 * column and fades at the inner edge into a blurred copy of the hook still.
 */
function heroMedia(
	b: Builder,
	p: RenderProps,
	at: HeroPlace,
	media: {
		url: string;
		width: number;
		height: number;
		role: string;
		folder: SourceFolder;
		stretch?: number;
		name: string;
		duration: number;
		comment?: string;
	},
): AeLayer[] {
	const { width: W, height: H } = p.format;
	const layers: AeLayer[] = [];
	if (at.area) {
		const still = p.hook.image;
		const back = focusCover(
			still.width,
			still.height,
			W,
			H,
			p.hook.focus ?? DEFAULT_FOCUS,
		);
		const bp = place(
			back.rect,
			still.width,
			still.height,
			centre(back.rect),
			1.1,
		);
		layers.push({
			type: "footage",
			name: group(media.name.startsWith("PACK") ? "PACK" : "HOOK", "Backdrop"),
			file: b.media("images", still.url, "Hook_Still", [
				still.width,
				still.height,
			]),
			start: 0,
			from: 0,
			to: media.duration,
			transform: {
				anchor: bp.anchor,
				position: bp.position,
				scale: [r3(bp.scale), r3(bp.scale)],
			},
			effects: [
				{ type: "blur", amount: 28 * BLUR_TO_AE },
				{ type: "brightness", amount: 0.45 },
			],
			comment:
				"A blurred, darkened copy of the hook still behind the copy column.",
		});
	}
	const mp = place(at.rect, media.width, media.height);
	const masks = at.area
		? (() => {
				const [x, y, w, h] = at.area;
				const edge = x + w * 0.86;
				return [
					{
						name: "Column",
						rect: toLayer(at.area, at.rect, mp.s),
						mode: "add" as const,
					},
					{
						name: "Fade to the copy",
						rect: toLayer([x - w, y - h, edge - (x - w), h * 3], at.rect, mp.s),
						feather: [r3((w * 0.28) / mp.s), 0] as Vec2,
						mode: "intersect" as const,
					},
				];
			})()
		: undefined;
	layers.push({
		type: "footage",
		name: media.name,
		file: b.media(media.folder, media.url, media.role, [
			media.width,
			media.height,
		]),
		start: 0,
		...(media.stretch && { stretch: media.stretch }),
		from: 0,
		to: media.duration,
		transform: {
			anchor: mp.anchor,
			position: mp.position,
			scale: [r3(mp.scale), r3(mp.scale)],
		},
		...(masks && { masks }),
		...(media.comment && { comment: media.comment }),
	});
	return layers;
}

/** Golden light swelling from the character's head before the dive's cut. */
function headGlow(
	b: Builder,
	p: RenderProps,
	head: Vec2,
	hookF: number,
): AeLayer {
	const size = Math.min(p.format.width, p.format.height) * 0.22;
	const r1 = size * 2.2;
	const glow = (f: number) =>
		interpolate(f, [hookF - GLOW_FRAMES, hookF], [0, 1], {
			...clamp,
			easing: Easing.in(Easing.quad),
		});
	const from = hookF - GLOW_FRAMES;
	const file = b.shade(`Shade_${FORMAT_NAMES[p.format.id]}_Head_Glow`, {
		width: Math.round(r1 * 2),
		height: Math.round(r1 * 2),
		gradient: {
			kind: "radial",
			centre: [r1, r1],
			radius: [r1, r1],
			stops: stops(
				["rgba(255,251,225,1)", 0],
				["rgba(255,214,110,0.85)", 0.35],
				["rgba(255,170,30,0.45)", 0.7],
				["rgba(255,150,0,0)", 1],
			),
		},
	});
	const base = (r1 * 2) / file.width;
	return {
		type: "footage",
		name: group("FX", "Head Glow"),
		file: file.file,
		start: 0,
		from: sec(from),
		to: sec(hookF),
		blend: "screen",
		transform: {
			anchor: v2(file.width / 2, file.height / 2),
			position: v2(head[0], head[1]),
			scale: sample(from, hookF, (f) => {
				const s = 100 * base * ((0.6 + glow(f) * 1.6) / 2.2);
				return [s, s] as Vec2;
			}),
			opacity: sample(from, hookF, (f) => 100 * glow(f)),
		},
	};
}

/** The slot: the picked take, or the cropped recording with the win popup. */
function gameplay(
	b: Builder,
	p: RenderProps,
	gameF: number,
): {
	layers: AeLayer[];
	shake?: (at: number, rest: Vec2) => Keyed<Vec2>;
} {
	const gameS = sec(gameF);
	const tw = tweaksOf(p);
	const stage = slotStage(p);
	const sc = centre(stage);
	const arrive = (f: number) =>
		interpolate(f, [0, DIVE_FRAMES], [1, 0], {
			...clamp,
			easing: Easing.out(Easing.cubic),
		});
	const leave = (f: number) =>
		interpolate(f, [gameF - FLOOD_FRAMES, gameF], [0, 1], {
			...clamp,
			easing: Easing.in(Easing.quad),
		});
	const zoom = (f: number) => 100 * (1 + arrive(f) * 0.55 + leave(f) * 0.12);
	// Keys only where the zoom moves: the dive in and the flood out.
	const moving = (fn: (f: number) => number) => ({
		keys: [
			...sample(0, DIVE_FRAMES, fn).keys,
			...sample(gameF - FLOOD_FRAMES, gameF, fn).keys,
		],
	});
	const zoomKeys = moving(zoom);
	const scaled = (s: number): Keyed<Vec2> => ({
		keys: zoomKeys.keys.map((k) => ({
			t: k.t,
			v: [r3((k.v * s) / 100), r3((k.v * s) / 100)] as Vec2,
		})),
	});
	const blur = moving((f) => arrive(f) * 14 * BLUR_TO_AE);
	const bright = moving((f) => 1 + arrive(f) * 0.7 + leave(f) * 0.5);
	const { slotTrimTop: top, slotTrimBottom: bottom } = tw;
	const layers: AeLayer[] = [];
	if (p.footage.built) {
		const built = b.input.builtLayers?.[p.format.id];
		if (!built?.clips.length) {
			b.notes.add(
				"The built slot's layers weren't rendered in time, so its gameplay section has only its frame and copy: export again in a few minutes.",
			);
			return { layers };
		}
		const compId = builtSlotComp(b, p, built, gameS);
		layers.push({
			type: "comp",
			name: group("SLOT", "Built slot"),
			comp: compId,
			start: 0,
			from: 0,
			to: gameS,
			transform: {
				anchor: v2(sc[0], sc[1]),
				position: v2(sc[0], sc[1]),
				scale: scaled(100),
			},
			effects: [
				{ type: "blur", amount: blur },
				{ type: "brightness", amount: bright },
			],
			comment:
				"The built slot (Built from game art): each part is its own layer in this precomp, so it can be re-timed, moved or swapped. It dives in and floods out like the rest.",
		});
		return { layers };
	}
	const clip = p.footage.clip;
	if (clip?.width && clip.height) {
		const file = b.media(
			"footage",
			clip.url,
			clip.transparent ? "Slot_Take_Cutout" : "Slot_Take",
			[clip.width, clip.height],
		);
		const sp = place(stage, clip.width, clip.height);
		const trim =
			top || bottom
				? [
						{
							name: "Trim",
							rect: [
								0,
								r3(clip.height * top),
								clip.width,
								r3(clip.height * (1 - top - bottom)),
							] as Rect,
							mode: "add" as const,
						},
					]
				: [];
		const unit = Math.min(stage[2], stage[3]);
		if (clip.transparent) {
			const glow = parseColor(winPalette(p).glow);
			layers.push({
				type: "footage",
				name: group("SLOT", "Take"),
				file,
				start: 0,
				from: 0,
				to: gameS,
				transform: {
					anchor: sp.anchor,
					position: sp.position,
					scale: scaled(sp.scale),
				},
				...(trim.length && { masks: trim }),
				effects: [
					{ type: "blur", amount: blur },
					{ type: "brightness", amount: bright },
					{
						type: "shadow",
						color: [0, 0, 0],
						opacity: 0.55,
						direction: 180,
						distance: r3(unit * 0.04),
						softness: r3(unit * 0.05),
					},
					{
						type: "shadow",
						color: glow.rgb,
						opacity: glow.alpha,
						direction: 180,
						distance: 0,
						softness: r3(unit * 0.04),
					},
				],
				comment:
					"The picked slot take, cut out of its background (ProRes 4444 with alpha, made from Bedlam's VP9 WebM), set into the scene with a shadow and a glow in the game's win colour. It dives in and floods out like the rest.",
			});
		} else {
			// A blurred, darkened copy behind, wider than the take.
			const cover = Math.max(stage[2] / clip.width, stage[3] / clip.height);
			const boxW = stage[2] / cover;
			const boxH = stage[3] / cover;
			const box: Rect = [
				(clip.width - boxW) / 2,
				(clip.height - boxH) / 2 + boxH * top,
				boxW,
				boxH * (1 - top - bottom),
			];
			layers.push({
				type: "footage",
				name: group("SLOT", "Take Backdrop"),
				file,
				start: 0,
				from: 0,
				to: gameS,
				transform: {
					anchor: v2(clip.width / 2, clip.height / 2),
					position: v2(sc[0], sc[1]),
					scale: scaled(cover * 125),
					opacity: 85,
				},
				masks: [{ name: "Box", rect: box.map(r3) as Rect, mode: "add" }],
				effects: [
					{ type: "blur", amount: 40 * BLUR_TO_AE },
					{ type: "brightness", amount: 0.55 },
				],
			});
			const feather = Math.round(unit * 0.08);
			const fs = feather / sp.s;
			layers.push({
				type: "footage",
				name: group("SLOT", "Take"),
				file,
				start: 0,
				from: 0,
				to: gameS,
				transform: {
					anchor: sp.anchor,
					position: sp.position,
					scale: scaled(sp.scale),
				},
				masks: [
					...trim,
					{
						name: "Soft edges",
						rect: [
							r3(fs / 2),
							r3(fs / 2),
							r3(clip.width - fs),
							r3(clip.height - fs),
						],
						feather: [r3(fs), r3(fs)],
						mode: trim.length ? "intersect" : "add",
					},
				],
				effects: [
					{ type: "blur", amount: blur },
					{ type: "brightness", amount: bright },
				],
				comment:
					"The picked slot take (no cut-out yet): its edges fade into a blurred copy of itself.",
			});
		}
		return { layers };
	}

	// The cropped recording, in a reel frame, with the campaign's win.
	const f = p.footage;
	const [cx, cy, cw, ch] = f.crop;
	const s = stage[2] / cw;
	const full: Rect = [
		stage[0] - cx * s,
		stage[1] - cy * s,
		f.width * s,
		f.height * s,
	];
	const fp = place(full, f.width, f.height, sc);
	layers.push(
		nullLayer(
			group("FX", "Reel Frame (not exported)"),
			sc,
			0,
			gameS,
			"Bedlam draws a glowing frame in the game's win colours around the reels, flaring as the win lands. Drawn in code; see the REF layer.",
		),
	);
	layers.push({
		type: "footage",
		name: group("SLOT", "Gameplay"),
		file: b.media("footage", f.url, "Gameplay_Recording", [f.width, f.height]),
		start: r3(-f.start / f.playbackRate),
		...(f.playbackRate !== 1 && { stretch: r3(100 / f.playbackRate) }),
		from: 0,
		to: sec(gameF),
		transform: {
			anchor: fp.anchor,
			position: fp.position,
			scale: scaled(fp.scale),
		},
		masks: [
			{
				name: "Crop and trims",
				rect: [cx, r3(cy + ch * top), cw, r3(ch * (1 - top - bottom))],
				mode: "add",
			},
		],
		effects: [
			{ type: "blur", amount: blur },
			{ type: "brightness", amount: bright },
			{
				type: "shadow",
				color: [0, 0, 0],
				opacity: 0.7,
				direction: 180,
				distance: 25,
				softness: 60,
			},
		],
		comment: `The game's recording from ${f.start} s to ${f.end} s, cropped to the reels.`,
	});
	if (!f.win) return { layers };
	const winFrame = Math.round(((f.win.start - f.start) / f.playbackRate) * FPS);
	const land = Math.round(WIN_COUNT_SECONDS * FPS);
	const winAt = sec(winFrame);
	layers.push({
		type: "solid",
		name: group("WIN", "Dim"),
		color: [6 / 255, 4 / 255, 20 / 255].map(r3) as RGB,
		size: [Math.round(stage[2]), Math.round(stage[3])],
		from: winAt,
		to: gameS,
		transform: {
			position: v2(sc[0], sc[1]),
			opacity: {
				keys: [
					{ t: winAt, v: 0 },
					{ t: sec(winFrame + 6), v: 30 },
				],
			},
		},
	});
	layers.push(
		nullLayer(
			group("FX", "Win Burst (not exported)"),
			centre(winRect(p)),
			winAt,
			gameS,
			"Bedlam's win burst: gold rays, sparkles, the game's symbols flying out and coins (gems where the market forbids money imagery). Drawn in code; see the REF layer.",
		),
	);
	const style = gameWinStyle(p);
	const amount = formatAmount(f.win.amount, p.locale);
	const natural = b.measure.width(style, amount, style.fontSize);
	const fit = Math.min(1.8, (stage[2] * 0.7) / natural);
	const size = style.fontSize * fit;
	const box = winRect(p);
	const c = centre(box);
	const metrics = b.measure.metrics(style);
	const lh = size * style.lineHeight;
	const y = baseline(c[1] - lh / 2, lh, size, metrics);
	const appear = (w: number) =>
		spring({ frame: w, fps: FPS, config: { damping: 10, mass: 0.6 } });
	const pop = (w: number) =>
		spring({
			frame: w - land,
			fps: FPS,
			config: { damping: 6, stiffness: 180 },
		});
	const progress = (w: number) =>
		interpolate(w, [0, land], [0, 1], {
			...clamp,
			easing: Easing.out(Easing.cubic),
		});
	const scaleAt = (w: number) =>
		Math.max(
			0,
			0.5 * appear(w) +
				(w >= land ? 0.55 + pop(w) * 0.45 : 0.5 + progress(w) * 0.4) -
				0.5,
		);
	const settle = Math.min(
		gameF - winFrame,
		springEnd(land, { damping: 6, stiffness: 180 }),
	);
	const sep = JSON.stringify(p.locale.thousandsSeparator);
	layers.push(
		...textLayers(b, {
			name: group("WIN", "Amount"),
			text: amount,
			style,
			size,
			at: c,
			anchor: v2(0, c[1] - y),
			from: winAt,
			to: gameS,
			span: lineSpan(lh, size, metrics),
			scale: sample(
				0,
				settle,
				(w) => [100 * scaleAt(w), 100 * scaleAt(w)] as Vec2,
				winFrame,
			),
			expression: [
				`var amount = ${f.win.amount};`,
				`var land = ${WIN_COUNT_SECONDS};`,
				"var t = Math.min(1, Math.max(0, (time - inPoint) / land));",
				"var n = String(Math.round(amount * (1 - Math.pow(1 - t, 3))));",
				'var out = "";',
				`for (var i = 0; i < n.length; i++) { if (i > 0 && (n.length - i) % 3 == 0) out += ${sep}; out += n.charAt(i); }`,
				"out;",
			].join("\n"),
			comment: `The campaign's win (${amount}) counts up over ${WIN_COUNT_SECONDS} s, then pops (Source Text expression). Bedlam also sweeps a glare across it.`,
		}),
	);
	// The frame shakes as the amount lands.
	const shake = (at: number, rest: Vec2): Keyed<Vec2> =>
		sample(
			winFrame + land - 1,
			winFrame + land + 10,
			(fr) => {
				const w = fr - winFrame;
				const d =
					w >= land && w < land + 10
						? Math.sin(w * 2.7) * (land + 10 - w) * 1.6
						: 0;
				return [rest[0] + d, rest[1] + d * 0.6] as Vec2;
			},
			at,
		);
	return { layers, shake };
}

/** The closing shot: the image, its fade, the game logo and the closing copy. */
function packshot(
	b: Builder,
	id: FormatId,
	p: RenderProps,
	packF: number,
	layout: Layout,
	closing: string | null,
): AeLayer[] {
	const { width: W, height: H } = p.format;
	const packS = sec(packF);
	const tw = tweaksOf(p);
	const label = FORMAT_NAMES[id];
	const shadow = tw.logoShadowOpacity / TWEAKS.logoShadowOpacity.value;
	const composed = p.packshot ?? null;
	const image = composed ?? p.hook.image;
	const tall = image.height >= image.width;
	const placed = heroPlacement(
		p,
		image,
		composed && tall ? [0.5, 0.13] : [0.5, 0.22],
		composed ? (tall ? [0.5, 0.12] : [0.22, 0.15]) : undefined,
	);
	const at: HeroPlace = {
		...placed,
		...adjustPlacement(
			placed.rect,
			placed.head,
			placed.area ?? [0, 0, W, H],
			[W, H],
			{ x: tw.packArtX, y: tw.packArtY, scale: tw.packArtScale },
		),
	};
	const art = b.comp({
		id: `${id}-packshot-image`,
		name: elementName(id, "Packshot Image"),
		folder: "Elements",
		width: W,
		height: H,
		duration: packS,
		layers: heroMedia(b, p, at, {
			url: image.url,
			width: image.width,
			height: image.height,
			role: composed
				? tall
					? "Packshot_Tall"
					: "Packshot_Wide"
				: "Hook_Still",
			folder: "images",
			name: group("PACK", "Image"),
			duration: packS,
		}),
	});
	const layers: AeLayer[] = [];
	layers.push({
		type: "comp",
		comp: art,
		name: group("PACK", "Image"),
		start: 0,
		from: 0,
		to: packS,
		transform: {
			anchor: v2(at.head[0], at.head[1]),
			position: v2(at.head[0], at.head[1]),
			scale: {
				keys: [
					{ t: 0, v: [106, 106] },
					{ t: packS, v: [112, 112] },
				],
			},
		},
	});
	const fade = layout.hero
		? {
				angle: 90,
				list: stops(
					["rgba(6,5,24,0)", 0.4],
					["rgba(6,5,24,0.7)", 0.55],
					["rgba(6,5,24,0.88)", 1],
				),
			}
		: {
				angle: 180,
				list: stops(
					["rgba(6,5,24,0.35)", 0],
					["rgba(6,5,24,0)", 0.18],
					["rgba(6,5,24,0)", 0.38],
					["rgba(6,5,24,0.75)", 0.62],
					["rgba(6,5,24,0.95)", 1],
				),
			};
	layers.push(
		shadeLayer(
			b,
			group("PACK", "Fade"),
			`Shade_${label}_Packshot_Fade`,
			{
				width: W,
				height: H,
				gradient: { kind: "linear", angle: fade.angle, stops: fade.list },
			},
			[0, 0, W, H],
			0,
			packS,
		),
	);
	if (p.game.logo && tw.effects > 0)
		layers.push(
			nullLayer(
				group("FX", "Logo Sparkles and Shine (not exported)"),
				centre(layout.packLogo),
				0,
				packS,
				"Bedlam twinkles sparkles around the game logo and sweeps a glare across it. Drawn in code; see the REF layer.",
			),
		);
	if (p.game.logo && shadow > 0) {
		const s = scrimShade(layout.packLogo, 0.18 * shadow, 0.2);
		layers.push(
			shadeLayer(
				b,
				group("PACK", "Logo Shadow"),
				`Shade_${label}_Game_Logo_Shadow`,
				s.shade,
				s.rect,
				0,
				packS,
			),
		);
	}
	const logo = p.game.logo;
	if (logo) {
		const logoConfig = { damping: 9 };
		const logoEnd = Math.min(packF, springEnd(0, logoConfig));
		const pic = pictureLayer(
			b,
			group("PACK", "Game Logo"),
			isWideFormat(id) ? "Game_Logo_Wide" : "Game_Logo",
			logo,
			layout.packLogo,
			0,
			packS,
			(s) =>
				sample(0, logoEnd, (f) => {
					const k =
						s *
						(0.4 + spring({ frame: f, fps: FPS, config: logoConfig }) * 0.6);
					return [k, k] as Vec2;
				}),
		);
		const effects = tw.effects;
		pic.layer.effects = [
			{
				type: "shadow",
				color: parseColor("rgb(255,220,120)").rgb,
				opacity: r3(0.35 * effects),
				direction: 180,
				distance: 0,
				softness: 14,
			},
			{
				type: "shadow",
				color: [0, 0, 0],
				opacity: r3(Math.min(1, 0.45 * shadow)),
				direction: 180,
				distance: 4,
				softness: 8,
			},
		];
		layers.push(pic.layer);
	}
	if (closing) {
		const config = { damping: 14 };
		const end = Math.min(packF, springEnd(10, config));
		const at10 = (f: number) => spring({ frame: f - 10, fps: FPS, config });
		const c = centre(layout.packHeadline);
		layers.push({
			type: "comp",
			comp: closing,
			name: group("COPY", "Closing"),
			start: 0,
			from: 0,
			to: packS,
			transform: {
				anchor: v2(c[0], c[1]),
				position: v2(c[0], c[1]),
				scale: sample(0, end, (f) => {
					const s = 100 * (0.85 + at10(f) * 0.15);
					return [s, s] as Vec2;
				}),
				opacity: sample(0, end, (f) => pct(at10(f))),
			},
		});
	}
	return layers;
}

/**
 * The win's light flooding the frame at the cut to the packshot: a radial
 * gold pool growing from the win counter, then pulling back into the logo.
 */
function flood(
	b: Builder,
	p: RenderProps,
	label: string,
	cut2: number,
	layout: Layout,
	W: number,
	H: number,
): AeLayer {
	const reach = Math.hypot(W, H);
	const r1 = reach * 1.15;
	const amount = (f: number) =>
		f < cut2
			? interpolate(f, [cut2 - FLOOD_FRAMES, cut2], [0, 1], {
					...clamp,
					easing: Easing.in(Easing.cubic),
				})
			: interpolate(f, [cut2, cut2 + SETTLE_FRAMES], [1, 0], {
					...clamp,
					easing: Easing.out(Easing.quad),
				});
	const file = b.shade(`Shade_${label}_Flood`, {
		width: Math.round(r1 * 2),
		height: Math.round(r1 * 2),
		gradient: {
			kind: "radial",
			centre: [r1, r1],
			radius: [r1, r1],
			stops: stops(
				["#fffbe8", 0],
				["#ffe08a", 0.3 / 1.15],
				["rgba(255,186,40,0.95)", 0.62 / 1.15],
				["rgba(255,150,0,0)", 1],
			),
		},
	});
	const base = (r1 * 2) / file.width;
	const from = cut2 - FLOOD_FRAMES;
	const to = cut2 + SETTLE_FRAMES;
	const win = centre(winRect(p));
	const logo = centre(layout.packLogo);
	return {
		type: "footage",
		name: group("FX", "Win Flood"),
		file: file.file,
		start: 0,
		from: sec(from),
		to: sec(to),
		transform: {
			anchor: v2(file.width / 2, file.height / 2),
			position: {
				keys: [
					{ t: sec(from), v: v2(win[0], win[1]) },
					{ t: sec(cut2), v: v2(logo[0], logo[1]) },
				],
				hold: true,
			},
			scale: sample(from, to, (f) => {
				const s = 100 * base * ((0.15 + amount(f)) / 1.15);
				return [s, s] as Vec2;
			}),
			opacity: sample(from, to, (f) => 100 * Math.min(1, amount(f) * 1.4)),
		},
		comment:
			"The win's gold light grows from the counter to fill the frame, then pulls back into the game logo (an approximation of Bedlam's growing radial gradient).",
	};
}

/** The disclaimer: AI label and badges in a row, the exact text beside them. */
function disclaimerComp(
	b: Builder,
	id: FormatId,
	p: RenderProps,
	rect: Rect,
	total: number,
	m: AeMeasure,
): AeComp {
	const { width: W, height: H } = p.format;
	const label = p.aiLabel ?? null;
	const style = styleFor(p, "disclaimer");
	const d = disclaimerMetrics(
		p,
		rect,
		label,
		m.disclaimerWidth
			? (size) => m.disclaimerWidth?.(style, p.disclaimer.text, size) ?? 0
			: undefined,
	);
	const layers: AeLayer[] = [];
	const inner = rect[2] - d.pad * 2;
	const groupWidth = d.rowWidth + (d.images.length ? d.gap : 0) + d.textWidth;
	let x = rect[0] + d.pad + (inner - groupWidth) / 2;
	const cy = rect[1] + rect[3] / 2;
	let badge = 0;
	for (const image of d.images) {
		const h = d.imageHeight * d.scaleOf(image);
		const w = h * d.ratio(image);
		const isLabel = image === label;
		const name = isLabel
			? group("DISCLAIMER", "AI Label")
			: group("DISCLAIMER", `Badge ${++badge}`);
		const file = b.media(
			"images",
			image.url,
			isLabel ? "AI_Label" : `Badge_${badge}`,
			[image.width, image.height],
		);
		const pp = place(
			[x, cy - h / 2, w, h],
			image.width || w,
			image.height || h,
		);
		layers.push({
			type: "footage",
			name,
			file,
			start: 0,
			from: 0,
			to: total,
			transform: {
				anchor: pp.anchor,
				position: pp.position,
				scale: [r3(pp.scale), r3(pp.scale)],
			},
			comment: isLabel
				? `The AI label, at ${AI_LABEL_SCALE * 100}% of the badges' height, first in the row.`
				: "A badge of the market, in the market's order.",
		});
		x += w + d.gap;
	}
	const lh = d.size * d.style.lineHeight;
	const textH = d.lines * lh;
	const boxW = d.images.length ? d.maxText : inner;
	const boxX = d.images.length ? x : rect[0] + d.pad;
	const top = cy - textH / 2;
	layers.push(
		...textLayers(b, {
			name: group("DISCLAIMER", "Text"),
			text: d.text,
			style: d.style,
			size: d.size,
			// Paragraph text: the box's top left corner.
			at: [boxX, top],
			box: [r3(boxW + 2), r3(textH + d.size)],
			leading: lh,
			justify: d.images.length ? "left" : "center",
			from: 0,
			to: total,
			span: [0, textH],
			comment:
				"The market's approved disclaimer, word for word. Do not edit; Bedlam checks it before files are made.",
		}),
	);
	return {
		id: `${id}-disclaimer`,
		name: elementName(id, "Disclaimer"),
		folder: "Elements",
		width: W,
		height: H,
		duration: total,
		layers,
	};
}

/**
 * The PSMM welcome offer as editable text, its parts stacked in the copy box.
 * Bedlam's arrangements (side, rotated, plaque...) are drawn by layout code;
 * here every part is its own layer in the brand's styles, to set like the REF.
 */
function offerComp(
	b: Builder,
	id: FormatId,
	p: RenderProps,
	rect: Rect,
	total: number,
	m: AeMeasure,
): AeComp {
	const { width: W, height: H } = p.format;
	const offer = p.offer;
	const layers: AeLayer[] = [];
	if (!offer)
		return {
			id: `${id}-offer`,
			name: elementName(id, "Offer"),
			folder: "Elements",
			width: W,
			height: H,
			duration: total,
			layers,
		};
	const measured = b.input.offers?.[id];
	if (measured?.texts.length)
		return measuredOfferComp(b, id, p, rect, total, m, measured);
	const big = styleFor(p, "offer");
	const small = styleFor(p, "subline");
	const t = offer.text;
	const rows: {
		name: string;
		text: string;
		style: TextStyleLike;
		k: number;
	}[] = [
		...(t.intro?.trim()
			? [{ name: "Intro", text: t.intro, style: small, k: 1 }]
			: []),
		{
			name: "First Amount",
			text: [t.top, t.word].filter((s) => s?.trim()).join(" "),
			style: big,
			k: 2.4,
		},
		...(t.middle?.trim()
			? [
					{
						name: "Connector",
						text: splitTwo(t.middle).filter(Boolean).join(" "),
						style: small,
						k: 0.85,
					},
				]
			: []),
		{ name: "Second Amount", text: t.bottom, style: big, k: 2.4 },
		...(t.spins?.trim()
			? [
					{
						name: "Free Spins",
						text: `+ ${t.spins.trim().replace(/^\+\s*/, "")}`,
						style: small,
						k: 0.72,
					},
				]
			: []),
	].filter((r) => r.text.trim());
	const icon = offer.icon && t.spins?.trim() ? offer.icon : null;
	const probe = 100;
	const widthPer = rows.map(
		(r) =>
			(m.width(r.style, r.text, r.k * probe) +
				(icon && r.name === "Free Spins" ? r.k * probe * 1.25 : 0)) /
			probe,
	);
	const heightUnits = rows.reduce((sum, r) => sum + r.k, 0);
	const unit = Math.min(
		90,
		rect[3] / heightUnits,
		...widthPer.map((w) => rect[2] / w),
	);
	const used = heightUnits * unit;
	let top = rect[1] + (rect[3] - used) / 2;
	const art = p.brand.offerArt;
	if (offer.layout === "plaque" && art?.box) {
		layers.push(
			pictureLayer(
				b,
				group("OFFER", "Box"),
				"Offer_Box",
				art.box,
				rect,
				0,
				total,
			).layer,
		);
		if (art.ribbon)
			layers.push(
				pictureLayer(
					b,
					group("OFFER", "Ribbon"),
					"Offer_Ribbon",
					art.ribbon,
					[rect[0], rect[1], rect[2], rect[3] * 0.25],
					0,
					total,
				).layer,
			);
	}
	const tw = tweaksOf(p);
	if (tw.copyShadowOpacity > 0) {
		const widest = Math.max(...widthPer) * unit;
		const s = scrimShade(
			[rect[0] + (rect[2] - widest) / 2, top, widest, used],
			tw.copyShadowOpacity,
			0.3,
		);
		layers.push(
			shadeLayer(
				b,
				group("OFFER", "Shadow"),
				`Shade_${FORMAT_NAMES[id]}_Offer_Shadow`,
				s.shade,
				s.rect,
				0,
				total,
			),
		);
	}
	rows.forEach((row, i) => {
		const size = row.k * unit;
		const metrics = m.metrics(row.style);
		const y = baseline(top, size, size, metrics);
		let cx = rect[0] + rect[2] / 2;
		if (icon && row.name === "Free Spins") {
			const iconSize = size * 1.25;
			const textW = m.width(row.style, row.text, size);
			const left = cx - (textW + iconSize) / 2;
			layers.push(
				pictureLayer(
					b,
					group("OFFER", "Free Spins Icon"),
					"Free_Spins_Icon",
					icon,
					[left, top + (size - iconSize) / 2, iconSize, iconSize],
					0,
					total,
				).layer,
			);
			cx += iconSize / 2;
		}
		layers.push(
			...textLayers(b, {
				name: group("OFFER", row.name),
				text: caseOf(row.style, row.text),
				style: row.style,
				size,
				at: [cx, y],
				from: 0,
				to: total,
				span: lineSpan(size, size, metrics),
				comment: `Offer part ${i + 1}, brand ${row.style === big ? "offer" : "subline"} style.`,
			}),
		);
		top += size;
	});
	b.notes.add(
		`The welcome offer's parts are separate text layers stacked in the copy box; Bedlam's "${offer.layout}" arrangement (sizes, connector, panels) is drawn by layout code, so set them like the REF layer.`,
	);
	return {
		id: `${id}-offer`,
		name: elementName(id, "Offer"),
		folder: "Elements",
		width: W,
		height: H,
		duration: total,
		layers,
		comment: `Simplified arrangement of the "${offer.layout}" offer layout.`,
	};
}

/** Names of the offer's lines, by the brand style they are drawn in. */
const OFFER_PART: Record<string, string> = {
	offer: "Amount",
	subline: "Words",
	cta: "Words",
	headline: "Words",
};

/**
 * The welcome offer as Bedlam lays it out: each line where the template's
 * Offer component sets it (measured offscreen), in its brand style and size,
 * the rotated layout's connector turned upright.
 */
function measuredOfferComp(
	b: Builder,
	id: FormatId,
	p: RenderProps,
	rect: Rect,
	total: number,
	m: AeMeasure,
	measured: MeasuredOffer,
): AeComp {
	const { width: W, height: H } = p.format;
	const offer = p.offer;
	const layers: AeLayer[] = [];
	const art = p.brand.offerArt;
	if (offer?.layout === "plaque" && art?.box) {
		layers.push(
			pictureLayer(
				b,
				group("OFFER", "Box"),
				"Offer_Box",
				art.box,
				rect,
				0,
				total,
			).layer,
		);
		if (art.ribbon)
			layers.push(
				pictureLayer(
					b,
					group("OFFER", "Ribbon"),
					"Offer_Ribbon",
					art.ribbon,
					[rect[0], rect[1], rect[2], rect[3] * 0.25],
					0,
					total,
				).layer,
			);
	}
	const tw = tweaksOf(p);
	if (tw.copyShadowOpacity > 0) {
		const xs = measured.texts.flatMap((t) => [
			t.centre[0] - m.width(styleFor(p, t.role), t.text, t.size) / 2,
			t.centre[0] + m.width(styleFor(p, t.role), t.text, t.size) / 2,
		]);
		const ys = measured.texts.flatMap((t) => [
			t.centre[1] - t.lineHeight / 2,
			t.centre[1] + t.lineHeight / 2,
		]);
		const x0 = Math.min(...xs);
		const y0 = Math.min(...ys);
		const s = scrimShade(
			[x0, y0, Math.max(...xs) - x0, Math.max(...ys) - y0],
			tw.copyShadowOpacity,
			0.3,
		);
		layers.push(
			shadeLayer(
				b,
				group("OFFER", "Shadow"),
				`Shade_${FORMAT_NAMES[id]}_Offer_Shadow`,
				s.shade,
				s.rect,
				0,
				total,
			),
		);
	}
	const icon = offer?.icon;
	if (icon)
		for (const box of measured.icons)
			layers.push(
				pictureLayer(
					b,
					group("OFFER", "Free Spins Icon"),
					"Free_Spins_Icon",
					icon,
					box,
					0,
					total,
				).layer,
			);
	const count = new Map<string, number>();
	for (const [i, line] of measured.texts.entries()) {
		const style = styleFor(p, line.role);
		const metrics = m.metrics(style);
		// The baseline's offset from the line box's centre, turned with the line.
		const d =
			baseline(0, line.lineHeight, line.size, metrics) - line.lineHeight / 2;
		const a = (line.rotation * Math.PI) / 180;
		const at: Vec2 = [
			line.centre[0] - Math.sin(a) * d,
			line.centre[1] + Math.cos(a) * d,
		];
		const part = OFFER_PART[line.role] ?? "Words";
		const n = (count.get(part) ?? 0) + 1;
		count.set(part, n);
		layers.push(
			...textLayers(b, {
				name: group("OFFER", `${part} ${n}`),
				text: caseOf(style, line.text),
				style,
				size: line.size,
				at,
				from: 0,
				to: total,
				span: lineSpan(line.lineHeight, line.size, metrics),
				...(line.rotation && { rotation: r3(line.rotation) }),
				comment: `Offer part ${i + 1}, brand ${line.role} style, where Bedlam sets it.`,
			}),
		);
	}
	return {
		id: `${id}-offer`,
		name: elementName(id, "Offer"),
		folder: "Elements",
		width: W,
		height: H,
		duration: total,
		layers,
		comment: `The "${offer?.layout}" offer layout, each line where Bedlam sets it.`,
	};
}

/**
 * The whole package for a campaign: files, comps and layers for every
 * format, from the same props the renderer gets.
 */
export function describeAePackage(input: DescribeInput): AePackage {
	const b = new Builder(input);
	const formats = ORDER.filter((id) => input.specs[id]);
	if (!formats.length) throw new Error("No formats to export.");
	const mains: string[] = [];
	for (const id of formats) {
		const props = input.specs[id] as RenderProps;
		mains.push(describeFormat(b, id, props, input.references?.[id]));
	}
	for (const font of Object.values(input.fonts ?? {}))
		b.files.push({
			id: `Fonts/${font.fileName}`,
			path: `Fonts/${font.fileName}`,
			source: { kind: "font", url: font.url },
			importable: false,
		});
	const notes = [
		"Procedural effects Bedlam draws in code each frame (sparkles, gold rays, coin and symbol bursts, the reel frame, glare sweeps) are not rebuilt; FX null layers mark where and when they play, and the hidden REF layer is Bedlam's render to match.",
		"Brightness changes use Levels set to the strongest value, animated through the effect's Compositing Options > Effect Opacity; blurs use Gaussian Blur; CSS saturation boosts are left out.",
		"Gradient text uses Gradient Ramp with Set Matte (first and last colours of the brand's gradient).",
		...b.notes,
	];
	for (const c of b.comps) for (const l of c.layers) keepInRange(l);
	return {
		name: input.name,
		fps: FPS,
		files: b.files,
		comps: b.comps,
		open: mains[0],
		formats,
		fonts: [...b.fonts.values()],
		notes,
	};
}

/** `v` (fixed or keyed) with every value passed through `fn`. */
function mapKeyedValue<T>(v: Keyed<T>, fn: (value: T) => T): Keyed<T> {
	if (v && typeof v === "object" && "keys" in v)
		return { ...v, keys: v.keys.map((k) => ({ t: k.t, v: fn(k.v) })) };
	return fn(v as T);
}

const within = (lo: number, hi: number) => (n: number) =>
	Math.min(hi, Math.max(lo, n));

/**
 * Keeps bounded values inside what After Effects accepts, whatever drew
 * them: opacity 0-100 (a spring sampled past 1 gave 100.46, which AE
 * refuses), blur and brightness never negative, shadow opacity 0-1.
 */
function keepInRange(layer: AeLayer) {
	const t = layer.transform;
	if (t.opacity !== undefined)
		t.opacity = mapKeyedValue(t.opacity, within(0, 100));
	layer.effects = layer.effects?.map((e) => {
		if (e.type === "blur" || e.type === "brightness")
			return { ...e, amount: mapKeyedValue(e.amount, within(0, Infinity)) };
		if (e.type === "shadow") return { ...e, opacity: within(0, 1)(e.opacity) };
		return e;
	});
}
