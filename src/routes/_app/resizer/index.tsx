import { createFileRoute } from "@tanstack/react-router";
import { listResizesFn } from "#/features/resizer/resizer.functions";
import { ResizerIndex } from "#/features/resizer/resizer-index";

export const Route = createFileRoute("/_app/resizer/")({
	loader: () => listResizesFn(),
	head: () => ({ meta: [{ title: "Resizer · Bedlam" }] }),
	component: ResizerIndex,
});
