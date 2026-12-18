import {
	Audio,
	OffthreadVideo,
	useCurrentFrame,
	useVideoConfig,
} from "remotion";
import { copyStyleAt } from "./copy-motion";
import { type CopyTiming, copyTimingOf } from "./copy-timing";
import { type ArtMedia, type FrameText, StaticFrame } from "./StaticAd";
import type { StaticProps, StaticTweaks } from "./static";
import { FPS } from "./types";
import { warningAt } from "./warning-box";

/**
 * A Resizer video (DEVELOPMENT_PLAN.md phase 8): the designer's finished
 * video as the art, with its own sound, under the static ad's layers (brand
 * logo, game logo, the export's copy or welcome offer, the disclaimer),
 * the copy keyed in and out at the seconds the person set.
 */
export type ResizeVideoProps = StaticProps & {
	/**
	 * `art` is the video: its URL and pixel size. With `overlay` it is the
	 * upload painted out by a video model, and the untouched upload is drawn
	 * over it at `overlay.rect` (shares of the art), so only the new edges
	 * are the model's and the sound is the upload's own.
	 */
	video: { seconds: number };
	copyTiming?: Partial<CopyTiming>;
	overlay?: { url: string; rect: [number, number, number, number] } | null;
	/**
	 * The upload, when the art is a painted-out video: its sound plays
	 * from here (the model's own track is muted), so it is always the
	 * upload's.
	 */
	sound?: string | null;
	/**
	 * The texts, each at its own place and time (Resizer videos with text
	 * blocks). Absent: the one copy with `copyTiming`.
	 */
	texts?: ResizeText[] | null;
};

export interface ResizeText {
	id: string;
	copy: [string, string];
	offer: StaticProps["offer"];
	tweaks: Pick<StaticTweaks, "textX" | "textY" | "textSize">;
	timing: CopyTiming;
}

/** The whole video, at the templates' frame rate. */
export const resizeVideoFrames = (props: Pick<ResizeVideoProps, "video">) =>
	Math.max(1, Math.round((props.video?.seconds || 1) * FPS));

// The sound comes from the main copy only; the blurred one behind is muted.
const video: ArtMedia = (art, style, backdrop) => (
	<OffthreadVideo src={art.url} style={style} muted={backdrop} />
);
// A painted-out video: its picture only; the sound is the upload's.
const silent: ArtMedia = (art, style) => (
	<OffthreadVideo src={art.url} style={style} muted />
);

/** Softens the upload's edges into the painted-out frame (a few % of it). */
const FEATHER =
	"linear-gradient(to right, transparent 0%, black 6%, black 94%, transparent 100%)";

/** The painted-out video, muted, with the upload over its middle. */
const withOverlay =
	(overlay: NonNullable<ResizeVideoProps["overlay"]>): ArtMedia =>
	(art, style, backdrop) => {
		if (backdrop) return <OffthreadVideo src={art.url} style={style} muted />;
		const [x, y, w, h] = overlay.rect;
		return (
			<div style={{ ...style, overflow: "hidden" }}>
				<OffthreadVideo
					src={art.url}
					muted
					style={{
						position: "absolute",
						inset: 0,
						width: "100%",
						height: "100%",
						objectFit: "fill",
					}}
				/>
				<OffthreadVideo
					src={overlay.url}
					muted
					style={{
						maskImage: FEATHER,
						WebkitMaskImage: FEATHER,
						position: "absolute",
						left: `${x * 100}%`,
						top: `${y * 100}%`,
						width: `${w * 100}%`,
						height: `${h * 100}%`,
						objectFit: "fill",
					}}
				/>
			</div>
		);
	};

export function ResizeVideo(props: ResizeVideoProps) {
	const frame = useCurrentFrame();
	const { fps } = useVideoConfig();
	const timing = copyTimingOf(props.copyTiming, props.video.seconds);
	const texts: FrameText[] | undefined = props.texts?.map((t) => ({
		key: t.id,
		copy: t.copy,
		offer: t.offer,
		tweaks: t.tweaks,
		style: (rect) =>
			copyStyleAt(frame, fps, t.timing, rect, props.format.width),
	}));
	return (
		<>
			<StaticFrame
				props={props}
				media={
					props.overlay
						? withOverlay(props.overlay)
						: props.sound
							? silent
							: video
				}
				copyStyle={(rect) =>
					copyStyleAt(frame, fps, timing, rect, props.format.width)
				}
				texts={texts}
				warningIndex={warningAt(
					props.disclaimer.warnings?.length ?? 0,
					frame / fps,
					props.disclaimer.warningIndex,
				)}
			/>
			{props.sound && <Audio src={props.sound} />}
		</>
	);
}
