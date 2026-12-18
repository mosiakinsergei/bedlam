import { createFileRoute } from "@tanstack/react-router";
import { NotFoundState } from "#/components/route-states";
import { GamePage } from "#/features/games/game-page";
import { gameSearchSchema } from "#/features/games/game-search";
import { getGame } from "#/features/games/games.functions";

export const Route = createFileRoute("/_app/games/$gameSlug")({
	validateSearch: gameSearchSchema,
	loader: ({ params }) => getGame({ data: { slug: params.gameSlug } }),
	head: ({ loaderData }) => ({
		meta: [
			{ title: loaderData ? `${loaderData.name} · Bedlam` : "Game · Bedlam" },
		],
	}),
	staticData: { crumb: (game: { name: string }) => game?.name ?? "Game" },
	component: GamePage,
	notFoundComponent: () => <NotFoundState title="Game not found" />,
});
