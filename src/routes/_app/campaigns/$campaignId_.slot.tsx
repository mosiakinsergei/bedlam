import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { NotFoundState } from "#/components/route-states";
import { getCampaignFn } from "#/features/campaigns/campaigns.functions";
import { SlotBuilderPage } from "#/features/slot-studio/slot-builder";

export const Route = createFileRoute("/_app/campaigns/$campaignId_/slot")({
	// One builder per version; without one, the version the campaign shows.
	validateSearch: z.object({
		version: z.enum(["osmm", "psmm", "pgm"]).optional().catch(undefined),
	}),
	loader: async ({ params }) => {
		const page = await getCampaignFn({ data: { id: params.campaignId } });
		return {
			campaignId: page.campaign.id,
			gameName: page.campaign.game.name,
			version: page.campaign.version,
			isAdmin: page.isAdmin,
		};
	},
	head: ({ loaderData }) => ({
		meta: [{ title: `${loaderData?.gameName ?? "Campaign"} slot · Bedlam` }],
	}),
	staticData: { crumb: "Slot" },
	component: SlotBuilderRoute,
	notFoundComponent: () => <NotFoundState title="Campaign not found" />,
});

function SlotBuilderRoute() {
	const data = Route.useLoaderData();
	const { version } = Route.useSearch();
	return (
		<div className="p-4 md:p-6">
			<SlotBuilderPage
				campaignId={data.campaignId}
				version={version ?? data.version}
				gameName={data.gameName}
				isAdmin={data.isAdmin}
			/>
		</div>
	);
}
