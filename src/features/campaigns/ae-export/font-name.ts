import { unzlibSync } from "fflate";

/**
 * A font file's names from its `name` table: the PostScript name After
 * Effects sets on text layers, and the family and style people pick it by.
 * TrueType/OpenType and WOFF (zlib tables). WOFF2 (Brotli) and anything
 * unreadable give null, and the export falls back to the file's name.
 */
export function fontNames(
	bytes: Uint8Array,
): { postscript: string; family: string; style: string } | null {
	try {
		const table = nameTable(bytes);
		if (!table) return null;
		const view = new DataView(table.buffer, table.byteOffset, table.byteLength);
		const count = view.getUint16(2);
		const strings = view.getUint16(4);
		const found = new Map<number, { score: number; value: string }>();
		for (let i = 0; i < count; i++) {
			const at = 6 + i * 12;
			if (at + 12 > table.length) break;
			const platform = view.getUint16(at);
			const encoding = view.getUint16(at + 2);
			const language = view.getUint16(at + 4);
			const id = view.getUint16(at + 6);
			const length = view.getUint16(at + 8);
			const offset = view.getUint16(at + 10);
			if (![1, 2, 4, 6, 16, 17].includes(id)) continue;
			const raw = table.subarray(strings + offset, strings + offset + length);
			let value: string;
			let score: number;
			if (platform === 3 || platform === 0) {
				value = utf16be(raw);
				// Windows, US English first.
				score = platform === 3 && language === 0x409 ? 3 : 2;
			} else if (platform === 1 && encoding === 0) {
				value = String.fromCharCode(...raw);
				score = 1;
			} else continue;
			value = value.replace(/\0/g, "").trim();
			if (!value) continue;
			const known = found.get(id);
			if (!known || known.score < score) found.set(id, { score, value });
		}
		const get = (id: number) => found.get(id)?.value;
		const family = get(16) ?? get(1);
		const style = get(17) ?? get(2) ?? "Regular";
		const postscript =
			get(6) ?? (family ? `${family}-${style}`.replace(/\s+/g, "") : undefined);
		if (!postscript || !family) return null;
		return { postscript, family, style };
	} catch {
		return null;
	}
}

function utf16be(raw: Uint8Array) {
	let out = "";
	for (let i = 0; i + 1 < raw.length; i += 2)
		out += String.fromCharCode((raw[i] << 8) | raw[i + 1]);
	return out;
}

const tag = (bytes: Uint8Array, at: number) =>
	String.fromCharCode(...bytes.subarray(at, at + 4));

/** The `name` table's bytes, decompressed from WOFF when needed. */
function nameTable(bytes: Uint8Array): Uint8Array | null {
	if (bytes.length < 12) return null;
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const signature = tag(bytes, 0);
	if (signature === "wOFF") {
		const tables = view.getUint16(12);
		for (let i = 0; i < tables; i++) {
			const at = 44 + i * 20;
			if (at + 20 > bytes.length) return null;
			if (tag(bytes, at) !== "name") continue;
			const offset = view.getUint32(at + 4);
			const compressed = view.getUint32(at + 8);
			const original = view.getUint32(at + 12);
			const data = bytes.subarray(offset, offset + compressed);
			return compressed < original ? unzlibSync(data) : data;
		}
		return null;
	}
	const sfnt =
		signature === "OTTO" ||
		signature === "true" ||
		view.getUint32(0) === 0x10000;
	if (!sfnt) return null;
	const tables = view.getUint16(4);
	for (let i = 0; i < tables; i++) {
		const at = 12 + i * 16;
		if (at + 16 > bytes.length) return null;
		if (tag(bytes, at) !== "name") continue;
		const offset = view.getUint32(at + 8);
		const length = view.getUint32(at + 12);
		return bytes.subarray(offset, offset + length);
	}
	return null;
}
