import { createFileRoute } from "@tanstack/react-router";
import { NotFoundState } from "#/components/route-states";
import { getNewCampaignDataFn } from "#/features/campaigns/static.functions";
import { ResizePage } from "#/features/resizer/resize-page";
import { getResizeFn } from "#/features/resizer/resizer.functions";

export const Route = createFileRoute("/_app/resizer/$resizeId")({
	loader: async ({ params }) => {
		const [page, choices] = await Promise.all([
			getResizeFn({ data: { id: params.resizeId } }),
			// Brands (with their markets) and markets, for adding exports.
			getNewCampaignDataFn(),
		]);
		return { ...page, brands: choices.brands, markets: choices.markets };
	},
	head: ({ loaderData }) => ({
		meta: [{ title: `${loaderData?.resize.name ?? "Resize"} · Bedlam` }],
	}),
	staticData: {
		crumb: (data: { resize: { name: string } }) =>
			data?.resize.name ?? "Resize",
	},
	component: () => (
		<div className="p-4 md:p-6">
			<ResizePage />
		</div>
	),
	notFoundComponent: () => <NotFoundState title="Resize not found" />,
});
