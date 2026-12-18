import { describe, expect, it } from "vitest";
import type { SceneSpec } from "#/render/built-slot/schema";
import { fitSlotWin, marketMoney, marketWinBrief } from "./market-win";

const spec = (amount: number | null, title: string | null = "BIG WIN") =>
	({
		money: {
			text: "€",
			position: "before",
			space: false,
			decimals: 0,
			thousands: ",",
			decimal: ".",
		},
		win: { show: true, title, amount },
		spins: [{ amount: 20 }, { amount: null }],
	}) as unknown as SceneSpec;

const sweden = { showsWin: true, min: 900, max: 1000 };
const denmark = { showsWin: true, min: null, max: 100 };
const noWin = { showsWin: false, min: null, max: null };

describe("the market's win in the built slot", () => {
	it("keeps an amount inside the rule", () => {
		expect(fitSlotWin(spec(950), sweden, 920).win.amount).toBe(950);
	});

	it("replaces an amount outside the rule", () => {
		expect(fitSlotWin(spec(950), denmark, 90).win.amount).toBe(90);
	});

	it("removes every amount and the win title where no win shows", () => {
		const fitted = fitSlotWin(spec(950), noWin, 90);
		expect(fitted.win).toMatchObject({ amount: null, title: null, show: true });
		expect(fitted.spins.map((s) => s.amount)).toEqual([null, null]);
	});

	it("brings the win and its title back for a market that shows one", () => {
		const fitted = fitSlotWin(spec(null, null), denmark, 90, {
			defaultTitle: "MEGA WIN",
		});
		expect(fitted.win).toMatchObject({ amount: 90, title: "MEGA WIN" });
	});

	it("leaves the spec it was given alone", () => {
		const original = spec(950);
		fitSlotWin(original, noWin, 90);
		expect(original.win.amount).toBe(950);
	});

	it("writes the currency in the market's format", () => {
		expect(marketMoney({ pattern: "{amount} kr", thousands: "." })).toEqual({
			text: "kr",
			position: "after",
			space: true,
			thousands: ".",
		});
		expect(marketMoney({ pattern: "€{amount}", thousands: "," })).toEqual({
			text: "€",
			position: "before",
			space: false,
			thousands: ",",
		});
		expect(marketMoney({ pattern: null, thousands: "," })).toBeNull();
		const fitted = fitSlotWin(spec(950), sweden, 920, {
			money: marketMoney({ pattern: "{amount} kr", thousands: " " }),
		});
		expect(fitted.money).toMatchObject({ text: "kr", decimals: 0 });
	});

	it("tells the slot studio's AI the rule", () => {
		expect(marketWinBrief("Denmark", "osmm", denmark, "kr")).toContain(
			"at most 100 kr",
		);
		expect(marketWinBrief("Denmark", "psmm", noWin, "kr")).toContain(
			"No win amount may appear",
		);
	});
});
