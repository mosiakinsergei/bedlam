import { measureText } from "@remotion/layout-utils";
import type { CSSProperties, ReactNode } from "react";
import {
	AbsoluteFill,
	Easing,
	Img,
	interpolate,
	OffthreadVideo,
	Sequence,
	spring,
	useCurrentFrame,
} from "remotion";
import { BuiltSlotLayer } from "./BuiltSlotLayer";
import {
	CoinBurst,
	GoldRays,
	LEFT_ARCS,
	ReelFrame,
	SIDE_ARCS,
	Sparkles,
	SymbolBurst,
} from "./effects";
import { brandFontFamily, useBrandFonts } from "./fonts";
import { adjustPlacement, box, contain, focusCover, layoutOf } from "./layout";
import { Offer } from "./offer";
import {
	Cover,
	css,
	Disclaimer,
	Footage,
	fallbackOf,
	formatAmount,
	gameWinStyle,
	Picture,
	Rotated,
	Scrim,
	TwoTone,
	textOf,
	winPalette,
} from "./parts";
import { SoundTrack } from "./SoundTrack";
import { TextLayers } from "./text-layers";
import {
	closingCopyOf,
	DEFAULT_FOCUS,
	FPS,
	footageSeconds,
	HOOK_CLIP_RATE,
	hookSeconds,
	packshotSeconds,
	type Rect,
	type RenderProps,
	TWEAKS,
	tweaksOf,
	WIN_COUNT_SECONDS,
} from "./types";
import { WarningBox } from "./WarningBox";
import { warningAt } from "./warning-box";

const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

/** Hook to gameplay: the camera dives into the character's glowing head. */
export const DIVE_FRAMES = 14;
/** The head starts to glow this many frames before the cut. */
export const GLOW_FRAMES = 22;
/** Gameplay to packshot: the win's gold light floods the frame, then the logo. */
export const FLOOD_FRAMES = 14;
export const SETTLE_FRAMES = 14;

/** 0 to 1 over the frames before a cut, accelerating into it. */
const outro = (frame: number, total: number, frames: number) =>
	interpolate(frame, [total - frames, total], [0, 1], {
		...clamp,
		easing: Easing.in(Easing.quad),
	});
/** 1 to 0 over the frames after a cut, landing softly. */
const intro = (frame: number, frames: number) =>
	interpolate(frame, [0, frames], [1, 0], {
		...clamp,
		easing: Easing.out(Easing.cubic),
	});

/**
 * Zoom, blur and brighten for the dive, centred on `origin` (the head);
 * `t` is 0 at rest, 1 at the cut.
 */
const dive = (t: number, origin: [number, number]) => ({
	transform: `scale(${1 + t * 2.6})`,
	transformOrigin: `${origin[0]}px ${origin[1]}px`,
	filter: `blur(${t * 10}px) brightness(${1 + t * 0.9})`,
});

/** Glare position for a sweep running from frame `from` to `to`. */
const sweep = (frame: number, from: number, to: number) =>
	frame < from || frame > to
		? null
		: interpolate(frame, [from, to], [-0.4, 1.4], {
				easing: Easing.inOut(Easing.quad),
			});

/** Glares keep running across the copy: one sweep every period. */
const SHINE_PERIOD = 54;
const SHINE_FRAMES = 24;
const shimmer = (frame: number, from: number) => {
	if (frame < from) return null;
	const t = (frame - from) % SHINE_PERIOD;
	return t > SHINE_FRAMES ? null : sweep(t, 0, SHINE_FRAMES);
};

/**
 * One slot ad: the script's character doing its action, the chosen gameplay
 * moment with a win popup showing the campaign's amount, then a packshot.
 * The brand logo and the approved disclaimer stay on screen throughout.
 */
