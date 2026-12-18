import { createFileRoute } from "@tanstack/react-router";
import { AdminGames } from "#/features/admin/admin-games";
import { getAdminGames } from "#/features/admin/catalog.functions";

export const Route = createFileRoute("/_app/admin/")({
	loader: () => getAdminGames(),
	staticData: { crumb: "Games" },
	component: AdminGames,
});
