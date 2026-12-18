import { describe, expect, it } from "vitest";
import { marketCountry } from "./market-country";

describe("marketCountry", () => {
	it("reads plain country codes", () => {
		expect(marketCountry("dk")).toBe("DK");
		expect(marketCountry("SE")).toBe("SE");
	});
	it("uses the country of a regional market", () => {
		expect(marketCountry("ca-on")).toBe("CA");
		expect(marketCountry("us-nj")).toBe("US");
	});
	it("maps common non-ISO spellings", () => {
		expect(marketCountry("uk")).toBe("GB");
		expect(marketCountry("el")).toBe("GR");
	});
	it("has no country for regions", () => {
		expect(marketCountry("latam")).toBeNull();
		expect(marketCountry("")).toBeNull();
	});
});
