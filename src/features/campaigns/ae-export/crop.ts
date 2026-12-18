import type { Rect } from "#/render/types";

/** A box cut to the canvas, in whole pixels; null when nothing of it is on it. */
export function onCanvas(
	box: Rect | null | undefined,
	width: number,
	height: number,
): Rect | null {
	if (!box) return null;
	const x0 = Math.max(0, Math.floor(box[0]));
	const y0 = Math.max(0, Math.floor(box[1]));
	const x1 = Math.min(width, Math.ceil(box[0] + box[2]));
	const y1 = Math.min(height, Math.ceil(box[1] + box[3]));
	return x1 > x0 && y1 > y0 ? [x0, y0, x1 - x0, y1 - y0] : null;
}
