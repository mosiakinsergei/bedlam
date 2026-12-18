import type { ResizeText } from "./ResizeVideo";
import type { RenderSound } from "./sound";
import type { StaticProps } from "./static";
import type { RenderImage } from "./types";

/**
 * A video in acts (live casino campaigns), without Remotion, so the server
 * and the editor can read it; ActsAd.tsx draws it.
 */

/** How an act hands over to what follows it (the next act or the closing). */
export const ACT_TRANSITIONS = [
	"whip",
	"zoom",
	"fade",
	"dip",
	"burst",
	"cut",
] as const;
export type ActTransition = (typeof ACT_TRANSITIONS)[number];
export const ACT_TRANSITION_LABELS: Record<ActTransition, string> = {
	whip: "Whip pan",
	zoom: "Zoom through",
	fade: "Crossfade",
	dip: "Dip to black",
	burst: "Burst of coins",
	cut: "Hard cut",
};

/** How long each side of a transition lasts. */
export const TRANSITION_SECONDS = 0.27;

export interface ActShot {
	id: string;
	/** How long the act is on screen. */
	seconds: number;
	/**
	 * The act's video from `start` seconds into it, or its still (slowly
	 * pushed in) while it has no video yet.
	 */
	media:
		| { kind: "video"; url: string; start: number; rate: number }
		| { kind: "image"; url: string };
	transition: ActTransition;
}

// A type alias (not an interface) so Remotion accepts it as component props.
export type ActsAdProps = StaticProps & {
	acts: ActShot[];
	/** The game's logo over its own background. */
	closing: {
		seconds: number;
		background: RenderImage | null;
		/** How far out of focus the background is, 0 (sharp) to 1. */
		blur?: number;
		/** How much the background is darkened, 0 to 1. */
		dim?: number;
		logo: RenderImage | null;
		/** The logo's size as a multiple of its place in the format. */
		logoSize?: number;
	};
	/** The copy, each piece at its own time. */
	texts: ResizeText[];
	/** The market forbids money imagery: bursts throw gems, not coins. */
	noMoney?: boolean;
	/** The campaign's music and effects (./acts-sound); absent or null: silent. */
	sound?: RenderSound | null;
};

/** Where each act and the closing start, in frames. */
export function actsTimeline(
	acts: readonly Pick<ActShot, "seconds">[],
	closingSeconds: number,
	fps: number,
) {
	const frames = acts.map((a) => Math.max(1, Math.round(a.seconds * fps)));
	const starts: number[] = [];
	let at = 0;
	for (const f of frames) {
		starts.push(at);
		at += f;
	}
	const closing = Math.max(1, Math.round(closingSeconds * fps));
	return { starts, frames, closingStart: at, closing, total: at + closing };
}

/** The second each act starts at, by act id. */
export function actStartSeconds(
	acts: readonly { id: string; seconds: number }[],
) {
	const out: Record<string, number> = {};
	let at = 0;
	for (const a of acts) {
		out[a.id] = Math.round(at * 1000) / 1000;
		at += a.seconds;
	}
	return out;
}
