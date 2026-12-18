import { describe, expect, it } from "vitest";
import {
	type ActsScript,
	actsIssue,
	actsProblems,
	actsScript,
	actsSeconds,
	addAct,
	addTextAt,
	assemblyOf,
	changesStoryboard,
	MAX_ACTS,
	moveAct,
	parseActs,
	removeAct,
} from "./acts";
import { fitPiece } from "./footage-trim";

const act = (n: number, patch: Partial<ActsScript["acts"][number]> = {}) => ({
	id: `act-${n}`,
	title: `Act ${n}`,
	kind: "generated" as const,
	what: "The dealer straightens his bow tie and looks into the camera.",
	shot: "medium, dealer to camera",
	stillPrompt: "A dealer in a black waistcoat in a dark art-deco studio.",
	videoPrompt: "He straightens the bow tie; slow push in.",
	seconds: 1.5,
	footage: null,
	shows: [] as string[],
	...patch,
});

const script = (): ActsScript => ({
	schema: 1,
	language: "da",
	concept: "One round of Speed Roulette, from the dealer to the ball on 5.",
	style: "Photorealistic, warm tungsten light, shallow depth of field.",
	cast: [{ id: "dealer", name: "The dealer", look: "Man, 30, short beard." }],
	continuity: "The bet and the winning number are both red 5.",
	acts: [act(1), act(2), act(3), act(4)],
	copy: { headline: ["Spil live når du vil", "hvor du vil"], fromAct: "act-2" },
	closing: { seconds: 3 },
});

describe("the acts script", () => {
	it("parses, cleans copy and adds up its length", () => {
		const raw = script();
		raw.copy.headline = ["Spil  live\nnår du vil", " hvor du vil "];
		const parsed = actsScript.parse(raw);
		expect(parsed.copy.headline).toEqual([
			"Spil live når du vil",
			"hvor du vil",
		]);
		expect(actsSeconds(parsed)).toBe(9);
		expect(parseActs(JSON.stringify(raw))?.acts).toHaveLength(4);
		expect(parseActs("{")).toBeNull();
		expect(parseActs(null)).toBeNull();
	});

	it("names what is wrong in the editor's words", () => {
		const raw = script();
		raw.acts[1].what = "";
		raw.acts[2].seconds = 9;
		raw.acts = raw.acts.slice(0, 3);
		const failed = actsScript.safeParse({ ...raw, acts: raw.acts.slice(0, 2) });
		expect(failed.success).toBe(false);
		if (failed.success) return;
		const said = failed.error.issues.map(actsIssue);
		expect(said).toContain("A video needs at least 3 acts.");
		expect(said).toContain("Act 2: what happens can't be empty.");
	});

	it("finds a footage act without its video and copy on a missing act", () => {
		const s = script();
		s.acts[1] = act(2, { kind: "footage", stillPrompt: "", videoPrompt: "" });
		s.acts[2] = act(3, {
			kind: "footage",
			footage: { motionFileId: "gone", start: 0, end: 20 },
		});
		s.copy.fromAct = "act-9";
		expect(actsProblems(s, ["m1"])).toEqual([
			"Act 2 (Act 2): pick the game video it plays.",
			"Act 3 (Act 3): its game video is gone. Pick another.",
			"Act 3 (Act 3): the footage should last 8 s at most.",
			"The copy comes in at an act that is gone. Pick its act.",
		]);
		s.acts[1].footage = { motionFileId: "m1", start: 2, end: 3.5 };
		s.acts[2].footage = { motionFileId: "m1", start: 4, end: 6 };
		s.copy.fromAct = "act-1";
		expect(actsProblems(s, ["m1"])).toEqual([]);
	});

	it("adds, moves and removes acts, keeping the copy on an act", () => {
		let s = addAct(script(), "act-1");
		expect(s.acts.map((a) => a.id)).toEqual([
			"act-1",
			"act-5",
			"act-2",
			"act-3",
			"act-4",
		]);
		s = moveAct(s, "act-5", 1);
		expect(s.acts[2].id).toBe("act-5");
		expect(moveAct(s, "act-1", -1)).toBe(s);
		s = removeAct(s, "act-2");
		expect(s.copy.fromAct).toBe("act-1");
		// Never below three acts, never above the most.
		const three = removeAct(s, "act-5");
		expect(removeAct(three, "act-1")).toBe(three);
		let full = script();
		while (full.acts.length < MAX_ACTS) full = addAct(full);
		expect(addAct(full)).toBe(full);
	});

	it("reopens an approved storyboard only for what a still shows", () => {
		const before = script();
		const same = script();
		same.acts[0].title = "Bow tie";
		same.acts[0].seconds = 2;
		same.acts[0].videoPrompt = "He nods; whip pan.";
		same.copy.headline = ["Live", "nu"];
		expect(changesStoryboard(before, same)).toBe(false);
		const still = script();
		still.acts[0].stillPrompt = "The dealer from behind.";
		expect(changesStoryboard(before, still)).toBe(true);
		const look = { ...script(), style: "Cold blue light." };
		expect(changesStoryboard(before, look)).toBe(true);
		expect(changesStoryboard(before, moveAct(script(), "act-1", 1))).toBe(true);
	});
});

