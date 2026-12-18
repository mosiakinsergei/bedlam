import { getRouteApi, Link } from "@tanstack/react-router";
import { ExternalLink } from "lucide-react";
import { GameThumb } from "#/components/game-thumb";
import { Badge } from "#/components/ui/badge";
import { Button } from "#/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "#/components/ui/tabs";
import { CategoryBadge } from "#/features/games/category-ui";
import { AssetManager } from "./assets";
import { GameDetailsEditor } from "./details";
import { MotionFileManager } from "./motion-files";
import { ProjectManager } from "./projects";
import { ScreencastManager } from "./screencasts";

const routeApi = getRouteApi("/_app/admin/games/$gameId");

export const EDITOR_SECTIONS = [
	"details",
	"assets",
	"screencasts",
	"projects",
] as const;

export function GameEditor() {
	const { game, providers, markets, brands, maxUploadBytes, maxMotionBytes } =
		routeApi.useLoaderData();
	const { section = "details" } = routeApi.useSearch();
	const navigate = routeApi.useNavigate();

	return (
		<>
			<div className="flex items-center gap-3">
				<GameThumb
					name={game.name}
					src={game.iconUrl}
					className="size-12 rounded-lg"
				/>
				<div className="min-w-0">
					<h1 className="flex items-center gap-2 text-xl font-semibold tracking-tight">
						{game.name} <CategoryBadge category={game.category} />
						{game.archived && <Badge variant="secondary">Archived</Badge>}
					</h1>
					<p className="text-sm text-muted-foreground">{game.provider.name}</p>
				</div>
				{!game.archived && (
					<Button variant="outline" size="sm" className="ml-auto" asChild>
						<Link to="/games/$gameSlug" params={{ gameSlug: game.slug }}>
							<ExternalLink data-icon="inline-start" />
							Game page
						</Link>
					</Button>
				)}
			</div>
			<Tabs
				value={section}
				onValueChange={(value) =>
					void navigate({
						search: (prev) => ({
							...prev,
							section:
								value === "details"
									? undefined
									: (value as (typeof EDITOR_SECTIONS)[number]),
						}),
						replace: true,
						resetScroll: false,
					})
				}
			>
				<div className="-mx-4 overflow-x-auto px-4 md:mx-0 md:px-0">
					<TabsList>
						<TabsTrigger value="details">Details</TabsTrigger>
						<TabsTrigger value="assets">
							Static assets{" "}
							<span className="text-xs text-muted-foreground">
								{game.assets.length}
							</span>
						</TabsTrigger>
						<TabsTrigger value="screencasts">
							Motion assets{" "}
							<span className="text-xs text-muted-foreground">
								{game.motionFiles.length +
									game.screencasts.raw.length +
									game.screencasts.edited.length}
							</span>
						</TabsTrigger>
						<TabsTrigger value="projects">
							Projects{" "}
							<span className="text-xs text-muted-foreground">
								{game.projects.length}
							</span>
						</TabsTrigger>
					</TabsList>
				</div>
				<TabsContent value="details" className="pt-4">
					<GameDetailsEditor
						key={game.revision}
						game={game}
						providers={providers}
					/>
				</TabsContent>
				<TabsContent value="assets" className="pt-4">
					<AssetManager
						gameId={game.id}
						assets={game.assets}
						maxUploadBytes={maxUploadBytes}
					/>
				</TabsContent>
				<TabsContent value="screencasts" className="flex flex-col gap-6 pt-4">
					<MotionFileManager
						gameId={game.id}
						files={game.motionFiles}
						maxMotionBytes={maxMotionBytes}
					/>
					<ScreencastManager
						gameId={game.id}
						raw={game.screencasts.raw}
						edited={game.screencasts.edited}
					/>
				</TabsContent>
				<TabsContent value="projects" className="pt-4">
					<ProjectManager
						gameId={game.id}
						projects={game.projects}
						brands={brands}
						markets={markets}
					/>
				</TabsContent>
			</Tabs>
		</>
	);
}
