import { describe, expect, it } from "vitest";
import proposal from "../../../manifests/legacy-of-dead.json";
import {
	gameplayProblems,
	suggestGameplay,
	winSegment,
} from "../campaigns/script";
import { manifestBody } from "../manifest/schema";
import {
	describeWinLimit,
	showsWin,
	suggestWinAmount,
	winAmountProblem,
} from "./win-limits";

const sweden = { showsWin: true, min: 900, max: 1000 };
const dkOrganic = { showsWin: true, min: null, max: 100 };
const dkPaid = { showsWin: false, min: null, max: null };

describe("win limits", () => {
	it("checks amounts against the rule", () => {
		expect(winAmountProblem(sweden, 950)).toBeNull();
		expect(winAmountProblem(sweden, 899)).toContain("at least 900");
		expect(winAmountProblem(sweden, 1001)).toContain("at most 1000");
		expect(winAmountProblem(dkOrganic, 100)).toBeNull();
		expect(winAmountProblem(dkOrganic, 1000, "Denmark")).toBe(
			"Denmark allows a win of at most 100 on screen.",
		);
		expect(winAmountProblem(dkPaid, 5000)).toBeNull();
		expect(winAmountProblem(null, 5000)).toBeNull();
	});

	it("describes rules and whether a win shows", () => {
		expect(describeWinLimit(sweden)).toBe("900-1000");
		expect(describeWinLimit(dkOrganic)).toBe("up to 100");
		expect(describeWinLimit(dkPaid)).toBe("no win shown");
		expect(describeWinLimit(null)).toBe("no rule yet");
		expect(showsWin(dkPaid)).toBe(false);
		expect(showsWin(null)).toBe(true);
	});

	it("suggests a natural amount inside the rule", () => {
		expect(suggestWinAmount(sweden, 0.47)).toBe(947);
		for (const seed of [0, 0.31, 0.999, 1])
			expect(
				winAmountProblem(sweden, suggestWinAmount(sweden, seed)),
			).toBeNull();
		expect(suggestWinAmount(dkOrganic, 0.5)).toBe(100);
	});
});

