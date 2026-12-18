import { describe, expect, it } from "vitest";
import type { SoundBrief } from "#/features/campaigns/sound";
import { musicChunks, musicLines } from "./campaign-sounds.server";

describe("the music plan", () => {
	it("keeps every line within the music plan's 200 characters", () => {
		const long =
			"Open with a low, stormy orchestral pulse beneath the hook; plucked lyre and breathy aulos hints, muted frame-drum thuds, and tense strings. Build sharply as Zeus drives the bolt forward into the reels.";
		const brief = {
			music: {
				sections: { intro: long, build: long, win: long, outro: long },
				styles: ["epic"],
				avoid: [],
			},
		} as unknown as SoundBrief;
		const chunks = musicChunks(brief, {
			cut1: 4.2,
			cut2: 11,
			total: 15.7,
			win: 8.6,
		});
		for (const [i, chunk] of chunks.entries()) {
			const lines = chunk.text.split("\n");
			expect(lines[0]).toMatch(/^\[/);
			expect(lines.every((l) => l.length <= 200)).toBe(true);
			// The first section starts at full energy (an ad has no quiet intro).
			const body = i === 0 ? lines.slice(2) : lines.slice(1);
			if (i === 0) expect(lines[1]).toMatch(/full energy/);
			expect(body.join(" ")).toBe(`{instrumental: ${long}}`);
		}
	});

	it("cuts a word longer than a line", () => {
		expect(musicLines("a".repeat(500)).every((l) => l.length <= 200)).toBe(
			true,
		);
	});
});
