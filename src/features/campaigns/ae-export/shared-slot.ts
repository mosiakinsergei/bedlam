import type { SlotMotion } from "#/render/built-slot/scene";
import type { Rect } from "#/render/types";
import type { Keyed, Vec2 } from "./types";

/**
 * One render of the slot's own layers for every format (designer,
 * 2026-10-29: "it renders 4 files of the same footage in different
 * resizes"). The tall and square formats draw the same slot, only scaled
 * into each ad's slot box; the camera zooms and shakes around the frame's
 * centre, so where the slot sits in a format moves differently than in
 * another. The clip is rendered in one format (the largest slot) and
 * placed in the others by a similarity per frame that maps its pixels
 * through that format's camera back to the slot and out through the
 * other's.
 */

/** Slot layers that draw only the slot itself. */
export const SHARED_SLOT_LAYERS = ["slot-reels", "slot-highlight"] as const;

/** Two formats draw the same slot when its inner proportions match. */
export function sameSlot(a: SlotMotion, b: SlotMotion) {
	return (
		a.shape.length === b.shape.length &&
		a.cameras.length === b.cameras.length &&
		a.shape.every((v, i) => Math.abs(v - b.shape[i]) < 0.005)
	);
}

/**
 * Where a clip rendered in `from` (cropped to `crop`, canvas pixels) goes
 * in `to`: its centre and scale (percent) at each of `times`, as one value
 * when they never change.
 */
export function slotPlacement(
	from: SlotMotion,
	to: SlotMotion,
	crop: Rect,
	times: number[],
): { position: Keyed<Vec2>; scale: Keyed<Vec2> } {
	const k = to.slot.w / from.slot.w;
	const cFrom: Vec2 = [
		from.slot.x + from.slot.w / 2,
		from.slot.y + from.slot.h / 2,
	];
	const cTo: Vec2 = [to.slot.x + to.slot.w / 2, to.slot.y + to.slot.h / 2];
	const centre: Vec2 = [crop[0] + crop[2] / 2, crop[1] + crop[3] / 2];
	const positions: Vec2[] = [];
	const scales: number[] = [];
	for (let i = 0; i < times.length; i++) {
		const a = from.cameras[i];
		const b = to.cameras[i];
		// Canvas of `from` → master, through its camera.
		const master = (q: number, axis: 0 | 1) => {
			const [v, V, Q, P] =
				axis === 0
					? [from.view.scale, from.view.x, a.qx, a.px]
					: [from.view.scale, from.view.y, a.qy, a.py];
			return ((q - V) / v - Q) / a.z + P;
		};
		// The same slot point in `to`'s master, then its canvas.
		const canvas = (p: number, axis: 0 | 1) => {
			const pt = cTo[axis] + k * (p - cFrom[axis]);
			const [v, V, Q, P] =
				axis === 0
					? [to.view.scale, to.view.x, b.qx, b.px]
					: [to.view.scale, to.view.y, b.qy, b.py];
			return v * (b.z * (pt - P) + Q) + V;
		};
		positions.push([
			r3(canvas(master(centre[0], 0), 0)),
			r3(canvas(master(centre[1], 1), 1)),
		]);
		scales.push(
			r3((100 * (to.view.scale * b.z * k)) / (from.view.scale * a.z)),
		);
	}
	const still = <T>(values: T[], same: (x: T, y: T) => boolean) =>
		values.every((v) => same(v, values[0]));
	const position: Keyed<Vec2> =
		positions.length === 0
			? [0, 0]
			: still(positions, (x, y) => x[0] === y[0] && x[1] === y[1])
				? positions[0]
				: { keys: positions.map((v, i) => ({ t: r3(times[i]), v })) };
	const scale: Keyed<Vec2> =
		scales.length === 0
			? [100, 100]
			: still(scales, (x, y) => x === y)
				? [scales[0], scales[0]]
				: {
						keys: scales.map((s, i) => ({ t: r3(times[i]), v: [s, s] })),
					};
	return { position, scale };
}

const r3 = (v: number) => Math.round(v * 1000) / 1000;
