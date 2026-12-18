import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { NewCampaign } from "#/features/campaigns/new-campaign";
import { getNewCampaignDataFn } from "#/features/campaigns/static.functions";

/** New campaign questionnaire; `?game=<slug>` starts with that game picked. */
export const Route = createFileRoute("/_app/campaigns/new")({
	validateSearch: z.object({
		game: z.string().max(100).optional().catch(undefined),
	}),
	loader: () => getNewCampaignDataFn(),
	head: () => ({ meta: [{ title: "New campaign · Bedlam" }] }),
	staticData: { crumb: "New campaign" },
	component: NewCampaignRoute,
});

function NewCampaignRoute() {
	const data = Route.useLoaderData();
	const { game } = Route.useSearch();
	return (
		<div className="flex flex-col gap-6 p-4 md:p-6">
			<NewCampaign key={game ?? ""} data={data} initialGame={game} />
		</div>
	);
}
