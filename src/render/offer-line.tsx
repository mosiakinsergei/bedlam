import type { CSSProperties, ReactNode } from "react";
import { Img } from "remotion";
import type { TextStyleLike } from "../features/automation/text-style-css";
import type { OfferText } from "./offer";
import {
	capCentreOffset,
	capRatio,
	css,
	GLYPH_ROOM,
	Scrim,
	styleFor,
	styleTag,
	textOf,
	wordWidth,
} from "./parts";
import type { Rect, RenderImage, RenderProps } from "./types";

/**
 * TopBet's welcome offer (its RO ads, 2026-10-21): "100%" in the offer style
 * with the connector beside it on one line ("PÂNĂ LA"), small and on the
 * amount's baseline; "3.000 RON" as large below; then the free spins line,
 * "+ 400" in the offer style and its words ("ROTIRI GRATUITE") a little
 * larger. The connector, an optional word beside the first amount and the
 * free spins words use the brand's headline style (TopBet's yellow); the
 * intro above uses its subline style (white). Every row is centred.
 *
 * Proportions are the capitals' heights against the amounts', measured on
 * the reference: connector 0.345, free spins words 0.41 and numbers 0.36,
 * with 0.24 between rows.
 */
const AMOUNT = 2.4;
const CONNECTOR_CAP = 0.345;
const INTRO_CAP = 0.3;
const SPINS_CAP = 0.41;
const SPINS_NUMBER_CAP = 0.36;
/** Between the parts of a row and between rows, against the amount's caps. */
const GAP = 0.27;
const SPINS_GAP = 0.2;
const ROW_GAP = 0.24;
/** The free spins icon, against the line's capitals. */
const ICON = 1.8;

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

/** The free spins line's two parts: "+" and its numbers, then its words. */
export function splitSpins(text: string): { numbers: string; words: string } {
	const words = text
		.trim()
		.replace(/^\+\s*/, "")
		.split(/\s+/)
		.filter(Boolean);
	const lead = words.findIndex((w) => !/\d/.test(w));
	const cut = lead === -1 ? words.length : lead;
	return {
		numbers: ["+", ...words.slice(0, cut)].join(" "),
		words: words.slice(cut).join(" "),
	};
}

export function LineOffer({
	props,
	offer,
	icon = null,
	rect,
	shade,
}: {
	props: Pick<RenderProps, "brand">;
	offer: OfferText;
	icon?: RenderImage | null;
	rect: Rect;
	shade: number;
}) {
	const big = styleFor(props, "offer");
	const accent = styleFor(props, "headline");
	const small = styleFor(props, "subline");
	const intro = offer.intro.trim();
	const top = offer.top.trim();
	const word = offer.word?.trim() ?? "";
	const connector = [word, offer.middle.trim()].filter(Boolean).join(" ");
	const bottom = offer.bottom.trim();
	const spins = offer.spins?.trim() ? splitSpins(offer.spins) : null;

	// Each part's font size in units, from its capitals against the amount's.
	const amountCap = AMOUNT * capRatio(big);
	const k = (style: TextStyleLike, cap: number) =>
		(cap * amountCap) / capRatio(style);
	const connectorK = k(accent, CONNECTOR_CAP);
	const introK = k(small, INTRO_CAP);
	const numbersK = k(big, SPINS_NUMBER_CAP);
	const wordsK = k(accent, SPINS_CAP);
	const iconCap = SPINS_CAP * amountCap * ICON;
	const iconWidth =
		icon && icon.height > 0 ? (iconCap * icon.width) / icon.height : 0;

	const measure = (unit: number) => {
		const rows = [
			intro ? width(small, intro, introK * unit) : 0,
			width(big, top, AMOUNT * unit) +
				(connector
					? GAP * amountCap * unit + width(accent, connector, connectorK * unit)
					: 0),
			width(big, bottom, AMOUNT * unit),
			spins
				? width(big, spins.numbers, numbersK * unit) +
					(iconWidth ? (iconWidth + SPINS_GAP * amountCap) * unit : 0) +
					(spins.words
						? SPINS_GAP * amountCap * unit +
							width(accent, spins.words, wordsK * unit)
						: 0)
				: 0,
		];
		// What shows is the capitals: each row's and the gaps between.
		const caps = [
			...(intro ? [INTRO_CAP] : []),
			1,
			1,
			...(spins ? [SPINS_CAP] : []),
		].map((c) => c * amountCap * unit);
		const height =
			caps.reduce((sum, c) => sum + c, 0) +
			ROW_GAP * amountCap * unit * (caps.length - 1);
		return { caps, width: Math.max(...rows), height };
	};
	let unit = 90;
	let m = measure(unit);
	while (unit > 8 && (m.width > rect[2] || m.height > rect[3])) {
		unit -= 1;
		m = measure(unit);
	}

	const capsTop = rect[1] + (rect[3] - m.height) / 2;
	const rowGap = ROW_GAP * amountCap * unit;
	const capMiddles = m.caps.map(
		(c, i) =>
			capsTop +
			m.caps.slice(0, i).reduce((sum, x) => sum + x + rowGap, 0) +
			c / 2,
	);
	// A row placed by its capitals: a line box as tall as its font size has
	// its capitals' middle `capCentreOffset` below its own middle. Parts of
	// other sizes share its baseline.
	const row = (
		middle: number,
		style: TextStyleLike,
		px: number,
		gap: number,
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
				gap: gap * amountCap * unit,
			}}
		>
			{children}
		</div>
	);
	const amountPx = AMOUNT * unit;
	const rows = [...capMiddles];
	const introMiddle = intro ? rows.shift() : undefined;
	const [topMiddle, bottomMiddle, spinsMiddle] = rows;

	return (
		<div style={{ position: "absolute", inset: 0 }}>
			{shade > 0 && (
				<Scrim
					rect={[rect[0] + (rect[2] - m.width) / 2, capsTop, m.width, m.height]}
					spread={0.3}
					strength={shade}
				/>
			)}
			{introMiddle !== undefined &&
				row(
					introMiddle,
					small,
					introK * unit,
					GAP,
					line(intro, small, introK * unit),
				)}
			{row(
				topMiddle,
				big,
				amountPx,
				GAP,
				<>
					{line(top, big, amountPx)}
					{connector && line(connector, accent, connectorK * unit)}
				</>,
			)}
			{row(bottomMiddle, big, amountPx, GAP, line(bottom, big, amountPx))}
			{spins &&
				spinsMiddle !== undefined &&
				row(
					spinsMiddle,
					accent,
					wordsK * unit,
					SPINS_GAP,
					<>
						{line(spins.numbers, big, numbersK * unit)}
						{iconWidth > 0 && icon && (
							<Img
								src={icon.url}
								style={{
									alignSelf: "center",
									width: iconWidth * unit,
									height: iconCap * unit,
									objectFit: "contain",
									// The row's middle is above its capitals' middle.
									transform: `translateY(${capCentreOffset(accent) * wordsK * unit}px)`,
								}}
							/>
						)}
						{spins.words && line(spins.words, accent, wordsK * unit)}
					</>,
				)}
		</div>
	);
}
