import { measureText } from "@remotion/layout-utils";
import type { CSSProperties, ReactNode } from "react";
import { AbsoluteFill, Img } from "remotion";
import { brandFontFamily, useBrandFonts } from "./fonts";
import { box } from "./layout";
import { Offer } from "./offer";
import {
	css,
	Disclaimer,
	fallbackOf,
	gameWinStyle,
	Picture,
	Scrim,
	TwoTone,
	textOf,
} from "./parts";
import {
	type AdPanel,
	artPlacement,
	artWindow,
	leavesGaps,
	type PanelBlob,
	panelGeometry,
	type StaticProps,
	type StaticTweaks,
	staticLayoutOf,
	staticTweaksOf,
} from "./static";
import type { Rect, RenderFormat, RenderImage, RenderProps } from "./types";
import { WarningBox } from "./WarningBox";

/** Draws the art: the picture itself, or (the Resizer) a video. */
export type ArtMedia = (
	art: RenderImage,
	style: CSSProperties,
	/** The blurred copy behind art that leaves gaps. */
	backdrop: boolean,
) => ReactNode;

const picture: ArtMedia = (art, style) => <Img src={art.url} style={style} />;

/**
 * One piece of text of a Resizer video: two lines or the offer, with its
 * own place (copy tweaks) and look at this frame.
 */
export interface FrameText {
	key: string;
	copy: [string, string];
	offer: StaticProps["offer"];
	tweaks: Pick<StaticTweaks, "textX" | "textY" | "textSize">;
	style?: (rect: Rect) => CSSProperties;
}

/**
 * One static ad frame. Same parts as the videos (brand fonts and text
 * styles, the scrims, the disclaimer with its badge), with no animation, so
 * the editor's preview and the rendered file are the same picture.
 */
export function StaticAd(props: StaticProps) {
	return <StaticFrame props={props} />;
}

/**
 * The static ad's layers. The Resizer's videos draw the same frame with the
 * design as a video and the copy moving in and out (`media`, `copyStyle`).
 */
export function StaticFrame({
	props,
	media = picture,
	copyStyle,
	texts,
	warningIndex,
}: {
	props: StaticProps;
	media?: ArtMedia;
	/** The copy's look at this frame; absent, it simply shows. */
	copyStyle?: (rect: Rect) => CSSProperties;
	/** Several pieces of text in place of the one copy (Resizer videos). */
	texts?: FrameText[];
	/** Which warning the box shows now (a video's changes); a still's own when absent. */
	warningIndex?: number;
}) {
	const fontsReady = useBrandFonts(props.brand.fonts);
	const layout = staticLayoutOf(props);
	const t = staticTweaksOf(props.tweaks);
	const panel = props.panel ?? null;
	const window = artWindow(props.format, panel);
	const art = artPlacement(props.art, props.format, props.tweaks, window);
	if (!fontsReady) return <AbsoluteFill style={{ background: "#0a0826" }} />;
	return (
		<AbsoluteFill style={{ background: "#0a0826", overflow: "hidden" }}>
			{(panel || leavesGaps(art, props.format, window)) &&
				// The rest of the canvas: the same picture, blurred and darker.
				media(
					props.art,
					{
						position: "absolute",
						inset: 0,
						width: "100%",
						height: "100%",
						objectFit: "cover",
						filter: "blur(40px) brightness(0.6)",
						transform: "scale(1.15)",
					},
					true,
				)}
			{media(
				props.art,
				{
					...box(art),
					maxWidth: "none",
					objectFit: "fill",
					...(panel && {
						maskImage: artFeather(panel.side),
						WebkitMaskImage: artFeather(panel.side),
					}),
				},
				false,
			)}
			{/* A light vignette top and bottom so the logo and disclaimer read. */}
			<AbsoluteFill
				style={{
					// Beside a panel: neutral and lighter, the panel does the work.
					background: panel
						? "linear-gradient(180deg, rgba(0,0,0,0.3) 0%, transparent 22%, transparent 70%, rgba(0,0,0,0.4) 100%)"
						: "linear-gradient(180deg, rgba(10,8,38,0.45) 0%, transparent 22%, transparent 62%, rgba(6,5,24,0.75) 100%)",
				}}
			/>
			{panel && <PanelShade format={props.format} panel={panel} />}
			{/* OSMM Stories carry no brand logo (owner, 2026-10-23). */}
			{props.format.brandLogo !== false && (
				<>
					{t.logoShadowOpacity > 0 && (
						<Scrim
							rect={layout.logo}
							strength={t.logoShadowOpacity}
							spread={0.3}
						/>
					)}
					<Picture image={props.brand.logo} rect={layout.logo} />
				</>
			)}
			{props.gameLogo && t.gameLogoShadowOpacity > 0 && (
				<Scrim
					rect={layout.gameLogo}
					strength={t.gameLogoShadowOpacity}
					spread={0.3}
				/>
			)}
			{props.gameLogo && (
				<Picture image={props.gameLogo} rect={layout.gameLogo} />
			)}
			{texts?.map((text) => {
				const rect = staticLayoutOf({
					format: props.format,
					tweaks: { ...props.tweaks, ...text.tweaks },
					offer: text.offer,
					panel,
				}).copy;
				return (
					<AbsoluteFill key={text.key} style={text.style?.(rect)}>
						{text.offer ? (
							<Offer
								props={{ brand: props.brand }}
								offer={text.offer.text}
								layout={text.offer.layout}
								icon={text.offer.icon ?? null}
								rect={rect}
								shade={t.copyShadowOpacity}
							/>
						) : (
							text.copy.some((line) => line.trim()) && (
								<TwoTone
									props={{ brand: props.brand }}
									text={text.copy}
									rect={rect}
									shade={t.copyShadowOpacity}
								/>
							)
						)}
					</AbsoluteFill>
				);
			})}
			{!texts && (
				<AbsoluteFill style={copyStyle?.(layout.copy)}>
					{props.offer ? (
						<Offer
							props={{ brand: props.brand }}
							offer={props.offer.text}
							layout={props.offer.layout}
							icon={props.offer.icon ?? null}
							rect={layout.copy}
							shade={t.copyShadowOpacity}
						/>
					) : (
						props.copy.some((line) => line.trim()) && (
							<TwoTone
								props={{ brand: props.brand }}
								text={props.copy}
								rect={layout.copy}
								shade={t.copyShadowOpacity}
							/>
						)
					)}
				</AbsoluteFill>
			)}
			{props.win && (
				<StaticWin props={props} win={props.win} rect={layout.win} />
			)}
			{t.disclaimerShadowOpacity > 0 && (
				<Scrim
					rect={layout.disclaimer}
					strength={t.disclaimerShadowOpacity}
					spread={0.12}
				/>
			)}
			<Disclaimer
				props={props}
				rect={layout.disclaimer}
				label={props.aiLabel}
			/>
			<WarningBox
				format={props.format}
				disclaimer={props.disclaimer}
				index={warningIndex}
			/>
		</AbsoluteFill>
	);
}

