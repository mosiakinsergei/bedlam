import { interpolate } from "remotion";
import type { TextStyleLike } from "../features/automation/text-style-css";
import { box } from "./layout";
import {
	css,
	GLYPH_ROOM,
	lookStyle,
	Rotated,
	Scrim,
	styleFor,
	textOf,
	wordWidth,
} from "./parts";
import {
	LOOK_LIMITS,
	type Rect,
	type RenderProps,
	sectionAt,
	type TextLayer,
	VIDEO_SECTIONS,
} from "./types";

/** Frames an added text takes to fade in when its sections begin. */
const TEXT_IN_FRAMES = 8;

/** Brand style sizes are pixels on a 1080 px canvas. */
const unitOf = (format: RenderProps["format"]) =>
	Math.min(format.width, format.height) / 1080;

const within = (v: number, { min, max }: { min: number; max: number }) =>
	Math.min(max, Math.max(min, v));

/**
 * An added text as it is set: its lines, the style they are drawn in, how
 * large, and the box they fill, centred on the layer's place. Nothing is
 * fitted or wrapped: what the person set is what shows. Shared by the
 * template, the editor's handles and the After Effects export.
 */
export function textLayerSet(
	props: Pick<RenderProps, "brand" | "format">,
	layer: TextLayer,
	/** A line's width in `style` at `scale`; the loaded font's by default. */
	measure: (
		style: TextStyleLike,
		text: string,
		scale: number,
	) => number = wordWidth,
) {
	const style = lookStyle(styleFor(props, layer.role), {
		tracking: layer.tracking,
		letterCase: layer.letterCase,
	});
	const scale = within(layer.size, LOOK_LIMITS.size) * unitOf(props.format);
	const lines = layer.text.split("\n");
	const lineHeight =
		style.fontSize *
		style.lineHeight *
		scale *
		within(layer.lineGap ?? 1, LOOK_LIMITS.lineGap);
	const widths = lines.map((line) => (line ? measure(style, line, scale) : 0));
	const width = Math.max(1, ...widths);
	const height = lines.length * lineHeight;
	const rect: Rect = [
		layer.x * props.format.width - width / 2,
		layer.y * props.format.height - height / 2,
		width,
		height,
	];
	const align = layer.align ?? "center";
	return {
		style,
		scale,
		lines,
		lineHeight,
		widths,
		rect,
		align,
		/** The x of each line's middle, by the alignment. */
		centres: widths.map((w) =>
			align === "left"
				? rect[0] + w / 2
				: align === "right"
					? rect[0] + width - w / 2
					: rect[0] + width / 2,
		),
	};
}

/**
 * The frame an added text comes in on, given the frame on screen: the start
 * of the run of ticked sections around it, or null while it is hidden.
 */
export function textLayerFrom(
	props: RenderProps,
	layer: TextLayer,
	frame: number,
): number | null {
	const now = sectionAt(props, frame);
	if (!layer.show[now.id]) return null;
	let from = now.from;
	// Shown in the section before as well: it has been on since then.
	for (let i = VIDEO_SECTIONS.indexOf(now.id) - 1; i >= 0; i--) {
		if (!layer.show[VIDEO_SECTIONS[i]]) break;
		from = sectionAt(props, from - 1).from;
	}
	return from;
}

const TEXT_ALIGN = { left: "flex-start", center: "center", right: "flex-end" };

/** The texts a person added, each in its brand style, where they put it. */
export function TextLayers({
	props,
	frame,
}: {
	props: RenderProps;
	frame: number;
}) {
	if (!props.texts?.length) return null;
	return props.texts.map((layer) => {
		if (!layer.text.trim()) return null;
		const from = textLayerFrom(props, layer, frame);
		if (from === null) return null;
		const set = textLayerSet(props, layer);
		const [x, y, w, h] = set.rect;
		const opacity = interpolate(frame - from, [0, TEXT_IN_FRAMES], [0, 1], {
			extrapolateLeft: "clamp",
			extrapolateRight: "clamp",
		});
		return (
			<Rotated
				key={layer.id}
				degrees={layer.rotate}
				origin={`${x + w / 2}px ${y + h / 2}px`}
			>
				<div style={{ position: "absolute", inset: 0, opacity }}>
					{(layer.shade ?? 0) > 0 && (
						<Scrim rect={set.rect} spread={0.3} strength={layer.shade} />
					)}
					<div
						style={{
							...box(set.rect),
							display: "flex",
							flexDirection: "column",
							alignItems: TEXT_ALIGN[set.align],
						}}
					>
						{set.lines.map((line, i) => (
							<div
								// biome-ignore lint/suspicious/noArrayIndexKey: lines are positional.
								key={i}
								style={{ height: set.lineHeight, whiteSpace: "nowrap" }}
							>
								<span
									style={{
										...css(set.style, set.scale),
										...GLYPH_ROOM,
										// The measured width has no glyph padding.
										paddingInline: 0,
										lineHeight: `${set.lineHeight}px`,
										whiteSpace: "pre",
									}}
								>
									{textOf(set.style, line)}
								</span>
							</div>
						))}
					</div>
				</div>
			</Rotated>
		);
	});
}
