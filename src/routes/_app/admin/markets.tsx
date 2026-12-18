import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import {
	getMarketRankingFn,
	getTaxonomy,
} from "#/features/admin/catalog.functions";
import { MarketsPage } from "#/features/admin/markets-page";

export const Route = createFileRoute("/_app/admin/markets")({
	validateSearch: z.object({
		list: z.string().max(64).optional().catch(undefined),
	}),
	loaderDeps: ({ search }) => ({ list: search.list }),
	loader: async ({ deps }) => {
		const { markets } = await getTaxonomy();
		const selected = markets.find((m) => m.id === deps.list) ?? markets[0];
		const ranking = selected
			? await getMarketRankingFn({ data: { id: selected.id } })
			: null;
		return { markets, ranking };
	},
	head: () => ({ meta: [{ title: "Markets & rankings · Bedlam" }] }),
	staticData: { crumb: "Markets & rankings" },
	component: MarketsPage,
});