/** 0 to 1, easing in and out, so a blob has no visible start or end. */
const smooth = (t: number) => t * t * (3 - 2 * t);

/** "#rrggbb" as "r,g,b" for rgba(); the neutral near-black if it isn't one. */
function rgbOf(hex: string) {
	const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
	return m
		? m
				.slice(1)
				.map((v) => Number.parseInt(v, 16))
				.join(",")
		: "11,12,16";
}

/**
 * One blob of the panel as a CSS gradient: the colour at `alpha` over its
 * inner third, then easing out to nothing at its rim.
 */
export function blobGradient(blob: PanelBlob, color: string) {
	const rgb = rgbOf(color);
	const inner = 0.35;
	const stops = [0, 0.15, 0.3, 0.45, 0.6, 0.75, 0.9, 1].map((t) => {
		const a = blob.alpha * (1 - smooth(t));
		return `rgba(${rgb},${a.toFixed(3)}) ${((inner + (1 - inner) * t) * 100).toFixed(1)}%`;
	});
	return `radial-gradient(ellipse ${blob.rx.toFixed(0)}px ${blob.ry.toFixed(0)}px at ${blob.cx.toFixed(0)}px ${blob.cy.toFixed(0)}px, ${stops.join(", ")})`;
}

/**
 * The art's own edge on the panel's side fades out (the last 22% of its
 * width), so it never shows as a line, wherever the person put the art.
 */
export const artFeather = (side: AdPanel["side"]) =>
	`linear-gradient(to ${side}, black 0%, black 78%, transparent 100%)`;

/**
 * The branded panel, on top of the picture: soft blobs of the brand's
 * colour behind the logo, copy and disclaimer, thinning out over the
 * picture. Under it the picture is the blurred copy that fills the canvas.
 */
function PanelShade({
	format,
	panel,
}: {
	format: RenderFormat;
	panel: AdPanel;
}) {
	const g = panelGeometry(format, panel);
	return (
		<AbsoluteFill
			style={{
				backgroundImage: g.blobs
					.map((b) => blobGradient(b, panel.color))
					.join(", "),
			}}
		/>
	);
}

/**
 * The win amount in the game's own win lettering (its manifest win style,
 * the same as the video's counter), as large as fits its box.
 */
function StaticWin({
	props,
	win,
	rect,
}: {
	props: StaticProps;
	win: NonNullable<StaticProps["win"]>;
	rect: Rect;
}) {
	const style = gameWinStyle({
		brand: props.brand,
		game: { winStyle: win.winStyle },
	} as RenderProps);
	const natural = measureText({
		text: win.text,
		fontFamily: style.fontFileId
			? brandFontFamily(style.fontFileId)
			: fallbackOf(style),
		fontSize: style.fontSize,
		fontWeight: String(style.fontWeight),
		letterSpacing: `${style.letterSpacing}em`,
	}).width;
	const fit = Math.min(
		rect[2] / Math.max(1, natural),
		(rect[3] * 0.8) / style.fontSize,
	);
	return (
		<div
			style={{
				...box(rect),
				display: "flex",
				alignItems: "center",
				justifyContent: "center",
			}}
		>
			<span style={{ ...css(style, fit), whiteSpace: "nowrap" }}>
				{textOf(style, win.text)}
			</span>
		</div>
	);
}
