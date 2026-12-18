/**
 * Reads an MP4's picture size and length from its boxes (moov → mvhd for
 * the length, the video track's tkhd for the size), so a generated video's
 * measurements are stored with it. Null when the file isn't a readable MP4.
 */
export function probeMp4(
	bytes: Uint8Array,
): { width: number; height: number; seconds: number } | null {
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	let seconds: number | null = null;
	let width = 0;
	let height = 0;

	const walk = (start: number, end: number) => {
		let at = start;
		while (at + 8 <= end) {
			let size = view.getUint32(at);
			const type = String.fromCharCode(
				bytes[at + 4],
				bytes[at + 5],
				bytes[at + 6],
				bytes[at + 7],
			);
			let header = 8;
			if (size === 1) {
				if (at + 16 > end) return;
				size = Number(view.getBigUint64(at + 8));
				header = 16;
			} else if (size === 0) size = end - at;
			if (size < header || at + size > end) return;
			const body = at + header;
			if (type === "moov" || type === "trak") walk(body, at + size);
			else if (type === "mvhd" && body + 32 <= at + size) {
				const v1 = bytes[body] === 1;
				const scale = view.getUint32(body + (v1 ? 20 : 12));
				const length = v1
					? Number(view.getBigUint64(body + 24))
					: view.getUint32(body + 16);
				if (scale > 0) seconds = length / scale;
			} else if (type === "tkhd" && at + size - 8 >= body) {
				// Width and height are the box's last 8 bytes, 16.16 fixed point.
				const w = view.getUint32(at + size - 8) / 65536;
				const h = view.getUint32(at + size - 4) / 65536;
				if (w > 0 && h > 0 && w * h > width * height) {
					width = Math.round(w);
					height = Math.round(h);
				}
			}
			at += size;
		}
	};
	walk(0, bytes.byteLength);
	return seconds !== null && width > 0 && height > 0
		? { width, height, seconds: Math.round(seconds * 1000) / 1000 }
		: null;
}
