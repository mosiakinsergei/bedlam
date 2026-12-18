import { createFileRoute } from "@tanstack/react-router";
import { NotFoundState } from "#/components/route-states";
import { getAutomationSettingsFn } from "#/features/automation/brand-kit.functions";
import { AutomationSettingsPage } from "#/features/automation/settings-page";

export const Route = createFileRoute("/_app/admin/models")({
	loader: () => getAutomationSettingsFn(),
	head: () => ({ meta: [{ title: "AI models & formats · Bedlam" }] }),
	staticData: { crumb: "AI models & formats" },
	component: AutomationSettingsPage,
	notFoundComponent: () => <NotFoundState title="Page not found" />,
});
