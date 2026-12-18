import { Img } from "remotion";
import type { TextStyleLike } from "../features/automation/text-style-css";
import { box } from "./layout";
import { LineOffer } from "./offer-line";
import { OneLineOffer } from "./offer-one-line";
import { PlaqueOffer } from "./offer-plaque";
import { RowOffer } from "./offer-row";
import { WideOffer } from "./offer-wide";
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
 * The PSMM welcome offer in place of the regular copy, as in the brands'
 * reference ads: an optional intro line, the first amount large ("100%")
 * with an optional word as large beside it ("BONUS"), the connector ("OP
 * TIL"), the second amount large ("1000 KR"), and an optional free spins
 * line below ("+ [icon] HASTA 50 TIRADAS GRATIS", its numbers in gold).
 * "side", the standard, stacks the connector in two short lines beside the
 * second amount, together as tall as its capitals; "stacked" puts it on its
 * own line; "rotated" sets everything on one row, the first amount smaller
 * on a panel and the connector turned upright, as long as the second
 * amount's capitals are tall (Betinia ES, 2026-10-15); "first" stacks the
 * connector beside the first amount in the amounts' style, the second amount
 * on the row below, and sets the free spins line in the call-to-action
 * style, "+" attached (Don RO, 2026-10-15). The amounts use the brand's
 * offer style, the words its subline style. Every part is the person's text.
 *
 * Read off the brands' copy examples the same day: "inline" sets the whole
 * offer on one row, the connector stacked between the amounts (Betinia DK,
 * QuickCasino); "side-left" is "side" with the first amount starting where
 * the second does instead of centred (QuickCasino); "first-white" is "first"
 * with the connector in the call-to-action style and the free spins line in
 * the amounts' style, "+ " apart (Swiper's offer styling); "plaque" sets the
 * offer on the brand kit's offer box with the intro on its ribbon (Lodur's
 * offer, offer-plaque.tsx). "first-line" sets the connector small on one line
 * beside the first amount, the words in the headline style (TopBet's offer,
 * offer-line.tsx). "row" sets everything on one row, the free spins
 * number and words stacked beside the amount; "row-intro" the same under
 * a large intro line (ToonieBet's offers, offer-row.tsx). "wide" sets the
 * amounts on one row with the connector stacked in white between them and
 * an optional "+ 500 RG" after, under the intro (Don RO's other offer,
 * offer-wide.tsx); "one-line" sets the whole offer as one line in the
 * amounts' style, a white intro above and "+500 RG" below (Don RO's third,
 * offer-one-line.tsx). Which of these a campaign may use is the brand's.
 */
export interface OfferText {
	intro: string;
	top: string;
	/** Beside the first amount; specs from before it existed have none. */
	word?: string;
	middle: string;
	bottom: string;
	/** The free spins line; specs from before it existed have none. */
	spins?: string;
}
export type OfferLayout =
	| "stacked"
	| "side"
	| "rotated"
	| "first"
	| "inline"
	| "side-left"
	| "first-white"
	| "plaque"
	| "first-line"
	| "row"
	| "row-intro"
	| "wide"
	| "one-line";

/** Sizes relative to one unit: amounts large, the words around them small. */
const BIG = 2.4;
const SMALL = 0.85;
const INTRO = 1;
/** The intro and free spins lines beside the rotated row's large amount. */
const INTRO_ROTATED = 0.72;
const SPINS = 0.72;
/** Between the free spins line's words, a word space rather than a gap. */
const WORD_GAP = 0.18;
/** Don RO's sizes ("first"): a smaller intro, a larger free spins line. */
const INTRO_FIRST = 0.8;
const SPINS_FIRST = 1.4;
/** Swiper's free spins line ("first-white"), in the amounts' style. */
const SPINS_WHITE = 1.25;
/** Swiper's hook ("first-white") is a little smaller than Don RO's intro. */
const INTRO_WHITE = 0.68;
/** Room between the connector's lines there, for accents (PÂNĂ). */
const CONNECTOR_GAP_FIRST = 0.2;
/** The first amount on its panel, against the second ("rotated"). */
const PANEL_TOP = 0.62;
/**
 * The side connector's two lines, as in the Betinia layout: together exactly
 * as tall as the amount's capitals ("OP" level with its top, "TIL" on its
 * baseline), with this share of the capital height between them.
 */
