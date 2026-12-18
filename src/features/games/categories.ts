/** Game category: slot (source “Casino”) or live casino table/show. */
export const GAME_CATEGORIES = ["slot", "live"] as const;
export type GameCategory = (typeof GAME_CATEGORIES)[number];

export const GAME_CATEGORY_LABELS: Record<GameCategory, string> = {
	slot: "Slot",
	live: "Live Casino",
};
