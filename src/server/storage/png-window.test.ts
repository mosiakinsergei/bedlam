import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { hasEmptyWindow } from "./png-window";

/** A 300x200 RGBA frame: an opaque border, and a window that is see-through or filled. */
async function frame(window: "empty" | "filled") {
	const width = 300;
	const height = 200;
	const pixels = new Uint8Array(width * height * 4);
	for (let y = 0; y < height; y++)
		for (let x = 0; x < width; x++) {
			const border = x < 40 || x >= 260 || y < 30 || y >= 170;
			const i = (y * width + x) * 4;
			pixels.set([200, 120, 240, border || window === "filled" ? 255 : 0], i);
		}
	return new Uint8Array(
		await sharp(pixels, { raw: { width, height, channels: 4 } })
			.png()
			.toBuffer(),
	);
}

describe("hasEmptyWindow", () => {
	it("tells an empty reel frame from one with a picture inside", async () => {
		expect(await hasEmptyWindow(await frame("empty"))).toBe(true);
		expect(await hasEmptyWindow(await frame("filled"))).toBe(false);
	});

	it("gives null for images without transparency or that aren't PNGs", async () => {
		const opaque = new Uint8Array(
			await sharp({
				create: { width: 40, height: 30, channels: 3, background: "#fff" },
			})
				.png()
				.toBuffer(),
		);
		expect(await hasEmptyWindow(opaque)).toBeNull();
		expect(await hasEmptyWindow(new TextEncoder().encode("GIF89a"))).toBeNull();
	});
});
