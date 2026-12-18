import { fontMetrics, twoToneLines, wordWidth } from "#/render/parts";
import type { AeMeasure } from "./describe";

/**
 * The render template's own text measurement, in the browser with the
 * brand's fonts loaded (loadRenderFonts): the export sets the same lines at
 * the same sizes as Bedlam's videos.
 */
export const browserMeasure: AeMeasure = {
	twoTone(props, text, rect, look) {
		const set = twoToneLines(props, text, rect, 2, look);
		const [first, second] = set.styles;
		return {
			lines: set.lines.map((line, i) => {
				// A line is in the first style or the second, whichever its words carry.
				const of = line[0]?.style === first.style ? first : second;
				return {
					words: line.map((w) => w.text),
					role: of.role,
					style: of.style,
					x: set.centres[i],
				};
			}),
			scale: set.scale,
			lineHeight: set.lineHeight,
			scrim: set.scrim,
		};
	},
	metrics: (style) => fontMetrics(style),
	width: (style, text, size) =>
		wordWidth(style, text, size / (style.fontSize || 1)),
};
