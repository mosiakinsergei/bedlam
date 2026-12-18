import type { CSSProperties } from "react";
import type { TextStyleView } from "./types";

type ShadowFields = "shadowColor" | "shadowY" | "shadowBlur";

/**
 * The shadow is optional here: render specs sent before it existed, and the
 * styles drawn in code (house, game win styles), have none.
 */
export type TextStyleLike = Omit<
	TextStyleView,
	"id" | "revision" | "role" | "name" | ShadowFields
> &
	Partial<Pick<TextStyleView, ShadowFields>>;

/**
 * CSS for a brand text style, shared by the admin previews and the render
 * templates. Sizes are pixels on a 1080 px canvas; `scale` converts them.
 * Gradient text uses drop-shadow filters for its shadow and glow, because a
 * text-shadow would paint over the clipped gradient. The shadow comes first,
 * so the glow surrounds the letters and their shadow together.
 */
export function textStyleCss(
	s: TextStyleLike,
	fontFamily: (fontFileId: string) => string,
	scale = 1,
	fallback = "sans-serif",
): CSSProperties {
	const hasGlow = Boolean(s.glowColor && s.glowBlur > 0);
	const hasGradient = Boolean(s.gradient && s.gradient.length >= 2);
	const glow = `0 0 ${s.glowBlur * scale}px ${s.glowColor}`;
	const shadow =
		s.shadowColor && (s.shadowY || s.shadowBlur)
			? `0 ${(s.shadowY ?? 0) * scale}px ${(s.shadowBlur ?? 0) * scale}px ${s.shadowColor}`
			: null;
	const effects = [shadow, hasGlow ? glow : null].filter(
		(e): e is string => e !== null,
	);
	return {
		fontFamily: s.fontFileId
			? `"${fontFamily(s.fontFileId)}", ${fallback}`
			: fallback,
		fontWeight: s.fontWeight,
		fontSize: `${s.fontSize * scale}px`,
		lineHeight: s.lineHeight,
		letterSpacing: `${s.letterSpacing}em`,
		textTransform:
			s.letterCase === "upper"
				? "uppercase"
				: s.letterCase === "lower"
					? "lowercase"
					: s.letterCase === "title"
						? "capitalize"
						: "none",
		WebkitTextStroke:
			s.strokeColor && s.strokeWidth > 0
				? `${s.strokeWidth * scale}px ${s.strokeColor}`
				: undefined,
		paintOrder: "stroke fill",
		...(hasGradient
			? {
					backgroundImage: `linear-gradient(180deg, ${s.gradient?.join(", ")})`,
					WebkitBackgroundClip: "text",
					backgroundClip: "text",
					color: "transparent",
					filter: effects.length
						? effects.map((e) => `drop-shadow(${e})`).join(" ")
						: undefined,
				}
			: {
					color: s.color,
					textShadow: effects.length ? effects.join(", ") : undefined,
				}),
	};
}
