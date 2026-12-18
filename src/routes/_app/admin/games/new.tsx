import { createFileRoute } from "@tanstack/react-router";
import { PageHeader } from "#/features/admin/admin-ui";
import { getTaxonomy } from "#/features/admin/catalog.functions";
import { NewGameForm } from "#/features/admin/game-editor/details";

export const Route = createFileRoute("/_app/admin/games/new")({
	loader: () => getTaxonomy(),
	head: () => ({ meta: [{ title: "New game · Bedlam" }] }),
	staticData: { crumb: "New game" },
	component: NewGamePage,
});

function NewGamePage() {
	const { providers } = Route.useLoaderData();
	return (
		<>
			<PageHeader
				title="New game"
				description="Create the game, then add its thumbnail, images, footage, and projects."
			/>
			<NewGameForm providers={providers} />
		</>
	);
}
