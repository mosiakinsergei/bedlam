import { getRouteApi } from "@tanstack/react-router";
import { Pencil } from "lucide-react";
import { useState } from "react";
import { Badge } from "#/components/ui/badge";
import { Button } from "#/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "#/components/ui/tabs";
import { PageHeader } from "#/features/admin/admin-ui";
import { BrandDialog } from "#/features/admin/taxonomy-pages";
import { BRAND_FILE_KINDS } from "./brand-files";
import { BrandFontFaces } from "./font-face";
import { BrandFiles } from "./kit-files";
import { OfferLayouts } from "./kit-layouts";
import { PanelColor } from "./kit-panel";
import { TextStyles } from "./kit-styles";

export const KIT_SECTIONS = ["files", "styles", "layouts"] as const;

const kitApi = getRouteApi("/_app/admin/brands/$brandId");

export function BrandKitPage() {
	const kit = kitApi.useLoaderData();
	const [editing, setEditing] = useState(false);
	const { section = "files" } = kitApi.useSearch();
	const navigate = kitApi.useNavigate();
	const fonts = kit.files.filter((f) => f.kind === "font");
	const copyExamples = kit.files.filter((f) => f.kind === "copy_example");
	return (
		<>
			<BrandFontFaces files={kit.files} />
			<PageHeader
				title={
					<>
						{kit.brand.name}{" "}
						{kit.brand.archived && <Badge variant="secondary">Archived</Badge>}
					</>
				}
				description="Logos, fonts, text styles, copy examples and offer layouts used by this brand's campaigns. Licence badges and disclaimers belong to markets, under Compliance."
				actions={
					<Button variant="outline" size="sm" onClick={() => setEditing(true)}>
						<Pencil data-icon="inline-start" />
						Rename or archive
					</Button>
				}
			/>
			{editing && (
				<BrandDialog brand={kit.brand} onClose={() => setEditing(false)} />
			)}
			<Tabs
				value={section}
				onValueChange={(value) =>
					void navigate({
						search: {
							section:
								value === "files"
									? undefined
									: (value as (typeof KIT_SECTIONS)[number]),
						},
						replace: true,
						resetScroll: false,
					})
				}
			>
				<TabsList>
					<TabsTrigger value="files">
						Files{" "}
						<span className="text-xs text-muted-foreground">
							{kit.files.length}
						</span>
					</TabsTrigger>
					<TabsTrigger value="styles">
						Text styles{" "}
						<span className="text-xs text-muted-foreground">
							{kit.styles.length + copyExamples.length}
						</span>
					</TabsTrigger>
					<TabsTrigger value="layouts">
						Layouts{" "}
						<span className="text-xs text-muted-foreground">
							{kit.brand.offerLayouts?.length ?? 1}
						</span>
					</TabsTrigger>
				</TabsList>
				<TabsContent value="files" className="pt-4">
					<BrandFiles
						brandId={kit.brand.id}
						files={kit.files.filter((f) => f.kind !== "copy_example")}
						maxUploadBytes={kit.maxUploadBytes}
						maxVideoBytes={kit.maxVideoBytes}
						kinds={BRAND_FILE_KINDS.filter((k) => k !== "copy_example")}
					/>
				</TabsContent>
				<TabsContent value="styles" className="flex flex-col gap-8 pt-4">
					<BrandFiles
						brandId={kit.brand.id}
						files={copyExamples}
						maxUploadBytes={kit.maxUploadBytes}
						maxVideoBytes={kit.maxVideoBytes}
						kinds={["copy_example"]}
					/>
					<TextStyles
						brandId={kit.brand.id}
						styles={kit.styles}
						fonts={fonts}
					/>
				</TabsContent>
				<TabsContent value="layouts" className="flex flex-col gap-8 pt-4">
					<PanelColor brandId={kit.brand.id} color={kit.brand.panelColor} />
					<OfferLayouts
						name={kit.brand.name}
						files={kit.files}
						styles={kit.styles}
						layouts={kit.brand.offerLayouts}
					/>
				</TabsContent>
			</Tabs>
		</>
	);
}
