import { createFileRoute, notFound } from "@tanstack/react-router";
import { NotFoundState } from "#/components/route-states";
import { getManifestPageFn } from "#/features/manifest/manifest.functions";
import { ManifestPage } from "#/features/manifest/manifest-page";

export const Route = createFileRoute("/_app/games/$gameSlug_/manifest")({
	loader: async ({ params, parentMatchPromise }) => {
		// The library snapshot already maps slugs to ids.
		const { loaderData } = await parentMatchPromise;
		const game = loaderData?.games.find((g) => g.slug === params.gameSlug);
		if (!game) throw notFound();
		return getManifestPageFn({ data: { id: game.id } });
	},
	head: ({ loaderData }) => ({
		meta: [
			{
				title: `${loaderData?.game.name ?? "Game"} · What the AI knows · Bedlam`,
			},
		],
	}),
	staticData: { crumb: "What the AI knows" },
	component: ManifestPage,
	notFoundComponent: () => <NotFoundState title="Page not found" />,
});