const CONNECTOR_GAP = 0.16;
/** The free spins icon, against the line's font size. */
const ICON = 1.25;

/** Splits the connector into two lines of similar length. */
export function splitTwo(text: string): [string, string] {
	const words = text.trim().split(/\s+/).filter(Boolean);
	if (words.length < 2) return [words[0] ?? "", ""];
	let best: [string, string] = [words[0], words.slice(1).join(" ")];
	let gap = Number.POSITIVE_INFINITY;
	for (let i = 1; i < words.length; i++) {
		const a = words.slice(0, i).join(" ");
		const b = words.slice(i).join(" ");
		const d = Math.abs(a.length - b.length);
		if (d < gap) {
			gap = d;
			best = [a, b];
		}
	}
	return best;
}

/**
 * The free spins line's words, the ones with digits in the amount style. A
 * typed "+" is dropped: the line always starts with one.
 */
export function spinsWords(text: string) {
	return text
		.trim()
		.replace(/^\+\s*/, "")
		.split(/\s+/)
		.filter(Boolean)
		.map((word) => ({ word, number: /\d/.test(word) }));
}

/** A style at an absolute size: `unit * k` pixels. */
const sized = (style: TextStyleLike, px: number) => px / style.fontSize;

interface Part {
	text: string;
	style: TextStyleLike;
	/** Size in units. */
	k: number;
	/** Width in units, for parts that aren't a line of text (icons, panels). */
	width?: number;
}

/** A part's width at `unit` pixels per unit. */
const partWidth = (p: Part, unit: number) =>
	p.width !== undefined
		? p.width * unit
		: p.text
			? wordWidth(p.style, p.text, sized(p.style, unit * p.k))
			: 0;

function fitRows(
	rows: Part[][],
	rect: Rect,
	gap: number,
): { unit: number; widths: number[] } {
	// Largest unit (px) at which every row fits the width and all fit the height.
	const rowWidth = (row: Part[], unit: number) =>
		row.reduce(
			(sum, part, i) => sum + partWidth(part, unit) + (i ? gap * unit : 0),
			0,
		);
	const rowHeight = (row: Part[], unit: number) =>
		Math.max(...row.map((p) => p.k * unit));
	for (let unit = 90; unit >= 8; unit -= 1) {
		const widths = rows.map((r) => rowWidth(r, unit));
		const height = rows.reduce((h, r) => h + rowHeight(r, unit), 0);
		if (widths.every((w) => w <= rect[2]) && height <= rect[3])
			return { unit, widths };
	}
	return { unit: 8, widths: rows.map((r) => rowWidth(r, 8)) };
}

interface OfferArgs {
	props: Pick<RenderProps, "brand">;
	offer: OfferText;
	layout: OfferLayout;
	/** The brand's free spins icon, before the free spins line. */
	icon?: RenderImage | null;
	rect: Rect;
	/** The scrim's opacity behind the offer (0 for none). */
	shade: number;
}

export function Offer(args: OfferArgs) {
	const art = args.props.brand.offerArt;
	if (args.layout === "first-line") return <LineOffer {...args} />;
	if (args.layout === "wide") return <WideOffer {...args} />;
	if (args.layout === "one-line") return <OneLineOffer {...args} />;
	if (args.layout === "row" || args.layout === "row-intro")
		return <RowOffer {...args} layout={args.layout} />;
	return args.layout === "plaque" ? (
		<PlaqueOffer
			{...args}
			box={art?.box ?? null}
			ribbon={art?.ribbon ?? null}
		/>
	) : (
		<RowsOffer {...args} />
	);
}

