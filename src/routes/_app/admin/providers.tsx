import { createFileRoute } from "@tanstack/react-router";
import { getTaxonomy } from "#/features/admin/catalog.functions";
import { ProvidersPage } from "#/features/admin/taxonomy-pages";

export const Route = createFileRoute("/_app/admin/providers")({
	loader: () => getTaxonomy(),
	head: () => ({ meta: [{ title: "Providers · Bedlam" }] }),
	staticData: { crumb: "Providers" },
	component: ProvidersPage,
});
