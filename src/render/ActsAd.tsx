import { type CSSProperties, useMemo } from "react";
import {
	AbsoluteFill,
	Audio,
	Img,
	interpolate,
	OffthreadVideo,
	Sequence,
	spring,
	useCurrentFrame,
	useVideoConfig,
} from "remotion";
import { actsSoundPlays } from "./acts-sound";
import {
	type ActShot,
	type ActsAdProps,
	type ActTransition,
	actsTimeline,
	TRANSITION_SECONDS,
} from "./acts-timing";
import { copyStyleAt } from "./copy-motion";
import { CoinBurst } from "./effects";
import { scaleRect } from "./layout";
import { Picture } from "./parts";
import { type ArtMedia, type FrameText, StaticFrame } from "./StaticAd";
import { playLevels } from "./sound";
import { staticLayoutOf, staticTweaksOf } from "./static";
import { FPS, type Rect } from "./types";

/**
 * A video in acts (live casino campaigns, DEVELOPMENT_PLAN.md section 9):
 * the acts' videos in order as the art of the static ad's frame, so the
 * brand logo, the copy or welcome offer, the disclaimer with every badge
 * and the AI label are the same layers every ad draws; a transition per
 * cut; then the game's logo over its own background. The copy comes in and
 * goes out at the seconds the person set.
 */

/** The whole video, at the templates' frame rate. */
export const actsAdFrames = (props: Pick<ActsAdProps, "acts" | "closing">) =>
	actsTimeline(props.acts ?? [], props.closing?.seconds ?? 1, FPS).total;

const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
const fill: CSSProperties = {
	position: "absolute",
	inset: 0,
	width: "100%",
	height: "100%",
	objectFit: "cover",
};

/** A shot's look `k` of the way (0 to 1) out of, or still into, a cut. */
function cutStyle(
	transition: ActTransition,
	k: number,
	side: "out" | "in",
): CSSProperties {
	if (k <= 0) return {};
	const dir = side === "out" ? -1 : 1;
	switch (transition) {
		case "whip":
			return {
				transform: `translateX(${dir * k * k * 70}%) scaleX(${1 + k * 0.3})`,
				filter: `blur(${k * 24}px)`,
			};
		case "dip":
			return { filter: `brightness(${1 - k})` };
		case "zoom":
			return side === "out"
				? {
						transform: `scale(${1 + k * k * 0.8})`,
						filter: `blur(${k * 12}px)`,
					}
				: {
						transform: `scale(${1 + k * 0.25})`,
						filter: `blur(${k * 8}px)`,
					};
		case "burst":
			return { filter: `brightness(${1 + k * 1.5})` };
		default:
			return {};
	}
}

/** One act: its video (or its still, slowly pushed in), with its cuts. */
function Act({
	shot,
	frames,
	half,
	incoming,
	muted,
}: {
	shot: ActShot;
	frames: number;
	half: number;
	/** How the act before handed over; null for the first act. */
	incoming: ActTransition | null;
	muted: boolean;
}) {
	const frame = useCurrentFrame();
	const { fps } = useVideoConfig();
	const into = incoming
		? cutStyle(incoming, interpolate(frame, [0, half], [1, 0], clamp), "in")
		: {};
	const out =
		shot.transition === "fade"
			? // A crossfade: the act plays on a little, fading over the next.
				{ opacity: interpolate(frame, [frames, frames + half], [1, 0], clamp) }
			: cutStyle(
					shot.transition,
					interpolate(frame, [frames - half, frames], [0, 1], clamp),
					"out",
				);
	const moving = frame < half ? into : out;
	return (
		<AbsoluteFill style={{ background: "#000", overflow: "hidden", ...moving }}>
			{shot.media.kind === "video" ? (
				<OffthreadVideo
					src={shot.media.url}
					startFrom={Math.round(shot.media.start * fps)}
					playbackRate={shot.media.rate}
					muted={muted}
					style={fill}
				/>
			) : (
				<Img
					src={shot.media.url}
					style={{
						...fill,
						transform: `scale(${interpolate(frame, [0, frames], [1, 1.06], clamp)})`,
					}}
				/>
			)}
		</AbsoluteFill>
	);
}

/** The closing's picture: the game's background, slowly pushed in. */
function ClosingArt({
	background,
	blur,
	dim,
	frames,
	half,
	incoming,
}: {
	background: ActsAdProps["closing"]["background"];
	blur: number;
	dim: number;
	frames: number;
	half: number;
	incoming: ActTransition | null;
}) {
	const frame = useCurrentFrame();
	const into = incoming
		? cutStyle(incoming, interpolate(frame, [0, half], [1, 0], clamp), "in")
		: {};
	return (
		<AbsoluteFill
			style={{
				background: "radial-gradient(circle at 50% 35%, #4a3520, #150f0a)",
				overflow: "hidden",
				...into,
			}}
		>
			{background && (
				<Img
					src={background.url}
					style={{
						...fill,
						filter: `blur(${blur * 28}px) brightness(${1 - dim * 0.75})`,
						// Out of focus the edges would show: push in a little more.
						transform: `scale(${interpolate(frame, [0, frames], [1.02 + blur * 0.18, 1.1 + blur * 0.2], clamp)})`,
					}}
				/>
			)}
		</AbsoluteFill>
	);
}

