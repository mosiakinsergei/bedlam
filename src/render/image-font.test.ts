import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
	imageFont,
	parseImageFont,
	placeGlyphs,
	registerImageFont,
} from "./image-font";

// A, a and B with pictures at 100 px per em, a space, and "AB" kerned -100.
const tiny = new Uint8Array(
	readFileSync(new URL("./fixtures/tiny-image-font.ttf", import.meta.url)),
);

describe("parseImageFont", () => {
	it("reads the strike's pictures, advances, cmap and kerning", () => {
		const font = parseImageFont(tiny);
		expect(font).not.toBeNull();
		if (!font) return;
		expect(font.upem).toBe(1000);
		expect(font.ppem).toBe(100);
		expect([font.ascent, font.descent]).toEqual([900, 250]);
		const a = font.cmap.get(0x41) as number;
		const b = font.cmap.get(0x42) as number;
		expect(font.cmap.get(0x61)).toBe(a);
		expect(font.advances[a]).toBe(600);
		expect(font.kern.get(a * 65536 + b)).toBe(-100);
		expect(font.images.get(a)).toMatchObject({
			x: -5,
			y: -2,
			width: 60,
			height: 70,
		});
		expect(font.images.has(font.cmap.get(0x20) as number)).toBe(false);
	});

	it("ignores fonts without pictures", () => {
		const plain = new Uint8Array(12);
		plain.set([0, 1, 0, 0]);
		expect(parseImageFont(plain)).toBeNull();
		expect(registerImageFont("plain", plain)).toBe(false);
		expect(imageFont("plain")).toBeNull();
	});
});

describe("placeGlyphs", () => {
	it("advances the pen like the browser: advance, kerning, spacing", () => {
		expect(registerImageFont("tiny", tiny)).toBe(true);
		const font = imageFont("tiny");
		if (!font) throw new Error("not registered");
		// The capitals' top is the "H" picture's; this set has none.
		expect(font.cap).toBe(0.7);
		const placed = placeGlyphs(font, "aB A?", 0.01);
		expect(placed.map((g) => Number(g.width.toFixed(3)))).toEqual([
			0.51, 0.51, 0.26, 0.61, 0.01,
		]);
		expect(placed.map((g) => g.known)).toEqual([true, true, true, true, false]);
		expect(placed[0].glyph).toMatchObject({
			left: -0.05,
			bottom: -0.02,
			width: 0.6,
			height: 0.7,
		});
		expect(placed[2].glyph).toBeNull();
	});
});
