import { createFileRoute } from "@tanstack/react-router";
import { getTaxonomy } from "#/features/admin/catalog.functions";
import { BrandsPage } from "#/features/admin/taxonomy-pages";
import { getBrandKitIndexFn } from "#/features/automation/brand-kit.functions";

export const Route = createFileRoute("/_app/admin/brands/")({
	loader: async () => {
		const [{ brands, markets }, kits] = await Promise.all([
			getTaxonomy(),
			getBrandKitIndexFn(),
		]);
		const counts = new Map(kits.map((k) => [k.id, k]));
		return {
			markets: markets.map((m) => ({ id: m.id, name: m.name })),
			brands: brands.map((b) => ({
				...b,
				files: counts.get(b.id)?.files ?? 0,
				styles: counts.get(b.id)?.styles ?? 0,
			})),
		};
	},
	head: () => ({ meta: [{ title: "Brands · Bedlam" }] }),
	staticData: { crumb: "Brands" },
	component: BrandsPage,
});
