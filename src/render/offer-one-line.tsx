import type { ReactNode } from "react";
import type { TextStyleLike } from "../features/automation/text-style-css";
import type { OfferText } from "./offer";
import { centred } from "./offer-wide";
import { capRatio, Scrim, styleFor, wordWidth } from "./parts";
import type { Rect, RenderProps } from "./types";

/**
 * Don RO's one-line welcome offer (its casino ads, 2026-10-30): the intro in
 * the call-to-action white above ("BONUS CAZINO BUN VENIT"); the whole offer
 * as one line in the offer style, the connector as large as the amounts
 * ("100% PANA LA 6,000 RON"); and, when typed, the free spins line below in
 * the offer style, after a smaller "+" ("+500 RG"). Every row is centred.
 *
 * Proportions are the capitals' heights against the amounts', measured on
 * the reference: intro 0.7; free spins as tall as the amounts, the "+" 0.53
 * with 0.1 after it; 0.31 between rows.
 */
const AMOUNT = 2.4;
const INTRO_CAP = 0.7;
const PLUS_CAP = 0.53;
const PLUS_GAP = 0.1;
const ROW_GAP = 0.31;

const sized = (style: TextStyleLike, px: number) => px / style.fontSize;
const width = (style: TextStyleLike, text: string, px: number) =>
	text ? wordWidth(style, text, sized(style, px)) : 0;

export function OneLineOffer({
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
	const white = styleFor(props, "cta");
	const intro = offer.intro.trim();
	const main = [offer.top, offer.middle, offer.bottom]
		.map((part) => part.trim())
		.filter(Boolean)
		.join(" ");
	const spins = (offer.spins ?? "").trim().replace(/^\+\s*/, "");

	// Each part's font size in units, from its capitals against the amount's.
	const amountCap = AMOUNT * capRatio(big);
	const k = (style: TextStyleLike, cap: number) =>
		(cap * amountCap) / capRatio(style);
	const introK = k(white, INTRO_CAP);
	const plusK = k(big, PLUS_CAP);
	const caps = [...(intro ? [INTRO_CAP] : []), 1, ...(spins ? [1] : [])];

	const measure = (unit: number) => {
		const rows = [
			intro ? width(white, intro, introK * unit) : 0,
			width(big, main, AMOUNT * unit),
			spins
				? width(big, "+", plusK * unit) +
					PLUS_GAP * amountCap * unit +
					width(big, spins, AMOUNT * unit)
				: 0,
		];
		const height =
			(caps.reduce((sum, c) => sum + c, 0) + ROW_GAP * (caps.length - 1)) *
			amountCap *
			unit;
		return { width: Math.max(...rows), height };
	};
	let unit = 90;
	let m = measure(unit);
	while (unit > 8 && (m.width > rect[2] || m.height > rect[3])) {
		unit -= 1;
		m = measure(unit);
	}

	const cap = amountCap * unit;
	const capsTop = rect[1] + (rect[3] - m.height) / 2;
	const middles = caps.map(
		(c, i) =>
			capsTop +
			caps.slice(0, i).reduce((sum, x) => sum + (x + ROW_GAP) * cap, 0) +
			(c * cap) / 2,
	);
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
				gap: PLUS_GAP * cap,
			}}
		>
			{children}
		</div>
	);
	const amountPx = AMOUNT * unit;
	const [introMiddle, mainMiddle, spinsMiddle] = intro
		? middles
		: [undefined, ...middles];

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
				row(introMiddle, introK * unit, centred(intro, white, introK * unit))}
			{mainMiddle !== undefined &&
				row(mainMiddle, amountPx, centred(main, big, amountPx))}
			{spins &&
				spinsMiddle !== undefined &&
				row(
					spinsMiddle,
					amountPx,
					<>
						{centred("+", big, plusK * unit)}
						{centred(spins, big, amountPx)}
					</>,
				)}
		</div>
	);
}
