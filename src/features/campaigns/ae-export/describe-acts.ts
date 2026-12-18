import { closingLogoPlace } from "#/render/ActsAd";
import { actsSoundPlays } from "#/render/acts-sound";
import {
	type ActsAdProps,
	type ActTransition,
	actsTimeline,
	TRANSITION_SECONDS,
} from "#/render/acts-timing";
import { IN_SECONDS, OUT_SECONDS } from "#/render/copy-timing";
import { contain } from "#/render/layout";
import { caseOf, disclaimerMetrics, styleFor } from "#/render/parts";
import { playLevels } from "#/render/sound";
import { artPlacement, staticLayoutOf } from "#/render/static";
import {
	type FormatId,
	FPS,
	type Rect,
	type RenderImage,
	type RenderProps,
} from "#/render/types";
import {
	type AeFontFile,
	type AeMeasure,
	BLUR_TO_AE,
	parseColor,
} from "./describe";
import { extensionOf, FileNames, hasExtension, resizeName } from "./naming";
import type {
	AeComp,
	AeEffect,
	AeFile,
	AeLayer,
	AePackage,
	AeTransform,
	Keyed,
	Vec2,
} from "./types";

/**
 * A video in acts as an After Effects package: per format one comp with
 * every act's video on the timeline at its place, speed and start second,
 * the transition after each as keyframes, the closing's background and the
 * game's logo, the brand logo, the copy as text in the brand's fonts with
 * its in and out, the disclaimer with its badges, and the sound. Built
 * from the same props Bedlam renders, by the layout helpers it draws with.
 */

export interface DescribeActsInput {
	name: string;
	/** Each format's props, image sizes measured. */
	specs: Partial<Record<FormatId, ActsAdProps>>;
	/** Pixel sizes of the acts' videos, by URL. */
	videos: Record<string, { width: number; height: number }>;
	/** Brand fonts by font file id. */
	fonts?: Record<string, AeFontFile>;
	measure: AeMeasure;
}

const r3 = (n: number) => Math.round(n * 1000) / 1000;
const centre = ([x, y, w, h]: Rect): Vec2 => [r3(x + w / 2), r3(y + h / 2)];
const RASTER = new Set(["png", "jpg", "jpeg"]);
const AE_VIDEO = new Set(["mp4", "mov", "m4v"]);

/** A layer that fills `rect` with a source of the given pixel size. */
function fill(rect: Rect, width: number, height: number): AeTransform {
	const w = width || rect[2];
	const h = height || rect[3];
	return {
		anchor: [r3(w / 2), r3(h / 2)],
		position: centre(rect),
		scale: [r3((rect[2] / w) * 100), r3((rect[3] / h) * 100)],
	};
}

/** `rect` covered by a source of another shape, as CSS object-fit: cover. */
function cover(rect: Rect, width: number, height: number): Rect {
	const w = width || rect[2];
	const h = height || rect[3];
	const k = Math.max(rect[2] / w, rect[3] / h);
	return [
		rect[0] + (rect[2] - w * k) / 2,
		rect[1] + (rect[3] - h * k) / 2,
		w * k,
		h * k,
	];
}

/**
 * The keyframes of one side of a cut on a layer, as ActsAd draws it: `k`
 * runs 0 to 1 into the cut ("out") or 1 to 0 away from it ("in").
 */
function cutKeys(
	transition: ActTransition,
	side: "out" | "in",
	t0: number,
	t1: number,
	base: { position: Vec2; scale: Vec2 },
	width: number,
): { transform: AeTransform; effects: AeEffect[] } {
	const steps = [0, 0.25, 0.5, 0.75, 1];
	const at = (k: number) => r3(t0 + (t1 - t0) * (side === "out" ? k : 1 - k));
	const keys = <T>(fn: (k: number) => T): Keyed<T> => ({
		keys: steps.map((k) => ({ t: at(k), v: fn(k) })).sort((a, b) => a.t - b.t),
	});
	const dir = side === "out" ? -1 : 1;
	switch (transition) {
		case "whip":
			return {
				transform: {
					position: keys<Vec2>((k) => [
						r3(base.position[0] + dir * k * k * 0.7 * width),
						base.position[1],
					]),
					scale: keys<Vec2>((k) => [
						r3(base.scale[0] * (1 + k * 0.3)),
						base.scale[1],
					]),
				},
				effects: [
					{ type: "blur", amount: keys((k) => r3(k * 24 * BLUR_TO_AE)) },
				],
			};
		case "zoom": {
			const grow = (k: number) =>
				side === "out" ? 1 + k * k * 0.8 : 1 + k * 0.25;
			return {
				transform: {
					scale: keys<Vec2>((k) => [
						r3(base.scale[0] * grow(k)),
						r3(base.scale[1] * grow(k)),
					]),
				},
				effects: [
					{
						type: "blur",
						amount: keys((k) => r3(k * (side === "out" ? 12 : 8) * BLUR_TO_AE)),
					},
				],
			};
		}
		case "dip":
			return {
				transform: { opacity: keys((k) => r3(100 * (1 - k))) },
				effects: [],
			};
		case "burst":
			return {
				transform: {},
				effects: [{ type: "brightness", amount: keys((k) => r3(1 + k * 1.5)) }],
			};
		default:
			return { transform: {}, effects: [] };
	}
}

