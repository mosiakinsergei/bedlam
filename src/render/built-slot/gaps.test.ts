import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildPlan, coinValue, paylineRows } from "./engine/plan";
import { checkSpec, type SlotCatalog } from "./index";

const fixture = (slug: string) =>
	JSON.parse(
		readFileSync(join(import.meta.dirname, "fixtures", `${slug}.json`), "utf8"),
	) as {
		catalog: SlotCatalog;
		spec: unknown;
	};

describe("hold-and-win totals (owner, 2026-10-25)", () => {
	it.each([132, 1234, 25000, 987.65])(
		"the round's coins add up to a big win of %s",
		(amount) => {
			const { catalog, spec } = fixture("3-pot-mystery-hold-and-win");
			const s = checkSpec(spec, catalog).spec;
			s.win.amount = amount;
			const plan = buildPlan(s);
			const last = [...plan.spins]
				.reverse()
				.find((sp: { round?: { last?: boolean } }) => sp.round?.last);
			const shown =
				Math.round(amount * 10 ** s.money.decimals) / 10 ** s.money.decimals;
			expect(last.round.total).toBe(shown);
			const sum = [...last.round.coins.values()].reduce(
				(t: number, c: { v: number | string }) => t + coinValue(s, c.v),
				0,
			);
			expect(sum).toBeCloseTo(shown, 2);
			// A coin keeps its value from the spin it lands on to the end of the round.
			const seen = new Map<number, number | string>();
			for (const sp of plan.spins)
				for (const [k, c] of (sp.coins ?? new Map()) as Map<
					number,
					{ v: number | string }
				>) {
					if (!last.round.coins.has(k)) continue;
					if (seen.has(k)) expect(c.v).toBe(seen.get(k));
					seen.set(k, c.v);
				}
		},
	);

	it("leaves the values alone without a win amount", () => {
		const { catalog, spec } = fixture("3-pot-mystery-hold-and-win");
		const s = checkSpec(spec, catalog).spec;
		s.win.amount = null;
		const before = buildPlan(s);
		const last = [...before.spins]
			.reverse()
			.find((sp: { round?: { last?: boolean } }) => sp.round?.last);
		expect(last.round.total).toBeGreaterThan(0);
	});
});

describe("the pay line's row on each reel", () => {
	const cell = (c: number, r: number) => c * 16 + r;
	const rows = (cells: number[]) =>
		[...paylineRows(cells).entries()].sort((a, b) => a[0] - b[0]);

	it("runs straight through an expanded wild reel", () => {
		// Burning Hot: sevens on the middle row, the clover covering reel 3.
		const cells = [
			cell(0, 1),
			cell(1, 1),
			cell(2, 0),
			cell(2, 1),
			cell(2, 2),
			cell(3, 1),
			cell(4, 1),
		];
		expect(rows(cells)).toEqual([
			[0, 1],
			[1, 1],
			[2, 1],
			[3, 1],
			[4, 1],
		]);
	});

	it("keeps a real zigzag", () => {
		const cells = [cell(0, 0), cell(1, 1), cell(2, 2), cell(3, 1), cell(4, 0)];
		expect(rows(cells).map(([, r]) => r)).toEqual([0, 1, 2, 1, 0]);
	});

	it("takes the row every reel shares when all reels have several winners", () => {
		const cells = [0, 1, 2, 3, 4].flatMap((c) =>
			c % 2 ? [cell(c, 1), cell(c, 2)] : [cell(c, 0), cell(c, 1)],
		);
		expect(rows(cells).map(([, r]) => r)).toEqual([1, 1, 1, 1, 1]);
	});

	it("follows the nearest settled reel on the way in", () => {
		const cells = [cell(0, 0), cell(0, 2), cell(1, 2), cell(2, 2)];
		expect(rows(cells)).toEqual([
			[0, 2],
			[1, 2],
			[2, 2],
		]);
	});
});
