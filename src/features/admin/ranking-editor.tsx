import { ArrowDown, ArrowUp, GripVertical, X } from "lucide-react";
import { useMemo, useState } from "react";
import { GameThumb } from "#/components/game-thumb";
import { LeaveGuard } from "#/components/leave-guard";
import { NumberField } from "#/components/number-field";
import { Button } from "#/components/ui/button";
import { Label } from "#/components/ui/label";
import {
	Select,
	SelectContent,
	SelectGroup,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "#/components/ui/select";
import { Spinner } from "#/components/ui/spinner";
import { useAction } from "#/lib/use-action";
import { cn } from "#/lib/utils";
import { FormError } from "./admin-ui";
import { saveMarketRankingFn } from "./catalog.functions";

interface RankGame {
	id: string;
	name: string;
	providerName: string;
	iconUrl: string | null;
}

/**
 * Edits a market's complete top list. Saves the whole ordered list
 * atomically with a revision check; there is deliberately no filtering here
 * so a subset can never be reordered by accident.
 */
export function RankingEditor({
	market,
	revision,
	initial,
	allGames,
}: {
	market: { id: string; code: string; name: string };
	revision: number;
	initial: string[];
	allGames: RankGame[];
}) {
	const byId = useMemo(
		() => new Map(allGames.map((g) => [g.id, g])),
		[allGames],
	);
	const [order, setOrder] = useState(initial);
	const [dragging, setDragging] = useState<number | null>(null);
	const [announcement, setAnnouncement] = useState("");
	const save = useAction(saveMarketRankingFn, {
		success: `${market.name} list saved`,
	});
	const dirty =
		order.length !== initial.length || order.some((id, i) => id !== initial[i]);
	const unranked = allGames.filter((g) => !order.includes(g.id));

	function move(from: number, to: number) {
		if (to < 0 || to >= order.length || from === to) return;
		const next = [...order];
		const [item] = next.splice(from, 1);
		next.splice(to, 0, item);
		setOrder(next);
		setAnnouncement(
			`${byId.get(item)?.name ?? "Game"} moved to rank ${to + 1}`,
		);
	}

	return (
		<div className="flex flex-col gap-4">
			<LeaveGuard
				when={dirty && !save.pending}
				title={`The ${market.name} list isn't saved`}
				description="Leaving now drops the new order. Stay to save it."
				leaveLabel="Leave without saving"
			/>
			<div className="flex flex-wrap items-end gap-3">
				<div className="flex flex-col gap-1.5">
					<Label htmlFor="add-ranked">Add a game to the bottom</Label>
					<Select
						value=""
						onValueChange={(id) => {
							setOrder((o) => [...o, id]);
							setAnnouncement(
								`${byId.get(id)?.name} added at rank ${order.length + 1}`,
							);
						}}
						disabled={unranked.length === 0}
					>
						<SelectTrigger id="add-ranked" className="w-64">
							<SelectValue
								placeholder={
									unranked.length ? "Choose a game" : "All games are ranked"
								}
							/>
						</SelectTrigger>
						<SelectContent>
							<SelectGroup>
								{unranked.map((g) => (
									<SelectItem key={g.id} value={g.id}>
										{g.name}
									</SelectItem>
								))}
							</SelectGroup>
						</SelectContent>
					</Select>
				</div>
				<div className="ml-auto flex gap-2">
					<Button
						variant="outline"
						disabled={!dirty || save.pending}
						onClick={() => setOrder(initial)}
					>
						Reset
					</Button>
					<Button
						disabled={!dirty || save.pending}
						onClick={() =>
							save.run({ marketId: market.id, revision, gameIds: order })
						}
					>
						{save.pending && <Spinner data-icon="inline-start" />}
						Save list
					</Button>
				</div>
			</div>
			<FormError error={save.error} />
			<p className="sr-only" aria-live="polite">
				{announcement}
			</p>
			{order.length === 0 ? (
				<p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">
					{market.name} has no ranked games. Add games above, then save.
				</p>
			) : (
				<ol className="flex flex-col divide-y rounded-xl border">
					{order.map((id, index) => {
						const game = byId.get(id);
						const name = game?.name ?? "Unknown game";
						return (
							<li
								key={id}
								draggable
								onDragStart={(e) => {
									setDragging(index);
									e.dataTransfer.effectAllowed = "move";
								}}
								onDragOver={(e) => {
									e.preventDefault();
									if (dragging !== null && dragging !== index) {
										move(dragging, index);
										setDragging(index);
									}
								}}
								onDragEnd={() => setDragging(null)}
								className={cn(
									"flex items-center gap-2 bg-background p-2",
									dragging === index && "opacity-50",
								)}
							>
								<span
									className="cursor-grab text-muted-foreground"
									aria-hidden="true"
								>
									<GripVertical className="size-4" />
								</span>
								<NumberField
									aria-label={`Rank of ${name}`}
									min={1}
									max={order.length}
									step={1}
									value={index + 1}
									onValueCommit={(rank) => move(index, rank - 1)}
									wrapperClassName="w-12 shrink-0"
									className="h-8 px-1 text-center font-medium tabular-nums"
								/>
								<GameThumb
									name={name}
									src={game?.iconUrl ?? null}
									className="size-8"
								/>
								<span className="min-w-0 flex-1">
									<span className="block truncate text-sm font-medium">
										{name}
									</span>
									<span className="block truncate text-xs text-muted-foreground">
										{game?.providerName}
									</span>
								</span>
								<Button
									variant="ghost"
									size="icon-sm"
									aria-label={`Move ${name} up`}
									aria-disabled={index === 0}
									className="aria-disabled:opacity-40"
									onClick={() => move(index, index - 1)}
								>
									<ArrowUp />
								</Button>
								<Button
									variant="ghost"
									size="icon-sm"
									aria-label={`Move ${name} down`}
									aria-disabled={index === order.length - 1}
									className="aria-disabled:opacity-40"
									onClick={() => move(index, index + 1)}
								>
									<ArrowDown />
								</Button>
								<Button
									variant="ghost"
									size="icon-sm"
									aria-label={`Remove ${name} from the ${market.name} list`}
									onClick={() => {
										setOrder((o) => o.filter((x) => x !== id));
										setAnnouncement(`${name} removed from the list`);
									}}
								>
									<X />
								</Button>
							</li>
						);
					})}
				</ol>
			)}
			{dirty && (
				<p className="text-sm text-muted-foreground">
					Unsaved changes. Ranks are reassigned 1…n when you save. Type a rank
					and press Enter to move a game straight there.
				</p>
			)}
		</div>
	);
}
