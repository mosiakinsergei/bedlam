import type { ReactNode } from "react";
import type { TextStyleLike } from "../features/automation/text-style-css";
import { type OfferText, splitTwo } from "./offer";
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
import type { Rect, RenderProps } from "./types";

/**
 * Don RO's one-row welcome offer (its casino ads, 2026-10-30): the intro in
 * the headline style above ("BONUS CAZINO BUN VENIT"); below, on one row,
 * the first amount in the offer style ("100%"), the connector stacked in two
 * lines in the call-to-action style (white "PÂNĂ / LA"), the second amount
 * ("6.000 RON"), and, when typed, the free spins line in the call-to-action
 * style as large as the amounts, after a smaller "+" ("+ 500 RG"). Every
 * part on the row is centred on the amounts' capitals.
 *
 * Proportions are the capitals' heights against the amounts', measured on
 * the reference: intro 0.46 with 0.33 below it; connector lines 0.3 with
 * 0.2 between; "+" 0.38; 0.175 between the parts and 0.27 around the "+".
 */
const AMOUNT = 2.4;
const INTRO_CAP = 0.46;
const INTRO_GAP = 0.33;
const CONNECTOR_CAP = 0.3;
const CONNECTOR_GAP = 0.2;
const PLUS_CAP = 0.38;
const GAP = 0.175;
const PLUS_GAP = 0.27;

const sized = (style: TextStyleLike, px: number) => px / style.fontSize;
const width = (style: TextStyleLike, text: string, px: number) =>
	text ? wordWidth(style, text, sized(style, px)) : 0;

/** A line at `px`, moved so its capitals' middle is its box's middle. */
export function centred(text: string, style: TextStyleLike, px: number) {
	return (
		<span
			{...styleTag(style)}
			style={{
				...css(style, sized(style, px)),
				...GLYPH_ROOM,
				display: "inline-block",
				lineHeight: `${px}px`,
				whiteSpace: "nowrap",
				transform: `translateY(${-capCentreOffset(style) * px}px)`,
			}}
		>
			{textOf(style, text)}
		</span>
	);
}

export function WideOffer({
	props,
	offer,
	rect,
	shade,
}: {
	props: Pick<RenderProps, "brand">;
	offer: OfferText;
	rect: Rect;
	shade: number;
}) {
	const big = styleFor(props, "offer");
	const accent = styleFor(props, "headline");
	const white = styleFor(props, "cta");
	const intro = offer.intro.trim();
	const top = offer.top.trim();
	const [m1, m2] = splitTwo(offer.middle);
	const bottom = offer.bottom.trim();
	const spins = (offer.spins ?? "").trim().replace(/^\+\s*/, "");

	// Each part's font size in units, from its capitals against the amount's.
	const amountCap = AMOUNT * capRatio(big);
	const k = (style: TextStyleLike, cap: number) =>
		(cap * amountCap) / capRatio(style);
	const introK = k(accent, INTRO_CAP);
	// One connector line alone is as tall as the pair would be.
	const connectorCap = m2 ? CONNECTOR_CAP : CONNECTOR_CAP * 2 + CONNECTOR_GAP;
	const connectorK = k(white, connectorCap);
	const plusK = k(white, PLUS_CAP);
	const spinsK = k(white, 1);

	const measure = (unit: number) => {
		const connector = Math.max(
			width(white, m1, connectorK * unit),
			width(white, m2, connectorK * unit),
		);
		const parts = [
			width(big, top, AMOUNT * unit),
			connector,
			width(big, bottom, AMOUNT * unit),
		].filter((w) => w > 0);
		const row =
			parts.reduce((sum, w) => sum + w, 0) +
			GAP * amountCap * unit * (parts.length - 1) +
			(spins
				? 2 * PLUS_GAP * amountCap * unit +
					width(white, "+", plusK * unit) +
					width(white, spins, spinsK * unit)
				: 0);
		const caps = [...(intro ? [INTRO_CAP] : []), 1].map(
			(c) => c * amountCap * unit,
		);
		const height =
			caps.reduce((sum, c) => sum + c, 0) +
			(intro ? INTRO_GAP * amountCap * unit : 0);
		return {
			caps,
			width: Math.max(row, intro ? width(accent, intro, introK * unit) : 0),
			height,
		};
	};
	let unit = 90;
	let m = measure(unit);
	while (unit > 8 && (m.width > rect[2] || m.height > rect[3])) {
		unit -= 1;
		m = measure(unit);
	}

	const capsTop = rect[1] + (rect[3] - m.height) / 2;
	const cap = amountCap * unit;
	const introMiddle = intro ? capsTop + (INTRO_CAP * cap) / 2 : undefined;
	const rowMiddle = intro
		? capsTop + (INTRO_CAP + INTRO_GAP) * cap + cap / 2
		: capsTop + cap / 2;
	// A row whose parts' capitals share its middle.
	const row = (middle: number, height: number, children: ReactNode) => (
		<div
			style={{
				position: "absolute",
				left: rect[0],
				width: rect[2],
				top: middle - height / 2,
				height,
				display: "flex",
				alignItems: "center",
				justifyContent: "center",
			}}
		>
			{children}
		</div>
	);
	const amountPx = AMOUNT * unit;
	const connectorLine = (text: string) => (
		<div
			style={{
				height: connectorCap * cap,
				display: "flex",
				alignItems: "center",
				justifyContent: "center",
			}}
		>
			{centred(text, white, connectorK * unit)}
		</div>
	);
	const gap = (g: number) => <span style={{ width: g * cap, flex: "none" }} />;
	const amountParts = [
		top && centred(top, big, amountPx),
		m1 && (
			<div
				style={{
					display: "flex",
					flexDirection: "column",
					gap: m2 ? CONNECTOR_GAP * cap : 0,
				}}
			>
				{connectorLine(m1)}
				{m2 && connectorLine(m2)}
			</div>
		),
		bottom && centred(bottom, big, amountPx),
	].filter(Boolean);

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
				row(introMiddle, introK * unit, centred(intro, accent, introK * unit))}
			{row(
				rowMiddle,
				amountPx,
				<>
					{amountParts.map((part, i) => (
						// biome-ignore lint/suspicious/noArrayIndexKey: the parts' order is fixed.
						<span key={i} style={{ display: "flex", alignItems: "center" }}>
							{i > 0 && gap(GAP)}
							{part}
						</span>
					))}
					{spins && (
						<>
							{gap(PLUS_GAP)}
							{centred("+", white, plusK * unit)}
							{gap(PLUS_GAP)}
							{centred(spins, white, spinsK * unit)}
						</>
					)}
				</>,
			)}
		</div>
	);
}
