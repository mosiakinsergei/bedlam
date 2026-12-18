/**
 * Whether a font file is variable (has an `fvar` table), read from its table
 * directory: TrueType/OpenType and WOFF. A variable face is registered with
 * the whole weight range so a style's weight picks its instance (Jost's
 * Medium, Don RO 2026-10-15); a static one keeps the single weight it always
 * had, so its look doesn't change. WOFF2 (compressed directory) counts as
 * static.
 */
export function isVariableFont(bytes: Uint8Array) {
	if (bytes.length < 12) return false;
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const tag = (at: number) =>
		String.fromCharCode(...bytes.subarray(at, at + 4));
	const signature = tag(0);
	const woff = signature === "wOFF";
	const sfnt =
		signature === "OTTO" ||
		signature === "true" ||
		view.getUint32(0) === 0x10000;
	if (!woff && !sfnt) return false;
	const tables = view.getUint16(woff ? 12 : 4);
	const start = woff ? 44 : 12;
	const size = woff ? 20 : 16;
	for (let i = 0; i < tables; i++) {
		const at = start + i * size;
		if (at + 4 > bytes.length) return false;
		if (tag(at) === "fvar") return true;
	}
	return false;
}
