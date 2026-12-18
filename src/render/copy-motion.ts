import { Easing, interpolate, spring } from "remotion";
import { type CopyTiming, IN_SECONDS, OUT_SECONDS } from "./copy-timing";
import type { Rect } from "./types";

export * from "./copy-timing";

export interface CopyStyle {
	opacity: number;
	transform: string;
	transformOrigin: string;
	clipPath?: string;
}

const ease = Easing.out(Easing.cubic);
const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

/**
 * The copy's look at one frame: hidden before it comes in and after it has
 * gone out, animated in between. `rect` is the copy's box on the canvas, so
 * scales grow from its centre and slides travel by its width.
 */
export function copyStyleAt(
	frame: number,
	fps: number,
	timing: CopyTiming,
	rect: Rect,
	canvasWidth: number,
): CopyStyle {
	const origin = `${rect[0] + rect[2] / 2}px ${rect[1] + rect[3] / 2}px`;
	const start = Math.round(timing.in * fps);
	const outStart =
		timing.out === null ? null : Math.max(start, Math.round(timing.out * fps));
	const shown: CopyStyle = {
		opacity: 1,
		transform: "none",
		transformOrigin: origin,
	};
	if (frame < start) return { ...shown, opacity: 0 };
	if (outStart !== null && frame >= outStart) {
		const length = Math.round(OUT_SECONDS * fps);
		const t =
			timing.outAnim === "none"
				? 1
				: interpolate(frame, [outStart, outStart + length], [0, 1], {
						...clamp,
						easing: Easing.in(Easing.cubic),
					});
		if (t >= 1) return { ...shown, opacity: 0 };
		switch (timing.outAnim) {
			case "slide-down":
				return {
					...shown,
					opacity: 1 - t,
					transform: `translateY(${t * 80}px)`,
				};
			case "scale-down":
				return {
					...shown,
					opacity: 1 - t,
					transform: `scale(${1 - 0.25 * t})`,
				};
			default:
				return { ...shown, opacity: 1 - t };
		}
	}
	const local = frame - start;
	const length = Math.round(IN_SECONDS * fps);
	const t = interpolate(local, [0, length], [0, 1], { ...clamp, easing: ease });
	switch (timing.inAnim) {
		case "pop": {
			const s = spring({
				frame: local,
				fps,
				config: { damping: 11, mass: 0.6, stiffness: 140 },
				durationInFrames: length,
			});
			return {
				...shown,
				opacity: Math.min(1, local / Math.max(1, length * 0.4)),
				transform: `scale(${0.6 + 0.4 * s})`,
			};
		}
		case "fade-up":
			return {
				...shown,
				opacity: t,
				transform: `translateY(${(1 - t) * 60}px)`,
			};
		case "slide-left":
		case "slide-right": {
			// From just outside the canvas edge on that side.
			const distance =
				timing.inAnim === "slide-left"
					? -(rect[0] + rect[2])
					: canvasWidth - rect[0];
			return {
				...shown,
				opacity: Math.min(1, t * 2),
				transform: `translateX(${(1 - t) * distance}px)`,
			};
		}
		case "wipe":
			// Revealed left to right across the copy's own box.
			return {
				...shown,
				clipPath: `inset(0 ${Math.max(0, canvasWidth - (rect[0] + rect[2] * t))}px 0 0)`,
			};
		default:
			return shown;
	}
}
