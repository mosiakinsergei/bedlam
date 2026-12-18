import { getRouteApi, Link } from "@tanstack/react-router";
import { Joystick, Search, X } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { ContentIndicators } from "#/components/content-indicators";
import { GameThumb } from "#/components/game-thumb";
import { MarketFlag } from "#/components/market-flag";
import { Badge } from "#/components/ui/badge";
import { Button } from "#/components/ui/button";
import {
	Empty,
	EmptyContent,
	EmptyDescription,
	EmptyHeader,
	EmptyMedia,
	EmptyTitle,
} from "#/components/ui/empty";
import {
	InputGroup,
	InputGroupAddon,
	InputGroupButton,
	InputGroupInput,
} from "#/components/ui/input-group";
import { Label } from "#/components/ui/label";
import {
	Select,
	SelectContent,
	SelectGroup,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "#/components/ui/select";
import { GAME_CATEGORY_LABELS } from "./categories";
import { CategoryBadge } from "./category-ui";
import { useBrowse } from "./use-browse";

const ALL = "__all__";
const rootApi = getRouteApi("/_app");

export function LibraryIndex() {
	const { library, state, rows, update } = useBrowse();
	const { viewer } = rootApi.useLoaderData();
	const market = library.markets.find((m) => m.code === state.market);
	// Provider and category have no picker here; they arrive from search
	// results and game pages, and show as removable chips.
	const provider = library.providers.find((p) => p.slug === state.provider);
	const filtered = Boolean(
		state.market || state.provider || state.category || state.q,
	);

	// Name filtering is immediate; the URL is updated as the user types.
	const [q, setQ] = useState(state.q);
	useEffect(() => setQ(state.q), [state.q]);

	return (
		<div className="flex flex-col gap-4 p-4 md:p-6">
			<div className="flex flex-col gap-1">
				<h1 className="text-xl font-semibold tracking-tight">
					{market ? `${market.name} top games` : "All games"}
				</h1>
				<p className="text-sm text-muted-foreground">
					{rows.length} {rows.length === 1 ? "game" : "games"}
					{market
						? " · ordered by editorial rank for this market"
						: state.sort === "popularity"
							? " · most popular across market top lists first"
							: ""}
				</p>
			</div>

			<div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_auto] sm:items-end">
				<div className="flex flex-col gap-1.5">
					<Label htmlFor="filter-q">Name</Label>
					<InputGroup>
						<InputGroupAddon>
							<Search aria-hidden="true" />
						</InputGroupAddon>
						<InputGroupInput
							id="filter-q"
							value={q}
							placeholder="Filter by game name"
							autoComplete="off"
							onChange={(e) => {
								setQ(e.target.value);
								update({ q: e.target.value.trim() || undefined });
							}}
						/>
						{q && (
							<InputGroupAddon align="inline-end">
								<InputGroupButton
									size="icon-xs"
									aria-label="Clear name filter"
									onClick={() => {
										setQ("");
										update({ q: undefined });
									}}
								>
									<X />
								</InputGroupButton>
							</InputGroupAddon>
						)}
					</InputGroup>
				</div>
				<FilterSelect
					id="filter-market"
					label="Market"
					value={state.market ?? ALL}
					onChange={(v) => update({ market: v === ALL ? undefined : v })}
					options={[
						{ value: ALL, label: "All markets" },
						...library.markets.map((m) => ({
							value: m.code,
							label: `${m.name} (${m.code.toUpperCase()})`,
							icon: <MarketFlag code={m.code} />,
						})),
					]}
				/>
				{filtered && (
					<Button
						variant="ghost"
						onClick={() =>
							update({
								market: undefined,
								provider: undefined,
								category: undefined,
								q: undefined,
								sort: undefined,
							})
						}
					>
						Clear filters
					</Button>
				)}
			</div>

			{(provider || state.category) && (
				<ul className="flex flex-wrap gap-2" aria-label="Other active filters">
					{provider && (
						<li>
							<FilterChip
								label={`Provider: ${provider.name}`}
								onClear={() => update({ provider: undefined })}
							/>
						</li>
					)}
					{state.category && (
						<li>
							<FilterChip
								label={GAME_CATEGORY_LABELS[state.category]}
								onClear={() => update({ category: undefined })}
							/>
						</li>
					)}
				</ul>
			)}

			{library.games.length === 0 ? (
				<Empty className="border">
					<EmptyHeader>
						<EmptyMedia variant="icon">
							<Joystick />
						</EmptyMedia>
						<EmptyTitle>The library is empty</EmptyTitle>
						<EmptyDescription>
							{viewer.isAdmin
								? "Add the first game to start the library."
								: "An admin hasn't added any games yet."}
						</EmptyDescription>
					</EmptyHeader>
					{viewer.isAdmin && (
						<EmptyContent>
							<Button asChild>
								<Link to="/admin/games/new">Add a game</Link>
							</Button>
						</EmptyContent>
					)}
				</Empty>
			) : rows.length === 0 ? (
				<Empty className="border">
					<EmptyHeader>
						<EmptyTitle>No games match</EmptyTitle>
						<EmptyDescription>
							{market && !state.provider && !state.category && !state.q
								? `${market.name} has no ranked games yet.`
								: provider || state.category
									? "Try a different market or name, or remove a filter chip above."
									: "Try a different market or name."}
						</EmptyDescription>
					</EmptyHeader>
					<EmptyContent>
						<Button
							variant="outline"
							onClick={() =>
								update({
									market: undefined,
									provider: undefined,
									category: undefined,
									q: undefined,
									sort: undefined,
								})
							}
						>
							Clear filters
						</Button>
					</EmptyContent>
				</Empty>
			) : (
				<ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
					{rows.map(({ game, rank }) => (
						<li key={game.id}>
							<Link
								to="/games/$gameSlug"
								params={{ gameSlug: game.slug }}
								className="group flex h-full flex-col gap-3 rounded-xl border bg-card p-3 outline-none transition-colors hover:bg-accent/50 focus-visible:ring-[3px] focus-visible:ring-ring/50"
							>
								<div className="flex items-center gap-3">
									<GameThumb
										name={game.name}
										src={game.iconUrl}
										className="size-14 rounded-lg text-base"
									/>
									<div className="min-w-0 flex-1">
										<p className="truncate font-medium">{game.name}</p>
										<p className="truncate text-sm text-muted-foreground">
											{game.providerName}
										</p>
									</div>
									<CategoryBadge
										category={game.category}
										className="shrink-0"
									/>
									{rank !== null && market && (
										<Badge
											variant="secondary"
											className="tabular-nums"
											aria-label={`Rank ${rank} in ${market.name}`}
										>
											#{rank}
										</Badge>
									)}
								</div>
								<ContentIndicators counts={game.counts} />
							</Link>
						</li>
					))}
				</ul>
			)}
		</div>
	);
}

