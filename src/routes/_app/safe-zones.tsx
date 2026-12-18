import { createFileRoute } from "@tanstack/react-router";
import { SafeZoneChecker } from "#/features/safe-zones/safe-zone-checker";

export const Route = createFileRoute("/_app/safe-zones")({
	head: () => ({ meta: [{ title: "Safe zones · Bedlam" }] }),
	component: SafeZoneChecker,
});
