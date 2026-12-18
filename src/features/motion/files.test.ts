import { describe, expect, it } from "vitest";
import {
	checkMotionName,
	expectedPartLength,
	inspectMotion,
	partCount,
} from "./files";

const bytes = (text: string, extra: number[] = []) =>
	new Uint8Array([...new TextEncoder().encode(text), ...extra]);

describe("inspectMotion", () => {
	it("recognises video, audio and After Effects headers", () => {
		expect(inspectMotion(bytes("\0\0\0\x18ftypisom"), "mp4")).toEqual({
			ok: true,
			mime: "video/mp4",
			playable: true,
		});
		expect(inspectMotion(bytes("\0\0\0\x14ftypqt  "), "mov")).toMatchObject({
			mime: "video/quicktime",
			playable: false,
		});
		expect(inspectMotion(bytes("\0\0\0\x08wide"), "mov")).toMatchObject({
			mime: "video/quicktime",
		});
		expect(
			inspectMotion(new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 1]), "webm"),
		).toMatchObject({ mime: "video/webm" });
		expect(inspectMotion(bytes("RIFF\0\0\0\0WAVEfmt "), "wav")).toMatchObject({
			mime: "audio/wav",
		});
		expect(inspectMotion(bytes("ID3\x04"), "mp3")).toMatchObject({
			mime: "audio/mpeg",
		});
		expect(inspectMotion(bytes("RIFX\0\0\0\0Egg!"), "aep")).toMatchObject({
			playable: false,
		});
	});

	it("rejects content that doesn't match the extension", () => {
		expect(inspectMotion(bytes("<html><script>"), "mp4").ok).toBe(false);
		expect(inspectMotion(bytes("RIFF\0\0\0\0WAVE"), "mp4").ok).toBe(false);
		expect(inspectMotion(bytes("\0\0\0\x18ftypisom"), "wav").ok).toBe(false);
		expect(inspectMotion(bytes("\0\0\0\x18ftypisom"), "exe").ok).toBe(false);
	});
});

describe("checkMotionName", () => {
	it("matches the extension to the kind", () => {
		expect(checkMotionName("Spin.MP4", "raw")).toEqual({
			ok: true,
			extension: "mp4",
		});
		expect(checkMotionName("theme.wav", "audio").ok).toBe(true);
		expect(checkMotionName("kit.aep", "project").ok).toBe(true);
		expect(checkMotionName("theme.wav", "hook").ok).toBe(false);
		expect(checkMotionName("clip.mp4", "audio").ok).toBe(false);
		expect(checkMotionName("notes.pdf", "raw").ok).toBe(false);
		expect(checkMotionName("noextension", "raw").ok).toBe(false);
	});
});

describe("part arithmetic", () => {
	it("gives fixed parts and a shorter last part", () => {
		expect(partCount(40, 16)).toBe(3);
		expect(partCount(32, 16)).toBe(2);
		expect(expectedPartLength(40, 16, 1)).toBe(16);
		expect(expectedPartLength(40, 16, 3)).toBe(8);
		expect(expectedPartLength(32, 16, 2)).toBe(16);
		expect(expectedPartLength(40, 16, 0)).toBeNull();
		expect(expectedPartLength(40, 16, 4)).toBeNull();
		expect(expectedPartLength(40, 16, 1.5)).toBeNull();
	});
});
