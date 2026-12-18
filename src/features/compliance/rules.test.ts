import { describe, expect, it } from "vitest";
import {
	amountOf,
	copyProblems,
	offerAllowed,
	parseRuleIds,
	rulesForAi,
	rulesPromptBlock,
	visualRulesSentence,
} from "./rules";

const ontario = {
	rules: [
		"no_welcome_offer",
		"no_money_imagery",
		"no_big_wins",
		"canadian_spelling",
	] as const,
	notes: "Famous people only when they are ambassadors.",
};
const on = { rules: [...ontario.rules], notes: ontario.notes };

describe("market rules", () => {
	it("give the AI the rules of each scope, then the note", () => {
		const visual = rulesForAi(on, ["visual"]);
		expect(visual[0]).toMatch(/No gold coins/);
		expect(visual.some((l) => /favourite/.test(l))).toBe(false);
		expect(visual.at(-1)).toBe(ontario.notes);
		expect(rulesForAi(on, ["copy"]).some((l) => /favourite/.test(l))).toBe(
			true,
		);
		expect(rulesPromptBlock("Ontario", on)).toMatch(/Market rules for Ontario/);
		expect(rulesPromptBlock("Ontario", { rules: [], notes: "" })).toBe("");
		// The sentence for image prompts leaves the note out.
		expect(visualRulesSentence(on)).toMatch(/^ Rules: No gold coins/);
		expect(visualRulesSentence(on)).not.toMatch(/ambassadors/);
	});

	it("keep the offer off PSMM where the market forbids it", () => {
		expect(offerAllowed("psmm", on)).toBe(false);
		expect(offerAllowed("psmm", { rules: [], notes: "" })).toBe(true);
		expect(offerAllowed("osmm", { rules: [], notes: "" })).toBe(false);
	});

	it("find the copy problems a machine can see", () => {
		expect(
			copyProblems(on, ["Your favorite slot", "Big wins await"]),
		).toHaveLength(2);
		expect(copyProblems(on, ["Your favourite slot", "Spin now"])).toEqual([]);
		expect(
			copyProblems({ rules: ["no_win_promises"], notes: "" }, [
				"Guaranteed win!",
			]),
		).toHaveLength(1);
	});

	it('refuse "now" where the market forbids it, in its languages', () => {
		const dk = { rules: ["no_now" as const], notes: "" };
		expect(copyProblems(dk, ["Spil nu", "Legacy of Dead"])).toHaveLength(1);
		expect(copyProblems(dk, ["Play NOW"])).toHaveLength(1);
		expect(copyProblems(dk, ["Spela nu!"])).toHaveLength(1);
		expect(copyProblems(dk, ["Spil her", "Known numbers"])).toEqual([]);
		expect(rulesForAi(dk, ["copy"])[0]).toMatch(/here/);
		expect(rulesForAi(dk, ["visual"])).toEqual([]);
	});

	it("read amounts the way markets write them", () => {
		expect(amountOf("1000 kr")).toBe(1000);
		expect(amountOf("$1,100")).toBe(1100);
		expect(amountOf("2 500 kr")).toBe(2500);
		expect(amountOf("1.000 kr")).toBe(1000);
		expect(amountOf("100%")).toBe(100);
		expect(amountOf("bonus")).toBeNull();
		expect(amountOf(undefined)).toBeNull();
	});

	it("ignore stored ids that are no longer rules", () => {
		expect(parseRuleIds('["no_big_wins","gone"]')).toEqual(["no_big_wins"]);
		expect(parseRuleIds("not json")).toEqual([]);
	});
});

describe("markets that show no win", () => {
	it("flag wording about a win's size, in English and Danish", () => {
		const none = { rules: [], notes: "" };
		expect(copyProblems(none, ["Big win!"], false)).toHaveLength(1);
		expect(copyProblems(none, ["Sensational win"], false)).toHaveLength(1);
		expect(copyProblems(none, ["Kæmpe gevinst"], false)).toHaveLength(1);
		expect(copyProblems(none, ["Stor gevinst venter"], false)).toHaveLength(1);
		expect(copyProblems(none, ["Spil Legacy of Dead"], false)).toEqual([]);
		// Where wins may show, the same words pass (unless a rule forbids them).
		expect(copyProblems(none, ["Big win!"], true)).toEqual([]);
	});
});
