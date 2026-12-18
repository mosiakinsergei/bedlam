import { pngHeader, pngRows } from "./png";

/**
 * Whether a PNG frame has an empty, see-through window in its middle (a
 * reel frame the reels can sit in), as opposed to a frame with a picture
 * inside. Reads the middle row and column while the image inflates, and
 * stops once past them.
 *
 * Null when the image has no transparency or can't be read.
 */
export async function hasEmptyWindow(
	bytes: Uint8Array,
	/** Share of the middle row and column that must be see-through. */
	threshold = 0.9,
): Promise<boolean | null> {
	const header = pngHeader(bytes);
	if (!header || (header.channels !== 4 && header.channels !== 2)) return null;
	const { width, height, channels } = header;
	const alphaAt = (x: number) => x * channels + channels - 1;
	const midRow = Math.floor(height / 2);
	const midCol = Math.floor(width / 2);
	// The middle half of the row and of the column.
	const rowFrom = Math.floor(width / 4);
	const rowTo = Math.ceil((width * 3) / 4);
	const colFrom = Math.floor(height / 4);
	const colTo = Math.ceil((height * 3) / 4);
	let clear = 0;
	let counted = 0;
	const see = (alpha: number) => {
		counted++;
		if (alpha < 16) clear++;
	};
	try {
		for await (const { y, row } of pngRows(bytes)) {
			if (y === midRow)
				for (let x = rowFrom; x < rowTo; x++) see(row[alphaAt(x)]);
			if (y >= colFrom && y < colTo) see(row[alphaAt(midCol)]);
			// Past the middle row and column: the answer is known.
			if (y >= Math.max(midRow, colTo)) break;
		}
	} catch {
		return null;
	}
	if (counted === 0) return null;
	return clear / counted >= threshold;
}
