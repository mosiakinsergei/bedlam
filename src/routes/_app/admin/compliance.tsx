import { createFileRoute } from "@tanstack/react-router";
import { NotFoundState } from "#/components/route-states";
import { getComplianceFn } from "#/features/automation/compliance.functions";
import { CompliancePage } from "#/features/automation/compliance-page";

export const Route = createFileRoute("/_app/admin/compliance")({
	loader: () => getComplianceFn(),
	head: () => ({ meta: [{ title: "Compliance · Bedlam" }] }),
	staticData: { crumb: "Compliance" },
	component: CompliancePage,
	notFoundComponent: () => <NotFoundState title="Page not found" />,
});