describe("gameplay where no win may show", () => {
	const manifest = manifestBody.parse(proposal);
	const motion = manifest.motion[0];
	const winStart = motion.segments[0].win?.start ?? 0;
	const gameplay = {
		motionFileId: motion.motionFileId,
		start: winStart - 3,
		end: winStart,
		reason: "Reels land.",
	};

	it("shows the reels landing on the win, then ends before the amount", () => {
		const reelsStop = motion.segments[0].events.reels_stop;
		expect(winSegment(manifest, gameplay, false)).not.toBeNull();
		expect(winSegment(manifest, gameplay, true)).toBeNull();
		const withWin = { ...gameplay, end: winStart + 2.5 };
		expect(winSegment(manifest, withWin, false)).toBeNull();
		expect(winSegment(manifest, withWin, true)).not.toBeNull();
		// Ending before the reels land hides the winning combination.
		const tooEarly = { ...gameplay, end: reelsStop - 0.2 };
		expect(winSegment(manifest, tooEarly, false)).toBeNull();
		// A spin without a win shows no winning combination at all.
		const losing = manifest.motion
			.flatMap((m) => m.segments.map((s) => ({ m, s })))
			.find(({ s }) => !s.win);
		if (losing)
			expect(
				winSegment(
					manifest,
					{
						motionFileId: losing.m.motionFileId,
						start: losing.s.start,
						end: losing.s.end,
						reason: "",
					},
					false,
				),
			).toBeNull();
	});

	it("accepts a win tail of exactly the minimum despite float error", () => {
		const exact = {
			motionFileId: "m",
			start: 8,
			end: 12.1,
			reason: "Win.",
		};
		const halloween = {
			...manifest,
			motion: [
				{
					...motion,
					motionFileId: "m",
					duration: 26.7,
					segments: [
						{
							...motion.segments[0],
							start: 7.7,
							end: 12.5,
							win: { ...motion.segments[0].win!, start: 9.9 },
						},
					],
				},
			],
		};
		expect(12.1 - 9.9).toBeLessThan(2.2);
		expect(winSegment(halloween, exact, true)).not.toBeNull();
		expect(winSegment(halloween, { ...exact, end: 12.09 }, true)).toBeNull();
	});

	it("suggests a range from a spin that fits", () => {
		const spin = (
			start: number,
			end: number,
			stop: number,
			quality: number,
			win?: number,
		) => ({
			...motion.segments[0],
			start,
			end,
			quality,
			events: {
				...motion.segments[0].events,
				spin_start: start + 0.3,
				reel_stops: [stop],
				reels_stop: stop,
				still_grid: [stop, stop + 0.1] as [number, number],
			},
			win:
				win === undefined
					? undefined
					: { ...motion.segments[0].win!, start: win },
		});
		// Sugar Rush 1000: short spins, and only the last win leaves 2.2 s.
		const sugarRush = {
			...manifest,
			motion: [
				{
					...motion,
					motionFileId: "m",
					duration: 19.6,
					segments: [
						spin(3.2, 5.3, 4.2, 3, 4.3),
						spin(5.9, 7.9, 7, 4, 7.1),
						spin(7.7, 9.3, 8.7, 1),
						spin(9.8, 16.5, 10.8, 5, 11.4),
					],
				},
			],
		};
		const fit = suggestGameplay(sugarRush, "m", true);
		expect(fit).toMatchObject({ start: 10.1, end: 14.6 });
		expect(fit?.segment.start).toBe(9.8);
		// Without the win on screen no spin runs 2.5 s before its win, so the
		// clip leads in with the losing spin before, after the last win shown.
		const noWin = suggestGameplay(sugarRush, "m", false);
		expect(noWin).toMatchObject({ start: 8.9, end: 11.4 });
		expect(noWin?.segment.start).toBe(9.8);
		// Not while an earlier spin's win is still on screen.
		const crowded = {
			...sugarRush,
			motion: [
				{
					...sugarRush.motion[0],
					segments: [
						spin(3.2, 9.5, 8.5, 3, 8.6),
						spin(9.8, 16.5, 10.8, 5, 11.4),
					],
				},
			],
		};
		// The better spin can't lead in past it: only the first one fits.
		expect(suggestGameplay(crowded, "m", false)?.segment.start).toBe(3.2);
		const across = { motionFileId: "m", start: 8.9, end: 11.4, reason: "" };
		expect(winSegment(crowded, across, false)).toBeNull();
		expect(winSegment(sugarRush, across, false)).not.toBeNull();
	});

	it("finds a no-win moment in Sugar Rush's quick spins (owner, 2026-10-23)", () => {
		const event = (spin: number, stop: number, win?: number) => ({
			...motion.segments[0],
			start: spin - 0.3,
			end: (win ?? stop) + 1.5,
			quality: win === undefined ? 2 : 5,
			events: {
				...motion.segments[0].events,
				spin_start: spin,
				reel_stops: [stop],
				reels_stop: stop,
				still_grid: [stop, stop + 0.1] as [number, number],
			},
			win:
				win === undefined
					? undefined
					: { ...motion.segments[0].win!, start: win, count_end: win + 0.9 },
		});
		// The described video of the Denmark PSMM campaign, its spins as listed.
		const video = {
			...manifest,
			motion: [
				{
					...motion,
					motionFileId: "dae1",
					duration: 30,
					segments: [
						{ ...event(10.1, 10.8, 11), quality: 3 },
						{ ...event(12.2, 12.9, 13), quality: 4 },
						{ ...event(15.6, 16.3), end: 17 },
						{ ...event(18, 18.7), end: 19.8 },
						event(19.6, 20.3, 20.4),
					],
				},
			],
		};
		expect(suggestGameplay(video, "dae1", false)).toMatchObject({
			start: 17.9,
			end: 20.4,
		});
	});

	it("explains the rule in gameplay problems", () => {
		const script = {
			schema: 1 as const,
			language: "da",
			concept: "Test.",
			hook: {
				character: {
					source: "asset" as const,
					assetId:
						manifest.assets.find((a) => a.role === "character")?.assetId ?? "",
				},
				action: "Turns.",
				videoPrompt: "Turns fast.",
				seconds: 5,
				headline: ["Find dit nye", "favorit-spin!"] as [string, string],
			},
			gameplay: { ...gameplay, end: winStart + 2.5 },
			packshot: { headline: ["Spil", "Legacy of Dead"] as [string, string] },
			textTreatment: "Glare.",
		};
		expect(script.gameplay.end).toBe(winStart + 2.5);
		const problems = gameplayProblems(
			manifest,
			{ ...gameplay, end: winStart + 2.5 },
			false,
		).join(" ");
		expect(problems).toContain("stop before the amount appears");
		expect(problems).toMatch(/[\d.]+–[\d.]+ s would work\./);
	});
});
