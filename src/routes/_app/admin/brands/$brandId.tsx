import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { NotFoundState } from "#/components/route-states";
import { getBrandKitFn } from "#/features/automation/brand-kit.functions";
import {
	BrandKitPage,
	KIT_SECTIONS,
} from "#/features/automation/brand-kit-page";

export const Route = createFileRoute("/_app/admin/brands/$brandId")({
	validateSearch: z.object({
		section: z.enum(KIT_SECTIONS).optional().catch(undefined),
	}),
	loader: ({ params }) => getBrandKitFn({ data: { id: params.brandId } }),
	head: ({ loaderData }) => ({
		meta: [{ title: `${loaderData?.brand.name ?? "Brand"} · Bedlam` }],
	}),
	staticData: {
		crumb: (data: { brand: { name: string } }) => data?.brand.name ?? "Brand",
	},
	component: BrandKitPage,
	notFoundComponent: () => <NotFoundState title="Brand not found" />,
});
