import { describe, expect, it } from "vitest";
import { campaignProgress, type ProgressFacts } from "./progress";

const now = Date.parse("2026-10-15T17:00:00.000Z");
const none: ProgressFacts = {
	hasScript: false,
	staticOnly: false,
	opening: false,
	clip: false,
	clipsDone: 0,
	clipsFailed: 0,
	jobsBusySince: null,
	slotPicked: false,
	slotBuilt: false,
	slots: 0,
	slotsDone: 0,
	slotsFailed: 0,
	slotsBusySince: null,
	videosRendered: false,
	videosFailed: 0,
	videosBusySince: null,
	art: false,
	staticRendered: false,
	staticFailed: 0,
	staticBusySince: null,
};
const progress = (f: Partial<ProgressFacts>) =>
	campaignProgress({ ...none, ...f }, now);

describe("campaign progress", () => {
	it("names the next step of a video campaign", () => {
		expect(progress({}).label).toBe("Write the script");
		// No approval step (owner, 2026-10-23): a written script is enough.
		const scripted = { hasScript: true, slots: 4 };
		expect(progress(scripted).label).toBe("Pick the opening shot");
		expect(progress(scripted).steps.map((s) => s.id)).not.toContain("approve");
		expect(progress({ ...scripted, opening: true }).label).toBe(
			"Animate the hook",
		);
		const p = progress({ ...scripted, opening: true, clip: true });
		expect(p.label).toBe("Pick a slot take");
		expect(p.doneCount).toBe(3);
		expect(p.steps).toHaveLength(5);
	});

	it("needs a person's slot take, not the automatic one, to be finished", () => {
		const rendered = {
			hasScript: true,
			opening: true,
			clip: true,
			slots: 4,
			slotsDone: 4,
			videosRendered: true,
		};
		expect(progress(rendered).label).toBe("Pick a slot take");
		const done = progress({ ...rendered, slotPicked: true });
		expect(done.next).toBeNull();
		expect(done.label).toBe("Videos ready");
	});

	it("has no slot take to pick when the slot is built from game art", () => {
		const built = {
			hasScript: true,
			opening: true,
			clip: true,
			slotBuilt: true,
			// Takes made before switching to the built slot, one failed.
			slots: 4,
			slotsFailed: 4,
		};
		expect(progress(built).steps.map((s) => s.id)).not.toContain("slot");
		expect(progress(built).label).toBe("Render the videos");
		expect(progress(built).flags).toEqual([]);
		const done = progress({ ...built, videosRendered: true });
		expect(done.next).toBeNull();
		expect(done.label).toBe("Videos ready");
		expect(done.doneCount).toBe(4);
	});

	it("skips the slot step for videos rendered before slot production", () => {
		const p = progress({
			hasScript: true,
			opening: true,
			clip: true,
			videosRendered: true,
		});
		expect(p.steps.map((s) => s.id)).not.toContain("slot");
		expect(p.label).toBe("Videos ready");
	});

	it("has two steps for a static-only campaign", () => {
		const p = progress({ staticOnly: true, art: true });
		expect(p.kind).toBe("static");
		expect(p.steps.map((s) => s.id)).toEqual(["art", "files"]);
		expect(p.label).toBe("Render the files");
		expect(
			progress({ staticOnly: true, art: true, staticRendered: true }).label,
		).toBe("Files ready");
	});

	it("flags work in progress, stuck work and failures", () => {
		const recent = "2026-10-15T16:55:00.000Z";
		const old = "2026-10-15T16:45:00.000Z";
		expect(progress({ slotsBusySince: recent }).flags).toEqual([
			{ kind: "working", label: "Slot takes in progress" },
		]);
		expect(progress({ jobsBusySince: old }).flags).toEqual([
			{ kind: "stuck", label: "Hook stuck" },
		]);
		expect(
			progress({ slots: 2, slotsFailed: 2 }).flags.map((f) => f.label),
		).toEqual(["Slot takes failed"]);
		expect(
			progress({ opening: true, clipsFailed: 3 }).flags.map((f) => f.label),
		).toEqual(["Hook clips failed"]);
		expect(progress({ videosFailed: 1 }).flags.map((f) => f.label)).toEqual([
			"1 video failed",
		]);
		// A failure while a retry runs isn't a failure yet.
		expect(
			progress({ slotsFailed: 1, slotsBusySince: recent }).flags.map(
				(f) => f.kind,
			),
		).toEqual(["working"]);
	});
});
