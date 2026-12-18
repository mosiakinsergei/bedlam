import { describe, expect, it } from "vitest";
import { isVariableFont } from "./font-axes";

/** A font file's header and table directory, with these table tags. */
function sfnt(signature: number[], tags: string[]) {
	const bytes = new Uint8Array(12 + tags.length * 16);
	bytes.set(signature, 0);
	new DataView(bytes.buffer).setUint16(4, tags.length);
	tags.forEach((tag, i) => {
		bytes.set(new TextEncoder().encode(tag), 12 + i * 16);
	});
	return bytes;
}
function woff(tags: string[]) {
	const bytes = new Uint8Array(44 + tags.length * 20);
	bytes.set(new TextEncoder().encode("wOFF"), 0);
	new DataView(bytes.buffer).setUint16(12, tags.length);
	tags.forEach((tag, i) => {
		bytes.set(new TextEncoder().encode(tag), 44 + i * 20);
	});
	return bytes;
}

describe("isVariableFont", () => {
	const truetype = [0, 1, 0, 0];
	it("finds the fvar table of a variable TrueType or WOFF font", () => {
		// Don RO's Jost is variable, so its Medium (500) needs the weight range.
		expect(isVariableFont(sfnt(truetype, ["cmap", "fvar", "glyf"]))).toBe(true);
		expect(isVariableFont(woff(["fvar", "head"]))).toBe(true);
	});

	it("leaves static fonts as they were", () => {
		expect(isVariableFont(sfnt(truetype, ["cmap", "glyf", "head"]))).toBe(
			false,
		);
		expect(
			isVariableFont(sfnt([0x4f, 0x54, 0x54, 0x4f], ["CFF ", "head"])),
		).toBe(false);
		expect(isVariableFont(new TextEncoder().encode("wOF2 compressed"))).toBe(
			false,
		);
		expect(isVariableFont(new Uint8Array(4))).toBe(false);
	});
});
