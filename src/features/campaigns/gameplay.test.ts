import { describe, expect, it } from "vitest";
import proposal from "../../../manifests/legacy-of-dead.json";
import { manifestBody } from "../manifest/schema";
import {
	type CampaignScript,
	fallbackGameplay,
	gameplayProblems,
	pickGameplay,
	resolveGameplay,
	showsWinAmount,
} from "./script";

const manifest = manifestBody.parse(proposal);
const [first] = manifest.motion;

describe("the gameplay moment (not the script's, owner 2026-10-15)", () => {
	it("picks the best winning spin of the game's videos, fitting the win rule", () => {
		const shown = pickGameplay(manifest, true);
		expect(shown).not.toBeNull();
		if (!shown) return;
		expect(gameplayProblems(manifest, shown, true)).toEqual([]);
		const hidden = pickGameplay(manifest, false);
		if (hidden) expect(gameplayProblems(manifest, hidden, false)).toEqual([]);
	});

	it("has none without a described video", () => {
		expect(pickGameplay({ ...manifest, motion: [] })).toBeNull();
	});

	it("uses a person's pick, else an older script's, else the best spin", () => {
		const auto = pickGameplay(manifest);
		const picked = { motionFileId: first.motionFileId, start: 1, end: 4 };
		const older = {
			gameplay: { motionFileId: first.motionFileId, start: 2, end: 5 },
		} as CampaignScript;
		expect(resolveGameplay(manifest, picked, older)).toEqual({
			gameplay: picked,
			automatic: false,
		});
		expect(resolveGameplay(manifest, undefined, older)?.gameplay).toEqual(
			older.gameplay,
		);
		expect(resolveGameplay(manifest, undefined, null)).toEqual({
			gameplay: auto,
			automatic: true,
		});
		// "Back to automatic" skips the older script's moment too.
		expect(resolveGameplay(manifest, null, older)).toEqual({
			gameplay: auto,
			automatic: true,
		});
		// A pick whose video is gone falls through.
		expect(
			resolveGameplay(manifest, { ...picked, motionFileId: "gone" }, null)
				?.automatic,
		).toBe(true);
	});

	it("never blocks on a video without a win (owner, 2026-10-23)", () => {
		// No video with a fitting win: a moment of the first video still plays.
		const noWins = {
			...manifest,
			motion: manifest.motion.map((m) => ({
				...m,
				segments: m.segments.map(({ win: _w, ...s }) => s),
			})),
		};
		expect(pickGameplay(noWins)).toBeNull();
		const resolved = resolveGameplay(noWins, undefined, null);
		expect(resolved?.automatic).toBe(true);
		expect(resolved?.gameplay.end).toBeGreaterThan(
			resolved?.gameplay.start ?? 0,
		);
		// A moment with no win is a note in a market that shows wins.
		const quiet = { motionFileId: first.motionFileId, start: 0.5, end: 4 };
		expect(gameplayProblems(manifest, quiet, true)[0]).toMatch(
			/without the win count-up/,
		);
		expect(gameplayProblems(manifest, quiet, false)).toEqual([]);
	});

	it("keeps a win amount out of markets that allow none on screen", () => {
		const win = first.segments.find((s) => s.win)?.win;
		if (!win) throw new Error("no win");
		const late = {
			motionFileId: first.motionFileId,
			start: win.start - 2,
			end: win.start + 1,
		};
		expect(showsWinAmount(manifest, late)).toBe(true);
		expect(gameplayProblems(manifest, late, false)[0]).toMatch(
			/doesn't allow on screen/,
		);
		const fallback = fallbackGameplay(manifest, false);
		if (!fallback) throw new Error("no fallback");
		expect(showsWinAmount(manifest, fallback)).toBe(false);
	});
});