export function SlotAd(props: RenderProps) {
	const fontsReady = useBrandFonts(props.brand.fonts);
	const frame = useCurrentFrame();
	const { width, height } = props.format;
	const layout = layoutOf(props);
	const hookFrames = Math.round(hookSeconds(props) * FPS);
	const gameFrames = Math.round(footageSeconds(props.footage) * FPS);
	const packFrames = Math.round(packshotSeconds(props) * FPS);
	const tw = tweaksOf(props);
	const cut1 = hookFrames;
	const cut2 = hookFrames + gameFrames;

	// A quick white-gold flash hides the dive's cut.
	const flash = interpolate(
		frame,
		[cut1 - 3, cut1, cut1 + 6],
		[0, 0.55, 0],
		clamp,
	);
	// The win's light grows from the counter until it fills the frame, then
	// pulls back into the rays behind the packshot logo.
	const flood =
		frame < cut2
			? interpolate(frame, [cut2 - FLOOD_FRAMES, cut2], [0, 1], {
					...clamp,
					easing: Easing.in(Easing.cubic),
				})
			: interpolate(frame, [cut2, cut2 + SETTLE_FRAMES], [1, 0], {
					...clamp,
					easing: Easing.out(Easing.quad),
				});
	const winCentre = centreOf(winRect(props));
	const logoCentre = centreOf(layout.packLogo);
	const [fx, fy] = frame < cut2 ? winCentre : logoCentre;
	const reach = Math.hypot(width, height);
	const push = interpolate(frame, [0, cut2 + packFrames], [1, 1.14]);

	// Nothing is measured or drawn until the fonts are in (the frame waits).
	if (!fontsReady) return <AbsoluteFill style={{ background: "#0a0826" }} />;
	return (
		<AbsoluteFill style={{ background: "#0a0826", overflow: "hidden" }}>
			<Cover
				image={props.game.background}
				width={width}
				height={height}
				style={{
					transform: `scale(${push})`,
					filter: "brightness(0.7) saturate(1.1)",
				}}
			/>
			<AbsoluteFill
				style={{
					background:
						"linear-gradient(180deg, rgba(14,10,58,0.92) 0%, rgba(14,10,58,0.25) 28%, rgba(10,8,38,0.15) 55%, rgba(6,5,24,0.92) 100%)",
				}}
			/>

			<Sequence durationInFrames={hookFrames} name="Hook">
				<Hook props={props} />
			</Sequence>
			{/* Mounted ahead in the editor's player, so the slot has loaded when the hook ends. */}
			<Sequence
				from={cut1}
				durationInFrames={gameFrames}
				premountFor={Math.min(cut1, 2 * FPS)}
				name="Gameplay"
			>
				<Gameplay props={props} />
			</Sequence>
			<Sequence from={cut2} durationInFrames={packFrames} name="Packshot">
				<Packshot props={props} />
			</Sequence>

			{flood > 0 && (
				<AbsoluteFill
					style={{
						background: `radial-gradient(circle at ${fx}px ${fy}px, #fffbe8 0px, #ffe08a ${reach * flood * 0.3}px, rgba(255,186,40,${0.95 * flood}) ${reach * flood * 0.62}px, rgba(255,150,0,0) ${reach * (0.15 + flood)}px)`,
						opacity: Math.min(1, flood * 1.4),
					}}
				/>
			)}
			{props.offer && (
				// PSMM: the welcome offer stays the same from the first frame to
				// the last, in place of the opening and closing copy.
				<AbsoluteFill
					style={{ opacity: interpolate(frame, [0, 10], [0, 1], clamp) }}
				>
					<Rotated
						degrees={tw.textRotate}
						origin={`${centreOf(layout.headline)[0]}px ${centreOf(layout.headline)[1]}px`}
					>
						<Offer
							props={props}
							offer={props.offer.text}
							layout={props.offer.layout}
							icon={props.offer.icon ?? null}
							rect={layout.headline}
							shade={tw.copyShadowOpacity}
						/>
					</Rotated>
				</AbsoluteFill>
			)}
			<TextLayers props={props} frame={frame} />
			<Sparkles
				rect={
					frame < cut2 || props.offer ? layout.headline : layout.packHeadline
				}
				frame={frame}
				seed="copy"
				count={Math.round(7 * tw.effects)}
				size={34}
			/>
			{/* OSMM Stories carry no brand logo (owner, 2026-10-23). */}
			{props.format.brandLogo !== false && (
				<>
					{tw.logoShadowOpacity > 0 && (
						<Scrim
							rect={layout.logo}
							strength={tw.logoShadowOpacity}
							spread={0.3}
						/>
					)}
					<Picture image={props.brand.logo} rect={layout.logo} />
				</>
			)}
			{tw.disclaimerShadowOpacity > 0 && (
				<Scrim
					rect={layout.disclaimer}
					strength={tw.disclaimerShadowOpacity}
					spread={0.12}
				/>
			)}
			<Disclaimer
				props={props}
				rect={layout.disclaimer}
				label={props.aiLabel ?? null}
			/>
			{/* The market's warning box: its texts in turn, every few seconds. */}
			<WarningBox
				format={props.format}
				disclaimer={props.disclaimer}
				index={warningAt(
					props.disclaimer.warnings?.length ?? 0,
					frame / FPS,
					props.disclaimer.warningIndex,
				)}
			/>
			<AbsoluteFill
				style={{
					background:
						"radial-gradient(circle, #fff7d6 0%, #ffd36b 60%, #ffb300 100%)",
					opacity: flash,
					mixBlendMode: "screen",
				}}
			/>
			<SoundTrack props={props} />
		</AbsoluteFill>
	);
}