describe("putting the acts together", () => {
	it("starts from moving transitions, a burst into the closing and the script's copy", () => {
		const a = assemblyOf(undefined, script());
		expect(a.total).toBe(9);
		// Never a plain cut unless the script or a person asks for one.
		expect(a.transitions).toEqual({
			"act-1": "whip",
			"act-2": "zoom",
			"act-3": "fade",
			"act-4": "burst",
		});
		expect(a.trims["act-1"]).toBe(0);
		// A 1.5 s act plays its video faster, so its action lands inside it.
		expect(a.speeds["act-1"]).toBe(2.25);
		const paced = script();
		paced.acts[0] = { ...paced.acts[0], seconds: 3, transition: "dip" };
		const b = assemblyOf({ speeds: { "act-2": 1 } }, paced);
		expect(b.speeds).toMatchObject({ "act-1": 1.25, "act-2": 1 });
		expect(b.transitions["act-1"]).toBe("dip");
		expect(a.texts).toEqual([
			{
				id: "main",
				lines: ["Spil live når du vil", "hvor du vil"],
				in: 1.5,
				out: null,
				inAnim: "pop",
				outAnim: "fade",
			},
		]);
	});

	it("keeps a person's cuts and keeps the copy inside the video", () => {
		const a = assemblyOf(
			{
				transitions: { "act-1": "whip", gone: "fade" },
				texts: [
					{
						id: "late",
						lines: ["A", "B"],
						in: 40,
						out: 60,
						inAnim: "wipe",
						outAnim: "none",
					},
				],
			},
			script(),
		);
		expect(a.transitions["act-1"]).toBe("whip");
		expect(a.transitions["act-4"]).toBe("burst");
		expect(a.transitions.gone).toBeUndefined();
		expect(a.texts[0]).toMatchObject({ in: 8.5, out: 9 });
	});

	it("adds copy act by act: the open piece ends where the new one starts", () => {
		const first = assemblyOf(undefined, script()).texts;
		const next = addTextAt(first, 4, "second");
		expect(next.map((t) => [t.id, t.in, t.out])).toEqual([
			["main", 1.5, 4],
			["second", 4, null],
		]);
	});
});

describe("cutting a piece of game footage", () => {
	it("keeps the piece between one second and the longest an act plays", () => {
		// The start dragged past the end pushes the end along.
		expect(fitPiece(12, 10, "start", 60)).toEqual({ start: 12, end: 13 });
		// The start dragged far back pulls the end in to eight seconds.
		expect(fitPiece(2, 20, "start", 60)).toEqual({ start: 2, end: 10 });
		// The end dragged far out pulls the start along.
		expect(fitPiece(2, 30, "end", 60)).toEqual({ start: 22, end: 30 });
		// Never outside the video.
		expect(fitPiece(59.8, 70, "start", 60)).toEqual({ start: 59, end: 60 });
		expect(fitPiece(3.26, 5.04, "end", 60)).toEqual({ start: 3.3, end: 5 });
	});
});
