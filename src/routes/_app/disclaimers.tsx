import { createFileRoute } from "@tanstack/react-router";
import { getDisclaimerLibraryFn } from "#/features/disclaimers/disclaimers.functions";
import { DisclaimersPage } from "#/features/disclaimers/disclaimers-page";
import { disclaimersSearch } from "#/features/disclaimers/schemas";

export const Route = createFileRoute("/_app/disclaimers")({
	// Unknown markets and brands fall back to the first of each.
	validateSearch: disclaimersSearch,
	loader: () => getDisclaimerLibraryFn(),
	head: () => ({ meta: [{ title: "Disclaimers · Bedlam" }] }),
	component: DisclaimersPage,
});
