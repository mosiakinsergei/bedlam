import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { padPng, pngHeader, shrinkPng } from "./png";

async function png(
	width: number,
	height: number,
	channels: 3 | 4,
	pixel: (x: number, y: number) => number[],
) {
	const raw = new Uint8Array(width * height * channels);
	for (let y = 0; y < height; y++)
		for (let x = 0; x < width; x++)
			raw.set(pixel(x, y), (y * width + x) * channels);
	return new Uint8Array(
		await sharp(raw, { raw: { width, height, channels } }).png().toBuffer(),
	);
}

describe("shrinkPng", () => {
	it("shrinks a tall image to its long side, keeping the shape", async () => {
		const tall = await png(300, 900, 4, () => [255, 0, 0, 255]);
		const small = await shrinkPng(tall, 300);
		expect(small).toMatchObject({ width: 100, height: 300 });
		const back = await sharp(Buffer.from(small?.bytes ?? []))
			.raw()
			.toBuffer({
				resolveWithObject: true,
			});
		expect(back.info).toMatchObject({ width: 100, height: 300, channels: 4 });
		expect([...back.data.subarray(0, 4)]).toEqual([255, 0, 0, 255]);
	});

	it("averages with alpha, so transparent pixels don't darken edges", async () => {
		// Left half opaque red, right half fully transparent black.
		const half = await png(4, 2, 4, (x) =>
			x < 2 ? [255, 0, 0, 255] : [0, 0, 0, 0],
		);
		const small = await shrinkPng(half, 1);
		const back = await sharp(Buffer.from(small?.bytes ?? []))
			.raw()
			.toBuffer();
		// One pixel: red at half opacity, not a dark red.
		expect([...back.subarray(0, 4)]).toEqual([255, 0, 0, 128]);
	});

	it("reads RGB images too, and leaves small ones alone", async () => {
		const rgb = await png(64, 32, 3, () => [10, 200, 30]);
		const small = await shrinkPng(rgb, 16);
		expect(small && pngHeader(small.bytes)).toMatchObject({
			width: 16,
			height: 8,
			channels: 4,
		});
		expect(await shrinkPng(rgb, 64)).toBeNull();
		expect(
			await shrinkPng(new TextEncoder().encode("not a png"), 16),
		).toBeNull();
	});
});

describe("padPng", () => {
	it("centres a small image in a transparent margin, unscaled", async () => {
		const fish = await png(225, 258, 3, () => [0, 128, 255]);
		const padded = await padPng(fish, 300);
		expect(padded).toMatchObject({ width: 300, height: 300 });
		const back = await sharp(Buffer.from(padded?.bytes ?? []))
			.raw()
			.toBuffer({ resolveWithObject: true });
		expect(back.info).toMatchObject({ width: 300, height: 300, channels: 4 });
		const at = (x: number, y: number) => [
			...back.data.subarray((y * 300 + x) * 4, (y * 300 + x) * 4 + 4),
		];
		// 37 px of margin on the left, 21 on top; the image's own pixels after.
		expect(at(36, 150)).toEqual([0, 0, 0, 0]);
		expect(at(37, 21)).toEqual([0, 128, 255, 255]);
		expect(at(150, 20)).toEqual([0, 0, 0, 0]);
	});

	it("leaves an image that is large enough", async () => {
		expect(await padPng(await png(300, 400, 4, () => [1, 2, 3, 4]), 300)).toBe(
			null,
		);
	});
});