/**
 * The character. A generated clip plays full-bleed; without one the still
 * bursts in, breathes and lunges at the camera so the hook is never static.
 */
function Hook({ props }: { props: RenderProps }) {
	const frame = useCurrentFrame();
	const { effects } = tweaksOf(props);
	const layout = layoutOf(props);
	const total = Math.round(hookSeconds(props) * FPS);
	const textIn = spring({
		frame: frame - 14,
		fps: FPS,
		config: { damping: 14 },
	});
	const headline = props.offer ? null : (
		<TwoTone
			props={props}
			text={props.copy.headline}
			rect={layout.headline}
			look={props.copyLook?.headline}
			rotate={tweaksOf(props).textRotate}
			shine={shimmer(frame, 24)}
			style={{
				opacity: textIn,
				transform: `translateY(${(1 - textIn) * 60}px) scale(${0.9 + textIn * 0.1})`,
			}}
		/>
	);
	const out = outro(frame, total, DIVE_FRAMES);
	const clip = props.hook.clip;
	if (clip) {
		const place = heroPlacement(props, clip);
		const glow = interpolate(frame, [total - GLOW_FRAMES, total], [0, 1], {
			...clamp,
			easing: Easing.in(Easing.quad),
		});
		return (
			<AbsoluteFill>
				<AbsoluteFill style={dive(out, place.head)}>
					<HeroMedia props={props} place={place}>
						<OffthreadVideo
							src={clip.url}
							muted
							playbackRate={HOOK_CLIP_RATE}
							style={{ ...box(place.rect), maxWidth: "none" }}
						/>
					</HeroMedia>
					<HeadGlow head={place.head} glow={glow} props={props} />
				</AbsoluteFill>
				<AbsoluteFill
					style={{
						background:
							"linear-gradient(180deg, rgba(10,8,38,0.45) 0%, transparent 22%, transparent 50%, rgba(6,5,24,0.7) 100%)",
						opacity: 1 - out,
					}}
				/>
				{/* A full-frame wide hook shows only the brand logo, as in the
				designers' wide ads; the copy comes in with the slot. */}
				{!(layout.hero && !place.area) && headline}
			</AbsoluteFill>
		);
	}

	const image = props.hook.image;
	const [, , iw, ih] = image.trim ?? [0, 0, image.width, image.height];
	const hero = contain(layout.stage, iw / ih);
	const enter = spring({ frame, fps: FPS, config: { damping: 9, mass: 0.7 } });
	const breathe = Math.sin(frame / 7) * 0.02;
	// Lunge toward the camera in the second half.
	const lunge = interpolate(
		frame,
		[total * 0.55, total * 0.7, total],
		[0, 0.1, 0.05],
		{ ...clamp, easing: Easing.out(Easing.back(2)) },
	);
	const sway = Math.sin(frame / 9) * 3;
	const heroScale = 0.4 + enter * 0.6 + breathe + lunge;
	const still = (
		<AbsoluteFill
			style={dive(out, [hero[0] + hero[2] / 2, hero[1] + hero[3] * 0.25])}
		>
			<GoldRays
				rect={layout.stage}
				frame={frame}
				intensity={0.55 * enter * effects}
			/>
			<Sparkles
				rect={layout.stage}
				frame={frame}
				seed="hook"
				count={Math.round(12 * effects)}
			/>
			<div
				style={{
					...box(hero),
					transform: `scale(${heroScale}) rotate(${sway * (1 - lunge * 3)}deg)`,
					filter: `drop-shadow(0 0 ${30 + lunge * 200}px rgba(255,200,80,0.8))`,
				}}
			>
				<Picture
					image={image}
					rect={[0, 0, hero[2], hero[3]]}
					shine={sweep(frame, 6, 30)}
				/>
			</div>
		</AbsoluteFill>
	);
	return (
		<AbsoluteFill>
			{still}
			{headline}
		</AbsoluteFill>
	);
}