/** Two keyed properties joined on one timeline (an in at the start, an out at the end). */
function joinKeyed<T>(a: Keyed<T> | undefined, b: Keyed<T> | undefined) {
	const keysOf = (v: Keyed<T> | undefined) =>
		v && typeof v === "object" && "keys" in v ? v.keys : [];
	const all = [...keysOf(a), ...keysOf(b)].sort((x, y) => x.t - y.t);
	return all.length ? ({ keys: all } as Keyed<T>) : (a ?? b);
}

class Builder {
	files: AeFile[] = [];
	notes = new Set<string>();
	private names = new FileNames();
	constructor(readonly input: DescribeActsInput) {}

	/** A picture or video of the package, by its URL. */
	media(url: string, role: string, kind: "images" | "footage" | "audio") {
		const ext = extensionOf(url, kind === "audio" ? "wav" : "png");
		const known = hasExtension(url);
		const raster = kind === "images" && !(known && RASTER.has(ext));
		const unreadable = kind === "footage" && known && !AE_VIDEO.has(ext);
		const { path, isNew } = this.names.path(
			kind,
			url,
			role,
			raster ? "png" : known ? ext : kind === "footage" ? "mp4" : ext,
		);
		if (isNew)
			this.files.push({
				id: path,
				path,
				source: raster ? { kind: "png", url } : { kind: "url", url },
				importable: !unreadable,
				...(unreadable && {
					unreadable:
						"a WebM, which After Effects can't import; convert it to MP4 or MOV and replace the placeholder",
				}),
			});
		return path;
	}

	font(fontFileId: string | null | undefined) {
		const brand = fontFileId ? this.input.fonts?.[fontFileId] : undefined;
		return brand
			? { font: brand.postscript, fontLabel: brand.label }
			: { font: "ArialMT", fontLabel: "Arial (no brand font set)" };
	}
}

function image(
	b: Builder,
	name: string,
	picture: RenderImage,
	rect: Rect,
	role: string,
	from: number,
	to: number,
	more: Partial<AeLayer> = {},
): AeLayer {
	const [tx, ty, tw, th] = picture.trim ?? [
		0,
		0,
		picture.width,
		picture.height,
	];
	// The visible part of padded artwork fits the box, as Picture draws it.
	const box = contain(rect, (tw || 1) / (th || 1));
	const s = box[2] / (tw || 1);
	return {
		name,
		type: "footage",
		file: b.media(picture.url, role, "images"),
		start: from,
		from,
		to,
		transform: {
			anchor: [r3(tx + tw / 2), r3(ty + th / 2)],
			position: centre(box),
			scale: [r3(s * 100), r3(s * 100)],
		},
		...more,
	} as AeLayer;
}

