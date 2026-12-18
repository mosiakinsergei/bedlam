import { Composition, Still } from "remotion";
import { ActsAd, actsAdFrames } from "./ActsAd";
import type { ActsAdProps } from "./acts-timing";
import {
	BuiltSlot,
	type BuiltSlotProps,
	builtSlotFrames,
} from "./BuiltSlotLayer";
import {
	ResizeVideo,
	type ResizeVideoProps,
	resizeVideoFrames,
} from "./ResizeVideo";
import { SlotAd } from "./SlotAd";
import { SlotAdSound } from "./SoundTrack";
import { StaticAd } from "./StaticAd";
import type { StaticProps } from "./static";
import { FPS, type RenderProps, totalFrames } from "./types";

/**
 * Remotion entry for the ad templates. Rendered by the render container (or
 * locally with scripts/render-test.mjs); never imported by the Worker.
 */
export function Root() {
	return (
		<>
			<Composition
				id="SlotAd"
				component={SlotAd}
				fps={FPS}
				width={1080}
				height={1080}
				durationInFrames={300}
				defaultProps={{} as RenderProps}
				calculateMetadata={({ props }) => ({
					width: props.format.width,
					height: props.format.height,
					durationInFrames: totalFrames(props),
				})}
			/>
			{/* The sound of a SlotAd alone, laid on a video already rendered. */}
			<Composition
				id="SlotAdSound"
				component={SlotAdSound}
				fps={FPS}
				width={1080}
				height={1080}
				durationInFrames={300}
				defaultProps={{} as RenderProps}
				calculateMetadata={({ props }) => ({
					width: props.format.width,
					height: props.format.height,
					durationInFrames: totalFrames(props),
				})}
			/>
			<Composition
				id="BuiltSlot"
				component={BuiltSlot}
				fps={FPS}
				width={1080}
				height={1920}
				durationInFrames={300}
				defaultProps={{} as BuiltSlotProps}
				calculateMetadata={({ props }) => ({
					width: props.crop?.[2] ?? props.width,
					height: props.crop?.[3] ?? props.height,
					durationInFrames: builtSlotFrames(props),
				})}
			/>
			<Composition
				id="ResizeVideo"
				component={ResizeVideo}
				fps={FPS}
				width={1080}
				height={1920}
				durationInFrames={300}
				defaultProps={{} as ResizeVideoProps}
				calculateMetadata={({ props }) => ({
					width: props.format.width,
					height: props.format.height,
					durationInFrames: resizeVideoFrames(props),
				})}
			/>
			{/* A video in acts (live casino campaigns). */}
			<Composition
				id="ActsAd"
				component={ActsAd}
				fps={FPS}
				width={1080}
				height={1920}
				durationInFrames={300}
				defaultProps={{} as ActsAdProps}
				calculateMetadata={({ props }) => ({
					width: props.format.width,
					height: props.format.height,
					durationInFrames: actsAdFrames(props),
				})}
			/>
			<Still
				id="StaticAd"
				component={StaticAd}
				width={1080}
				height={1080}
				defaultProps={{} as StaticProps}
				calculateMetadata={({ props }) => ({
					width: props.format.width,
					height: props.format.height,
				})}
			/>
		</>
	);
}