function Gameplay({ props }: { props: RenderProps }) {
	const frame = useCurrentFrame();
	const layout = layoutOf(props);
	const { footage } = props;
	if (footage.built) return <BuiltTake props={props} built={footage.built} />;
	if (footage.clip) return <SlotTake props={props} clip={footage.clip} />;
	const stage = slotStage(props);
	const total = Math.round(footageSeconds(footage) * FPS);
	const arrive = intro(frame, DIVE_FRAMES);
	const leave = outro(frame, total, FLOOD_FRAMES);
	const winFrame = footage.win
		? Math.round(
				((footage.win.start - footage.start) / footage.playbackRate) * FPS,
			)
		: null;
	const w = winFrame === null ? -1 : frame - winFrame;
	const landFrame = Math.round(WIN_COUNT_SECONDS * FPS);
	const shake =
		w >= landFrame && w < landFrame + 10
			? Math.sin(w * 2.7) * (landFrame + 10 - w) * 1.6
			: 0;
	const palette = winPalette(props);
	const zoom = `scale(${1 + arrive * 0.55 + leave * 0.12})`;
	// The rim flares as the amount lands and settles back.
	const flare =
		w < 0
			? 0
			: interpolate(
					w,
					[0, landFrame, landFrame + 6, landFrame + 40],
					[0.2, 0.5, 1, 0.3],
					clamp,
				);
	return (
		<AbsoluteFill
			style={{ transform: `translate(${shake}px, ${shake * 0.6}px)` }}
		>
			<ReelFrame
				rect={stage}
				frame={frame}
				colors={palette.gradient}
				glow={palette.glow}
				flare={flare * tweaksOf(props).effects}
				style={{
					transform: zoom,
					transformOrigin: "center",
					opacity: 1 - arrive,
				}}
			/>
			<div
				style={{
					...box(stage),
					transform: zoom,
					filter: `blur(${arrive * 14}px) brightness(${1 + arrive * 0.7 + leave * 0.5})`,
					boxShadow: "0 25px 60px rgba(0,0,0,0.7)",
					borderRadius: 6,
					clipPath: trimOf(props),
				}}
			>
				<Footage footage={footage} rect={[0, 0, stage[2], stage[3]]} />
			</div>
			{footage.win && w >= 0 && (
				<WinPopup props={props} stage={stage} frame={w} />
			)}
			{!props.offer && (
				<TwoTone
					props={props}
					text={props.copy.headline}
					rect={layout.headline}
					look={props.copyLook?.headline}
					rotate={tweaksOf(props).textRotate}
					shine={shimmer(frame, 10)}
				/>
			)}
		</AbsoluteFill>
	);
}

/**
 * The campaign's picked slot take: reels a video model remade, already in the
 * game's frame and showing the market's win, so the template adds no frame
 * or win popup. Cut out of its background, the slot stands in the scene with
 * a shadow and a soft glow; otherwise its edges fade into a blurred copy of
 * itself, so it never reads as a box laid over the video. It dives in and
 * floods out like the footage.
 */
