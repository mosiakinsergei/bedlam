import { useMemo } from "react";
import { Audio, Sequence } from "remotion";
import { PLAYER_AUDIO_TAGS, playLevels, soundPlays } from "./sound";
import type { RenderProps } from "./types";

/** The preview player's audio tags (./sound). */
export { PLAYER_AUDIO_TAGS };

export function SoundTrack({ props }: { props: RenderProps }) {
	const plays = useMemo(() => soundPlays(props), [props]);
	const level = useMemo(() => playLevels(plays), [plays]);
	if (plays.length === 0) return null;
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

/**
 * Only the sound of a video, for adding it to a video already rendered:
 * the render container renders this as audio and lays it on the MP4.
 */
export function SlotAdSound(props: RenderProps) {
	return <SoundTrack props={props} />;
}
