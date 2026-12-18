import type { Channel } from "#/features/automation/formats";
import type { StaticSettings } from "#/features/campaigns/static";
import { copyTimingOf, DEFAULT_COPY_TIMING } from "#/render/copy-timing";
import type { FormatId } from "#/render/types";
import type {
	BlockWords,
	ExportCopy,
	ResizeLayout,
	TextBlock,
} from "./schemas";

/**
 * A video's text blocks: what the channel's layout holds, read the same
 * way by the server's specs and the editor. Layouts from before blocks
 * (one copy and its timing) read as one block, and an export's words from
 * then as that block's.
 */

/** The block a layout from before text blocks has. */
export const FIRST_BLOCK = "main";

/** The style a new block takes: the offer only in PSMM, where it belongs. */
export const defaultStyle = (
	channel: Channel,
	offerAllowed: boolean,
): TextBlock["style"] =>
	channel === "psmm" && offerAllowed ? "offer" : "copy";

export function blocksOf(
	layout: ResizeLayout,
	channel: Channel,
	offerAllowed: boolean,
	seconds: number,
): TextBlock[] {
	if (layout.textBlocks) return layout.textBlocks;
	const t = copyTimingOf(layout.copyTiming, seconds);
	return [
		{
			id: FIRST_BLOCK,
			style: defaultStyle(channel, offerAllowed),
			in: t.in,
			out: t.out,
			inAnim: t.inAnim,
			outAnim: t.outAnim,
		},
	];
}

/** An export's words for a block (its one copy, for the first block of old). */
export function wordsOf(copy: ExportCopy, blockId: string): BlockWords {
	const own = copy.blocks?.[blockId];
	if (own) return own;
	if (blockId === FIRST_BLOCK)
		return {
			lines: copy.lines,
			offer: copy.offer,
			offerLayout: copy.offerLayout,
		};
	return { lines: null, offer: null };
}

/**
 * A new block at `at` seconds. A block still open at that moment (no out)
 * ends there, so adding text scene by scene needs no other change.
 */
export function addBlockAt(
	blocks: TextBlock[],
	at: number,
	style: TextBlock["style"],
	id: string,
): TextBlock[] {
	const closed = blocks.map((b) =>
		b.out === null && b.in < at ? { ...b, out: at } : b,
	);
	return [
		...closed,
		{
			id,
			style,
			in: at,
			out: null,
			inAnim: DEFAULT_COPY_TIMING.inAnim,
			outAnim: DEFAULT_COPY_TIMING.outAnim,
		},
	].sort((a, b) => a.in - b.in);
}

type PlaceFormat = keyof NonNullable<TextBlock["place"]>;
const isPlaceFormat = (f: FormatId): f is PlaceFormat =>
	f === "reels" ||
	f === "stories" ||
	f === "portrait" ||
	f === "square" ||
	f === "youtube";

/** The block's place in a format as the static ad's copy tweaks. */
export function blockTweaks(block: TextBlock, format: FormatId) {
	const p = isPlaceFormat(format) ? block.place?.[format] : undefined;
	return { textX: p?.x ?? 0, textY: p?.y ?? 0, textSize: p?.size ?? 1 };
}

/**
 * The layout as the editor's placement sees it while a block is selected:
 * the format's copy place is the block's.
 */
export function withBlockPlace(
	layout: ResizeLayout,
	block: TextBlock,
	format: FormatId,
): StaticSettings {
	const t = blockTweaks(block, format);
	return { ...layout, [format]: { ...layout[format], ...t } };
}

/**
 * Takes the copy place the placement wrote for the format back into the
 * block, leaving the format's own copy place as it was.
 */
export function applyBlockPlace(
	before: ResizeLayout,
	after: StaticSettings,
	blockId: string,
	format: FormatId,
	blocks: TextBlock[],
): ResizeLayout {
	const own = after[format] ?? {};
	const { textX, textY, textSize, ...rest } = own;
	const kept = before[format] ?? {};
	const next: ResizeLayout = {
		...before,
		...after,
		[format]: {
			...rest,
			...(kept.textX !== undefined && { textX: kept.textX }),
			...(kept.textY !== undefined && { textY: kept.textY }),
			...(kept.textSize !== undefined && { textSize: kept.textSize }),
		},
	};
	if (!isPlaceFormat(format)) return next;
	next.textBlocks = blocks.map((b) =>
		b.id === blockId
			? {
					...b,
					place: {
						...b.place,
						[format]: { x: textX ?? 0, y: textY ?? 0, size: textSize ?? 1 },
					},
				}
			: b,
	);
	return next;
}

/** "Text 2 (4.0–8.5 s)", to say which block a problem is in. */
export function blockLabel(blocks: TextBlock[], id: string) {
	const i = blocks.findIndex((b) => b.id === id);
	const b = blocks[i];
	if (!b) return "Text";
	const span =
		b.out === null
			? `from ${b.in.toFixed(1)} s`
			: `${b.in.toFixed(1)}–${b.out.toFixed(1)} s`;
	return `Text ${i + 1} (${span})`;
}