function SlotTake({
	props,
	clip,
}: {
	props: RenderProps;
	clip: NonNullable<RenderProps["footage"]["clip"]>;
}) {
	const frame = useCurrentFrame();
	const layout = layoutOf(props);
	const stage = slotStage(props);
	const total = Math.round(footageSeconds(props.footage) * FPS);
	const arrive = intro(frame, DIVE_FRAMES);
	const leave = outro(frame, total, FLOOD_FRAMES);
	const { glow } = winPalette(props);
	const unit = Math.min(stage[2], stage[3]);
	const motion = {
		transform: `scale(${1 + arrive * 0.55 + leave * 0.12})`,
		transformOrigin: `${stage[0] + stage[2] / 2}px ${stage[1] + stage[3] / 2}px`,
	};
	const trim = trimOf(props);
	const video = (style: CSSProperties, transparent = false) => (
		<OffthreadVideo
			src={clip.url}
			muted
			transparent={transparent}
			style={{
				...box(stage),
				maxWidth: "none",
				objectFit: "contain",
				clipPath: trim,
				...style,
			}}
		/>
	);
	const headline = !props.offer && (
		<TwoTone
			props={props}
			text={props.copy.headline}
			rect={layout.headline}
			look={props.copyLook?.headline}
			rotate={tweaksOf(props).textRotate}
			shine={shimmer(frame, 10)}
		/>
	);
	if (clip.transparent)
		return (
			<AbsoluteFill>
				<AbsoluteFill
					style={{
						...motion,
						filter: `blur(${arrive * 14}px) brightness(${1 + arrive * 0.7 + leave * 0.5}) drop-shadow(0 ${unit * 0.04}px ${unit * 0.05}px rgba(0,0,0,0.55)) drop-shadow(0 0 ${unit * 0.04}px ${glow})`,
					}}
				>
					{video({}, true)}
				</AbsoluteFill>
				{headline}
			</AbsoluteFill>
		);
	const feather = Math.round(unit * 0.08);
	const fade = (side: string) =>
		`linear-gradient(to ${side}, transparent 0, black ${feather}px)`;
	return (
		<AbsoluteFill>
			{/* A blurred, darkened copy behind, wider than the take. */}
			<AbsoluteFill
				style={{
					...motion,
					opacity: 0.85,
					filter: "blur(40px) brightness(0.55) saturate(1.2)",
				}}
			>
				{video({ transform: "scale(1.25)", objectFit: "cover" })}
			</AbsoluteFill>
			<AbsoluteFill
				style={{
					...motion,
					filter: `blur(${arrive * 14}px) brightness(${1 + arrive * 0.7 + leave * 0.5})`,
				}}
			>
				<div
					style={{
						...box(stage),
						maskImage: `${fade("right")}, ${fade("left")}, ${fade("bottom")}, ${fade("top")}`,
						WebkitMaskImage: `${fade("right")}, ${fade("left")}, ${fade("bottom")}, ${fade("top")}`,
						maskComposite: "intersect",
						WebkitMaskComposite: "source-in",
					}}
				>
					{video({ left: 0, top: 0 })}
				</div>
			</AbsoluteFill>
			{headline}
		</AbsoluteFill>
	);
}

/**
 * The built slot ("Built from game art"): the scene over the gameplay section
 * on a transparent layer, its reels fitted into the slot box, the win title,
 * coins, characters and effects free to spill around it. It dives in and
 * floods out like a take.
 */
function BuiltTake({
	props,
	built,
}: {
	props: RenderProps;
	built: NonNullable<RenderProps["footage"]["built"]>;
}) {
	const frame = useCurrentFrame();
	const layout = layoutOf(props);
	const stage = slotStage(props);
	const total = Math.round(footageSeconds(props.footage) * FPS);
	const arrive = intro(frame, DIVE_FRAMES);
	const leave = outro(frame, total, FLOOD_FRAMES);
	return (
		<AbsoluteFill>
			<AbsoluteFill
				style={{
					transform: `scale(${1 + arrive * 0.55 + leave * 0.12})`,
					transformOrigin: `${stage[0] + stage[2] / 2}px ${stage[1] + stage[3] / 2}px`,
					filter: `blur(${arrive * 14}px) brightness(${1 + arrive * 0.7 + leave * 0.5})`,
				}}
			>
				<BuiltSlotLayer props={props} built={built} stage={stage} />
			</AbsoluteFill>
			{!props.offer && (
				<TwoTone
					props={props}
					text={props.copy.headline}
					rect={layout.headline}
					look={props.copyLook?.headline}
					rotate={tweaksOf(props).textRotate}
					shine={shimmer(frame, 10)}
				/>
			)}
		</AbsoluteFill>
	);
}

/**
 * Where the reels sit: the slot box (the stage, as the person sized and
 * moved it), fitted to the take's or the crop's shape. The built slot fits
 * its own reels into the box, so it gets the box as it is.
 */
export function slotStage(props: RenderProps): Rect {
	const { clip, crop } = props.footage;
	if (props.footage.built) return layoutOf(props).slot;
	const ratio =
		clip?.width && clip.height ? clip.width / clip.height : crop[2] / crop[3];
	return contain(layoutOf(props).slot, ratio);
}

