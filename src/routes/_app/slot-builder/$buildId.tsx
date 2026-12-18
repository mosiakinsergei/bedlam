import { createFileRoute } from "@tanstack/react-router";
import { NotFoundState } from "#/components/route-states";
import { SlotBuildPage } from "#/features/slot-studio/slot-builder";
import { getSlotBuildPageFn } from "#/features/slot-studio/slot-builds.functions";

export const Route = createFileRoute("/_app/slot-builder/$buildId")({
	loader: ({ params }) => getSlotBuildPageFn({ data: { id: params.buildId } }),
	head: ({ loaderData }) => ({
		meta: [{ title: `${loaderData?.game.name ?? "Slot"} slot · Bedlam` }],
	}),
	staticData: {
		crumb: (data: { game: { name: string } }) => data?.game.name ?? "Slot",
	},
	component: SlotBuildRoute,
	notFoundComponent: () => <NotFoundState title="Slot not found" />,
});

function SlotBuildRoute() {
	const data = Route.useLoaderData();
	return (
		<div className="p-4 md:p-6">
			<SlotBuildPage
				buildId={data.id}
				gameName={data.game.name}
				isAdmin={data.isAdmin}
			/>
		</div>
	);
}
