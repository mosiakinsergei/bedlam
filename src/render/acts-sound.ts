import { type ActsAdProps, TRANSITION_SECONDS } from "./acts-timing";
import {
	type Cue,
	MUSIC_LEVEL,
	playsFor,
	type SfxRole,
	type SoundPlay,
	sfxLevel,
} from "./sound";

/**
 * The sound of a video in acts, placed on its cut: the music under the
 * whole video, the studio's ambience under the acts, a sound on each
 * transition, the copy coming in, and the game's logo landing. The files
 * are the campaign's own (made from its sound brief); a role without a
 * file is simply silent.
 */

/** The effects a video in acts uses, out of the campaign's set. */
export const ACTS_SFX: readonly SfxRole[] = [
	"ambience",
	"whoosh",
	"impact",
	"riser",
	"burst",
	"coins",
	"sparkle",
	"copy_in",
	"logo_in",
];

type Timed = Pick<ActsAdProps, "acts" | "closing" | "texts" | "noMoney">;

/** Where the acts and the closing start, in seconds. */
export function actsSoundTimeline(props: Timed) {
	let at = 0;
	const starts = props.acts.map((a) => {
		const start = at;
		at += a.seconds;
		return start;
	});
	return { starts, closing: at, total: at + props.closing.seconds };
}

export function actsCues(props: Timed): Cue[] {
	const { starts, closing, total } = actsSoundTimeline(props);
	const fx = (sound: SfxRole, at: number, more: Partial<Cue> = {}): Cue => ({
		sound,
		at: Math.max(0, at),
		volume: sfxLevel(sound),
		...more,
	});
	const cues: Cue[] = [
		{
			sound: "music",
			at: 0,
			seconds: total,
			volume: MUSIC_LEVEL,
			fadeOut: 0.6,
		},
	];
	if (closing > 0)
		cues.push(
			fx("ambience", 0, {
				seconds: closing,
				loopEvery: 6,
				fadeIn: 0.2,
				fadeOut: 0.4,
			}),
		);
	props.acts.forEach((act, i) => {
		// The cut the act hands over at: its end.
		const cut = starts[i] + act.seconds;
		switch (act.transition) {
			case "whip":
			case "zoom":
				cues.push(fx("whoosh", cut - TRANSITION_SECONDS));
				break;
			case "dip":
				cues.push(fx("riser", cut - 0.8, { seconds: 0.8, fadeIn: 0.3 }));
				cues.push(fx("impact", cut + TRANSITION_SECONDS));
				break;
			case "burst":
				cues.push(fx("riser", cut - 1, { seconds: 1, fadeIn: 0.4 }));
				cues.push(fx("burst", cut - TRANSITION_SECONDS));
				// Gems where the market forbids money: the brief already says so.
				cues.push(fx("coins", cut, { seconds: 1.6, fadeOut: 0.5 }));
				break;
			case "cut":
				cues.push(fx("impact", cut));
				break;
			default:
				break;
		}
	});
	for (const text of props.texts)
		if (text.offer || text.copy.some((line) => line.trim()))
			cues.push(fx("copy_in", text.timing.in));
	if (props.closing.logo) {
		cues.push(fx("logo_in", closing + 0.05));
		cues.push(fx("sparkle", closing + 0.5));
	}
	return cues.filter((c) => c.at < total);
}

/** Every file of the video's sound as it plays. */
export function actsSoundPlays(
	props: Timed & Pick<ActsAdProps, "sound">,
): SoundPlay[] {
	if (!props.sound) return [];
	return playsFor(props.sound, actsCues(props), actsSoundTimeline(props).total);
}