/** The person's trims as a clip, hiding parts such as a machine's base. */
function trimOf(props: RenderProps) {
	const { slotTrimTop: top, slotTrimBottom: bottom } = tweaksOf(props);
	return top || bottom
		? `inset(${top * 100}% 0 ${bottom * 100}% 0)`
		: undefined;
}

/** The part of the slot left after the person's trims, top and bottom. */
export function slotShown(props: RenderProps): Rect {
	const [x, y, w, h] = slotStage(props);
	const { slotTrimTop: top, slotTrimBottom: bottom } = tweaksOf(props);
	return [x, y + h * top, w, h * (1 - top - bottom)];
}

/**
 * Covers the game's own win display: the footage dims, rays and coins burst
 * and the campaign's amount counts up, lands with a pop and a glare.
 */
function WinPopup({
	props,
	stage,
	frame,
}: {
	props: RenderProps;
	stage: Rect;
	frame: number;
}) {
	const win = props.footage.win;
	if (!win) return null;
	const { effects } = tweaksOf(props);
	const land = Math.round(WIN_COUNT_SECONDS * FPS);
	const progress = interpolate(frame, [0, land], [0, 1], {
		...clamp,
		easing: Easing.out(Easing.cubic),
	});
	const dim = interpolate(frame, [0, 6], [0, 0.3], clamp);
	const appear = spring({
		frame,
		fps: FPS,
		config: { damping: 10, mass: 0.6 },
	});
	const pop = spring({
		frame: frame - land,
		fps: FPS,
		config: { damping: 6, stiffness: 180 },
	});
	const landed = frame >= land;
	const scale =
		0.5 * appear + (landed ? 0.55 + pop * 0.45 : 0.5 + progress * 0.4) - 0.5;

	const style = gameWinStyle(props);
	const text = formatAmount(win.amount * progress, props.locale);
	const natural = measureText({
		text: formatAmount(win.amount, props.locale),
		fontFamily: style.fontFileId
			? brandFontFamily(style.fontFileId)
			: fallbackOf(style),
		fontSize: style.fontSize,
		fontWeight: String(style.fontWeight),
		letterSpacing: `${style.letterSpacing}em`,
	}).width;
	const fit = Math.min(1.8, (stage[2] * 0.7) / natural);
	const glare = landed
		? interpolate(frame - land, [4, 22], [-0.4, 1.4], clamp)
		: null;
	const centre: Rect = [
		stage[0],
		stage[1] + stage[3] * 0.2,
		stage[2],
		stage[3] * 0.6,
	];
	return (
		<>
			<div
				style={{
					...box(stage),
					background: `rgba(6,4,20,${dim})`,
					borderRadius: 6,
				}}
			/>
			<div style={{ ...box(stage), overflow: "hidden", borderRadius: 6 }}>
				<GoldRays
					rect={[0, stage[3] * 0.2, stage[2], stage[3] * 0.6]}
					frame={frame}
					intensity={appear * 0.9 * effects}
				/>
			</div>
			<SymbolBurst
				rect={stage}
				frame={frame - land}
				symbols={props.game.symbols ?? []}
				glow={winPalette(props).glow}
				arcs={layoutOf(props).hero ? LEFT_ARCS : SIDE_ARCS}
				count={Math.round(6 * Math.min(1, effects))}
			/>
			<Sparkles
				rect={stage}
				frame={frame}
				seed="win"
				count={Math.round(16 * effects)}
				size={50}
			/>
			<CoinBurst
				rect={centre}
				frame={frame - land}
				count={Math.round(28 * effects)}
				gems={props.noMoney}
			/>
			<div
				style={{
					...box(centre),
					display: "flex",
					alignItems: "center",
					justifyContent: "center",
					transform: `scale(${Math.max(0, scale)})`,
				}}
			>
				<span style={{ position: "relative", display: "inline-block" }}>
					<span style={{ ...css(style, fit), whiteSpace: "nowrap" }}>
						{textOf(style, text)}
					</span>
					{glare !== null && glare < 1.4 && (
						<span
							aria-hidden
							style={{
								...css(style, fit),
								position: "absolute",
								inset: 0,
								whiteSpace: "nowrap",
								backgroundImage: `linear-gradient(110deg, transparent ${(glare - 0.18) * 100}%, rgba(255,255,255,0.95) ${glare * 100}%, transparent ${(glare + 0.18) * 100}%)`,
								WebkitBackgroundClip: "text",
								backgroundClip: "text",
								color: "transparent",
								WebkitTextFillColor: "transparent",
								WebkitTextStroke: "0",
								textShadow: "none",
								filter: "none",
							}}
						>
							{text}
						</span>
					)}
				</span>
			</div>
		</>
	);
}

