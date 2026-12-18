import { describe, expect, it } from "vitest";
import { activeLevel, channelsOf, normalizePcm, SAMPLE_RATE } from "./loudness";

/** A tone of `amplitude` for `seconds`, padded with silence, as 16-bit PCM. */
function pcm(amplitude: number, seconds: number, channels = 2, silence = 0) {
	const frames = Math.round((seconds + silence) * SAMPLE_RATE);
	const tone = Math.round(seconds * SAMPLE_RATE);
	const out = new Uint8Array(frames * channels * 2);
	const view = new DataView(out.buffer);
	for (let f = 0; f < frames; f++)
		for (let c = 0; c < channels; c++)
			view.setInt16(
				(f * channels + c) * 2,
				f < tone
					? Math.round(
							Math.sin((2 * Math.PI * 440 * f) / SAMPLE_RATE) *
								amplitude *
								32767,
						)
					: 0,
				true,
			);
	return out;
}

/** The WAV's samples back as -1..1. */
function decode(wav: Uint8Array) {
	const view = new DataView(wav.buffer, wav.byteOffset);
	const out = new Float32Array((wav.byteLength - 44) / 2);
	for (let i = 0; i < out.length; i++)
		out[i] = view.getInt16(44 + i * 2, true) / 32768;
	return out;
}

describe("loudness matching", () => {
	it("tells stereo from mono by the length asked for", () => {
		expect(channelsOf(176400, 1)).toBe(2);
		expect(channelsOf(88200, 1)).toBe(1);
		expect(channelsOf(1000, null)).toBe(1);
	});

	it("raises a near-silent sound and lowers a loud one to the same level", () => {
		const quiet = normalizePcm(pcm(0.002, 1), 2, -17);
		const loud = normalizePcm(pcm(0.6, 1), 2, -17);
		expect(quiet.levelDb).toBeCloseTo(-57, 0);
		expect(quiet.gainDb).toBeCloseTo(36, 0);
		expect(loud.gainDb).toBeLessThan(0);
		expect(activeLevel(decode(loud.wav), 2)).toBeCloseTo(-17, 0);
	});

	it("judges a short hit by the hit, not the silence around it", () => {
		const hit = normalizePcm(pcm(0.05, 0.2, 2, 2.8), 2, -17);
		expect(activeLevel(decode(hit.wav), 2)).toBeCloseTo(-17, 0);
	});

	it("never clips", () => {
		const out = decode(normalizePcm(pcm(0.9, 1), 2, -3).wav);
		expect(Math.max(...out.map(Math.abs))).toBeLessThanOrEqual(1);
	});

	it("writes a WAV header for the channels and rate", () => {
		const { wav } = normalizePcm(pcm(0.1, 0.1, 1), 1, -17);
		const view = new DataView(wav.buffer);
		expect(new TextDecoder().decode(wav.subarray(0, 4))).toBe("RIFF");
		expect(view.getUint16(22, true)).toBe(1);
		expect(view.getUint32(24, true)).toBe(SAMPLE_RATE);
	});
});
