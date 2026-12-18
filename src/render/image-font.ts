/**
 * Image fonts: lettering whose every character is a picture (ToonieBet's DN
 * Gold and DN Silver, drawn by the "DN Color Type" Figma and After Effects
 * plugin). The kit stores them as TrueType files whose `sbix` table holds the
 * PNGs, with ordinary advances, `kern` pairs and empty outlines. Chromium
 * drops `sbix` from web fonts and shows nothing, so the browser only lays the
 * text out (and measures it) with the font, and the templates draw each
 * character's picture themselves, at the size the font gives it.
 */

export interface ImageGlyph {
	/** Picture position and size, in em: left from the pen, bottom from the baseline. */
	left: number;
	bottom: number;
	width: number;
	height: number;
	url: string;
}

export interface ImageFont {
	/** Pen advance per character, in em. */
	advance: Map<string, number>;
	/** Kerning between two characters, in em. */
	kern: Map<string, number>;
	glyphs: Map<string, ImageGlyph>;
	/** Capital height (top of the "H" picture), ascent and descent, in em. */
	cap: number;
	ascent: number;
	descent: number;
}

export interface ParsedImageFont {
	upem: number;
	ascent: number;
	descent: number;
	/** Glyph index per code point. */
	cmap: Map<number, number>;
	advances: number[];
	/** Kerning by glyph pair, `left * 65536 + right`, in font units. */
	kern: Map<number, number>;
	/** The pictures of the strike, by glyph index, in strike pixels. */
	ppem: number;
	images: Map<
		number,
		{ x: number; y: number; width: number; height: number; png: Uint8Array }
	>;
}

/** Reads an sbix TrueType font; null for any other font. */
export function parseImageFont(bytes: Uint8Array): ParsedImageFont | null {
	if (bytes.length < 12) return null;
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const tag = (at: number) =>
		String.fromCharCode(...bytes.subarray(at, at + 4));
	if (view.getUint32(0) !== 0x10000 && tag(0) !== "true") return null;
	const tables = new Map<string, number>();
	const count = view.getUint16(4);
	for (let i = 0; i < count; i++) {
		const at = 12 + i * 16;
		if (at + 16 > bytes.length) return null;
		tables.set(tag(at), view.getUint32(at + 8));
	}
	const sbix = tables.get("sbix");
	const head = tables.get("head");
	const hhea = tables.get("hhea");
	const hmtx = tables.get("hmtx");
	const maxp = tables.get("maxp");
	const cmapAt = tables.get("cmap");
	if (
		sbix === undefined ||
		head === undefined ||
		hhea === undefined ||
		hmtx === undefined ||
		maxp === undefined ||
		cmapAt === undefined
	)
		return null;
	try {
		const upem = view.getUint16(head + 18);
		const glyphCount = view.getUint16(maxp + 4);
		const metricsCount = view.getUint16(hhea + 34);
		const advances: number[] = [];
		for (let g = 0; g < glyphCount; g++)
			advances.push(view.getUint16(hmtx + Math.min(g, metricsCount - 1) * 4));

		// cmap: the Windows Unicode BMP subtable (format 4).
		const cmap = new Map<number, number>();
		const subtables = view.getUint16(cmapAt + 2);
		for (let i = 0; i < subtables; i++) {
			const rec = cmapAt + 4 + i * 8;
			const platform = view.getUint16(rec);
			const encoding = view.getUint16(rec + 2);
			const sub = cmapAt + view.getUint32(rec + 4);
			if (view.getUint16(sub) !== 4) continue;
			if (!(platform === 3 && encoding === 1) && platform !== 0) continue;
			const segments = view.getUint16(sub + 6) / 2;
			const ends = sub + 14;
			const starts = ends + segments * 2 + 2;
			const deltas = starts + segments * 2;
			const ranges = deltas + segments * 2;
			for (let s = 0; s < segments; s++) {
				const end = view.getUint16(ends + s * 2);
				const start = view.getUint16(starts + s * 2);
				const delta = view.getInt16(deltas + s * 2);
				const rangeAt = ranges + s * 2;
				const range = view.getUint16(rangeAt);
				for (let c = start; c <= end && c !== 0xffff; c++) {
					let g: number;
					if (range === 0) g = (c + delta) & 0xffff;
					else {
						g = view.getUint16(rangeAt + range + (c - start) * 2);
						if (g !== 0) g = (g + delta) & 0xffff;
					}
					if (g !== 0) cmap.set(c, g);
				}
			}
			break;
		}

		// Legacy kern table, format 0.
		const kern = new Map<number, number>();
		const kernAt = tables.get("kern");
		if (kernAt !== undefined && view.getUint16(kernAt) === 0) {
			let sub = kernAt + 4;
			for (let t = 0; t < view.getUint16(kernAt + 2); t++) {
				const length = view.getUint16(sub + 2);
				const format = view.getUint16(sub + 4) >> 8;
				if (format === 0) {
					const pairs = view.getUint16(sub + 6);
					for (let p = 0; p < pairs; p++) {
						const at = sub + 14 + p * 6;
						kern.set(
							view.getUint16(at) * 65536 + view.getUint16(at + 2),
							view.getInt16(at + 4),
						);
					}
				}
				sub += length;
			}
		}

		// sbix: the first (only) strike's PNGs.
		const strike = sbix + view.getUint32(sbix + 8);
		const ppem = view.getUint16(strike);
		const images: ParsedImageFont["images"] = new Map();
		for (let g = 0; g < glyphCount; g++) {
			const from = strike + view.getUint32(strike + 4 + g * 4);
			const to = strike + view.getUint32(strike + 8 + g * 4);
			if (to - from <= 8 || tag(from + 4) !== "png ") continue;
			const png = bytes.subarray(from + 8, to);
			// PNG IHDR: width and height right after the signature and chunk header.
			const pngView = new DataView(png.buffer, png.byteOffset, png.byteLength);
			images.set(g, {
				x: view.getInt16(from),
				y: view.getInt16(from + 2),
				width: pngView.getUint32(16),
				height: pngView.getUint32(20),
				png,
			});
		}
		return {
			upem,
			ascent: view.getInt16(hhea + 4),
			descent: -view.getInt16(hhea + 6),
			cmap,
			advances,
			kern,
			ppem,
			images,
		};
	} catch {
		return null;
	}
}

