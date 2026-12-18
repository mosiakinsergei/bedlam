import { getSearchIndex } from "./search.functions";
import type { SearchIndex } from "./types";

/**
 * Client cache for the compact search projection. Loaded lazily when the
 * command dialog first opens and dropped after any content mutation.
 */
let pending: Promise<SearchIndex> | null = null;
let loadedAt = 0;
const MAX_AGE_MS = 5 * 60 * 1000;

export function loadSearchIndex(): Promise<SearchIndex> {
	if (!pending || Date.now() - loadedAt > MAX_AGE_MS) {
		loadedAt = Date.now();
		pending = getSearchIndex().catch((error) => {
			pending = null;
			throw error;
		});
	}
	return pending;
}

export function invalidateSearchIndex() {
	pending = null;
}
