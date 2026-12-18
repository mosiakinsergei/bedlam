import { createFileRoute } from "@tanstack/react-router";
import { getCampaignsFn } from "#/features/campaigns/campaigns.functions";
import { CampaignsIndex } from "#/features/campaigns/campaigns-index";
import { campaignsSearchSchema } from "#/features/campaigns/list-filter";

export const Route = createFileRoute("/_app/campaigns/")({
	// Search and filters; invalid values fall back to "all".
	validateSearch: campaignsSearchSchema,
	loader: () => getCampaignsFn(),
	head: () => ({ meta: [{ title: "Campaigns · Bedlam" }] }),
	component: CampaignsIndex,
});
