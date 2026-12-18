import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildPlan } from "./engine/plan";
import { formatMoney as formatMoneyIn } from "./engine/spec";

/** The engine's formatter with the spec's own decimals. */
const formatMoney = (v: number, money: object) =>
	formatMoneyIn(v, money, undefined);

import { slotFormatOf } from "./formats";
import { checkSpec, type SlotCatalog, specTimeline } from "./index";
import { sceneSpec } from "./schema";

const FIXTURES = join(import.meta.dirname, "fixtures");
const fixtures = readdirSync(FIXTURES)
	.filter((f) => f.endsWith(".json"))
	.map((f) => ({
		slug: f.replace(/\.json$/, ""),
		...(JSON.parse(readFileSync(join(FIXTURES, f), "utf8")) as {
			catalog: SlotCatalog;
			spec: unknown;
		}),
	}));

/** A spec as a test edits it freely. */
// biome-ignore lint/suspicious/noExplicitAny: tests break specs on purpose
type Loose = Record<string, any>;

function fixture(slug: string) {
	const found = fixtures.find((f) => f.slug === slug);
	if (!found) throw new Error(`No fixture ${slug}`);
	return found;
}

/** A plan as stable text: Sets become sorted lists. */
const planHash = (plan: unknown) =>
	createHash("sha256")
		.update(
			JSON.stringify(plan, (_k, v) =>
				v instanceof Set ? [...v].sort() : v instanceof Map ? [...v] : v,
			),
		)
		.digest("hex");

describe("scene spec", () => {
	it.each(fixtures)(
		"$slug: the default spec is valid as it is",
		({ catalog, spec }) => {
			const checked = checkSpec(spec, catalog);
			expect(checked.errors).toEqual([]);
			expect(checked.ok).toBe(true);
			expect(sceneSpec.safeParse(checked.spec).success).toBe(true);
		},
	);

	it("reports and repairs what the prompt model gets wrong", () => {
		const { catalog, spec } = fixture("20-super-hot");
		const broken = structuredClone(spec) as Loose;
		broken.symbols.pool.push({ id: "not-a-symbol.png", weight: 1 });
		broken.reels.spinTime = 99;
		broken.money.text = "€";
		broken.wobble = true;
		const checked = checkSpec(broken, catalog);
		expect(checked.ok).toBe(false);
		expect(checked.errors.join("\n")).toMatch(
			/symbols\.pool\[\d+\]: unknown element "not-a-symbol.png"/,
		);
		expect(checked.errors.join("\n")).toMatch(
			/reels\.spinTime: must be between 0.3 and 6/,
		);
		expect(checked.errors.join("\n")).toMatch(
			/wobble: is not a field of the spec/,
		);
		expect(checked.spec.reels.spinTime).toBe(6);
		expect(checked.spec.money.text).toBe("€");
		expect(
			checked.spec.symbols.pool.some((p) => p.id === "not-a-symbol.png"),
		).toBe(false);
	});

	it("keeps a picked logo of the game and drops any other", () => {
		const { catalog, spec } = fixture("sweet-bonanza-1000");
		const logo = (id: string) => ({
			id,
			src: `asset:${id}`,
			label: id,
			width: null,
			height: null,
			preview: "",
			isDefault: false,
		});
		const withLogos = { ...catalog, logos: [logo("a1"), logo("a2")] };
		const s = structuredClone(checkSpec(spec, withLogos).spec) as Loose;
		expect(s.logo.file).toBeNull();
		s.logo.file = "a2";
		expect(checkSpec(s, withLogos).spec.logo.file).toBe("a2");
		s.logo.file = "elsewhere";
		const dropped = checkSpec(s, withLogos);
		expect(dropped.spec.logo.file).toBeNull();
		expect(dropped.errors.join(" ")).toContain("logo.file");
	});

	it("places every element per format, characters included", () => {
		const { catalog, spec } = fixture("sweet-bonanza-1000");
		const s = structuredClone(checkSpec(spec, catalog).spec) as Loose;
		s.place.logo = {
			dx: 0.1,
			dy: -0.05,
			scale: 1.2,
			formats: { "9:16": { dy: 0.02 } },
		};
		s.characters = [
			{
				id: catalog.characters[0]?.id,
				x: 0.2,
				y: 0.9,
				height: 0.7,
				formats: { "16:9": { x: 0.1, y: 1, height: 0.8 } },
			},
		].filter((c) => c.id);
		const checked = checkSpec(s, catalog);
		expect(checked.errors).toEqual([]);
		expect(checked.spec.place.logo.formats["9:16"]).toEqual({ dy: 0.02 });
		for (const key of [
			"logo",
			"slot",
			"title",
			"plaque",
			"counter",
			"header",
		] as const)
			expect(checked.spec.place[key]).toMatchObject({
				dx: expect.any(Number),
				dy: expect.any(Number),
				scale: expect.any(Number),
			});
		if (checked.spec.characters[0])
			expect(checked.spec.characters[0]).toMatchObject({
				x: 0.2,
				y: 0.9,
				formats: { "16:9": { x: 0.1, y: 1 } },
			});
	});

	it("formats money the market's way", () => {
		const money = (o: object) => ({
			text: "$",
			position: "before",
			space: false,
			decimals: 2,
			thousands: ",",
			decimal: ".",
			...o,
		});
		expect(formatMoney(1234.5, money({}))).toBe("$1,234.50");
		expect(
			formatMoney(
				1234.5,
				money({
					text: "KR",
					position: "after",
					space: true,
					decimals: 0,
					thousands: ".",
				}),
			),
		).toBe("1.235 KR");
		expect(
			formatMoney(
				98765.4,
				money({
					text: "€",
					position: "after",
					space: true,
					thousands: ".",
					decimal: ",",
				}),
			),
		).toBe("98.765,40 €");
	});
});

