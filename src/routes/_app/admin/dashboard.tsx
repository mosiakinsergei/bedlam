import { createFileRoute } from "@tanstack/react-router";
import { getAdminGames } from "#/features/admin/catalog.functions";
import { dashboardSearchSchema } from "#/features/admin/coverage";
import { AdminDashboard } from "#/features/admin/dashboard";

export const Route = createFileRoute("/_app/admin/dashboard")({
	validateSearch: dashboardSearchSchema,
	loader: () => getAdminGames(),
	head: () => ({ meta: [{ title: "Dashboard · Bedlam" }] }),
	staticData: { crumb: "Dashboard" },
	component: AdminDashboard,
});
