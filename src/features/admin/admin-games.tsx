import { getRouteApi, Link } from "@tanstack/react-router";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { ContentIndicators } from "#/components/content-indicators";
import { GameThumb } from "#/components/game-thumb";
import { PendingButton } from "#/components/pending-button";
import { Badge } from "#/components/ui/badge";
import { Button } from "#/components/ui/button";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "#/components/ui/empty";
import { CategoryBadge } from "#/features/games/category-ui";
import { describeError, toastError } from "#/lib/use-action";
import { PageHeader } from "./admin-ui";
import { queueMotionPreviewsFn, sweepStorageFn } from "./catalog.functions";

const routeApi = getRouteApi("/_app/admin/");

export function AdminGames() {
	const games = routeApi.useLoaderData();
	const active = games.filter((g) => !g.archived);
	const archived = games.filter((g) => g.archived);
	const missing = (g: (typeof games)[number]) =>
		Object.values(g.counts).filter((c) => c === 0).length + (g.iconUrl ? 0 : 1);

	return (
		<>
			<PageHeader
				title="Games"
				description={`${active.length} active · ${archived.length} archived. Dashed indicators show content that hasn't been recorded yet.`}
				actions={
					<Button asChild>
						<Link to="/admin/games/new">
							<Plus data-icon="inline-start" />
							New game
						</Link>
					</Button>
				}
			/>
			{games.length === 0 ? (
				<Empty className="border">
					<EmptyHeader>
						<EmptyTitle>No games yet</EmptyTitle>
						<EmptyDescription>
							Add a provider first, then create games and fill their content.
						</EmptyDescription>
					</EmptyHeader>
				</Empty>
			) : (
				<GameTable games={active} missing={missing} />
			)}
			{archived.length > 0 && (
				<section className="flex flex-col gap-2">
					<h2 className="text-sm font-semibold">Archived</h2>
					<p className="text-sm text-muted-foreground">
						Hidden from browsing, search, and rankings. Content is retained;
						restore from the game's page.
					</p>
					<GameTable games={archived} missing={missing} />
				</section>
			)}
			<section className="flex flex-wrap items-center gap-3 rounded-xl border p-4">
				<div className="min-w-0 flex-1">
					<h2 className="text-sm font-semibold">Storage cleanup</h2>
					<p className="text-sm text-muted-foreground">
						Retries removal of image files left behind by interrupted uploads,
						replacements, or deletions.
					</p>
				</div>
				<PendingButton
					pendingAnnouncement="Cleaning up"
					onClick={async () => {
						try {
							const { removed } = await sweepStorageFn();
							toast.success(
								removed === 0
									? "Nothing to clean up"
									: `Removed ${removed} leftover file(s)`,
							);
						} catch (error) {
							toastError(describeError(error));
						}
					}}
				>
					Run cleanup
				</PendingButton>
			</section>
			<section className="flex flex-wrap items-center gap-3 rounded-xl border p-4">
				<div className="min-w-0 flex-1">
					<h2 className="text-sm font-semibold">MOV previews</h2>
					<p className="text-sm text-muted-foreground">
						Makes a WebM preview for every MOV file that has none yet or whose
						last try failed, so it plays on the game page. The original stays
						the download.
					</p>
				</div>
				<PendingButton
					pendingAnnouncement="Queuing previews"
					onClick={async () => {
						try {
							const { queued } = await queueMotionPreviewsFn();
							toast.success(
								queued === 0
									? "Every MOV file already has a preview or is in line"
									: `Queued ${queued} preview${queued === 1 ? "" : "s"}`,
							);
						} catch (error) {
							toastError(describeError(error));
						}
					}}
				>
					Make missing previews
				</PendingButton>
			</section>
		</>
	);
}

type AdminGame = ReturnType<typeof routeApi.useLoaderData>[number];

function GameTable({
	games,
	missing,
}: {
	games: AdminGame[];
	missing: (g: AdminGame) => number;
}) {
	return (
		<ul className="flex flex-col divide-y rounded-xl border">
			{games.map((game) => (
				<li key={game.id} className="flex flex-wrap items-center gap-3 p-3">
					<GameThumb name={game.name} src={game.iconUrl} className="size-10" />
					<div className="min-w-40 flex-1">
						<Link
							to="/admin/games/$gameId"
							params={{ gameId: game.id }}
							className="font-medium underline-offset-4 hover:underline"
						>
							{game.name}
						</Link>
						<p className="text-xs text-muted-foreground">
							{game.providerName} · updated{" "}
							{new Date(game.updatedAt).toLocaleDateString()} by{" "}
							{game.updatedBy}
						</p>
					</div>
					<CategoryBadge category={game.category} />
					{!game.iconUrl && <Badge variant="outline">No icon</Badge>}
					{game.archived && <Badge variant="secondary">Archived</Badge>}
					<ContentIndicators counts={game.counts} />
					<span className="sr-only">{missing(game)} items missing</span>
				</li>
			))}
		</ul>
	);
}
