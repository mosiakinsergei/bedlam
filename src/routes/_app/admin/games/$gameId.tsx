import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { NotFoundState } from "#/components/route-states";
import { getAdminEditorData } from "#/features/admin/catalog.functions";
import {
	EDITOR_SECTIONS,
	GameEditor,
} from "#/features/admin/game-editor/game-editor";

export const Route = createFileRoute("/_app/admin/games/$gameId")({
	validateSearch: z.object({
		section: z.enum(EDITOR_SECTIONS).optional().catch(undefined),
	}),
	loader: ({ params }) => getAdminEditorData({ data: { id: params.gameId } }),
	head: ({ loaderData }) => ({
		meta: [{ title: `Edit ${loaderData?.game.name ?? "game"} · Bedlam` }],
	}),
	staticData: {
		crumb: (data: { game: { name: string } }) => data?.game.name ?? "Game",
	},
	component: GameEditor,
	notFoundComponent: () => <NotFoundState title="Game not found" />,
});