/** Image fonts loaded in this document, by brand font file id. */
const loaded = new Map<string, ImageFont>();

export const imageFont = (fontFileId: string | null) =>
	fontFileId ? (loaded.get(fontFileId) ?? null) : null;

/**
 * Keeps an image font's pictures for the templates, as blob URLs (Remotion's
 * Img holds each frame until its pictures load). Returns whether the file
 * was one.
 */
export function registerImageFont(fontFileId: string, bytes: Uint8Array) {
	if (loaded.has(fontFileId)) return true;
	const parsed = parseImageFont(bytes);
	if (!parsed) return false;
	const { upem, ppem } = parsed;
	const font: ImageFont = {
		advance: new Map(),
		kern: new Map(),
		glyphs: new Map(),
		cap: 0.7,
		ascent: parsed.ascent / upem,
		descent: parsed.descent / upem,
	};
	for (const [code, g] of parsed.cmap) {
		const ch = String.fromCharCode(code);
		font.advance.set(ch, parsed.advances[g] / upem);
		const image = parsed.images.get(g);
		if (!image) continue;
		const url = URL.createObjectURL(
			new Blob([image.png as BlobPart], { type: "image/png" }),
		);
		font.glyphs.set(ch, {
			left: image.x / ppem,
			bottom: image.y / ppem,
			width: image.width / ppem,
			height: image.height / ppem,
			url,
		});
	}
	const glyphOf = new Map<string, number>();
	for (const [code, g] of parsed.cmap)
		glyphOf.set(String.fromCharCode(code), g);
	for (const [a, ga] of glyphOf)
		for (const [b, gb] of glyphOf) {
			const value = parsed.kern.get(ga * 65536 + gb);
			if (value) font.kern.set(a + b, value / upem);
		}
	const h = font.glyphs.get("H");
	if (h) font.cap = h.bottom + h.height;
	loaded.set(fontFileId, font);
	return true;
}

/**
 * Where each character of `text` sits, in em from the start: pen positions
 * the way the browser lays the font out (advance, then kerning with the next
 * character, then letter spacing), so pictures land where the measured text
 * is. Characters the font lacks come back without a glyph.
 */
export function placeGlyphs(font: ImageFont, text: string, spacing: number) {
	const chars = [...text];
	return chars.map((ch, i) => {
		const next = chars[i + 1];
		const kern = next === undefined ? 0 : (font.kern.get(ch + next) ?? 0);
		return {
			ch,
			glyph: font.glyphs.get(ch) ?? null,
			known: font.advance.has(ch),
			width: (font.advance.get(ch) ?? 0) + kern + spacing,
		};
	});
}
