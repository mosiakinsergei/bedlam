import type { BrowseGame } from "./browse";

export interface ContentCounts {
	assets: number;
	raw: number;
	edited: number;
	projects: number;
}

export interface MarketSummary {
	id: string;
	code: string;
	name: string;
}

export interface ProviderSummary {
	id: string;
	slug: string;
	name: string;
}

export interface LibraryGame extends BrowseGame {
	providerId: string;
	iconUrl: string | null;
	counts: ContentCounts;
}

export interface LibrarySnapshot {
	markets: MarketSummary[];
	providers: ProviderSummary[];
	games: LibraryGame[];
}

/** Larger square page logo; served from the same authenticated icon route. */
export const logoUrlFor = (gameId: string, logoKey: string | null) =>
	logoKey
		? `/media/icons/${gameId}?variant=logo&v=${encodeURIComponent(logoKey.split("/").pop() ?? "")}`
		: null;

export const iconUrlFor = (gameId: string, iconKey: string | null) =>
	iconKey
		? `/media/icons/${gameId}?v=${encodeURIComponent(iconKey.split("/").pop() ?? "")}`
		: null;
