import type { CSSProperties, ReactNode } from "react";
import { Img } from "remotion";
import type { TextStyleLike } from "../features/automation/text-style-css";
import type { OfferText } from "./offer";
import {
	capCentreOffset,
	capRatio,
	css,
	GLYPH_ROOM,
	styleFor,
	styleTag,
	textOf,
	wordWidth,
} from "./parts";
import type { Rect, RenderImage, RenderProps } from "./types";

/**
 * Lodur's welcome offer (owner, 2026-10-15): the brand kit's offer box (a
 * carved plaque with an eagle at each end) behind the offer, and its ribbon
 * across the plaque's top edge carrying the intro. "100%" in the offer style
 * with the connector beside it on one line in the subline style, "2500 KR"
 * slightly larger below. The plaque and ribbon widen with the text, their
 * ends (eagles, folded tails) keeping their shape, and grow with it until
 * they fill the offer area; then the text shrinks.
 *
 * Geometry is in the artwork's own units (its SVG viewBox), measured on the
 * files Lodur's designers supplied; replacement art should keep the shape.
 */
const BOX = {
	width: 200,
	height: 73,
	/** The eagles and the panel's rounded corners stay unstretched. */
	capLeft: 42,
	capRight: 158,
	/** Where text may go across: between the eagles. */
	textLeft: 34,
	textRight: 166,
	/** How tall the rows' capitals stand together, and their middle. */
	textCaps: 41,
	textCentre: 35,
};
const RIBBON = {
	width: 134,
	height: 21,
	/** The folded tails stay unstretched. */
	capLeft: 16,
	capRight: 119,
	/** The flat band the intro sits on. */
	bandTop: 1.94,
	bandBottom: 14.71,
	/** Its size against the plaque's, and its middle on the plaque's top edge. */
	scale: 0.63,
	centreOnBox: 2.5,
	/** Room between the intro and the tails, in ribbon units. */
	pad: 2,
};

/** Sizes in units: the first amount, the second slightly larger. */
const TOP = 2;
const BOTTOM = 2.15;
/** The connector's and intro's capitals against the first amount's. */
const CONNECTOR_CAP = 0.67;
const INTRO_CAP = 0.3;
const SPINS_CAP = 0.36;
const GAP = 0.25;
/** Between rows, against the first amount's capitals. */
const ROW_GAP = 0.2;

const sized = (style: TextStyleLike, px: number) => px / style.fontSize;
const width = (style: TextStyleLike, text: string, px: number) =>
	text ? wordWidth(style, text, sized(style, px)) : 0;

function line(
	text: string,
	style: TextStyleLike,
	px: number,
	extra?: CSSProperties,
) {
	return (
		<span
			{...styleTag(style)}
			style={{
				...css(style, sized(style, px)),
				...GLYPH_ROOM,
				lineHeight: `${px}px`,
				whiteSpace: "nowrap",
				...extra,
			}}
		>
			{textOf(style, text)}
		</span>
	);
}

/**
 * Artwork widened by stretching only its middle: both ends drawn at `scale`
 * as they are, the part between `capLeft` and `capRight` scaled across.
 */
function Stretched({
	image,
	art,
	scale,
	width: total,
	left,
	top,
}: {
	image: RenderImage;
	art: { width: number; height: number; capLeft: number; capRight: number };
	scale: number;
	width: number;
	left: number;
	top: number;
}) {
	const w = art.width * scale;
	const h = art.height * scale;
	const leftCap = art.capLeft * scale;
	const rightCap = (art.width - art.capRight) * scale;
	const middle = (art.capRight - art.capLeft) * scale;
	const stretch = Math.max(total - leftCap - rightCap + 2, 2) / (middle + 2);
	const img = (offset: number): CSSProperties => ({
		position: "absolute",
		top: 0,
		left: -offset,
		width: w,
		height: h,
		maxWidth: "none",
	});
	const piece: CSSProperties = {
		position: "absolute",
		top: 0,
		height: h,
		overflow: "hidden",
	};
	return (
		<div style={{ position: "absolute", left, top, width: total, height: h }}>
			{/* The middle first, a pixel wider each side so no seam shows. */}
			<div
				style={{
					...piece,
					left: leftCap - 1,
					width: middle + 2,
					transform: `scaleX(${stretch})`,
					transformOrigin: "0 0",
				}}
			>
				<Img src={image.url} style={img(leftCap - 1)} />
			</div>
			<div style={{ ...piece, left: 0, width: leftCap }}>
				<Img src={image.url} style={img(0)} />
			</div>
			<div style={{ ...piece, right: 0, width: rightCap }}>
				<Img src={image.url} style={img(art.capRight * scale)} />
			</div>
		</div>
	);
}

