import { describe, expect, it } from "vitest";
import {
	type Box,
	boxOfRect,
	gridOf,
	type SnapRules,
	snapMove,
	snapResize,
	snapTargets,
} from "./snap";

const near = { x: 0.01, y: 0.01 };
const box: Box = { x0: 0.1, y0: 0.1, x1: 0.3, y1: 0.2 };
const rules = (over: Partial<SnapRules> = {}): SnapRules => ({
	targets: snapTargets({}),
	grid: null,
	near,
	...over,
});
const close = (v: number) => Math.round(v * 1e6) / 1e6;

describe("snapTargets", () => {
	it("takes the canvas, the safe zones and the other elements", () => {
		const t = snapTargets({
			safe: [boxOfRect([54, 192, 972, 1536], 1080, 1920)],
			others: [{ x0: 0.2, y0: 0.6, x1: 0.4, y1: 0.8 }],
		});
		expect(t.x).toEqual([0, 0.05, 0.2, 0.3, 0.4, 0.5, 0.95, 1]);
		expect(t.y).toEqual([0, 0.1, 0.5, 0.6, 0.7, 0.8, 0.9, 1]);
	});
});

describe("snapMove", () => {
	it("snaps the box's centre to the centre line, with a guide", () => {
		// Centre at 0.2; moving 0.295 puts it at 0.495, near 0.5.
		const s = snapMove(box, { x: 0.295, y: 0 }, rules());
		expect(close(s.x)).toBe(0.3);
		expect(s.guides).toContainEqual({ axis: "x", at: 0.5 });
	});

	it("snaps an edge to another element's edge", () => {
		const s = snapMove(
			box,
			{ x: 0, y: 0.426 },
			rules({
				targets: snapTargets({
					others: [{ x0: 0.6, y0: 0.63, x1: 0.9, y1: 0.7 }],
				}),
			}),
		);
		// The bottom edge (0.2) lands on the other box's top (0.63).
		expect(close(s.y)).toBe(0.43);
		expect(s.guides).toEqual([{ axis: "y", at: 0.63 }]);
	});

	it("lands on the grid away from any line, and moves freely without one", () => {
		const grid = gridOf(8, 1080, 1920);
		const s = snapMove(box, { x: 0.0731, y: 0.0517 }, rules({ grid }));
		const left = box.x0 + s.x;
		expect(close(left / grid.x) % 1).toBe(0);
		expect(s.guides).toEqual([]);
		expect(snapMove(box, { x: 0.0731, y: 0 }, rules()).x).toBe(0.0731);
	});

	it("prefers a line over the grid", () => {
		const s = snapMove(
			box,
			{ x: 0.296, y: 0 },
			rules({ grid: gridOf(8, 1080, 1920) }),
		);
		expect(close(s.x)).toBe(0.3);
	});
});

describe("snapResize", () => {
	it("stops the moving corner on a line", () => {
		// Fixed at 0.1; corner at 0.3 → ratio 2.03 puts it at 0.506.
		const s = snapResize({
			fixed: { x: 0.1, y: 0.1 },
			corner: { x: 0.3, y: 0.2 },
			ratio: 2.03,
			rules: rules(),
		});
		expect(close(s.ratio)).toBe(2);
		expect(s.guides).toEqual([{ axis: "x", at: 0.5 }]);
	});

	it("lands the corner on the grid, and keeps the ratio in range", () => {
		const grid = { x: 0.05, y: 0.05 };
		const s = snapResize({
			fixed: { x: 0.1, y: 0.1 },
			corner: { x: 0.3, y: 0.2 },
			ratio: 1.37,
			rules: rules({ targets: { x: [], y: [] }, grid }),
		});
		const x = 0.1 + 0.2 * s.ratio;
		expect(close(x / 0.05) % 1).toBe(0);
		const capped = snapResize({
			fixed: { x: 0.1, y: 0.1 },
			corner: { x: 0.3, y: 0.2 },
			ratio: 1.02,
			rules: rules({ targets: { x: [0.5], y: [] }, near: { x: 1, y: 1 } }),
			range: [0.5, 1.5],
		});
		expect(capped.ratio).toBe(1.02);
	});
});
