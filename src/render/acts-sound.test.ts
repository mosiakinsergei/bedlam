import { describe, expect, it } from "vitest";
import { actsCues, actsSoundPlays, actsSoundTimeline } from "./acts-sound";
import type { ActsAdProps } from "./acts-timing";
import { FPS } from "./types";

const act = (
	id: string,
	transition: ActsAdProps["acts"][number]["transition"],
) => ({
	id,
	seconds: 2,
	media: { kind: "image" as const, url: "/x.png" },
	transition,
});
const text = (at: number, words = "Live") => ({
	id: `t${at}`,
	copy: [words, ""] as [string, string],
	offer: null,
	tweaks: { textX: 0, textY: 0, textSize: 1 },
	timing: {
		in: at,
		out: null,
		inAnim: "pop" as const,
		outAnim: "fade" as const,
	},
});
const video = {
	acts: [act("a", "whip"), act("b", "dip"), act("c", "burst")],
	closing: {
		seconds: 3,
		background: null,
		logo: { url: "/l.png", width: 1, height: 1 },
	},
	texts: [text(2), text(4, " ")],
};

describe("the sound of a video in acts", () => {
	it("follows the cut: a sound on each transition, the copy and the logo", () => {
		expect(actsSoundTimeline(video)).toEqual({
			starts: [0, 2, 4],
			closing: 6,
			total: 9,
		});
		const cues = actsCues(video);
		const at = (sound: string) =>
			cues
				.filter((c) => c.sound === sound)
				.map((c) => Math.round(c.at * 100) / 100);
		// Music under everything, the studio's room under the acts only.
		expect(cues[0]).toMatchObject({ sound: "music", at: 0, seconds: 9 });
		expect(cues.find((c) => c.sound === "ambience")).toMatchObject({
			at: 0,
			seconds: 6,
		});
		// The whip pan whooshes into its cut at 2 s.
		expect(at("whoosh")).toEqual([1.73]);
		// The dip to black rises into its cut at 4 s and lands after it.
		expect(at("impact")).toEqual([4.27]);
		// The burst into the closing at 6 s, then its shower.
		expect(at("burst")).toEqual([5.73]);
		expect(at("coins")).toEqual([6]);
		expect(at("riser")).toEqual([3.2, 5]);
		// Only copy with words makes a sound coming in.
		expect(at("copy_in")).toEqual([2]);
		expect(at("logo_in")).toEqual([6.05]);
	});

	it("plays only the files the campaign has, and nothing when sound is off", () => {
		expect(actsSoundPlays({ ...video, sound: null })).toEqual([]);
		const plays = actsSoundPlays({
			...video,
			sound: {
				music: { url: "/m.wav", seconds: 20 },
				fx: { whoosh: { url: "/w.wav", seconds: 0.6 } },
				voice: null,
			},
		});
		expect(plays.map((p) => p.cue.sound)).toEqual(["music", "whoosh"]);
		// The music ends with the video.
		expect(plays[0].until).toBe(9 * FPS);
	});

	it("without a logo the closing has no logo sound", () => {
		const cues = actsCues({
			...video,
			closing: { ...video.closing, logo: null },
		});
		expect(cues.some((c) => c.sound === "logo_in")).toBe(false);
	});
});
