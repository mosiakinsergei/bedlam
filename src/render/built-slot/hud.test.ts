import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { advanced, hudValue, normHud, waysOf } from "./hud";
import { checkSpec, type SlotCatalog, specTimeline } from "./index";

const { catalog, spec: raw } = JSON.parse(
	readFileSync(
		join(import.meta.dirname, "fixtures", "sweet-bonanza-1000.json"),
		"utf8",
	),
) as { catalog: SlotCatalog; spec: Record<string, unknown> };

const ladder = {
	id: "mult",
	kind: "multiplier",
	at: "top-right",
	steps: [1, 2, 3, 5],
};
const jackpots = {
	id: "jp",
	kind: "jackpots",
	items: [
		{ label: "MINI", value: 10, color: "#2b7ad6" },
		{ label: "GRAND", value: 1000, color: "#d62b2b" },
	],
};

describe("a game's UI list", () => {
	it("fills defaults and keeps what fits", () => {
		const errors: string[] = [];
		const hud = normHud([ladder, jackpots], {}, errors);
		expect(errors).toEqual([]);
		expect(hud[0]).toMatchObject({
			kind: "multiplier",
			on: true,
			advance: "cascade",
			dx: 0,
			scale: 1,
		});
		expect(hud[1]).toMatchObject({ layout: "row", art: null, at: "above" });
	});

	it("takes the game's list when the spec has none, and keeps an empty one", () => {
		expect(normHud(undefined, { hud: [ladder] }, [])).toHaveLength(1);
		expect(normHud([], { hud: [ladder] }, [])).toEqual([]);
	});

	it("drops what doesn't fit and reports it", () => {
		const errors: string[] = [];
		const hud = normHud(
			[
				{ id: "x", kind: "dial" },
				{ ...ladder, steps: [2] },
				ladder,
				ladder,
				{ id: "f", kind: "winFrame", art: "nope.png" },
				{ ...jackpots, id: "jp2", art: "nope.png" },
			],
			{ elements: ["arch.png"] },
			errors,
		);
		expect(hud.map((h) => h.id)).toEqual(["mult", "jp2"]);
		expect(hud[1]).toMatchObject({ art: null });
		expect(errors).toHaveLength(5);
	});

	it("goes through the spec check: an old spec takes the game's list", () => {
		const withHud = { ...catalog, hud: [ladder] } as SlotCatalog;
		const { spec, errors } = checkSpec(raw, withHud);
		expect(spec.hud).toHaveLength(1);
		expect(errors.filter((e) => e.startsWith("hud"))).toEqual([]);
		const off = checkSpec({ ...spec, hud: [] }, withHud).spec;
		expect(off.hud).toEqual([]);
	});
});

describe("what the game's UI shows over time", () => {
	const spec = {
		grid: { cols: 6, rows: 5, reelRows: null },
		spins: [
			{ cascade: false, win: "auto" },
			{ cascade: true, win: "auto" },
			{ cascade: true, win: "none" },
			{ cascade: false, win: "none", reelRows: [2, 3, 4, 5, 6, 7] },
		],
	};
	const phases = [0, 1, 2, 3].map((i) => ({
		kind: "spin",
		i,
		t0: i * 2,
		t1: i * 2 + 1,
	}));

	it("counts cascades in the current chain, spins and wins", () => {
		expect(advanced(spec, phases, 0.5, "cascade")).toBe(0);
		expect(advanced(spec, phases, 3.5, "cascade")).toBe(1);
		expect(advanced(spec, phases, 5.5, "cascade")).toBe(2);
		// A fresh spin starts the chain again.
		expect(advanced(spec, phases, 7.5, "cascade")).toBe(0);
		expect(advanced(spec, phases, 7.5, "spin")).toBe(4);
		expect(advanced(spec, phases, 7.5, "win")).toBe(2);
	});

	it("lights the ladder, fills the meter and counts the ways", () => {
		const [mult] = normHud([ladder], {}, []);
		expect(hudValue(mult, spec, phases, 5.5).lit).toBe(2);
		const [meter] = normHud(
			[{ id: "m", kind: "meter", segments: 3, start: 2 }],
			{},
			[],
		);
		expect(hudValue(meter, spec, phases, 5.5).filled).toBe(3);
		const [ways] = normHud(
			[{ id: "w", kind: "ways", value: 729, grows: true }],
			{},
			[],
		);
		expect(hudValue(ways, spec, phases, 1).ways).toBe(5 ** 6);
		expect(hudValue(ways, spec, phases, 6.5).ways).toBe(2 * 3 * 4 * 5 * 6 * 7);
		expect(waysOf(spec, 0)).toBe(15625);
	});

	it("reads the real timeline's phases", () => {
		const s = checkSpec(raw, catalog).spec;
		const { phases: real, dur } = specTimeline(s);
		expect(advanced(s, real, dur, "spin")).toBe(s.spins.length);
	});
});

describe("the worked examples", () => {
	it("fit the schema as they are", async () => {
		const { HUD_EXAMPLES } = await import("./hud-examples");
		for (const [slug, { hud }] of Object.entries(HUD_EXAMPLES)) {
			const errors: string[] = [];
			expect(normHud(hud, {}, errors), slug).toHaveLength(hud.length);
			expect(errors, slug).toEqual([]);
		}
	});
});
