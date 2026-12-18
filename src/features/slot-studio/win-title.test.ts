import { describe, expect, it } from "vitest";
import { topWinTier, withTopWinTier } from "./win-title";

describe("the big-win title a built slot starts with", () => {
	it("takes the game's top regular tier", () => {
		expect(withTopWinTier("NICE WIN", ["NICE WIN", "BIG WIN"])).toBe("BIG WIN");
		expect(
			withTopWinTier("SUPERB!", ["Nice!", "Mega!", "Superb!", "Sensational!"]),
		).toBe("SENSATIONAL!");
	});

	it("skips jackpots, totals and congratulations", () => {
		expect(
			topWinTier(["Glory", "Divine Win", "Immortal Win", "Congratulations"]),
		).toBe("IMMORTAL WIN");
		expect(
			topWinTier(["TOTAL BONUS WIN", "GRAND JACKPOT", "MINI JACKPOT"]),
		).toBeNull();
		expect(topWinTier(["1,2 He is coming for you"])).toBeNull();
	});

	it("keeps a custom title, no title, and games without tiers", () => {
		expect(withTopWinTier("TOTAL WIN", ["BIG WIN", "MEGA WIN"])).toBe(
			"TOTAL WIN",
		);
		expect(withTopWinTier(null, ["BIG WIN", "MEGA WIN"])).toBeNull();
		expect(withTopWinTier("BIG WIN", [])).toBe("BIG WIN");
	});
});
