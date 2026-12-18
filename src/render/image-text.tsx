import type { ComponentType, CSSProperties, ReactNode } from "react";
import { Img } from "remotion";
import {
	type TextStyleLike,
	textStyleCss,
} from "../features/automation/text-style-css";
import { imageFont, placeGlyphs } from "./image-font";

/**
 * CSS for a style in an image font: the pictures carry their own colours, so
 * no fill, gradient or outline; the shadow and glow become filters on the
 * pictures. Letter spacing is in the glyph boxes (textOf). Other fonts keep
 * their CSS.
 */
export function imageFontCss(
	style: TextStyleLike,
	css: CSSProperties,
	fontFamily: (fontFileId: string) => string,
	scale: number,
): CSSProperties {
	if (!imageFont(style.fontFileId)) return css;
	const effects = textStyleCss(
		{
			...style,
			gradient: [style.color, style.color],
			strokeColor: null,
			strokeWidth: 0,
		},
		fontFamily,
		scale,
	);
	return {
		...css,
		backgroundImage: "none",
		WebkitBackgroundClip: "border-box",
		backgroundClip: "border-box",
		WebkitTextStroke: undefined,
		textShadow: "none",
		color: style.color,
		letterSpacing: 0,
		filter: effects.filter,
	};
}

/**
 * A line's text in `style`: in an image font, each character's picture in a
 * box as wide as the font advances it, sitting on the line's baseline, so the
 * line keeps the size the measured text has; otherwise the text itself.
 * Characters the font lacks stay text, drawn by the fallback font. Pictures
 * are Remotion images (frames wait for them); previews outside a player pass
 * a plain img.
 */
export function textOf(
	style: TextStyleLike,
	text: string,
	Picture: ComponentType<{
		src: string;
		alt?: string;
		style?: CSSProperties;
	}> = Img,
): ReactNode {
	const font = imageFont(style.fontFileId);
	if (!font) return text;
	const cased =
		style.letterCase === "upper"
			? text.toUpperCase()
			: style.letterCase === "lower"
				? text.toLowerCase()
				: text;
	// The text stays readable to the After Effects export (offer-measure.tsx).
	return (
		<span data-text={cased}>
			{placeGlyphs(font, cased, style.letterSpacing).map((g, i) =>
				g.known ? (
					<span
						// biome-ignore lint/suspicious/noArrayIndexKey: characters repeat; their order is fixed.
						key={i}
						style={{
							display: "inline-block",
							position: "relative",
							width: `${g.width}em`,
							height: 0,
						}}
					>
						{g.glyph && (
							<Picture
								src={g.glyph.url}
								alt=""
								style={{
									position: "absolute",
									left: `${g.glyph.left}em`,
									bottom: `${g.glyph.bottom}em`,
									width: `${g.glyph.width}em`,
									height: `${g.glyph.height}em`,
									maxWidth: "none",
								}}
							/>
						)}
					</span>
				) : (
					g.ch
				),
			)}
		</span>
	);
}
