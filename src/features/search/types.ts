import type { GameCategory } from "#/features/games/categories";

/**
 * Compact authenticated search projection. Contains no image bytes, URLs,
 * or admin configuration.
 */
export interface SearchIndex {
	games: {
		id: string;
		slug: string;
		name: string;
		aliases: string[];
		providerName: string;
		category: GameCategory;
		iconUrl: string | null;
	}[];
	providers: { id: string; slug: string; name: string; aliases: string[] }[];
	projects: {
		id: string;
		gameSlug: string;
		gameName: string;
		brandName: string;
		marketCodes: string[];
		jiraKeys: string[];
	}[];
}

export type SearchGroupKey = "games" | "providers" | "projects";

export type SearchHit =
	| { kind: "games"; score: number; item: SearchIndex["games"][number] }
	| { kind: "providers"; score: number; item: SearchIndex["providers"][number] }
	| { kind: "projects"; score: number; item: SearchIndex["projects"][number] };

export interface SearchGroup {
	key: SearchGroupKey;
	label: string;
	hits: SearchHit[];
	/** Every match, shown or not: games offer "See all" when it is more. */
	total: number;
}