export function PlaqueOffer({
	props,
	offer,
	rect,
	box = null,
	ribbon = null,
}: {
	props: Pick<RenderProps, "brand">;
	offer: OfferText;
	rect: Rect;
	box?: RenderImage | null;
	ribbon?: RenderImage | null;
}) {
	const big = styleFor(props, "offer");
	const small = styleFor(props, "subline");
	const intro = offer.intro.trim();
	const top = offer.top.trim();
	const word = offer.word?.trim() ?? "";
	const connector = offer.middle.trim();
	const bottom = offer.bottom.trim();
	const spins = offer.spins?.trim().replace(/^\+\s*/, "") ?? "";
	const spinsText = spins ? `+ ${spins}` : "";

	// The smaller lines in units, from their capitals against the amount's.
	const amountCap = TOP * capRatio(big);
	const connectorK = (CONNECTOR_CAP * amountCap) / capRatio(small);
	const introK = (INTRO_CAP * amountCap) / capRatio(small);
	const spinsK = (SPINS_CAP * amountCap) / capRatio(small);

	const measure = (unit: number) => {
		const rowOne =
			width(big, top, TOP * unit) +
			(word ? GAP * unit + width(small, word, connectorK * unit) : 0) +
			(connector ? GAP * unit + width(small, connector, connectorK * unit) : 0);
		const textWidth = Math.max(
			rowOne,
			width(big, bottom, BOTTOM * unit),
			width(small, spinsText, spinsK * unit),
		);
		// What shows is the capitals: the rows' caps and the gaps between.
		const caps = [
			TOP * capRatio(big) * unit,
			BOTTOM * capRatio(big) * unit,
			...(spinsText ? [spinsK * capRatio(small) * unit] : []),
		];
		const rowGap = ROW_GAP * caps[0];
		const visible =
			caps.reduce((sum, c) => sum + c, 0) + rowGap * (caps.length - 1);
		// The plaque's scale (px per artwork unit) from the text's height.
		const s = visible / BOX.textCaps;
		const boxWidth = Math.max(
			BOX.width * s,
			textWidth + (BOX.width - (BOX.textRight - BOX.textLeft)) * s,
		);
		const rs = RIBBON.scale * s;
		const ribbonWidth = intro
			? Math.max(
					RIBBON.width * rs,
					width(small, intro, introK * unit) +
						(RIBBON.capLeft + RIBBON.width - RIBBON.capRight + RIBBON.pad * 2) *
							rs,
				)
			: 0;
		const above = intro
			? Math.max(RIBBON.height * rs * 0.5 - RIBBON.centreOnBox * s, 0)
			: 0;
		return {
			s,
			rs,
			caps,
			rowGap,
			visible,
			boxWidth,
			ribbonWidth,
			above,
			totalWidth: Math.max(boxWidth, ribbonWidth),
			totalHeight: BOX.height * s + above,
		};
	};
	let unit = 90;
	let m = measure(unit);
	while (unit > 8 && (m.totalWidth > rect[2] || m.totalHeight > rect[3])) {
		unit -= 1;
		m = measure(unit);
	}

	const centreX = rect[0] + rect[2] / 2;
	const boxTop = rect[1] + (rect[3] - m.totalHeight) / 2 + m.above;
	const boxLeft = centreX - m.boxWidth / 2;
	const ribbonTop =
		boxTop + RIBBON.centreOnBox * m.s - (RIBBON.height * m.rs) / 2;
	const bandTop = ribbonTop + RIBBON.bandTop * m.rs;
	const bandHeight = (RIBBON.bandBottom - RIBBON.bandTop) * m.rs;
	const introPx = introK * unit;

	// Each row placed by its capitals: a line box as tall as its font size
	// has its capitals' middle `capCentreOffset` below its own middle.
	const capsTop = boxTop + BOX.textCentre * m.s - m.visible / 2;
	const capMiddles = m.caps.map(
		(c, i) =>
			capsTop +
			m.caps.slice(0, i).reduce((sum, x) => sum + x + m.rowGap, 0) +
			c / 2,
	);
	const row = (
		middle: number,
		style: TextStyleLike,
		px: number,
		children: ReactNode,
	) => (
		<div
			style={{
				position: "absolute",
				left: rect[0],
				width: rect[2],
				top: middle - px / 2 - capCentreOffset(style) * px,
				height: px,
				display: "flex",
				alignItems: "last baseline",
				justifyContent: "center",
				gap: GAP * unit,
			}}
		>
			{children}
		</div>
	);

	return (
		<div style={{ position: "absolute", inset: 0 }}>
			{box && (
				<Stretched
					image={box}
					art={BOX}
					scale={m.s}
					width={m.boxWidth}
					left={boxLeft}
					top={boxTop}
				/>
			)}
			{intro && ribbon && (
				<Stretched
					image={ribbon}
					art={RIBBON}
					scale={m.rs}
					width={m.ribbonWidth}
					left={centreX - m.ribbonWidth / 2}
					top={ribbonTop}
				/>
			)}
			{intro && (
				<div
					style={{
						position: "absolute",
						left: rect[0],
						width: rect[2],
						top: bandTop,
						height: bandHeight,
						display: "flex",
						alignItems: "center",
						justifyContent: "center",
					}}
				>
					{line(intro, small, introPx, {
						transform: `translateY(${-capCentreOffset(small) * introPx}px)`,
					})}
				</div>
			)}
			{row(
				capMiddles[0],
				big,
				TOP * unit,
				<>
					{line(top, big, TOP * unit)}
					{word && line(word, small, connectorK * unit)}
					{connector && line(connector, small, connectorK * unit)}
				</>,
			)}
			{row(capMiddles[1], big, BOTTOM * unit, line(bottom, big, BOTTOM * unit))}
			{spinsText &&
				row(
					capMiddles[2],
					small,
					spinsK * unit,
					line(spinsText, small, spinsK * unit),
				)}
		</div>
	);
}
