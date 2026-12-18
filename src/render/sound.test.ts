import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { checkSpec, type SlotCatalog, specTimeline } from "./built-slot/index";
import type { BuiltGame } from "./built-slot/scene";
import { legacyOfDeadDkOsmm } from "./fixtures/legacy-of-dead-dk-osmm";
import {
	gameplayEvents,
	MAX_SOUNDS_AT_ONCE,
	musicSections,
	PLAYER_AUDIO_TAGS,
	type RenderSound,
	SFX_ROLES,
	soundCues,
	soundPlays,
	soundTimeline,
} from "./sound";
import { FPS, type RenderProps } from "./types";

const audio = (name: string, seconds = 1) => ({ url: `${name}.mp3`, seconds });
const fullSound: RenderSound = {
	music: audio("music", 12),
	fx: Object.fromEntries(SFX_ROLES.map((r) => [r, audio(r, 2)])),
	voice: audio("voice"),
};
const base = legacyOfDeadDkOsmm("/files").reels;
const withSound = (props: RenderProps, sound = fullSound): RenderProps => ({
	...props,
	sound,
});
const at = (cues: ReturnType<typeof soundCues>, sound: string) =>
	cues.filter((c) => c.sound === sound).map((c) => Number(c.at.toFixed(3)));

describe("sound cues", () => {
	it("are silent without the campaign's sound", () => {
		expect(soundCues(base)).toEqual([]);
		expect(soundCues({ ...base, sound: null })).toEqual([]);
	});

	it("follow the video's cuts", () => {
		const props = withSound(base);
		const { cut1, cut2, total } = soundTimeline(props);
		// A 2.5 s hook, 4.9 s of footage, the 4 s packshot.
		expect([cut1, cut2, total]).toEqual([2.5, 7.4, 11.4]);
		const cues = soundCues(props);
		expect(at(cues, "music")).toEqual([0]);
		expect(cues.find((c) => c.sound === "music")?.seconds).toBe(total);
		expect(at(cues, "whoosh")).toEqual([2.2, 7.1]);
		// A riser under the head's glow into the cut, a low impact as the slot lands.
		expect(at(cues, "riser")).toEqual([1.767, 6.9]);
		expect(at(cues, "impact")).toEqual([2.5]);
		// The world's ambience under everything.
		expect(at(cues, "ambience")).toEqual([0]);
		expect(cues.find((c) => c.sound === "ambience")?.seconds).toBe(total);
		expect(at(cues, "logo_in")).toEqual([7.4]);
		// The opening copy springs in at frame 14, the closing copy 10 frames in.
		expect(at(cues, "copy_in")).toEqual([0.467, 7.733]);
		expect(cues.find((c) => c.sound === "hook_action")?.seconds).toBe(2.5);
	});

	it("put the footage's win on the popup: the count-up builds, the amount lands with the hit", () => {
		const cues = soundCues(withSound(base));
		// The win starts 2.267 s into the footage; the popup counts up 1.4 s.
		expect(at(cues, "win_build")).toEqual([4.767]);
		expect(at(cues, "win_hit")).toEqual([6.167]);
		expect(at(cues, "coins")).toEqual([6.167]);
	});

	it("land reel stops on the described events, in video time", () => {
		const props = withSound({
			...base,
			footage: {
				...base.footage,
				events: { spinStart: 3.5, reelStops: [4.4, 4.7, 5.0] },
			},
		});
		const cues = soundCues(props);
		// The spin started before the moment: its bed starts with the slot
		// and runs until the last reel stops.
		expect(at(cues, "reel_spin")).toEqual([2.5]);
		expect(cues.find((c) => c.sound === "reel_spin")?.seconds).toBeCloseTo(1.1);
		expect(at(cues, "reel_stop")).toEqual([3, 3.3, 3.6]);
		// The winning combination lights up after the last reel.
		expect(at(cues, "win_small")).toEqual([3.7]);
	});

	it("loop the count-up for as long as the popup counts", () => {
		const cue = soundCues(withSound(base)).find((c) => c.sound === "win_build");
		expect(cue?.seconds).toBeCloseTo(1.4);
		expect(cue?.loopEvery).toBe(2);
	});

	it("give footage without described events a short spin bed before the win", () => {
		const events = gameplayEvents(withSound(base));
		expect(events.spins).toHaveLength(1);
		expect(events.spins[0].from).toBeCloseTo(2.75);
		expect(events.spins[0].to).toBeLessThan(events.big?.at ?? 0);
	});

	it("leave out sounds the campaign hasn't got, and the voice unless it is on", () => {
		const cues = soundCues(
			withSound(base, {
				music: null,
				fx: { win_hit: audio("hit") },
				voice: null,
			}),
		);
		expect(cues.map((c) => c.sound)).toEqual(["win_hit"]);
	});

	it("say the win title as the big win shows", () => {
		const cues = soundCues(withSound(base));
		expect(at(cues, "voice")).toEqual([4.917]);
	});

	it("end each one-shot with its file, never hold it until the video ends", () => {
		const props = withSound(base);
		const end = Math.round(soundTimeline(props).total * FPS);
		const stops = soundPlays(props).filter((p) => p.cue.sound === "reel_stop");
		expect(stops.length).toBeGreaterThan(0);
		// The effects' files are 2 s long.
		for (const p of stops)
			expect(p.stop).toBe(Math.min(end, p.start + 2 * FPS));
	});

	it("never play more sounds at once than the preview has room for", () => {
		const props = withSound({
			...base,
			footage: {
				...base.footage,
				events: {
					spinStart: 2.6,
					reelStops: Array.from({ length: 40 }, (_, i) => 2.7 + i * 0.05),
				},
			},
		});
		const plays = soundPlays(props);
		const busiest = Math.max(
			...plays.map(
				(p) =>
					plays.filter((q) => q.start <= p.start && q.stop > p.start).length,
			),
		);
		expect(busiest).toBe(MAX_SOUNDS_AT_ONCE);
		expect(PLAYER_AUDIO_TAGS).toBeGreaterThanOrEqual(2 * MAX_SOUNDS_AT_ONCE);
		// The music starts first and is never the one left out.
		expect(plays.filter((p) => p.cue.sound === "music")).toHaveLength(1);
	});

	it("never start a sound after the video ends", () => {
		const cues = soundCues(withSound(base));
		const { total } = soundTimeline(withSound(base));
		expect(cues.every((c) => c.at >= 0 && c.at < total)).toBe(true);
	});
});