function describeFormat(b: Builder, id: FormatId, p: ActsAdProps): AeComp {
	const { width: W, height: H } = p.format;
	const tl = actsTimeline(p.acts, p.closing.seconds, FPS);
	const sec = (frames: number) => r3(frames / FPS);
	const total = sec(tl.total);
	const closingAt = sec(tl.closingStart);
	const half = TRANSITION_SECONDS;
	const art = artPlacement(p.art, p.format, p.tweaks);
	const layers: AeLayer[] = [
		{
			name: "Background",
			type: "solid",
			color: [0, 0, 0],
			size: [W, H],
			from: 0,
			to: total,
			transform: { position: [W / 2, H / 2] },
		},
	];
	const last = p.acts.at(-1)?.transition ?? "cut";

	// The closing's picture, under the acts.
	if (p.closing.background) {
		const bg = p.closing.background;
		const rect = cover(art, bg.width, bg.height);
		const base = fill(rect, bg.width, bg.height);
		const into = cutKeys(
			last,
			"in",
			closingAt,
			closingAt + half,
			{ position: base.position as Vec2, scale: base.scale as Vec2 },
			W,
		);
		const blur = (p.closing.blur ?? 0) * 28 * BLUR_TO_AE;
		layers.push({
			name: "Closing background",
			type: "footage",
			file: b.media(bg.url, "Closing_Background", "images"),
			start: closingAt,
			from: closingAt,
			to: total,
			transform: { ...base, ...into.transform },
			effects: [
				...(blur > 0 ? [{ type: "blur" as const, amount: r3(blur) }] : []),
				{
					type: "brightness",
					amount: r3(1 - (p.closing.dim ?? 0.25) * 0.75),
				},
				...into.effects.filter((e) => e.type !== "brightness"),
			],
		});
	}

	// The acts, the last first: an earlier act sits above the one it
	// crossfades into.
	for (let i = p.acts.length - 1; i >= 0; i--) {
		const shot = p.acts[i];
		const from = sec(tl.starts[i]);
		const end = sec(tl.starts[i] + tl.frames[i]);
		const fade = shot.transition === "fade";
		const to = fade ? r3(end + half) : end;
		const isVideo = shot.media.kind === "video";
		const size = isVideo
			? (b.input.videos[shot.media.url] ?? { width: 0, height: 0 })
			: { width: p.art.width, height: p.art.height };
		const rect = cover(art, size.width, size.height);
		const base = fill(rect, size.width, size.height);
		const basis = {
			position: base.position as Vec2,
			scale: base.scale as Vec2,
		};
		const into =
			i > 0
				? cutKeys(p.acts[i - 1].transition, "in", from, from + half, basis, W)
				: { transform: {}, effects: [] };
		const out = fade
			? {
					transform: {
						opacity: {
							keys: [
								{ t: end, v: 100 },
								{ t: to, v: 0 },
							],
						},
					} as AeTransform,
					effects: [] as AeEffect[],
				}
			: cutKeys(shot.transition, "out", end - half, end, basis, W);
		const blurs = [...into.effects, ...out.effects].filter(
			(e) => e.type === "blur",
		);
		const brights = [...into.effects, ...out.effects].filter(
			(e) => e.type === "brightness",
		);
		const merged = <T extends "blur" | "brightness">(
			type: T,
			list: AeEffect[],
		): AeEffect[] =>
			list.length === 0
				? []
				: [
						{
							type,
							amount: (list.length === 1
								? list[0].type === type
									? list[0].amount
									: 0
								: joinKeyed(
										list[0].type === type ? list[0].amount : undefined,
										list[1].type === type ? list[1].amount : undefined,
									)) as Keyed<number>,
						} as AeEffect,
					];
		const rate = shot.media.kind === "video" ? shot.media.rate || 1 : 1;
		const trim = shot.media.kind === "video" ? shot.media.start : 0;
		layers.push({
			name: `Act ${i + 1}`,
			type: "footage",
			file: b.media(
				shot.media.url,
				`Act_${i + 1}`,
				isVideo ? "footage" : "images",
			),
			// The source second the act starts at plays at the act's start.
			start: r3(from - trim / rate),
			...(rate !== 1 && { stretch: r3(100 / rate) }),
			from,
			to,
			transform: {
				anchor: base.anchor,
				position:
					joinKeyed(into.transform.position, out.transform.position) ??
					base.position,
				scale:
					joinKeyed(into.transform.scale, out.transform.scale) ?? base.scale,
				...((into.transform.opacity || out.transform.opacity) && {
					opacity: joinKeyed(into.transform.opacity, out.transform.opacity),
				}),
			},
			effects: [...merged("blur", blurs), ...merged("brightness", brights)],
			comment: `${shot.seconds} s${rate !== 1 ? ` at ${rate}×` : ""}; into the next: ${shot.transition}`,
		} as AeLayer);
		if (shot.transition === "burst")
			b.notes.add(
				"The burst of coins or gems Bedlam draws in code on a cut is not rebuilt; the brightness flash is.",
			);
	}

	// The game's logo, springing into the closing.
	if (p.closing.logo) {
		const rect = closingLogoPlace(p);
		const logo = image(
			b,
			"Game logo",
			p.closing.logo,
			rect,
			"Game_Logo",
			closingAt,
			total,
		);
		const scale = logo.transform.scale as Vec2;
		logo.transform = {
			...logo.transform,
			opacity: {
				keys: [
					{ t: closingAt, v: 0 },
					{ t: r3(closingAt + 6 / FPS), v: 100 },
				],
			},
			scale: {
				keys: [
					{ t: closingAt, v: [r3(scale[0] * 0.82), r3(scale[1] * 0.82)] },
					{
						t: r3(closingAt + 10 / FPS),
						v: [r3(scale[0] * 1.03), r3(scale[1] * 1.03)],
					},
					{ t: r3(closingAt + 16 / FPS), v: scale },
				],
			},
		};
		layers.push(logo);
	}

	const layout = staticLayoutOf(p);
	if (p.format.brandLogo !== false)
		layers.push(
			image(b, "Brand logo", p.brand.logo, layout.logo, "Brand_Logo", 0, total),
		);

	// The copy: each piece's lines as text, in at its second and out again.
	const frame = { brand: p.brand } as RenderProps;
	p.texts.forEach((text, n) => {
		if (text.offer) {
			b.notes.add(
				"The PSMM welcome offer is not rebuilt as layers; set it from the brand's offer file over the marked copy area.",
			);
			return;
		}
		if (!text.copy.some((line) => line.trim())) return;
		const rect = staticLayoutOf({
			format: p.format,
			tweaks: { ...p.tweaks, ...text.tweaks },
		}).copy;
		const set = b.input.measure.twoTone(frame, text.copy, rect);
		const inAt = r3(text.timing.in);
		const outAt = text.timing.out === null ? total : r3(text.timing.out);
		const height = set.lines.reduce(
			(sum, line) =>
				sum + styleFor(frame, line.role).fontSize * set.scale * set.lineHeight,
			0,
		);
		let y = rect[1] + (rect[3] - height) / 2;
		set.lines.forEach((line, l) => {
			const style = styleFor(frame, line.role);
			const size = style.fontSize * set.scale;
			const lineHeight = size * set.lineHeight;
			const m = b.input.measure.metrics(style);
			// The baseline of a line box with the font's ascent and descent.
			const baseline =
				y + (lineHeight - size * (m.ascent + m.descent)) / 2 + size * m.ascent;
			y += lineHeight;
			const words = line.words.join(" ");
			const cased = caseOf(style, words);
			const stroke = parseColor(style.strokeColor);
			layers.push({
				name: `Copy ${n + 1}, line ${l + 1}`,
				type: "text",
				text: {
					text: cased,
					...b.font(style.fontFileId),
					size: r3(size),
					fill: parseColor(style.gradient?.[0] ?? style.color).rgb,
					applyFill: true,
					stroke:
						style.strokeWidth > 0 && stroke.alpha > 0
							? { color: stroke.rgb, width: r3(style.strokeWidth * set.scale) }
							: null,
					tracking: Math.round(style.letterSpacing * 1000),
					justify: "center",
				},
				from: inAt,
				to: outAt,
				transform: {
					position: [r3(rect[0] + rect[2] / 2), r3(baseline)],
					opacity: {
						keys: [
							{ t: inAt, v: text.timing.inAnim === "none" ? 100 : 0 },
							{
								t: r3(inAt + (text.timing.inAnim === "none" ? 0 : IN_SECONDS)),
								v: 100,
							},
							...(text.timing.out !== null && text.timing.outAnim !== "none"
								? [
										{ t: r3(outAt - OUT_SECONDS), v: 100 },
										{ t: outAt, v: 0 },
									]
								: []),
						],
					},
				},
				comment: `Comes in with "${text.timing.inAnim}"${text.timing.out !== null ? `, goes out with "${text.timing.outAnim}"` : ""} in Bedlam; here it fades.`,
			});
		});
	});

	// The disclaimer: the AI label and every badge in a row, then the text.
	const d = disclaimerMetrics(
		p,
		layout.disclaimer,
		p.aiLabel,
		b.input.measure.disclaimerWidth
			? (size) =>
					b.input.measure.disclaimerWidth?.(
						styleFor(frame, "disclaimer"),
						p.disclaimer.text,
						size,
					) ?? 0
			: undefined,
	);
	const [dx, dy, dw, dh] = layout.disclaimer;
	const group = d.rowWidth + (d.images.length ? d.gap : 0) + d.textWidth;
	let x = dx + (dw - group) / 2;
	d.images.forEach((badge, i) => {
		const h = d.imageHeight * d.scaleOf(badge);
		const w = h * d.ratio(badge);
		layers.push(
			image(
				b,
				badge === p.aiLabel ? "AI label" : `Badge ${i + 1}`,
				badge,
				[x, dy + (dh - h) / 2, w, h],
				badge === p.aiLabel ? "AI_Label" : `Badge_${i + 1}`,
				0,
				total,
			),
		);
		x += w + d.gap;
	});
	if (p.disclaimer.text.trim()) {
		const color = parseColor(d.style.color);
		const boxHeight = d.lines * d.size * d.style.lineHeight;
		layers.push({
			name: "Disclaimer",
			type: "text",
			text: {
				text: p.disclaimer.text,
				...b.font(d.style.fontFileId),
				size: r3(d.size),
				fill: color.rgb,
				applyFill: true,
				stroke: null,
				tracking: Math.round(d.style.letterSpacing * 1000),
				justify: d.images.length ? "left" : "center",
				box: [r3(d.maxText), r3(boxHeight + d.size)],
				leading: r3(d.size * d.style.lineHeight),
			},
			from: 0,
			to: total,
			transform: {
				position: [r3(x + d.maxText / 2), r3(dy + dh / 2 + d.size * 0.5)],
			},
		});
	}

	layers.push({
		name: "Safe zones",
		type: "guides",
		guide: true,
		visible: false,
		rects: [
			...p.format.safe.map((rect, i) => ({
				name: `Safe ${i + 1}`,
				rect,
				color: [0.2, 0.9, 0.4] as [number, number, number],
			})),
			...(p.format.disclaimer
				? [
						{
							name: "Disclaimer",
							rect: p.format.disclaimer,
							color: [1, 0.3, 0.3] as [number, number, number],
						},
					]
				: []),
		],
		from: 0,
		to: total,
		transform: {},
	});

	// The sound, each file where Bedlam plays it, at its level.
	const plays = actsSoundPlays(p);
	const level = playLevels(plays);
	for (const play of plays) {
		const gain = level(play, Math.round((play.start + play.stop) / 2));
		layers.push({
			name: `Sound: ${play.cue.sound}`,
			type: "audio",
			file: b.media(play.file.url, `Sound_${play.cue.sound}`, "audio"),
			start: sec(play.start),
			from: sec(play.start),
			to: sec(play.stop),
			level: r3(20 * Math.log10(Math.max(0.001, gain))),
			transform: {},
		});
	}

	return {
		id: `${id}-main`,
		name: resizeName(id, W, H),
		folder: "Resizes",
		width: W,
		height: H,
		duration: total,
		layers,
	};
}

