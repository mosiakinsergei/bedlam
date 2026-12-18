import { createFileRoute, notFound, Outlet } from "@tanstack/react-router";
import { NotFoundState } from "#/components/route-states";
import { getViewer } from "#/features/games/games.functions";

export const Route = createFileRoute("/_app/admin")({
	// UI gate only; every admin server function enforces admin independently.
	beforeLoad: async () => {
		const viewer = await getViewer();
		if (!viewer.isAdmin) throw notFound();
	},
	head: () => ({ meta: [{ title: "Admin · Bedlam" }] }),
	component: () => (
		<div className="flex flex-col gap-6 p-4 md:p-6">
			<Outlet />
		</div>
	),
	notFoundComponent: () => (
		<NotFoundState
			title="Admins only"
			description="This page is for library admins."
		/>
	),
});
