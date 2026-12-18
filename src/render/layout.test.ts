import { describe, expect, it } from "vitest";
import { adjustPlacement, box, contain, layoutFor, layoutOf } from "./layout";
import {
	type FormatId,
	PACKSHOT_SECONDS,
	type Rect,
	type RenderFormat,
	type RenderProps,
	TWEAKS,
	tweaksOf,
} from "./types";

const SIZES: Record<FormatId, [number, number]> = {
	square: [1080, 1080],
	portrait: [1080, 1350],
	landscape: [1200, 628],
	reels: [1080, 1920],
	stories: [1080, 1920],
	youtube: [1920, 1080],
};

const inside = ([x, y, w, h]: Rect, W: number, H: number) =>
	x >= 0 && y >= 0 && x + w <= W && y + h <= H;

describe("render layout", () => {
	for (const [id, [width, height]] of Object.entries(SIZES) as [
		FormatId,
		[number, number],
	][]) {
		it(`keeps every ${id} element on the canvas`, () => {
			const format: RenderFormat = {
				id,
				width,
				height,
				safe: [[0, 0, width, height]],
				disclaimer: null,
				offer: null,
			};
			const layout = layoutFor(format);
			for (const r of [
				layout.logo,
				layout.headline,
				layout.packLogo,
				layout.packHeadline,
				layout.disclaimer,
			])
				expect(inside(r, width, height)).toBe(true);
		});
	}

	it("uses the format's disclaimer box when it has one", () => {
		const format: RenderFormat = {
			id: "landscape",
			width: 1200,
			height: 628,
			safe: [[0, 0, 1200, 628]],
			disclaimer: [100, 453, 1000, 132],
			offer: null,
		};
		expect(layoutFor(format).disclaimer).toEqual([100, 453, 1000, 132]);
	});

	it("contains an aspect ratio centred in a box", () => {
		expect(contain([0, 0, 200, 100], 1)).toEqual([50, 0, 100, 100]);
		expect(box([1, 2, 3, 4])).toMatchObject({
			left: 1,
			top: 2,
			width: 3,
			height: 4,
		});
	});
});

describe("tweaks", () => {
	it("keeps tweaks in range and scales the tweaked boxes about their centre", () => {
		const props = {
			format: {
				id: "square",
				width: 1080,
				height: 1080,
				safe: [[0, 0, 1080, 1080]],
				disclaimer: null,
				offer: null,
			},
			tweaks: { logoSize: 5, textSize: 0.8, effects: Number.NaN, packY: 0.1 },
		} as unknown as RenderProps;
		const t = tweaksOf(props);
		expect(t.logoSize).toBe(TWEAKS.logoSize.max);
		expect(t.effects).toBe(1);
		expect(t.packshotSeconds).toBe(PACKSHOT_SECONDS);
		const base = layoutFor(props.format);
		const tweaked = layoutOf(props);
		const centre = (r: number[]) => [r[0] + r[2] / 2, r[1] + r[3] / 2];
		expect(tweaked.headline[2]).toBeCloseTo(base.headline[2] * 0.8);
		expect(centre(tweaked.headline)[0]).toBeCloseTo(centre(base.headline)[0]);
		expect(centre(tweaked.headline)[1]).toBeCloseTo(centre(base.headline)[1]);
		// Position tweaks move a block by a share of the canvas.
		expect(tweaked.packLogo).toEqual([
			base.packLogo[0],
			base.packLogo[1] + 108,
			base.packLogo[2],
			base.packLogo[3],
		]);
	});
});

describe("adjustPlacement (the closing image)", () => {
	const frame: Rect = [0, 0, 1080, 1920];
	const canvas: [number, number] = [1080, 1920];
	// A cover placement 1280 wide, the head at (640, 400).
	const rect: Rect = [-100, 0, 1280, 1920];
	const head: [number, number] = [540, 400];

	it("leaves the placement as it was by default", () => {
		expect(
			adjustPlacement(rect, head, frame, canvas, { x: 0, y: 0, scale: 1 }),
		).toEqual({ rect, head });
	});

	it("sizes around the head, which stays put", () => {
		const big = adjustPlacement(rect, head, frame, canvas, {
			x: 0,
			y: 0,
			scale: 1.5,
		});
		expect(big.rect[2]).toBeCloseTo(1920);
		expect(big.head[0]).toBeCloseTo(540);
		expect(big.head[1]).toBeCloseTo(400);
	});

	it("moves by a share of the canvas, both ways", () => {
		const right = adjustPlacement(rect, head, frame, canvas, {
			x: 0.05,
			y: 0,
			scale: 1,
		});
		expect(right.rect[0]).toBeCloseTo(-100 + 54);
		// As tall as the frame, it still moves down (uncovering the top).
		const down = adjustPlacement(rect, head, frame, canvas, {
			x: 0,
			y: 0.1,
			scale: 1,
		});
		expect(down.rect[1]).toBeCloseTo(192);
	});

	it("keeps a quarter of the frame covered, however far it moves", () => {
		for (const scale of [0.5, 1, 2.5])
			for (const x of [-0.5, 0.5])
				for (const y of [-0.5, 0.5]) {
					const [rx, ry, rw, rh] = adjustPlacement(rect, head, frame, canvas, {
						x,
						y,
						scale,
					}).rect;
					const seenW = Math.min(rx + rw, 1080) - Math.max(rx, 0);
					const seenH = Math.min(ry + rh, 1920) - Math.max(ry, 0);
					expect(seenW).toBeGreaterThanOrEqual(Math.min(rw, 1080) / 4 - 1e-6);
					expect(seenH).toBeGreaterThanOrEqual(Math.min(rh, 1920) / 4 - 1e-6);
				}
	});
});
