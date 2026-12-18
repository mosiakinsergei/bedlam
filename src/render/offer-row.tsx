import type { CSSProperties, ReactNode } from "react";
import { Img } from "remotion";
import type { TextStyleLike } from "../features/automation/text-style-css";
import { type OfferText, splitTwo } from "./offer";
import { splitSpins } from "./offer-line";
import {
	capCentreOffset,
	capRatio,
	css,
	fontMetrics,
	GLYPH_ROOM,
	Scrim,
	styleFor,
	styleTag,
	textOf,
	wordWidth,
} from "./parts";
import type { Rect, RenderImage, RenderProps } from "./types";

/**
 * ToonieBet's welcome offer (its PSMM reference, 2026-10-28), all on one
 * row: the connector stacked ("UP / TO") before the last amount, "$2,000"
 * large, "+", the free spins icon and number ("700") with the words below
 * them ("BONUS SPINS"), and the intro centred above. With two amounts the
 * connector sits between them ("100% UP / TO $2,000"). The amounts use the
 * offer style (DN Gold), the connector, "+" and free spins the subline style
 * (DN Silver), the intro the call-to-action style (plain white). A word
 * beside the amount ("WIN") is as large as it, in its style, before the
 * connector.
 *
 * "row-intro" is ToonieBet's other PSMM arrangement: the intro a large line
 * in the subline style above ("LEAD THE GAME AND" in silver), then "WIN UP /
 * TO $4,400", tighter.
 *
 * Proportions are capital heights against the amounts', measured on the
 * references: "row" has connector lines 0.42 with 0.12 between (together the
 * amount's height), "+" and icon 0.64, the free spins number 0.57 level with
 * the amount's top, its words 0.23 on the amount's baseline, the intro 0.25
 * with 0.27 above the row; "row-intro" has connector lines 0.46 with 0.04
 * between, parts 0.06 apart, the intro 0.6 with 0.2 above the row.
 */
const AMOUNT = 2.4;
const PLUS_CAP = 0.64;
const ICON_CAP = 0.64;
const NUMBER_CAP = 0.57;
const WORDS_CAP = 0.23;

const LOOKS = {
	row: { connectorGap: 0.12, gap: 0.1, introCap: 0.25, introGap: 0.27 },
	"row-intro": { connectorGap: 0.04, gap: 0.06, introCap: 0.6, introGap: 0.2 },
} as const;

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

/** Where a line box as tall as its font size has its baseline, from its top. */
const baselineIn = (style: TextStyleLike, px: number) => {
	const { ascent, descent } = fontMetrics(style);
	return (px * (1 + ascent - descent)) / 2;
};

