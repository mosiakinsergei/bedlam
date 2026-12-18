import { useMemo } from "react";
import { Badge } from "#/components/ui/badge";
import { OfferSample, SAMPLE_OFFER } from "#/features/campaigns/offer-sample";
import {
	brandLayouts,
	OFFER_LAYOUT_LABELS,
	type OfferLayoutId,
} from "#/features/campaigns/static";
import { houseStyles } from "#/render/house-styles";
import type { RenderImage, RenderProps, StyleRole } from "#/render/types";
import type { TextStyleLike } from "./text-style-css";
import type { BrandFileView, TextStyleView } from "./types";

/**
 * The brand as the renderer draws it, from its kit: its fonts, its own text
 * style per role (house styles in its first font for the rest, as renders
 * do), and its offer box and ribbon.
 */
function kitBrand(
	name: string,
	files: BrandFileView[],
	styles: TextStyleView[],
): RenderProps["brand"] {
	const fonts = files
		.filter((f) => f.kind === "font")
		.map((f) => ({ id: f.id, url: f.previewUrl ?? f.downloadUrl }));
	const own: Partial<Record<StyleRole, TextStyleLike>> = {};
	for (const { id: _id, revision: _r, role, name: _n, ...style } of styles)
		own[role] ??= style;
	const house = houseStyles(fonts[0]?.id ?? null);
	const resolved = Object.fromEntries(
		(Object.keys(house) as StyleRole[]).map((role) => {
			const { name: _n, ...style } = house[role];
			return [role, own[role] ?? style];
		}),
	) as Record<StyleRole, TextStyleLike>;
	const art = (kind: "offer_box" | "offer_ribbon"): RenderImage | null => {
		const file = files.find((f) => f.kind === kind);
		return file
			? {
					url: file.previewUrl ?? file.downloadUrl,
					width: file.width ?? 0,
					height: file.height ?? 0,
				}
			: null;
	};
	const box = art("offer_box");
	const ribbon = art("offer_ribbon");
	return {
		name,
		logo: { url: "", width: 0, height: 0 },
		fonts,
		styles: resolved,
		...(box || ribbon ? { offerArt: { box, ribbon } } : {}),
	};
}

/**
 * This brand's own PSMM offer layouts, as its ads draw them. Layouts belong
 * to one brand and aren't swapped between brands; new ones are built from
 * the brand's copy examples.
 */
export function OfferLayouts({
	name,
	files,
	styles,
	layouts,
}: {
	name: string;
	files: BrandFileView[];
	styles: TextStyleView[];
	/** As stored; null when none were built for this brand yet. */
	layouts: OfferLayoutId[] | null;
}) {
	const brand = useMemo(
		() => kitBrand(name, files, styles),
		[name, files, styles],
	);
	const own = brandLayouts(layouts);
	return (
		<div className="flex flex-col gap-4">
			<p className="text-sm text-muted-foreground">
				{layouts
					? `How ${name}'s PSMM welcome offer is laid out in its own ads, drawn with its fonts and text styles. Campaigns for ${name} choose among these; the first is the default.`
					: `No offer layout of ${name}'s own has been built yet, so its campaigns use the house layout below. Upload copy examples of its offers so one can be built.`}
			</p>
			<ul className="grid gap-4 sm:grid-cols-2">
				{own.map((layout, i) => (
					<li key={layout} className="flex flex-col gap-2">
						<OfferSample
							brand={brand}
							offer={SAMPLE_OFFER}
							layout={layout}
							className="overflow-hidden rounded-lg border"
						/>
						<div className="flex items-center gap-2">
							<span className="sr-only">{OFFER_LAYOUT_LABELS[layout]}</span>
							{i === 0 && <Badge variant="secondary">Default</Badge>}
						</div>
					</li>
				))}
			</ul>
		</div>
	);
}