function RowsOffer({
	props,
	offer,
	layout,
	icon = null,
	rect,
	shade,
}: OfferArgs) {
	const big = styleFor(props, "offer");
	const small = styleFor(props, "subline");
	const cta = styleFor(props, "cta");
	const gap = 0.25;
	const word = offer.word?.trim() ?? "";
	const middleText = offer.middle.trim();
	const [m1, m2] = splitTwo(offer.middle);
	const rotated = layout === "rotated" && Boolean(middleText);
	const white = layout === "first-white";
	const first = (layout === "first" || white) && Boolean(middleText);
	const inline = layout === "inline" && Boolean(middleText);
	const introK = rotated
		? INTRO_ROTATED
		: white
			? INTRO_WHITE
			: first
				? INTRO_FIRST
				: INTRO;
	const intro: Part[] = offer.intro.trim()
		? [{ text: offer.intro.trim(), style: small, k: introK }]
		: [];
	const sideRow =
		(layout === "side" || layout === "side-left") && Boolean(middleText);
	const left = layout === "side-left" && sideRow;

	// The stacked connector ("side", "first", "inline"): each line's capitals
	// half the amount's, less the gap; one line alone is as tall as the amount.
	const connStyle = white ? cta : first ? big : small;
	const connGap = first ? CONNECTOR_GAP_FIRST : CONNECTOR_GAP;
	const amountCap = BIG * capRatio(big);
	const lineCap = m2 ? (amountCap * (1 - connGap)) / 2 : amountCap;
	const connector = lineCap / capRatio(connStyle);
	const pitch = m2 ? lineCap + amountCap * connGap : 0;
	const connectorPart: Part = {
		text: wordWidthPick(connStyle, m1, m2),
		style: connStyle,
		k: connector,
	};

	// The rotated connector: its length the amount's capital height, its
	// thickness its own capital height, in units.
	const along = rotated
		? (amountCap * 100) / wordWidth(small, middleText, sized(small, 100))
		: 0;
	const across = along * capRatio(small);
	const topK = BIG * PANEL_TOP;
	const panelPad = topK * 0.35;

	const top: Part[] = rotated
		? [
				{
					text: "",
					style: big,
					k: BIG,
					width:
						(partWidth({ text: offer.top.trim(), style: big, k: topK }, 100) +
							(word
								? partWidth({ text: word, style: small, k: topK }, 100) +
									gap * 100
								: 0)) /
							100 +
						panelPad * 2,
				},
				{ text: "", style: small, k: BIG, width: across * 1.2 },
				{ text: offer.bottom.trim(), style: big, k: BIG },
			]
		: [
				// "side-left": room before the first amount, so it starts where
				// the second amount does.
				...(left
					? [
							{
								text: "",
								style: small,
								k: 0,
								width: partWidth(connectorPart, 1),
							},
						]
					: []),
				{ text: offer.top.trim(), style: big, k: BIG },
				...(word ? [{ text: word, style: small, k: BIG }] : []),
				...(first || inline ? [connectorPart] : []),
				...(inline ? [{ text: offer.bottom.trim(), style: big, k: BIG }] : []),
			];
	const bottomRow: Part[] =
		rotated || inline
			? []
			: sideRow
				? [
						// Two stacked lines beside the amount, together its height.
						connectorPart,
						{ text: offer.bottom.trim(), style: big, k: BIG },
					]
				: [{ text: offer.bottom.trim(), style: big, k: BIG }];
	const middle: Part[] =
		!sideRow && !rotated && !first && !inline && middleText
			? [{ text: middleText, style: small, k: SMALL }]
			: [];
	const spins = spinsWords(offer.spins ?? "");
	const spinsK = white ? SPINS_WHITE : first ? SPINS_FIRST : SPINS;
	// "first": one line in the call-to-action style, "+" attached;
	// "first-white": in the amounts' style, "+ " apart.
	const spinsStyle = white ? big : cta;
	const spinsText = `+${white ? " " : ""}${spins.map((w) => w.word).join(" ")}`;
	const iconWidth =
		icon && icon.height > 0 ? (spinsK * ICON * icon.width) / icon.height : 0;
	const iconPart: Part[] = iconWidth
		? [{ text: "", style: small, k: spinsK, width: iconWidth }]
		: [];
	const spinsRow: Part[] = !spins.length
		? []
		: first
			? [...iconPart, { text: spinsText, style: spinsStyle, k: spinsK }]
			: [
					{ text: "+", style: small, k: SPINS },
					...iconPart,
					// The words as one line (the amounts share the font).
					{
						text: spins.map((w) => w.word).join(" "),
						style: small,
						k: SPINS,
					},
				];
	const rows = [intro, top, middle, bottomRow, spinsRow].filter(
		(r) => r.length > 0,
	);
	const { unit, widths } = fitRows(rows, rect, gap);
	const used = rows.reduce(
		(h, r) => h + Math.max(...r.map((p) => p.k)) * unit,
		0,
	);
	const widest = Math.max(...widths);
	const line = (
		text: string,
		style: TextStyleLike,
		px: number,
		lineHeight = px,
	) => (
		<span
			{...styleTag(style)}
			style={{
				...css(style, sized(style, px)),
				...GLYPH_ROOM,
				lineHeight: `${lineHeight}px`,
				whiteSpace: "nowrap",
			}}
		>
			{textOf(style, text)}
		</span>
	);
	// Text of different sizes in one row, centred on its capitals.
	const centred = (text: string, style: TextStyleLike, px: number) => (
		<span
			style={{
				display: "inline-block",
				transform: `translateY(${-capCentreOffset(style) * px}px)`,
			}}
		>
			{line(text, style, px)}
		</span>
	);
	const amountPx = unit * BIG;
	// The stacked connector, its last line on the amount's baseline.
	const connectorColumn = (align: "flex-start" | "center") => (
		<div
			style={{ display: "flex", flexDirection: "column", alignItems: align }}
		>
			{line(m1, connStyle, unit * connector, m2 ? unit * pitch : amountPx)}
			{m2 && line(m2, connStyle, unit * connector, unit * pitch)}
		</div>
	);
	return (
		<div style={{ position: "absolute", inset: 0 }}>
			{shade > 0 && (
				<Scrim
					rect={[
						rect[0] + (rect[2] - widest) / 2,
						rect[1] + (rect[3] - used) / 2,
						widest,
						used,
					]}
					spread={0.3}
					strength={shade}
				/>
			)}
			<div
				style={{
					...box(rect),
					display: "flex",
					flexDirection: "column",
					alignItems: "center",
					justifyContent: "center",
				}}
			>
				{intro.length > 0 && line(intro[0].text, small, unit * introK)}
				{/* "side-left": the amounts' rows start together. */}
				<div
					style={{
						display: "flex",
						flexDirection: "column",
						alignItems: left ? "flex-start" : "center",
					}}
				>
					{rotated ? (
						<div
							style={{
								display: "flex",
								alignItems: "center",
								gap: gap * unit,
								height: amountPx,
							}}
						>
							{/* The first amount on a panel that fades out to the right. */}
							<div
								style={{
									display: "flex",
									alignItems: "center",
									gap: gap * unit,
									height: amountCap * unit * 1.25,
									paddingInline: panelPad * unit,
									background:
										"linear-gradient(90deg, rgba(8,30,92,0.96) 0%, rgba(14,52,140,0.9) 62%, rgba(14,52,140,0) 100%)",
									boxShadow:
										"inset 0 1px 0 rgba(120,170,255,0.45), inset 0 -1px 0 rgba(120,170,255,0.35)",
								}}
							>
								{centred(offer.top.trim(), big, unit * topK)}
								{word && centred(word, small, unit * topK)}
							</div>
							{/* The connector turned upright, reading bottom to top. */}
							<div
								style={{
									position: "relative",
									width: across * 1.2 * unit,
									height: amountCap * unit,
								}}
							>
								<span
									style={{
										position: "absolute",
										left: "50%",
										top: "50%",
										transform: `translate(-50%, -50%) rotate(-90deg) translateY(${-capCentreOffset(small) * along * unit}px)`,
									}}
								>
									{line(middleText, small, along * unit)}
								</span>
							</div>
							{centred(offer.bottom.trim(), big, amountPx)}
						</div>
					) : inline ? (
						<div
							style={{
								display: "flex",
								alignItems: "last baseline",
								gap: gap * unit,
								height: amountPx,
							}}
						>
							{line(offer.top.trim(), big, amountPx)}
							{word && line(word, small, amountPx)}
							{connectorColumn("flex-start")}
							{line(offer.bottom.trim(), big, amountPx)}
						</div>
					) : first ? (
						<div
							style={{
								display: "flex",
								alignItems: "last baseline",
								gap: gap * unit,
								height: amountPx,
							}}
						>
							{line(offer.top.trim(), big, amountPx)}
							{word && line(word, small, amountPx)}
							{connectorColumn("center")}
						</div>
					) : left ? (
						<div
							style={{
								display: "flex",
								alignItems: "center",
								gap: gap * unit,
								height: amountPx,
								paddingLeft: partWidth(connectorPart, unit) + gap * unit,
							}}
						>
							{line(offer.top.trim(), big, amountPx)}
							{word && line(word, small, amountPx)}
						</div>
					) : word ? (
						<div
							style={{
								display: "flex",
								alignItems: "center",
								gap: gap * unit,
								height: amountPx,
							}}
						>
							{line(offer.top.trim(), big, amountPx)}
							{line(word, small, amountPx)}
						</div>
					) : (
						line(offer.top.trim(), big, amountPx)
					)}
					{middle.length > 0 && line(middle[0].text, small, unit * SMALL)}
					{sideRow ? (
						<div
							style={{
								display: "flex",
								// The connector's last line on the amount's baseline.
								alignItems: "last baseline",
								gap: gap * unit,
								height: amountPx,
							}}
						>
							{connectorColumn("flex-start")}
							{line(offer.bottom.trim(), big, amountPx)}
						</div>
					) : (
						!rotated && !inline && line(offer.bottom.trim(), big, amountPx)
					)}
				</div>
				{spins.length > 0 && first && (
					<div
						style={{
							display: "flex",
							alignItems: "center",
							gap: gap * unit,
							height: spinsK * unit,
						}}
					>
						{icon && iconWidth > 0 && (
							<Img
								src={icon.url}
								style={{
									width: iconWidth * unit,
									height: spinsK * ICON * unit,
									objectFit: "contain",
								}}
							/>
						)}
						{line(spinsText, spinsStyle, spinsK * unit)}
					</div>
				)}
				{spins.length > 0 && !first && (
					<div
						style={{
							display: "flex",
							alignItems: "center",
							gap: gap * unit,
							height: SPINS * unit,
						}}
					>
						{centred("+", small, SPINS * unit)}
						{icon && iconWidth > 0 && (
							<Img
								src={icon.url}
								style={{
									width: iconWidth * unit,
									height: SPINS * ICON * unit,
									objectFit: "contain",
								}}
							/>
						)}
						<span
							style={{
								display: "flex",
								alignItems: "center",
								gap: WORD_GAP * SPINS * unit,
							}}
						>
							{spins.map((w, i) => (
								// biome-ignore lint/suspicious/noArrayIndexKey: words repeat; their order is fixed.
								<span key={i}>
									{centred(w.word, w.number ? big : small, SPINS * unit)}
								</span>
							))}
						</span>
					</div>
				)}
			</div>
		</div>
	);
}

/** The longer of the two stacked connector lines, which sets its width. */
function wordWidthPick(style: TextStyleLike, a: string, b: string) {
	return wordWidth(style, a, 1) >= wordWidth(style, b, 1) ? a : b;
}