describe("built slot cues", () => {
	const fixture = (slug: string) => {
		const raw = JSON.parse(
			readFileSync(
				join(import.meta.dirname, "built-slot", "fixtures", `${slug}.json`),
				"utf8",
			),
		) as { catalog: SlotCatalog; spec: unknown };
		return checkSpec(raw.spec, raw.catalog).spec;
	};
	const builtProps = (slug: string) => {
		const spec = fixture(slug);
		return {
			spec,
			props: withSound({
				...base,
				footage: {
					...base.footage,
					built: {
						game: {} as BuiltGame,
						spec,
						seconds: specTimeline(spec).dur,
					},
				},
			}),
		};
	};

	it("spin, stop each reel and land the big win on the slot's own timeline", () => {
		for (const slug of ["20-super-hot", "le-bandit", "sweet-bonanza-1000"]) {
			const { spec, props } = builtProps(slug);
			const { cut1, cut2 } = soundTimeline(props);
			const events = gameplayEvents(props);
			expect(events.spins).toHaveLength(spec.spins.length);
			for (const s of events.spins) {
				expect(s.from).toBeGreaterThanOrEqual(cut1);
				expect(s.to).toBeLessThanOrEqual(cut2);
				for (const t of s.stops) {
					expect(t).toBeGreaterThan(s.from);
					expect(t).toBeLessThanOrEqual(s.to + 1e-6);
				}
			}
			const phases = specTimeline(spec).phases;
			const show = phases.find((p) => p.kind === "show");
			if (spec.win.show && show)
				expect(events.big?.at).toBeCloseTo(cut1 + show.t0);
			const cues = soundCues(props);
			expect(at(cues, "win_hit").length).toBe(events.big ? 1 : 0);
			// Every winning spin lights up with a sound.
			const winning = events.spins.filter((s) => s.win !== null);
			expect(at(cues, "win_small").length).toBe(winning.length);
		}
	});

	it("slam the win phrase, throw the coins with the slot's coin effect and count the amount up", () => {
		const { spec, props } = builtProps("le-bandit");
		const { cut1 } = soundTimeline(props);
		const show = specTimeline(spec).phases.find((p) => p.kind === "show");
		if (!show) throw new Error("le-bandit has a win screen");
		const cues = soundCues(props);
		expect(spec.win.title).toBe("EPIC WIN");
		expect(at(cues, "win_title")).toEqual([
			Number((cut1 + show.t0 + 0.05).toFixed(3)),
		]);
		// The fixture's coin effect starts at show+0.05.
		expect(at(cues, "coins")).toEqual([
			Number((cut1 + show.t0 + 0.05).toFixed(3)),
		]);
		const build = cues.find((c) => c.sound === "win_build");
		expect(build?.seconds).toBeCloseTo(spec.win.countUp, 1);
		expect(at(cues, "win_hit")).toEqual([
			Number(((build?.at ?? 0) + (build?.seconds ?? 0)).toFixed(3)),
		]);
		// Its flash hits, its sparkles shimmer, Smokey comes in with a sound.
		expect(at(cues, "sparkle")).toHaveLength(1);
		expect(at(cues, "character")).toHaveLength(1);
	});

	it("drop symbols instead of spinning reels in tumble and cluster slots", () => {
		const { spec, props } = builtProps("sweet-bonanza-1000");
		if (spec.reels.mode !== "tumble" && spec.reels.mode !== "cluster") return;
		const cues = soundCues(props);
		expect(at(cues, "reel_spin")).toEqual([]);
		expect(at(cues, "tumble").length).toBe(spec.spins.length);
		// Each drop lands in a few heavy hits, not one.
		expect(at(cues, "reel_stop").length).toBeGreaterThanOrEqual(
			3 * spec.spins.length,
		);
	});
});

describe("music sections", () => {
	it("follow the hook, the build to the win, the win and the closing shot", () => {
		expect(musicSections({ cut1: 3.2, cut2: 12, total: 16, win: 8 })).toEqual([
			{ name: "intro", seconds: 3.2 },
			{ name: "build", seconds: 4.8 },
			{ name: "win", seconds: 4 },
			{ name: "outro", seconds: 4 },
		]);
	});

	it("join sections shorter than the model's 3 seconds to a neighbour", () => {
		const sections = musicSections({
			cut1: 2.5,
			cut2: 7.4,
			total: 11.4,
			win: 4.8,
		});
		expect(sections.every((s) => s.seconds >= 3)).toBe(true);
		expect(sections.reduce((sum, s) => sum + s.seconds, 0)).toBeCloseTo(11.4);
	});

	it("have no win section without a win", () => {
		const sections = musicSections({ cut1: 3, cut2: 9, total: 13, win: null });
		expect(sections.map((s) => s.name)).toEqual(["intro", "build", "outro"]);
	});
});