export function describeActsPackage(input: DescribeActsInput): AePackage {
	const b = new Builder(input);
	const comps: AeComp[] = [];
	const formats = Object.keys(input.specs) as FormatId[];
	for (const id of formats) {
		const props = input.specs[id];
		if (props) comps.push(describeFormat(b, id, props));
	}
	for (const font of Object.values(input.fonts ?? {}))
		b.files.push({
			id: `Fonts/${font.fileName}`,
			path: `Fonts/${font.fileName}`,
			source: { kind: "font", url: font.url },
			importable: false,
		});
	return {
		name: input.name,
		fps: FPS,
		files: b.files,
		comps,
		open: comps[0]?.id ?? "",
		formats,
		fonts: Object.values(input.fonts ?? {}).map((f) => ({
			label: f.label,
			postscript: f.postscript,
			file: `Fonts/${f.fileName}`,
			...(f.note && { note: f.note }),
		})),
		notes: [
			"Each act is one layer: its video starts at the second set in Bedlam and is time-stretched to its speed. Transitions are keyframes on the two layers of a cut (position and Gaussian Blur for a whip pan, scale and blur for a zoom, opacity for a crossfade or a dip to black, Levels for the flash of a burst).",
			"The copy is text in the brand's fonts at Bedlam's sizes and places; its in and out are opacity fades whatever animation Bedlam uses, and gradient or glow styles are plain fills. Compare with Bedlam's render.",
			...b.notes,
		],
	};
}