/**
 * The character's still full-bleed (or whole, in wide formats) under a dark
 * fade, the game logo over its lower body and the closing line below.
 */
function Packshot({ props }: { props: RenderProps }) {
	const frame = useCurrentFrame();
	const { effects, logoShadowOpacity, packArtX, packArtY, packArtScale } =
		tweaksOf(props);
	// The game logo's shadows follow the brand logo's, from their defaults.
	const shadow = logoShadowOpacity / TWEAKS.logoShadowOpacity.value;
	const layout = layoutOf(props);
	const logoIn = spring({ frame, fps: FPS, config: { damping: 9 } });
	const textIn = spring({
		frame: frame - 10,
		fps: FPS,
		config: { damping: 14 },
	});
	// A packshot still is composed for this shot (character high, calm space
	// below or beside it for the logo); without one the hook still stands in.
	const composed = props.packshot ?? null;
	const image = composed ?? props.hook.image;
	const tall = image.height >= image.width;
	// The head sits high so the game logo fits over the body below it.
	const placed = heroPlacement(
		props,
		image,
		composed && tall ? [0.5, 0.13] : [0.5, 0.22],
		composed ? (tall ? [0.5, 0.12] : [0.22, 0.15]) : undefined,
	);
	// Moved and sized in the editor, like the static ad's art.
	const place = {
		...placed,
		...adjustPlacement(
			placed.rect,
			placed.head,
			placed.area ?? [0, 0, props.format.width, props.format.height],
			[props.format.width, props.format.height],
			{ x: packArtX, y: packArtY, scale: packArtScale },
		),
	};
	const push = interpolate(
		frame,
		[0, packshotSeconds(props) * FPS],
		[1.06, 1.12],
	);
	const fade = layout.hero
		? "linear-gradient(90deg, transparent 40%, rgba(6,5,24,0.7) 55%, rgba(6,5,24,0.88) 100%)"
		: "linear-gradient(180deg, rgba(6,5,24,0.35) 0%, transparent 18%, transparent 38%, rgba(6,5,24,0.75) 62%, rgba(6,5,24,0.95) 100%)";
	return (
		<AbsoluteFill>
			<AbsoluteFill
				style={{
					transform: `scale(${push})`,
					transformOrigin: `${place.head[0]}px ${place.head[1]}px`,
				}}
			>
				<HeroMedia props={props} place={place}>
					<Img
						src={image.url}
						style={{ ...box(place.rect), maxWidth: "none" }}
					/>
				</HeroMedia>
			</AbsoluteFill>
			<AbsoluteFill style={{ background: fade }} />
			{/* The game logo is optional (switched off, or the game has none). */}
			{props.game.logo && (
				<>
					<Sparkles
						rect={layout.packLogo}
						frame={frame}
						seed="pack"
						count={Math.round(12 * effects)}
						size={48}
					/>
					<Scrim rect={layout.packLogo} strength={0.18 * shadow} spread={0.2} />
					<Picture
						image={props.game.logo}
						rect={layout.packLogo}
						shine={shimmer(frame, 14)}
						style={{
							transform: `scale(${0.4 + logoIn * 0.6})`,
							filter: `drop-shadow(0 0 14px rgba(255,220,120,${0.35 * effects})) drop-shadow(0 4px 8px rgba(0,0,0,${Math.min(1, 0.45 * shadow)}))`,
						}}
					/>
				</>
			)}
			{/* PSMM's offer is drawn over the whole video by SlotAd. */}
			{!props.offer && (
				<TwoTone
					props={props}
					text={props.copy.packshot}
					rect={layout.packHeadline}
					look={props.copyLook?.packshot}
					rotate={closingCopyOf(props).rotate}
					shine={shimmer(frame, 40)}
					style={{
						opacity: textIn,
						transform: `scale(${0.85 + textIn * 0.15})`,
					}}
				/>
			)}
		</AbsoluteFill>
	);
}

