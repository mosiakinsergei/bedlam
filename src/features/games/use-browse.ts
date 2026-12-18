import { getRouteApi, useNavigate } from "@tanstack/react-router";
import { useCallback, useMemo } from "react";
import { applyBrowse, type BrowseSearch, resolveBrowse } from "./browse";

const rootApi = getRouteApi("/_app");

/** Shared browse state for the index and the sidebar, backed by the URL. */
export function useBrowse() {
	const library = rootApi.useLoaderData();
	const search = rootApi.useSearch();
	const navigate = useNavigate();

	const ctx = useMemo(
		() => ({
			marketCodes: new Set(library.markets.map((m) => m.code)),
			providerSlugs: new Set(library.providers.map((p) => p.slug)),
		}),
		[library.markets, library.providers],
	);
	const state = useMemo(() => resolveBrowse(search, ctx), [search, ctx]);
	const rows = useMemo(
		() => applyBrowse(library.games, state),
		[library.games, state],
	);

	const update = useCallback(
		(patch: Partial<BrowseSearch>, opts: { toIndex?: boolean } = {}) => {
			void navigate({
				to: opts.toIndex ? "/" : ".",
				search: (prev: BrowseSearch) => {
					const next: BrowseSearch = { ...prev, ...patch };
					// Rank sorting needs a market; drop it when the market is cleared.
					if ("market" in patch && !patch.market && next.sort === "rank")
						next.sort = undefined;
					if (
						"market" in patch &&
						patch.market &&
						prev.market !== patch.market &&
						next.sort === "rank"
					) {
						next.sort = undefined;
					}
					// Popularity is the All-markets order; a market uses its rank.
					if ("market" in patch && patch.market && next.sort === "popularity")
						next.sort = undefined;
					return next;
				},
				replace: true,
			});
		},
		[navigate],
	);

	return { library, state, rows, update };
}
