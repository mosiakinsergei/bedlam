import { describe, expect, it } from "vitest";
import {
	ltxFrames,
	outputSize,
	placeSource,
	sourceOnCanvas,
	sourceRect,
	VIDEO_MODELS,
} from "./video-models";

const youtube = { width: 1920, height: 1080 };
const upload = { width: 1080, height: 1920 };

describe("video models", () => {
	it("place a 9:16 upload centred at full height in the model's frame", () => {
		const [x, y, w, h] = sourceRect(upload, "1:1");
		expect([y, h]).toEqual([0, 1]);
		expect(w).toBeCloseTo(0.5625);
		expect(x).toBeCloseTo((1 - 0.5625) / 2);
		const wide = sourceRect({ width: 1920, height: 1080 }, "1:1");
		expect(wide[0]).toBe(0);
		expect(wide[3]).toBeCloseTo(0.5625);
	});

	it("know their 1080p frame and the shape each format asks", () => {
		expect(outputSize("1:1")).toEqual([1080, 1080]);
		expect(outputSize("4:5")).toEqual([1080, 1350]);
		expect(outputSize("16:9")).toEqual([1920, 1080]);
		expect(outputSize("21:9")).toEqual([2520, 1080]);
		// H3 Max has no 4:5: 1:1 cropped at the sides keeps the whole upload.
		const h3 = VIDEO_MODELS.find((m) => m.id.startsWith("minimax/"));
		expect(h3?.aspect).toEqual({
			portrait: "1:1",
			square: "1:1",
			youtube: "1:1",
		});
		// YouTube's video covers only the side its panel leaves: never 16:9.
		expect(VIDEO_MODELS.map((m) => [m.aspect.youtube, m.maxSeconds])).toEqual([
			["1:1", 300],
			["1:1", 60],
			["1:1", 20],
		]);
		// 1:1 keeps the whole 9:16 upload, over more than half of the frame.
		expect(sourceRect({ width: 1080, height: 1920 }, "1:1")[2]).toBeCloseTo(
			0.5625,
		);
	});

	it("ask LTX for whole 8n + 1 frames of the video's length", () => {
		expect(ltxFrames(12)).toBe(289);
		expect(ltxFrames(20)).toBe(481);
		expect(ltxFrames(30)).toBe(481);
		expect(ltxFrames(0.1)).toBe(9);
	});

	it("keep the upload where the person put it when a painted-out video replaces it", () => {
		// Fitted to the height and moved left: its left edge at 200 px.
		const fitted = { artScale: 0.3164, artX: -0.3, artY: 0 };
		const before = sourceOnCanvas(upload, youtube, fitted, [0, 0, 1, 1]);
		expect(before[3]).toBeCloseTo(1080, 0);
		const inArt = sourceRect(upload, "21:9");
		const tweaks = placeSource(
			{ width: 2520, height: 1080 },
			youtube,
			inArt,
			before,
		);
		const after = sourceOnCanvas(
			{ width: 2520, height: 1080 },
			youtube,
			tweaks,
			inArt,
		);
		// 21:9 leaves 300 px either way: as far left as the frame allows.
		expect(tweaks.artScale).toBeCloseTo(1, 2);
		expect(tweaks.artX).toBe(-0.5);
		expect(after[0]).toBeCloseTo(656 - 300, 0);
		// Within reach, exactly where it was.
		const near = sourceOnCanvas(
			upload,
			youtube,
			{ artScale: 0.3164, artX: -0.1 },
			[0, 0, 1, 1],
		);
		const placed = sourceOnCanvas(
			{ width: 2520, height: 1080 },
			youtube,
			placeSource({ width: 2520, height: 1080 }, youtube, inArt, near),
			inArt,
		);
		expect(placed[0]).toBeCloseTo(near[0], 0);
		// And back to the upload, still there.
		const back = placeSource(upload, youtube, [0, 0, 1, 1], placed);
		expect(sourceOnCanvas(upload, youtube, back, [0, 0, 1, 1])[0]).toBeCloseTo(
			near[0],
			0,
		);
	});
});
