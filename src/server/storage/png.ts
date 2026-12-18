/**
 * Just enough PNG for the Worker, which has no image library: read an 8-bit,
 * non-interlaced image one row at a time while it inflates (so a 12,000-pixel
 * tall character never sits in memory whole), and write a plain RGBA PNG.
 */

export interface PngHeader {
	width: number;
	height: number;
	/** Bytes per pixel: grey 1, grey+alpha 2, RGB 3, RGBA 4. */
	channels: 1 | 2 | 3 | 4;
}

const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];
const CHANNELS: Record<number, PngHeader["channels"]> = {
	0: 1,
	2: 3,
	4: 2,
	6: 4,
};

/** The header and the compressed image data, or null for PNGs we can't read. */
function parse(bytes: Uint8Array) {
	if (bytes.length < 33 || SIGNATURE.some((b, i) => bytes[i] !== b))
		return null;
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	let at = 8;
	let header: PngHeader | null = null;
	const idat: Uint8Array[] = [];
	while (at + 12 <= bytes.length) {
		const length = view.getUint32(at);
		const type = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
		const data = bytes.subarray(at + 8, at + 8 + length);
		if (type === "IHDR") {
			const channels = CHANNELS[data[9]];
			// 8 bits per channel, not interlaced; palette images aren't read.
			if (data[8] !== 8 || data[12] !== 0 || !channels) return null;
			header = {
				width: view.getUint32(at + 8),
				height: view.getUint32(at + 12),
				channels,
			};
		} else if (type === "IDAT") idat.push(data);
		else if (type === "IEND") break;
		at += 12 + length;
	}
	return header && idat.length ? { header, idat } : null;
}

export function pngHeader(bytes: Uint8Array): PngHeader | null {
	return parse(bytes)?.header ?? null;
}

/**
 * Each row of pixels in turn, unfiltered (`channels` bytes per pixel). The
 * row is reused for the next one, so copy what must be kept. Stop early by
 * breaking out of the loop. Nothing is yielded for PNGs we can't read.
 */
export async function* pngRows(
	bytes: Uint8Array,
): AsyncGenerator<{ y: number; row: Uint8Array; header: PngHeader }> {
	const parsed = parse(bytes);
	if (!parsed) return;
	const { header, idat } = parsed;
	const { width, height, channels } = header;
	const stride = width * channels;
	let prev = new Uint8Array(stride);
	let line = new Uint8Array(stride + 1);
	let filled = 0;
	let y = 0;
	const reader = new Blob(idat.map((d) => d.slice()))
		.stream()
		.pipeThrough(new DecompressionStream("deflate"))
		.getReader();
	try {
		while (y < height) {
			const { value, done } = await reader.read();
			if (done) return;
			let i = 0;
			while (i < value.length && y < height) {
				const take = Math.min(stride + 1 - filled, value.length - i);
				line.set(value.subarray(i, i + take), filled);
				filled += take;
				i += take;
				if (filled < stride + 1) continue;
				const filter = line[0];
				const cur = line.subarray(1);
				for (let x = 0; x < stride; x++) {
					const a = x >= channels ? cur[x - channels] : 0;
					const b = prev[x];
					const c = x >= channels ? prev[x - channels] : 0;
					let v = cur[x];
					if (filter === 1) v += a;
					else if (filter === 2) v += b;
					else if (filter === 3) v += (a + b) >> 1;
					else if (filter === 4) {
						const p = a + b - c;
						const pa = Math.abs(p - a);
						const pb = Math.abs(p - b);
						const pc = Math.abs(p - c);
						v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
					}
					cur[x] = v & 255;
				}
				yield { y, row: cur, header };
				// This row becomes the previous one; the next is read into a new line.
				prev = cur;
				line = new Uint8Array(stride + 1);
				filled = 0;
				y++;
			}
		}
	} finally {
		reader.cancel().catch(() => {});
	}
}

/**
 * A smaller copy, at most `maxSide` pixels on its long side, averaged (with
 * alpha weighting, so transparent edges don't darken) and written as RGBA.
 * Null when the image is already small enough or can't be read.
 */
