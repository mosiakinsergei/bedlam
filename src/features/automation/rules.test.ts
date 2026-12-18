import { describe, expect, it } from "vitest";
import { inspectBrandFile } from "./brand-files";
import {
	checkZones,
	disclaimerPlaceholders,
	formatAmount,
	type Zones,
} from "./formats";

const bytes = (text: string) => {
	const b = new Uint8Array(64);
	b.set(new TextEncoder().encode(text));
	return b;
};

describe("inspectBrandFile", () => {
	it.each([
		["OTTO", "a.otf", "font/otf"],
		["\0\x01\0\0", "a.ttf", "font/ttf"],
		["wOFF", "a.woff", "font/woff"],
		["wOF2", "a.woff2", "font/woff2"],
	])("recognises %s fonts", (head, name, mime) => {
		expect(inspectBrandFile(bytes(head), name, "font")).toMatchObject({
			ok: true,
			mime,
		});
	});

	it("accepts MP4 for the app screen but not for a logo", () => {
		const mp4 = bytes("\0\0\0\x18ftypisom");
		expect(inspectBrandFile(mp4, "screen.mp4", "app_screen")).toMatchObject({
			ok: true,
			mime: "video/mp4",
		});
		expect(inspectBrandFile(mp4, "logo.mp4", "logo_light").ok).toBe(false);
	});

	it("refuses layered sources and renamed files", () => {
		expect(inspectBrandFile(bytes("8BPS"), "logo.psd", "logo_dark").ok).toBe(
			false,
		);
		expect(inspectBrandFile(bytes("hello"), "logo.png", "logo_dark").ok).toBe(
			false,
		);
	});

	it("keeps active SVG out of inline previews", () => {
		const svg = new TextEncoder().encode(
			'<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
		);
		expect(inspectBrandFile(svg, "badge.svg", "badge")).toMatchObject({
			ok: true,
			inline: false,
		});
	});
});

describe("formatAmount", () => {
	const dk = {
		amountPattern: "{amount} kr",
		thousandsSeparator: ".",
		decimalSeparator: ",",
	};
	it("writes amounts the market's way", () => {
		expect(formatAmount(1000, dk)).toBe("1.000 kr");
		expect(formatAmount(2500.5, dk)).toBe("2.500,50 kr");
		expect(formatAmount(900, { ...dk, thousandsSeparator: " " })).toBe(
			"900 kr",
		);
		expect(formatAmount(2500, { ...dk, amountPattern: "€{amount}" })).toBe(
			"€2.500",
		);
	});
});

describe("zones and placeholders", () => {
	it("flags boxes past the canvas", () => {
		const zones: Zones = {
			osmm: {
				safe: [[0, 0, 100, 100]],
				offer: null,
				disclaimer: [0, 90, 100, 20],
			},
			psmm: { safe: [[0, 0, 100, 100]], offer: null, disclaimer: null },
		};
		expect(checkZones(zones, 100, 100)).toHaveLength(1);
	});

	it("lists used and unknown placeholders", () => {
		expect(
			disclaimerPlaceholders("Bonus {offer_pct} op til {max_bonus}. {foo}"),
		).toEqual({ used: ["offer_pct", "max_bonus", "foo"], unknown: ["foo"] });
	});
});
