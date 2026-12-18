/**
 * The type and pixel size of a generated image, read from its header. Image
 * models answer in PNG, JPEG or WebP depending on the provider.
 */
export interface ImageInfo {
	mime: "image/png" | "image/jpeg" | "image/webp";
	width: number | null;
	height: number | null;
}

export function imageInfo(bytes: Uint8Array): ImageInfo | null {
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const ascii = (at: number, length: number) =>
		String.fromCharCode(...bytes.subarray(at, at + length));
	if (bytes.length >= 4 && bytes[0] === 0x89 && ascii(1, 3) === "PNG")
		return bytes.length >= 24
			? {
					mime: "image/png",
					width: view.getUint32(16),
					height: view.getUint32(20),
				}
			: { mime: "image/png", ...UNKNOWN };
	if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8)
		return { mime: "image/jpeg", ...jpegSize(bytes, view) };
	if (bytes.length >= 30 && ascii(0, 4) === "RIFF" && ascii(8, 4) === "WEBP")
		return { mime: "image/webp", ...webpSize(bytes, view, ascii(12, 4)) };
	return null;
}

const UNKNOWN = { width: null, height: null };

/** Walks the JPEG segments to the first start-of-frame marker. */
function jpegSize(bytes: Uint8Array, view: DataView) {
	let at = 2;
	while (at + 9 < bytes.length) {
		if (bytes[at] !== 0xff) return UNKNOWN;
		const marker = bytes[at + 1];
		// SOF0–SOF15, except DHT (C4), JPG (C8) and DAC (CC).
		if (
			marker >= 0xc0 &&
			marker <= 0xcf &&
			marker !== 0xc4 &&
			marker !== 0xc8 &&
			marker !== 0xcc
		)
			return {
				width: view.getUint16(at + 7),
				height: view.getUint16(at + 5),
			};
		at += 2 + view.getUint16(at + 2);
	}
	return UNKNOWN;
}

function webpSize(bytes: Uint8Array, view: DataView, chunk: string) {
	if (chunk === "VP8X")
		return {
			width: 1 + (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16)),
			height: 1 + (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16)),
		};
	if (chunk === "VP8 ")
		return {
			width: view.getUint16(26, true) & 0x3fff,
			height: view.getUint16(28, true) & 0x3fff,
		};
	if (chunk === "VP8L") {
		const bits = view.getUint32(21, true);
		return { width: 1 + (bits & 0x3fff), height: 1 + ((bits >> 14) & 0x3fff) };
	}
	return UNKNOWN;
}