export function RowOffer({
	props,
	offer,
	layout,
	icon = null,
	rect,
	shade,
}: {
	props: Pick<RenderProps, "brand">;
	layout: keyof typeof LOOKS;
	offer: OfferText;
	icon?: RenderImage | null;
	rect: Rect;
	shade: number;
}) {
	const big = styleFor(props, "offer");
	const small = styleFor(props, "subline");
	const { connectorGap, gap: partGap, introCap, introGap } = LOOKS[layout];
	const introStyle = styleFor(props, layout === "row" ? "cta" : "subline");
	const intro = offer.intro.trim();
	const top = offer.top.trim();
	const bottom = offer.bottom.trim();
	const word = offer.word?.trim() ?? "";
	const [m1, m2] = splitTwo(offer.middle);
	const spins = offer.spins?.trim() ? splitSpins(offer.spins) : null;
	const number = spins?.numbers.replace(/^\+\s*/, "") ?? "";
	const words = spins?.words ?? "";

	// Font sizes in units, from each part's capitals against the amount's.
	const amountCap = AMOUNT * capRatio(big);
	const k = (style: TextStyleLike, cap: number) =>
		(cap * amountCap) / capRatio(style);
	const lineCap = (1 - connectorGap) / 2;
	const connectorK = k(small, lineCap);
	const plusK = k(small, PLUS_CAP);
	const numberK = k(small, NUMBER_CAP);
	const wordsK = k(small, WORDS_CAP);
	const introK = k(introStyle, introCap);
	const iconHeight = ICON_CAP * amountCap;
	const iconWidth =
		icon && icon.height > 0 ? (iconHeight * icon.width) / icon.height : 0;

	const measure = (unit: number) => {
		const gap = partGap * amountCap * unit;
		const amounts = bottom ? [top, bottom] : [top];
		const connector = m1
			? Math.max(
					width(small, m1, connectorK * unit),
					width(small, m2, connectorK * unit),
				) + gap
			: 0;
		const spinsTop =
			(iconWidth ? iconWidth * unit + (number ? gap / 2 : 0) : 0) +
			width(small, number, numberK * unit);
		const spinsWidth = spins
			? width(small, "+", plusK * unit) +
				gap * 2 +
				Math.max(spinsTop, width(small, words, wordsK * unit))
			: 0;
		const row =
			[...amounts, word].reduce(
				(sum, a, i) =>
					sum + (a ? width(big, a, AMOUNT * unit) + (i ? gap : 0) : 0),
				0,
			) +
			connector +
			spinsWidth;
		const introWidth = intro ? width(introStyle, intro, introK * unit) : 0;
		const height = amountCap * unit * (1 + (intro ? introCap + introGap : 0));
		return { width: Math.max(row, introWidth), height };
	};
	let unit = 90;
	let m = measure(unit);
	while (unit > 8 && (m.width > rect[2] || m.height > rect[3])) {
		unit -= 1;
		m = measure(unit);
	}

	const cap = amountCap * unit;
	const gap = partGap * cap;
	const amountPx = AMOUNT * unit;
	const capsTop = rect[1] + (rect[3] - m.height) / 2;
	const rowMiddle = capsTop + m.height - cap / 2;
	const introMiddle = capsTop + (introCap * cap) / 2;

	// A row placed by its capitals' middle, its parts on one baseline.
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
				gap,
			}}
		>
			{children}
		</div>
	);
	// Raised from the shared baseline so its capitals sit `cap * c` up.
	const raised = (shift: number, child: ReactNode) => (
		<span
			style={{ display: "inline-block", transform: `translateY(${-shift}px)` }}
		>
			{child}
		</span>
	);

	const connectorPx = connectorK * unit;
	const pitch = (lineCap + connectorGap) * cap;
	const connector = m1 && (
		<div style={{ display: "flex", flexDirection: "column" }}>
			{line(m1, small, connectorPx, {
				lineHeight: `${m2 ? pitch : amountPx}px`,
			})}
			{m2 && line(m2, small, connectorPx, { lineHeight: `${pitch}px` })}
		</div>
	);

	// The free spins number's baseline above the words' (the amount's).
	const numberPx = numberK * unit;
	const wordsPx = wordsK * unit;
	const rise = cap - NUMBER_CAP * cap;
	const between =
		rise -
		(numberPx - baselineIn(small, numberPx)) -
		baselineIn(small, wordsPx);
	const spinsBlock = spins && (
		<div
			style={{
				display: "flex",
				flexDirection: "column",
				alignItems: "center",
			}}
		>
			<div
				style={{
					display: "flex",
					alignItems: "center",
					gap: gap / 2,
					height: numberPx,
				}}
			>
				{iconWidth > 0 && icon && (
					<Img
						src={icon.url}
						style={{
							width: iconWidth * unit,
							height: iconHeight * unit,
							objectFit: "contain",
							// The box's middle is above the number's capitals' middle.
							transform: `translateY(${capCentreOffset(small) * numberPx}px)`,
						}}
					/>
				)}
				{number && line(number, small, numberPx)}
			</div>
			{words &&
				line(words, small, wordsPx, {
					// Less the glyph room's padding above the words.
					marginTop: between - 0.3 * wordsPx,
				})}
		</div>
	);

	return (
		<div style={{ position: "absolute", inset: 0 }}>
			{shade > 0 && (
				<Scrim
					rect={[rect[0] + (rect[2] - m.width) / 2, capsTop, m.width, m.height]}
					spread={0.3}
					strength={shade}
				/>
			)}
			{intro &&
				row(
					introMiddle,
					introStyle,
					introK * unit,
					line(intro, introStyle, introK * unit),
				)}
			{row(
				rowMiddle,
				big,
				amountPx,
				<>
					{bottom ? (
						<>
							{line(top, big, amountPx)}
							{word && line(word, big, amountPx)}
							{connector}
							{line(bottom, big, amountPx)}
						</>
					) : (
						<>
							{word && line(word, big, amountPx)}
							{connector}
							{line(top, big, amountPx)}
						</>
					)}
					{spins && (
						<>
							{raised(
								(cap - PLUS_CAP * cap) / 2,
								line("+", small, plusK * unit),
							)}
							{spinsBlock}
						</>
					)}
				</>,
			)}
		</div>
	);
}
