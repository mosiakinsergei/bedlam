import { getRouteApi, Link } from "@tanstack/react-router";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { Button } from "#/components/ui/button";
import { cn } from "#/lib/utils";
import { ConfirmAction, FormError, PageHeader } from "./admin-ui";
import { RankingEditor } from "./ranking-editor";
import { MarketDialog, useDeleteMarket } from "./taxonomy-pages";

const routeApi = getRouteApi("/_app/admin/markets");
const rootApi = getRouteApi("/_app");

export function MarketsPage() {
	const { markets, ranking } = routeApi.useLoaderData();
	const library = rootApi.useLoaderData();
	const [editing, setEditing] = useState<
		(typeof markets)[number] | "new" | null
	>(null);
	const remove = useDeleteMarket();
	const allGames = library.games.map((g) => ({
		id: g.id,
		name: g.name,
		providerName: g.providerName,
		iconUrl: g.iconUrl,
	}));

	return (
		<>
			<PageHeader
				title="Markets & rankings"
				description="Each market has its own manually ordered top-games list. A game missing from a list is simply not in that top list."
				actions={
					<Button onClick={() => setEditing("new")}>
						<Plus data-icon="inline-start" />
						New market
					</Button>
				}
			/>
			<FormError error={remove.error} />
			<div className="grid gap-6 lg:grid-cols-[18rem_minmax(0,1fr)]">
				<nav aria-label="Markets">
					<ul className="flex flex-col divide-y rounded-xl border">
						{markets.length === 0 && (
							<li className="p-3 text-sm text-muted-foreground">
								No markets yet.
							</li>
						)}
						{markets.map((m) => (
							<li
								key={m.id}
								className={cn(
									"flex items-center gap-1 p-2",
									ranking?.market.id === m.id && "bg-accent",
								)}
							>
								<Link
									to="/admin/markets"
									search={(prev) => ({ ...prev, list: m.id })}
									className="min-w-0 flex-1 rounded-md px-1 py-1 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
									aria-current={
										ranking?.market.id === m.id ? "page" : undefined
									}
								>
									<span className="block truncate text-sm font-medium">
										{m.name}{" "}
										<span className="text-muted-foreground">
											{m.code.toUpperCase()}
										</span>
									</span>
									<span className="block text-xs text-muted-foreground">
										{m.rankedCount} ranked · {m.projectCount} projects
									</span>
								</Link>
								<Button
									variant="ghost"
									size="icon-sm"
									aria-label={`Edit ${m.name}`}
									onClick={() => setEditing(m)}
								>
									<Pencil />
								</Button>
								<ConfirmAction
									trigger={
										<Button
											variant="ghost"
											size="icon-sm"
											aria-label={`Delete ${m.name}`}
										>
											<Trash2 />
										</Button>
									}
									title={`Delete ${m.name}?`}
									description="Only possible when its top list is empty and no projects reference it."
									onConfirm={() => remove.run({ id: m.id })}
								/>
							</li>
						))}
					</ul>
				</nav>
				<section aria-label="Ranking">
					{ranking ? (
						<div className="flex flex-col gap-3">
							<h2 className="text-base font-semibold">
								{ranking.market.name} top games
							</h2>
							<RankingEditor
								key={`${ranking.market.id}:${ranking.revision}`}
								market={ranking.market}
								revision={ranking.revision}
								initial={ranking.entries.map((e) => e.gameId)}
								allGames={allGames}
							/>
						</div>
					) : (
						<p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">
							Choose a market to edit its top-games list.
						</p>
					)}
				</section>
			</div>
			{editing && (
				<MarketDialog
					market={editing === "new" ? null : editing}
					onClose={() => setEditing(null)}
				/>
			)}
		</>
	);
}