describe("deterministic plan", () => {
	it.each(fixtures)(
		"$slug: the same spec plans the same frames",
		({ catalog, spec }) => {
			const s = checkSpec(spec, catalog).spec;
			const a = buildPlan(s);
			const b = buildPlan(structuredClone(s));
			expect(planHash(a)).toBe(planHash(b));
			expect(a.dur).toBeCloseTo(specTimeline(s).dur, 6);
			const reseeded = buildPlan({ ...s, seed: s.seed + 1 });
			// A new seed lands differently unless every cell is pinned by the spec.
			if (s.spins.every((sp) => sp.grid === null))
				expect(planHash(reseeded)).not.toBe(planHash(a));
		},
	);
});

describe("slot formats", () => {
	it("maps every ad format to a slot composition", () => {
		expect(slotFormatOf("stories")).toBe("9:16");
		expect(slotFormatOf("reels")).toBe("9:16");
		expect(slotFormatOf("portrait")).toBe("4:5");
		expect(slotFormatOf("square")).toBe("1:1");
		expect(slotFormatOf("youtube")).toBe("16:9");
	});
});

// Every game Slot Lab prepared (local only: slot-studio-pixi/ is untracked).
const LAB = join(import.meta.dirname, "..", "..", "..", "slot-studio-pixi");
describe.runIf(existsSync(join(LAB, "data", "catalog.json")))(
	"every Slot Lab default spec",
	() => {
		it("is valid and plans deterministically", () => {
			const catalog = JSON.parse(
				readFileSync(join(LAB, "data", "catalog.json"), "utf8"),
			) as Record<string, SlotCatalog>;
			const bad: string[] = [];
			let n = 0;
			for (const [slug, entry] of Object.entries(catalog)) {
				const file = join(LAB, "specs", `${slug}.default.json`);
				if (!existsSync(file)) continue;
				n++;
				const checked = checkSpec(
					JSON.parse(readFileSync(file, "utf8")),
					entry,
				);
				if (!checked.ok)
					bad.push(`${slug}: ${checked.errors.slice(0, 2).join("; ")}`);
				if (
					planHash(buildPlan(checked.spec)) !==
					planHash(buildPlan(structuredClone(checked.spec)))
				)
					bad.push(`${slug}: plan differs`);
			}
			expect(n).toBeGreaterThan(100);
			expect(bad).toEqual([]);
		});
	},
);