/** Where the head usually is in a wide still. */
const WIDE_FOCUS: [number, number] = [0.32, 0.3];

export type HeroPlace = {
	rect: Rect;
	head: [number, number];
	/** The column the art covers in wide formats; null when full-bleed. */
	area: Rect | null;
};

/**
 * Where the character art goes on this format and where its head lands.
 * `anchor` is where the head sits, as fractions of the canvas (or column).
 */
export function heroPlacement(
	props: RenderProps,
	media: { width: number; height: number },
	anchor: [number, number] = [0.5, 0.36],
	/** Where the head is in this art, when its prompt set it. */
	knownFocus?: [number, number],
): HeroPlace {
	const { width, height } = props.format;
	// A wide hook (the landscape version) fills the whole frame; its prompt
	// puts the character in the left part with the head in the upper third.
	const isWide = media.width > media.height * 1.2;
	const focus: [number, number] =
		knownFocus ?? (isWide ? WIDE_FOCUS : (props.hook.focus ?? DEFAULT_FOCUS));
	const area = isWide ? null : layoutOf(props).hero;
	if (area) {
		const [ax, ay, aw, ah] = area;
		const { rect, point } = focusCover(
			media.width,
			media.height,
			aw,
			ah,
			focus,
			anchor,
		);
		return {
			rect: [ax + rect[0], ay + rect[1], rect[2], rect[3]],
			head: [ax + point[0], ay + point[1]],
			area,
		};
	}
	const { rect, point } = focusCover(
		media.width,
		media.height,
		width,
		height,
		focus,
		anchor,
	);
	return { rect, head: point, area: null };
}

/**
 * The hook clip or still at its placement. In wide formats it covers its
 * column and fades at the inner edge into a blurred, darkened full-bleed
 * copy of the still behind the copy column.
 */
function HeroMedia({
	props,
	place,
	children,
}: {
	props: RenderProps;
	place: HeroPlace;
	children: ReactNode;
}) {
	if (!place.area) return <AbsoluteFill>{children}</AbsoluteFill>;
	const { width, height } = props.format;
	const image = props.hook.image;
	const back = focusCover(
		image.width,
		image.height,
		width,
		height,
		props.hook.focus ?? DEFAULT_FOCUS,
	);
	const [x, y, w, h] = place.area;
	const edge = `linear-gradient(90deg, black ${x + w * 0.72}px, transparent ${x + w}px)`;
	const clip = `inset(${y}px ${width - x - w}px ${height - y - h}px ${x}px)`;
	return (
		<AbsoluteFill>
			<Img
				src={image.url}
				style={{
					...box(back.rect),
					maxWidth: "none",
					filter: "blur(28px) brightness(0.45) saturate(1.2)",
					transform: "scale(1.1)",
				}}
			/>
			<AbsoluteFill
				style={{ maskImage: edge, WebkitMaskImage: edge, clipPath: clip }}
			>
				{children}
			</AbsoluteFill>
		</AbsoluteFill>
	);
}

/** Golden light swelling from the character's head before the dive's cut. */
function HeadGlow({
	head,
	glow,
	props,
}: {
	head: [number, number];
	glow: number;
	props: RenderProps;
}) {
	if (glow <= 0) return null;
	const size = Math.min(props.format.width, props.format.height) * 0.22;
	const r = size * (0.6 + glow * 1.6);
	return (
		<AbsoluteFill
			style={{
				background: `radial-gradient(circle at ${head[0]}px ${head[1]}px, rgba(255,251,225,${glow}) 0px, rgba(255,214,110,${0.85 * glow}) ${r * 0.35}px, rgba(255,170,30,${0.45 * glow}) ${r * 0.7}px, rgba(255,150,0,0) ${r}px)`,
				mixBlendMode: "screen",
			}}
		/>
	);
}

const centreOf = ([x, y, w, h]: Rect): [number, number] => [
	x + w / 2,
	y + h / 2,
];

/** Where the win counter sits: the middle band of the footage stage. */
export function winRect(props: RenderProps): Rect {
	const stage = slotStage(props);
	return [stage[0], stage[1] + stage[3] * 0.2, stage[2], stage[3] * 0.6];
}