function FilterChip({
	label,
	onClear,
}: {
	label: string;
	onClear: () => void;
}) {
	return (
		<Badge variant="secondary" className="h-7 gap-1 pr-1 text-sm">
			{label}
			<Button
				variant="ghost"
				size="icon-xs"
				className="size-5"
				aria-label={`Remove filter ${label}`}
				onClick={onClear}
			>
				<X />
			</Button>
		</Badge>
	);
}

function FilterSelect({
	id,
	label,
	value,
	onChange,
	options,
}: {
	id: string;
	label: string;
	value: string;
	onChange: (value: string) => void;
	options: {
		value: string;
		label: string;
		disabled?: boolean;
		icon?: ReactNode;
	}[];
}) {
	return (
		<div className="flex flex-col gap-1.5">
			<Label htmlFor={id}>{label}</Label>
			<Select value={value} onValueChange={onChange}>
				<SelectTrigger id={id} className="w-full">
					<SelectValue />
				</SelectTrigger>
				<SelectContent>
					<SelectGroup>
						{options.map((o) => (
							<SelectItem key={o.value} value={o.value} disabled={o.disabled}>
								{o.icon}
								{o.label}
							</SelectItem>
						))}
					</SelectGroup>
				</SelectContent>
			</Select>
		</div>
	);
}
