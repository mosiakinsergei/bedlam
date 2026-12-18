import { describe, expect, it } from "vitest";
import { box, concat, tinyMp4 } from "../../../test/mp4";
import { probeMp4 } from "./mp4";

describe("probeMp4", () => {
	it("reads the size and length", () => {
		expect(probeMp4(tinyMp4(1920, 1080, 3.6))).toEqual({
			width: 1920,
			height: 1080,
			seconds: 3.6,
		});
	});

	it("finds moov after the media data", () => {
		const file = tinyMp4(1280, 720, 5);
		const moved = concat(box("mdat", new Uint8Array(64)), file);
		expect(probeMp4(moved)?.width).toBe(1280);
	});

	it("gives null for anything else", () => {
		expect(probeMp4(new TextEncoder().encode("<html>nope</html>"))).toBeNull();
		expect(probeMp4(new Uint8Array(0))).toBeNull();
	});
});