/** Where the game's logo sits in the closing: above the copy, large. */
export function closingLogoRect(
	props: Pick<ActsAdProps, "format" | "tweaks" | "offer">,
): Rect {
	const { width: w, height: h } = props.format;
	if (w > h) return [w * 0.06, h * 0.25, w * 0.4, h * 0.45];
	const copyTop = staticLayoutOf(props).copy[1];
	const top = h * 0.2;
	return [
		w * 0.12,
		top,
		w * 0.76,
		Math.max(h * 0.12, Math.min(h * 0.3, copyTop - top - 40)),
	];
}

/** The logo's box with the person's size and place for the format applied. */
export function closingLogoPlace(
	props: Pick<ActsAdProps, "format" | "tweaks" | "offer" | "closing">,
): Rect {
	const t = staticTweaksOf(props.tweaks);
	const [x, y, w, h] = scaleRect(
		closingLogoRect(props),
		(props.closing.logoSize ?? 1) * t.gameLogoSize,
	);
	return [
		x + t.gameLogoX * props.format.width,
		y + t.gameLogoY * props.format.height,
		w,
		h,
	];
}

/** The campaign's sound on the cut, mixed as the slot videos' is. */
function ActsSound({ props }: { props: ActsAdProps }) {
	const plays = useMemo(() => actsSoundPlays(props), [props]);
	const level = useMemo(() => playLevels(plays), [plays]);
	return (
		<>
			{plays.map((play) => (
				<Sequence
					key={`${play.cue.sound}-${play.start}`}
					from={play.start}
					durationInFrames={play.stop - play.start}
					name={`Sound: ${play.cue.sound}`}
					layout="none"
				>
					<Audio
						src={play.file.url}
						volume={(f) => level(play, play.start + f)}
					/>
				</Sequence>
			))}
		</>
	);
}

export function ActsAd(props: ActsAdProps) {
	const frame = useCurrentFrame();
	const { fps } = useVideoConfig();
	const acts = props.acts ?? [];
	const tl = actsTimeline(acts, props.closing.seconds, fps);
	const half = Math.max(1, Math.round(TRANSITION_SECONDS * fps));
	const last = acts.at(-1)?.transition ?? null;
	const { width: W, height: H } = props.format;

	const media: ArtMedia = (_art, style) => (
		<div style={{ ...style, overflow: "hidden", background: "#000" }}>
			<Sequence
				from={tl.closingStart}
				durationInFrames={tl.closing}
				premountFor={fps}
			>
				<ClosingArt
					background={props.closing.background}
					blur={props.closing.blur ?? 0}
					dim={props.closing.dim ?? 0.25}
					frames={tl.closing}
					half={half}
					incoming={last}
				/>
			</Sequence>
			{/* Earlier acts on top, so a crossfade fades over what follows. */}
			{acts
				.map((shot, i) => (
					<Sequence
						key={shot.id}
						from={tl.starts[i]}
						durationInFrames={
							tl.frames[i] + (shot.transition === "fade" ? half : 0)
						}
						premountFor={fps}
					>
						<Act
							shot={shot}
							frames={tl.frames[i]}
							half={half}
							incoming={i > 0 ? acts[i - 1].transition : null}
							muted={true}
						/>
					</Sequence>
				))
				.reverse()}
		</div>
	);

	const texts: FrameText[] = (props.texts ?? []).map((t) => ({
		key: t.id,
		copy: t.copy,
		offer: t.offer,
		tweaks: t.tweaks,
		style: (rect) =>
			copyStyleAt(frame, fps, t.timing, rect, props.format.width),
	}));

	// The game's logo springs in once the closing has cut in.
	const local = frame - tl.closingStart;
	const pop = spring({
		frame: local - 2,
		fps,
		config: { damping: 13, mass: 0.7, stiffness: 120 },
	});
	const logoRect = closingLogoPlace(props);

	return (
		<>
			<StaticFrame
				props={{ ...props, gameLogo: null, win: null }}
				media={media}
				texts={texts}
			/>
			{props.closing.logo && local >= 0 && (
				<AbsoluteFill
					style={{
						opacity: Math.min(1, Math.max(0, local / 6)),
						transform: `scale(${0.82 + 0.18 * pop})`,
						transformOrigin: `${logoRect[0] + logoRect[2] / 2}px ${logoRect[1] + logoRect[3] / 2}px`,
					}}
				>
					<Picture image={props.closing.logo} rect={logoRect} />
				</AbsoluteFill>
			)}
			<ActsSound props={props} />
			{/* A burst: coins (or gems) thrown out of the cut. */}
			{acts.map((shot, i) =>
				shot.transition === "burst" ? (
					<AbsoluteFill key={shot.id} style={{ pointerEvents: "none" }}>
						<CoinBurst
							rect={[0, H * 0.2, W, H * 0.4]}
							frame={frame - (tl.starts[i] + tl.frames[i] - half)}
							count={36}
							seed={shot.id}
							gems={props.noMoney}
						/>
					</AbsoluteFill>
				) : null,
			)}
		</>
	);
}
