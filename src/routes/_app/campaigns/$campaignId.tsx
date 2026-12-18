import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { NotFoundState } from "#/components/route-states";
import { CampaignPage } from "#/features/campaigns/campaign-page";
import { getCampaignFn } from "#/features/campaigns/campaigns.functions";
import { getStaticFn } from "#/features/campaigns/static.functions";

export const Route = createFileRoute("/_app/campaigns/$campaignId")({
	// Opens the part the campaign didn't start with (static ads or video).
	validateSearch: z.object({
		tab: z.enum(["static", "video"]).optional().catch(undefined),
	}),
	loader: async ({ params }) => {
		const [page, staticPart] = await Promise.all([
			getCampaignFn({ data: { id: params.campaignId } }),
			getStaticFn({ data: { id: params.campaignId } }),
		]);
		return { ...page, staticPart };
	},
	head: ({ loaderData }) => ({
		meta: [
			{
				title: `${loaderData?.campaign.game.name ?? "Campaign"} campaign · Bedlam`,
			},
		],
	}),
	staticData: {
		crumb: (data: { campaign: { game: { name: string } } }) =>
			data?.campaign.game.name ?? "Campaign",
	},
	component: () => (
		<div className="p-4 md:p-6">
			<CampaignPage />
		</div>
	),
	notFoundComponent: () => <NotFoundState title="Campaign not found" />,
});
