import { createFileRoute } from "@tanstack/react-router";
import { listSlotBuildsFn } from "#/features/slot-studio/slot-builds.functions";
import { SlotBuildsIndex } from "#/features/slot-studio/slot-builds-index";

export const Route = createFileRoute("/_app/slot-builder/")({
	loader: () => listSlotBuildsFn(),
	head: () => ({ meta: [{ title: "Slot builder · Bedlam" }] }),
	component: SlotBuildsIndex,
});