export async function shrinkPng(
	bytes: Uint8Array,
	maxSide: number,
): Promise<{ bytes: Uint8Array; width: number; height: number } | null> {
	const header = pngHeader(bytes);
	if (!header) return null;
	const k = Math.ceil(Math.max(header.width, header.height) / maxSide);
	if (k <= 1) return null;
	// Rounded up: the last row and column average what's left.
	const width = Math.ceil(header.width / k);
	const height = Math.ceil(header.height / k);
	const { channels } = header;
	const out = new Uint8Array(height * (width * 4 + 1));
	// Per output pixel: alpha-weighted colour sums, the alpha sum, the count.
	const sum = new Float64Array(width * 4);
	const count = new Float64Array(width);
	for await (const { y, row } of pngRows(bytes)) {
		for (let x = 0; x < header.width; x++) {
			const p = x * channels;
			const grey = channels <= 2;
			const r = row[p];
			const g = grey ? r : row[p + 1];
			const b = grey ? r : row[p + 2];
			const a = channels === 4 ? row[p + 3] : channels === 2 ? row[p + 1] : 255;
			const ox = Math.floor(x / k);
			const o = ox * 4;
			sum[o] += r * a;
			sum[o + 1] += g * a;
			sum[o + 2] += b * a;
			sum[o + 3] += a;
			count[ox]++;
		}
		if ((y + 1) % k !== 0 && y !== header.height - 1) continue;
		const base = Math.floor(y / k) * (width * 4 + 1);
		out[base] = 0; // filter: none
		for (let x = 0; x < width; x++) {
			const o = x * 4;
			const alpha = sum[o + 3];
			const at = base + 1 + o;
			if (alpha > 0) {
				out[at] = Math.round(sum[o] / alpha);
				out[at + 1] = Math.round(sum[o + 1] / alpha);
				out[at + 2] = Math.round(sum[o + 2] / alpha);
			}
			out[at + 3] = Math.round(alpha / (count[x] || 1));
		}
		sum.fill(0);
		count.fill(0);
	}
	return { bytes: await encodeRgba(out, width, height), width, height };
}

/**
 * A copy with a transparent margin, centred, so each side is at least
 * `minSide` pixels (video models refuse references under 240 to 256: Big
 * Bass Splash's 225-pixel fish symbol, 2026-10-15). The image itself is
 * not scaled. Null when it is already large enough or can't be read.
 */
export async function padPng(
	bytes: Uint8Array,
	minSide: number,
): Promise<{ bytes: Uint8Array; width: number; height: number } | null> {
	const header = pngHeader(bytes);
	if (!header) return null;
	if (header.width >= minSide && header.height >= minSide) return null;
	const width = Math.max(header.width, minSide);
	const height = Math.max(header.height, minSide);
	const left = Math.floor((width - header.width) / 2);
	const top = Math.floor((height - header.height) / 2);
	const { channels } = header;
	// Zeroed: filter byte 0 on every row, transparent pixels around the image.
	const out = new Uint8Array(height * (width * 4 + 1));
	let rows = 0;
	for await (const { y, row } of pngRows(bytes)) {
		const base = (y + top) * (width * 4 + 1) + 1 + left * 4;
		for (let x = 0; x < header.width; x++) {
			const p = x * channels;
			const grey = channels <= 2;
			const at = base + x * 4;
			out[at] = row[p];
			out[at + 1] = grey ? row[p] : row[p + 1];
			out[at + 2] = grey ? row[p] : row[p + 2];
			out[at + 3] =
				channels === 4 ? row[p + 3] : channels === 2 ? row[p + 1] : 255;
		}
		rows++;
	}
	if (rows !== header.height) return null;
	return { bytes: await encodeRgba(out, width, height), width, height };
}

/** A PNG from rows that each start with filter byte 0, then RGBA pixels. */
async function encodeRgba(raw: Uint8Array, width: number, height: number) {
	const compressed = new Uint8Array(
		await new Response(
			new Blob([raw.slice()])
				.stream()
				.pipeThrough(new CompressionStream("deflate")),
		).arrayBuffer(),
	);
	const ihdr = new Uint8Array(13);
	const view = new DataView(ihdr.buffer);
	view.setUint32(0, width);
	view.setUint32(4, height);
	ihdr.set([8, 6, 0, 0, 0], 8); // 8-bit RGBA, deflate, no filter set, no interlace
	const chunks = [
		new Uint8Array(SIGNATURE),
		chunk("IHDR", ihdr),
		chunk("IDAT", compressed),
		chunk("IEND", new Uint8Array(0)),
	];
	const total = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
	let at = 0;
	for (const c of chunks) {
		total.set(c, at);
		at += c.length;
	}
	return total;
}

function chunk(type: string, data: Uint8Array) {
	const out = new Uint8Array(12 + data.length);
	const view = new DataView(out.buffer);
	view.setUint32(0, data.length);
	out.set(new TextEncoder().encode(type), 4);
	out.set(data, 8);
	view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
	return out;
}

let CRC_TABLE: Uint32Array | null = null;
function crc32(bytes: Uint8Array) {
	if (!CRC_TABLE) {
		CRC_TABLE = new Uint32Array(256);
		for (let n = 0; n < 256; n++) {
			let c = n;
			for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
			CRC_TABLE[n] = c >>> 0;
		}
	}
	let c = 0xffffffff;
	for (const b of bytes) c = CRC_TABLE[(c ^ b) & 255] ^ (c >>> 8);
	return (c ^ 0xffffffff) >>> 0;
}
