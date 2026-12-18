/**
 * The built slot's layer groups for After Effects (owner, 2026-10-24: "when
 * exported to After Effects it will have all the correct layers and names for
 * everything"), bottom to top as the scene stacks them. Each renders alone as
 * a transparent clip named `<group> <part>` (the export's naming convention).
 * Characters and effects sit at more than one depth, so each depth is its
 * own layer. `bg-art` (the slot's own background colour, art and dim) draws
 * only in the slot-only export: in an ad the slot is transparent.
 */
export const BUILT_LAYERS = [
	{ id: "bg-art", group: "BG", part: "Background" },
	{ id: "bg-ambient", group: "BG", part: "Ambient particles" },
	{ id: "fx-back", group: "FX", part: "Behind the slot" },
	{ id: "char-header", group: "CHAR", part: "Header characters" },
	{ id: "char-back", group: "CHAR", part: "Behind the reels" },
	{ id: "slot-reels", group: "SLOT", part: "Reels and symbols" },
	{ id: "slot-highlight", group: "SLOT", part: "Win highlight" },
	{ id: "slot-ui", group: "SLOT", part: "Game UI" },
	{ id: "logo", group: "LOGO", part: "Game logo" },
	{ id: "win-backdrop", group: "WIN", part: "Backdrop" },
	{ id: "fx-over", group: "FX", part: "Over the slot" },
	{ id: "char-over", group: "CHAR", part: "Characters" },
	{ id: "win-title", group: "WIN", part: "Title" },
	{ id: "win-plaque", group: "WIN", part: "Plaque" },
	{ id: "win-amount", group: "WIN", part: "Amount" },
	{ id: "char-top", group: "CHAR", part: "Over the win" },
	{ id: "fx-top", group: "FX", part: "Coins and effects" },
] as const;
export type BuiltLayer = (typeof BUILT_LAYERS)[number]["id"];
