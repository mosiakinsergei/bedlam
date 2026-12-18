import { describe, expect, it } from "vitest";
import { kindFromStored, storedKind } from "#/features/automation/brand-files";
import { splitSpins } from "#/render/offer-line";
import {
	brandLayouts,
	offerExtrasFor,
	offerForBrand,
	offerLayoutFor,
	parseBrandOfferLayouts,
} from "./static";

describe("offer layouts per brand", () => {
	it("keeps the campaign's pick when the brand lists it", () => {
		expect(offerLayoutFor("inline", ["side", "inline"])).toBe("inline");
	});
	it("falls back to the brand's default for a layout it doesn't list", () => {
		expect(offerLayoutFor("rotated", ["plaque"])).toBe("plaque");
		expect(offerLayoutFor(undefined, ["first-white", "stacked"])).toBe(
			"first-white",
		);
	});
	it("never lends another brand's layout to a brand without its own", () => {
		expect(offerLayoutFor("rotated", null)).toBe("side");
		expect(offerLayoutFor("plaque", null)).toBe("side");
		expect(brandLayouts(null)).toEqual(["side"]);
		expect(brandLayouts(["plaque"])).toEqual(["plaque"]);
	});
	it("reads a stored list, dropping ids it doesn't know", () => {
		expect(parseBrandOfferLayouts('["plaque","fancy"]')).toEqual(["plaque"]);
		expect(parseBrandOfferLayouts('["fancy"]')).toBeNull();
		expect(parseBrandOfferLayouts("not json")).toBeNull();
		expect(parseBrandOfferLayouts(null)).toBeNull();
	});
});

describe("brand file kinds stored as older ones", () => {
	it.each([
		"offer_box",
		"offer_ribbon",
		"free_spins_icon",
		"copy_example",
		"logo_light",
	] as const)("%s round-trips", (kind) => {
		const s = storedKind(kind);
		expect(kindFromStored(s.kind, s.variant, s.purpose)).toBe(kind);
	});
	it("reads free spins icons stored before the purpose column", () => {
		expect(kindFromStored("badge", null)).toBe("free_spins_icon");
	});
});

describe("TopBet's free spins line", () => {
	it("sets the plus and numbers apart from the words", () => {
		expect(splitSpins("400 ROTIRI GRATUITE")).toEqual({
			numbers: "+ 400",
			words: "ROTIRI GRATUITE",
		});
		expect(splitSpins("+ 400 rotiri")).toEqual({
			numbers: "+ 400",
			words: "rotiri",
		});
		expect(splitSpins("ROTIRI GRATUITE")).toEqual({
			numbers: "+",
			words: "ROTIRI GRATUITE",
		});
	});
});

describe("offer parts per brand", () => {
	const offer = {
		intro: "välkomstbonus",
		top: "100%",
		word: "BONUS",
		middle: "upp till",
		bottom: "2500 kr",
		spins: "50 free spins",
	};

	it("drops the word and free spins for a brand whose layouts carry neither", () => {
		expect(offerForBrand(offer, ["inline"])).toMatchObject({
			word: "",
			spins: "",
			top: "100%",
		});
		expect([...offerExtrasFor(["inline", "side-left"])]).toEqual([]);
	});

	it("keeps what any of the brand's layouts carries", () => {
		expect(offerForBrand(offer, ["inline", "rotated"])).toMatchObject({
			word: "",
			spins: "50 free spins",
		});
		expect(offerForBrand(offer, ["first-line"])).toEqual(offer);
		// ToonieBet's rows: "WIN" before the connector, and free spins.
		expect(offerForBrand(offer, ["row", "row-intro"])).toEqual(offer);
		// Don RO's one row: "+ 500 RG" after the amounts, no word.
		expect(offerForBrand(offer, ["first", "wide", "one-line"])).toMatchObject({
			word: "",
			spins: "50 free spins",
		});
		// No list yet: the house layout ("side") carries the word.
		expect(offerForBrand(offer, null)).toMatchObject({
			word: "BONUS",
			spins: "",
		});
	});
});
