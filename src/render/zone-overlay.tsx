import type { Rect, RenderFormat } from "./types";

const hole = (r: Rect) => `M${r[0]} ${r[1]}h${r[2]}v${r[3]}h${-r[2]}z`;

/**
 * The format's safe zones over an ad, for the editors' previews only: the
 * unsafe area tinted, the safe boxes outlined, the disclaimer box in red
 * (as in the owner's guides, docs/safe-zones.md), the offer box in blue and
 * a cover's crop dashed in white.
 */
export function ZoneOverlay({
	format,
	outlineSafe = false,
}: {
	format: RenderFormat;
	/** Also outline each safe box (the static editor). */
	outlineSafe?: boolean;
}) {
	const { width, height, safe, disclaimer, offer, cover } = format;
	return (
		<svg
			width={width}
			height={height}
			viewBox={`0 0 ${width} ${height}`}
			style={{ position: "absolute", inset: 0 }}
			aria-hidden
		>
			<path
				d={`M0 0h${width}v${height}h${-width}z ${safe.map(hole).join(" ")}`}
				fill="rgba(255,0,80,0.28)"
				fillRule="evenodd"
			/>
			{outlineSafe &&
				safe.map((r) => (
					<rect
						key={r.join()}
						x={r[0]}
						y={r[1]}
						width={r[2]}
						height={r[3]}
						fill="none"
						stroke="#ff2d6f"
						strokeWidth={4}
						strokeDasharray="16 10"
					/>
				))}
			{disclaimer && (
				<rect
					x={disclaimer[0]}
					y={disclaimer[1]}
					width={disclaimer[2]}
					height={disclaimer[3]}
					fill="rgba(220,38,38,0.18)"
					stroke="#ef4444"
					strokeWidth={4}
				/>
			)}
			{offer && (
				<rect
					x={offer[0]}
					y={offer[1]}
					width={offer[2]}
					height={offer[3]}
					fill="none"
					stroke="#2dd4ff"
					strokeWidth={4}
				/>
			)}
			{cover && (
				<rect
					x={cover[0]}
					y={cover[1]}
					width={cover[2]}
					height={cover[3]}
					fill="none"
					stroke="#ffffff"
					strokeWidth={4}
					strokeDasharray="24 12"
				/>
			)}
		</svg>
	);
}
