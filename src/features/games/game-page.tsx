import { getRouteApi, Link, useNavigate } from "@tanstack/react-router";
import {
	Check,
	Download,
	Ellipsis,
	ExternalLink,
	FileJson,
	Megaphone,
	Pencil,
	Plus,
} from "lucide-react";
import { GameThumb } from "#/components/game-thumb";
import { Badge } from "#/components/ui/badge";
import { Button } from "#/components/ui/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuGroup,
	DropdownMenuItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "#/components/ui/dropdown-menu";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "#/components/ui/tabs";
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "#/components/ui/tooltip";
import { AssetManager } from "#/features/admin/game-editor/assets";
import { MotionFileManager } from "#/features/admin/game-editor/motion-files";
import { ProjectManager } from "#/features/admin/game-editor/projects";
import { ScreencastManager } from "#/features/admin/game-editor/screencasts";
import { AssetGrid } from "#/features/assets/asset-grid";
import { formatBytes } from "#/features/assets/files";
import { DescribeMissing } from "#/features/manifest/describe-missing";
import { GameProfileCard } from "#/features/manifest/game-profile";
import { ProjectGrid } from "#/features/projects/project-grid";
import { MotionAssets } from "#/features/screencasts/screencast-list";
import { CategoryBadge } from "./category-ui";
import type { GameTab } from "./game-search";

const routeApi = getRouteApi("/_app/games/$gameSlug");
const rootApi = getRouteApi("/_app");

