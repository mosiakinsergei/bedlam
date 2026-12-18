/**
 * The copy's timing in a Resizer video, without Remotion, so the server and
 * the schemas can read it; copy-motion.ts draws it.
 */

/**
 * When the copy (the two lines or the welcome offer) comes in and goes out
 * of a video, and how (owner, 2026-10-28: "keyed in at a specific second
 * and keyed out if necessary"). The out is optional; without it the copy
 * stays to the end.
 */

export const COPY_INS = [
	"pop",
	"fade-up",
	"slide-left",
	"slide-right",
	"wipe",
	"none",
] as const;
export type CopyIn = (typeof COPY_INS)[number];
export const COPY_IN_LABELS: Record<CopyIn, string> = {
	pop: "Pop",
	"fade-up": "Fade up",
	"slide-left": "Slide in from the left",
	"slide-right": "Slide in from the right",
	wipe: "Wipe",
	none: "Cut (no animation)",
};

export const COPY_OUTS = ["fade", "slide-down", "scale-down", "none"] as const;
export type CopyOut = (typeof COPY_OUTS)[number];
export const COPY_OUT_LABELS: Record<CopyOut, string> = {
	fade: "Fade",
	"slide-down": "Slide down",
	"scale-down": "Scale down",
	none: "Cut (no animation)",
};

export interface CopyTiming {
	/** Seconds from the start of the video. */
	in: number;
	/** Seconds from the start, or null: the copy stays to the end. */
	out: number | null;
	inAnim: CopyIn;
	outAnim: CopyOut;
}

export const DEFAULT_COPY_TIMING: CopyTiming = {
	in: 0,
	out: null,
	inAnim: "pop",
	outAnim: "fade",
};

/** How long the in and out take: short, so copy reads at once. */
export const IN_SECONDS = 0.5;
export const OUT_SECONDS = 0.4;

/** The timing kept within the video and its values known. */
export function copyTimingOf(
	value: Partial<CopyTiming> | undefined,
	seconds: number,
): CopyTiming {
	const end = Math.max(0, seconds);
	const at = (v: unknown, fallback: number) =>
		typeof v === "number" && Number.isFinite(v)
			? Math.min(end, Math.max(0, v))
			: fallback;
	const inAt = at(value?.in, 0);
	const out =
		value?.out === null || value?.out === undefined
			? null
			: Math.max(inAt, at(value.out, end));
	return {
		in: inAt,
		out,
		inAnim: COPY_INS.includes(value?.inAnim as CopyIn)
			? (value?.inAnim as CopyIn)
			: DEFAULT_COPY_TIMING.inAnim,
		outAnim: COPY_OUTS.includes(value?.outAnim as CopyOut)
			? (value?.outAnim as CopyOut)
			: DEFAULT_COPY_TIMING.outAnim,
	};
}
