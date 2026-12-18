/** MP4 fixtures for tests. */

/** A box: 32-bit size, four-letter type, body. */
export function box(type: string, body: Uint8Array) {
	const out = new Uint8Array(8 + body.length);
	new DataView(out.buffer).setUint32(0, out.length);
	out.set(new TextEncoder().encode(type), 4);
	out.set(body, 8);
	return out;
}
export const concat = (...parts: Uint8Array[]) => {
	const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
	let at = 0;
	for (const p of parts) {
		out.set(p, at);
		at += p.length;
	}
	return out;
};

/** A minimal MP4: ftyp, then moov with mvhd and a video trak's tkhd. */
export function tinyMp4(width: number, height: number, seconds: number) {
	const mvhd = new Uint8Array(100);
	const mv = new DataView(mvhd.buffer);
	mv.setUint32(12, 1000);
	mv.setUint32(16, Math.round(seconds * 1000));
	const tkhd = new Uint8Array(84);
	const tk = new DataView(tkhd.buffer);
	tk.setUint32(76, width * 65536);
	tk.setUint32(80, height * 65536);
	return concat(
		box("ftyp", new TextEncoder().encode("isom0000")),
		box("moov", concat(box("mvhd", mvhd), box("trak", box("tkhd", tkhd)))),
	);
}
