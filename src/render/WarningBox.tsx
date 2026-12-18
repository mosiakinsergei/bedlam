import { measureText } from "@remotion/layout-utils";
import { WARNING_FONT } from "./fonts";
import { box } from "./layout";
import type { RenderFormat, RenderProps } from "./types";
import {
	fitWarning,
	WARNING_BORDER,
	WARNING_FOOTER_SCALE,
	WARNING_LINE_HEIGHT,
} from "./warning-box";

/**
 * The market's warning box (./warning-box), drawn over everything else:
 * white, an 18 px black border, the warning in Helvetica Bold (Arimo, its
 * metric match) and the smaller line under it, black on white. `index` is
 * the warning to show: a video's changes every few seconds.
 */
export function WarningBox({
	format,
	disclaimer,
	index,
}: {
	format: RenderFormat;
	disclaimer: RenderProps["disclaimer"];
	index?: number;
}) {
	const geometry = format.warning;
	const warnings = disclaimer.warnings;
	if (!geometry || !warnings?.length) return null;
	const at = index ?? disclaimer.warningIndex ?? 0;
	const text =
		warnings[((at % warnings.length) + warnings.length) % warnings.length];
	const fit = fitWarning(
		text,
		geometry.text,
		format.width,
		(t, size) =>
			measureText({
				text: t,
				fontFamily: WARNING_FONT,
				fontSize: size,
				fontWeight: "700",
			}).width,
	);
	const line = {
		margin: 0,
		fontFamily: WARNING_FONT,
		fontWeight: 700,
		color: "#000000",
		textAlign: "center",
		width: "100%",
	} as const;
	return (
		<>
			<div
				style={{
					...box(geometry.box),
					boxSizing: "border-box",
					background: "#ffffff",
					border: `${WARNING_BORDER}px solid #000000`,
				}}
			/>
			<div
				style={{
					...box(geometry.text),
					display: "flex",
					flexDirection: "column",
					alignItems: "center",
					justifyContent: "center",
				}}
			>
				<p
					style={{
						...line,
						fontSize: fit.size,
						lineHeight: WARNING_LINE_HEIGHT,
						textWrap: "balance",
					}}
				>
					{text.message}
				</p>
				{fit.footer.map((part) => (
					<p
						key={part}
						style={{
							...line,
							fontSize: fit.size * WARNING_FOOTER_SCALE,
							lineHeight: 1.2,
							whiteSpace: "nowrap",
						}}
					>
						{part}
					</p>
				))}
			</div>
		</>
	);
}