export function GamePage() {
	const game = routeApi.useLoaderData();
	const search = routeApi.useSearch();
	const { viewer, jiraBaseUrl, markets } = rootApi.useLoaderData();
	const navigate = useNavigate();
	const tab: GameTab = search.tab ?? "assets";
	const editing = search.edit === true;
	const { brands, maxUploadBytes, maxMotionBytes } = game.editing;

	const setSearch = (patch: Record<string, string | boolean | undefined>) =>
		void navigate({
			to: ".",
			search: (prev: Record<string, unknown>) => ({ ...prev, ...patch }),
			replace: true,
			resetScroll: false,
		});

	// The page shows what a browser previews or plays; sources (PSD, SVG,
	// PDF, …) are in "Download all assets" and in Add content.
	const shownAssets = game.assets.filter((a) => !a.downloadOnly);
	const shownMotion = game.motionFiles.filter((m) => !m.downloadOnly);
	const hasLinks =
		game.screencasts.raw.length > 0 || game.screencasts.edited.length > 0;

	const tabs: { value: GameTab; label: string; count: number }[] = [
		{ value: "assets", label: "Static assets", count: shownAssets.length },
		{
			value: "motion",
			label: "Motion assets",
			count:
				shownMotion.length +
				game.screencasts.raw.length +
				game.screencasts.edited.length,
		},
		{ value: "projects", label: "Projects", count: game.projects.length },
	];

	return (
		<div className="flex flex-col gap-6 p-4 md:p-6">
			<div className="flex flex-wrap items-start gap-4 sm:flex-nowrap">
				<GameThumb
					name={game.name}
					src={game.logoUrl}
					className="size-24 rounded-xl text-2xl md:size-32"
				/>
				<div className="flex min-w-0 flex-1 flex-col gap-1.5">
					<div className="flex min-w-0 items-center gap-2">
						<h1
							className="min-w-0 text-2xl font-semibold tracking-tight sm:truncate"
							title={game.name}
						>
							{game.name}
						</h1>
						<CategoryBadge category={game.category} />
					</div>
					<p className="text-sm text-muted-foreground">
						<Link
							to="/"
							search={(prev) => ({ ...prev, provider: game.provider.slug })}
							className="underline-offset-4 hover:underline"
						>
							{game.provider.name}
						</Link>
						{game.aliases.length > 0 && (
							<span> · Also known as {game.aliases.join(", ")}</span>
						)}
					</p>
					{game.ranks.length > 0 && (
						<ul
							className="flex flex-wrap gap-1.5"
							aria-label="Market top-list positions"
						>
							{game.ranks.map((r) => (
								<li key={r.marketId}>
									<Tooltip>
										<TooltipTrigger asChild>
											<Link
												to="/"
												search={(prev) => ({
													...prev,
													market: r.code,
													sort: undefined,
												})}
											>
												<Badge variant="outline" className="tabular-nums">
													{r.code.toUpperCase()} #{r.rank}
												</Badge>
											</Link>
										</TooltipTrigger>
										<TooltipContent>
											Position {r.rank} in the {r.name} top-games list
											(editorial ranking, not availability)
										</TooltipContent>
									</Tooltip>
								</li>
							))}
						</ul>
					)}
				</div>
				{/*
				 * One action stands out: a campaign is what people come to a game
				 * for; the rest sit in one menu, grouped (owner, 2026-10-26). While
				 * adding content, "Done" stays visible to leave that mode.
				 */}
				<div className="flex shrink-0 items-center gap-2 max-sm:w-full">
					{editing ? (
						<Button size="sm" onClick={() => setSearch({ edit: undefined })}>
							<Check data-icon="inline-start" />
							Done
						</Button>
					) : (
						<Button asChild size="sm">
							<Link to="/campaigns/new" search={{ game: game.slug }}>
								<Megaphone data-icon="inline-start" />
								New campaign
							</Link>
						</Button>
					)}
					<DropdownMenu>
						<DropdownMenuTrigger asChild>
							<Button
								variant="outline"
								size="icon-sm"
								aria-label="More actions for this game"
							>
								<Ellipsis />
							</Button>
						</DropdownMenuTrigger>
						<DropdownMenuContent align="end" className="w-60">
							<DropdownMenuGroup>
								{editing ? (
									<DropdownMenuItem asChild>
										<Link to="/campaigns/new" search={{ game: game.slug }}>
											<Megaphone />
											New campaign
										</Link>
									</DropdownMenuItem>
								) : (
									<DropdownMenuItem onSelect={() => setSearch({ edit: true })}>
										<Plus />
										Add content
									</DropdownMenuItem>
								)}
								{(game.download.files > 0 || hasLinks) && (
									<DropdownMenuItem asChild>
										<a href={`/media/game-assets/${game.id}`} download>
											<Download />
											<span className="flex flex-col">
												Download all assets
												<span className="text-xs text-muted-foreground">
													{game.download.files} file
													{game.download.files === 1 ? "" : "s"},{" "}
													{formatBytes(game.download.bytes)}, as one ZIP
													{game.download.downloadOnly > 0 &&
														`, with ${game.download.downloadOnly} source file${game.download.downloadOnly === 1 ? "" : "s"}`}
													{hasLinks && ", plus the Drive links"}
												</span>
											</span>
										</a>
									</DropdownMenuItem>
								)}
							</DropdownMenuGroup>
							{(viewer.isAdmin || game.providerUrl) && (
								<>
									<DropdownMenuSeparator />
									<DropdownMenuGroup>
										{/* What the AI knows about the game: for admins only. */}
										{viewer.isAdmin && (
											<DropdownMenuItem asChild>
												<Link
													to="/games/$gameSlug/manifest"
													params={{ gameSlug: game.slug }}
												>
													<FileJson />
													What the AI knows
												</Link>
											</DropdownMenuItem>
										)}
										{game.providerUrl && (
											<DropdownMenuItem asChild>
												<a
													href={game.providerUrl}
													target="_blank"
													rel="noopener noreferrer"
												>
													<ExternalLink />
													{game.provider.name} page
													<span className="sr-only">(opens in a new tab)</span>
												</a>
											</DropdownMenuItem>
										)}
									</DropdownMenuGroup>
								</>
							)}
							{viewer.isAdmin && (
								<>
									<DropdownMenuSeparator />
									<DropdownMenuGroup>
										<DropdownMenuItem asChild>
											<Link
												to="/admin/games/$gameId"
												params={{ gameId: game.id }}
											>
												<Pencil />
												Game details
											</Link>
										</DropdownMenuItem>
									</DropdownMenuGroup>
								</>
							)}
						</DropdownMenuContent>
					</DropdownMenu>
				</div>
			</div>

			<DescribeMissing key={game.id} gameId={game.id} />

			<Tabs
				value={tab}
				onValueChange={(value) =>
					setSearch({ tab: value === "assets" ? undefined : value })
				}
			>
				<div className="-mx-4 overflow-x-auto px-4 md:mx-0 md:px-0">
					<TabsList>
						{tabs.map((t) => (
							<TabsTrigger key={t.value} value={t.value}>
								{t.label}
								<span className="text-xs tabular-nums text-muted-foreground">
									{t.count}
								</span>
							</TabsTrigger>
						))}
					</TabsList>
				</div>
				<TabsContent value="assets" className="pt-4">
					{editing ? (
						<AssetManager
							gameId={game.id}
							assets={game.assets}
							maxUploadBytes={maxUploadBytes}
						/>
					) : (
						<div className="flex flex-col gap-4">
							<GameProfileCard
								gameId={game.id}
								profile={game.profile}
								describedCount={
									game.assets.filter((a) => a.description !== null).length
								}
							/>
							<AssetGrid assets={shownAssets} gameId={game.id} />
						</div>
					)}
				</TabsContent>
				<TabsContent value="motion" className="flex flex-col gap-6 pt-4">
					{editing ? (
						<>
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
						</>
					) : (
						<MotionAssets
							files={shownMotion}
							raw={game.screencasts.raw}
							edited={game.screencasts.edited}
						/>
					)}
				</TabsContent>
				<TabsContent value="projects" className="pt-4">
					{editing ? (
						<ProjectManager
							gameId={game.id}
							projects={game.projects}
							brands={brands}
							markets={markets}
						/>
					) : (
						<ProjectGrid
							projects={game.projects}
							jiraBaseUrl={jiraBaseUrl}
							focusId={search.project}
							brandFilter={search.brand}
							marketFilter={search.pmarket}
							onFilter={(patch) => setSearch({ ...patch, project: undefined })}
						/>
					)}
				</TabsContent>
			</Tabs>
		</div>
	);
}
