import { getRouteApi, Link, useNavigate } from "@tanstack/react-router";
import { Meter, MeterIndicator, MeterTrack } from "@ui-sdk/react/meter";
import {
	CheckCircle2,
	ChevronRight,
	ChevronsUpDown,
	CircleX,
	Clapperboard,
	Clock,
	ImageIcon,
	Megaphone,
	Plus,
	Search,
	SearchX,
	TriangleAlert,
	X,
} from "lucide-react";
import {
	type ReactNode,
	useCallback,
	useEffect,
	useMemo,
	useState,
} from "react";
import { GameThumb } from "#/components/game-thumb";
import { MarketFlag, MarketLabel } from "#/components/market-flag";
import { Button } from "#/components/ui/button";
import {
	Collapsible,
	CollapsibleContent,
	CollapsibleTrigger,
} from "#/components/ui/collapsible";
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
import {
	Select,
	SelectContent,
	SelectGroup,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "#/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "#/components/ui/toggle-group";
import { PageHeader } from "#/features/admin/admin-ui";
import { cn } from "#/lib/utils";
import { BrandLogo } from "./brand-logo";
import { KIND_LABELS } from "./campaign-badges";
import {
	brandSlug,
	type CampaignsSearch,
	filterCampaigns,
	groupCampaigns,
	resolveFilter,
} from "./list-filter";
import type { Progress } from "./progress";

const api = getRouteApi("/_app/campaigns/");
const rootApi = getRouteApi("/_app");

const ALL = "__all__";

const dateFormat = new Intl.DateTimeFormat("en-GB", {
	day: "numeric",
	month: "short",
	timeZone: "UTC",
});

const collator = new Intl.Collator("en", {
	sensitivity: "base",
	numeric: true,
});

/**
 * Every campaign across the library, grouped by game and then by brand,
 * with a search box and filters kept in the URL.
 */
export function CampaignsIndex() {
	const campaigns = api.useLoaderData();
	const search = api.useSearch();
	const navigate = useNavigate({ from: "/campaigns/" });
	const { games } = rootApi.useLoaderData();
	const icons = useMemo(
		() => new Map(games.map((g) => [g.id, g.iconUrl])),
		[games],
	);

	const filter = useMemo(
		() => resolveFilter(search, campaigns),
		[search, campaigns],
	);
	const shown = useMemo(
		() => filterCampaigns(campaigns, filter),
		[campaigns, filter],
	);
	const groups = useMemo(() => groupCampaigns(shown), [shown]);
	const filtered = Boolean(
		filter.q ||
			filter.game ||
			filter.brand ||
			filter.market ||
			filter.type ||
			filter.channel ||
			filter.status,
	);

	// The choices each filter offers: only what some campaign has.
	const options = useMemo(() => {
		const unique = <T,>(list: T[], key: (t: T) => string) => [
			...new Map(list.map((t) => [key(t), t])).values(),
		];
		return {
			games: unique(
				campaigns.map((c) => c.game),
				(g) => g.slug,
			).sort((a, b) => collator.compare(a.name, b.name)),
			brands: unique(
				campaigns.map((c) => c.brand),
				(b) => brandSlug(b.name),
			).sort((a, b) => collator.compare(a.name, b.name)),
			markets: unique(
				campaigns.map((c) => c.market),
				(m) => m.code,
			).sort((a, b) => collator.compare(a.name, b.name)),
		};
	}, [campaigns]);

	const update = (patch: Partial<CampaignsSearch>) =>
		void navigate({
			search: (prev) => ({ ...prev, ...patch }),
			replace: true,
		});
	const clear = () =>
		update({
			search: undefined,
			game: undefined,
			brand: undefined,
			marketCode: undefined,
			type: undefined,
			channel: undefined,
			status: undefined,
		});

	const { isOpen, setOpen, setAll } = useOpenGames(
		filtered || groups.length <= OPEN_ALL_UP_TO,
	);
	const allOpen = groups.every((g) => isOpen(g.game.id));
	const readyCount = groups.reduce((n, g) => n + g.ready, 0);

	// Typing filters at once; the URL follows.
	const [q, setQ] = useState(filter.q);
	useEffect(() => setQ(filter.q), [filter.q]);

	return (
		<div className="flex flex-col gap-6 p-4 md:p-6">
			<PageHeader
				title="Campaigns"
				description="Ads made from the library, by game. Each game shows its brands and how many of their campaigns are ready."
				actions={
					campaigns.length > 0 && (
						<Button asChild>
							<Link to="/campaigns/new">
								<Plus data-icon="inline-start" />
								New campaign
							</Link>
						</Button>
					)
				}
			/>
			{campaigns.length === 0 ? (
				<Empty className="border">
					<EmptyHeader>
						<EmptyMedia variant="icon">
							<Megaphone />
						</EmptyMedia>
						<EmptyTitle>No campaigns yet</EmptyTitle>
						<EmptyDescription>
							Pick a game, a brand and a market to make the first one.
						</EmptyDescription>
					</EmptyHeader>
					<EmptyContent>
						<Button asChild>
							<Link to="/campaigns/new">
								<Plus data-icon="inline-start" />
								New campaign
							</Link>
						</Button>
					</EmptyContent>
				</Empty>
			) : (
				<>
					<div className="flex flex-col gap-2">
						{/* Search and every filter on one line that wraps. */}
						<div className="flex flex-wrap items-center gap-2">
							<InputGroup className="min-w-56 flex-1 basis-64">
								<InputGroupAddon>
									<Search aria-hidden="true" />
								</InputGroupAddon>
								<InputGroupInput
									id="campaigns-search"
									type="search"
									aria-label="Search campaigns"
									value={q}
									placeholder="Search a game, brand or market"
									autoComplete="off"
									onChange={(e) => {
										setQ(e.target.value);
										update({ search: e.target.value.trim() || undefined });
									}}
								/>
								{q && (
									<InputGroupAddon align="inline-end">
										<InputGroupButton
											size="icon-xs"
											aria-label="Clear search"
											onClick={() => {
												setQ("");
												update({ search: undefined });
											}}
										>
											<X />
										</InputGroupButton>
									</InputGroupAddon>
								)}
							</InputGroup>
							<FilterSelect
								id="campaigns-game"
								label="Game"
								value={filter.game}
								onChange={(game) => update({ game })}
								all="All games"
								options={options.games.map((g) => ({
									value: g.slug,
									label: g.name,
									icon: (
										<GameThumb
											name={g.name}
											src={icons.get(g.id) ?? null}
											className="size-5 rounded-sm text-[0.5rem]"
										/>
									),
								}))}
							/>
							<FilterSelect
								id="campaigns-brand"
								label="Brand"
								value={filter.brand}
								onChange={(brand) => update({ brand })}
								all="All brands"
								options={options.brands.map((b) => ({
									value: brandSlug(b.name),
									label: b.name,
									icon: (
										<BrandLogo
											name={b.name}
											logo={b.logo}
											decorative
											className="h-4"
										/>
									),
								}))}
							/>
							<FilterSelect
								id="campaigns-market"
								label="Market"
								value={filter.market}
								onChange={(marketCode) => update({ marketCode })}
								all="All markets"
								options={options.markets.map((m) => ({
									value: m.code,
									label: `${m.name} (${m.code.toUpperCase()})`,
									icon: <MarketFlag code={m.code} />,
								}))}
							/>
							<FilterSelect
								id="campaigns-type"
								label="Type"
								value={filter.type}
								onChange={(type) =>
									update({ type: type as CampaignsSearch["type"] })
								}
								all="Static and motion"
								options={(["static", "motion"] as const).map((k) => ({
									value: k,
									label: KIND_LABELS[k],
								}))}
							/>
							<FilterSelect
								id="campaigns-channel"
								label="Channel"
								value={filter.channel}
								onChange={(channel) =>
									update({ channel: channel as CampaignsSearch["channel"] })
								}
								all="Any channel"
								options={[
									{ value: "osmm", label: "OSMM" },
									{ value: "psmm", label: "PSMM" },
									{ value: "later", label: "Not chosen yet" },
								]}
							/>
						</div>
						<div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-muted-foreground">
							<ToggleGroup
								type="single"
								variant="outline"
								size="sm"
								aria-label="Show campaigns that are"
								value={filter.status ?? ALL}
								onValueChange={(v) =>
									v &&
									update({
										status:
											v === ALL ? undefined : (v as CampaignsSearch["status"]),
									})
								}
							>
								<ToggleGroupItem value={ALL}>All</ToggleGroupItem>
								<ToggleGroupItem value="working">In progress</ToggleGroupItem>
								<ToggleGroupItem value="ready">
									<CheckCircle2 data-icon="inline-start" />
									Ready
								</ToggleGroupItem>
							</ToggleGroup>
							<span aria-live="polite">
								{filtered
									? `${shown.length} of ${campaigns.length} campaigns`
									: `${campaigns.length} ${campaigns.length === 1 ? "campaign" : "campaigns"}`}
								{" · "}
								{readyCount} ready · {groups.length}{" "}
								{groups.length === 1 ? "game" : "games"}
							</span>
							{filtered && (
								<Button variant="ghost" size="sm" onClick={clear}>
									Clear filters
								</Button>
							)}
							{groups.length > 1 && (
								<Button
									variant="ghost"
									size="sm"
									className="ml-auto"
									onClick={() =>
										setAll(
											groups.map((g) => g.game.id),
											!allOpen,
										)
									}
								>
									<ChevronsUpDown data-icon="inline-start" />
									{allOpen ? "Collapse all" : "Expand all"}
								</Button>
							)}
						</div>
					</div>

					{groups.length === 0 ? (
						<Empty className="border">
							<EmptyHeader>
								<EmptyMedia variant="icon">
									<SearchX />
								</EmptyMedia>
								<EmptyTitle>No campaigns match</EmptyTitle>
								<EmptyDescription>
									Try another search or fewer filters.
								</EmptyDescription>
							</EmptyHeader>
							<EmptyContent>
								<Button variant="outline" onClick={clear}>
									Clear filters
								</Button>
							</EmptyContent>
						</Empty>
					) : (
						<div className="flex flex-col gap-2">
							{groups.map((group) => (
								<Collapsible
									key={group.game.id}
									open={isOpen(group.game.id)}
									onOpenChange={(open) => setOpen(group.game.id, open)}
									className="group/game rounded-xl border"
								>
									<div className="flex items-center gap-2 p-1.5 pr-2">
										<CollapsibleTrigger className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-lg p-1 text-left outline-none hover:bg-accent/50 focus-visible:ring-[3px] focus-visible:ring-ring/50 [&_img]:pointer-events-none [&_svg]:pointer-events-none">
											<ChevronRight
												aria-hidden="true"
												className="size-4 shrink-0 text-muted-foreground transition-transform duration-150 ease-out group-data-[state=open]/game:rotate-90 motion-reduce:transition-none"
											/>
											<GameThumb
												name={group.game.name}
												src={icons.get(group.game.id) ?? null}
												className="size-9 rounded-lg text-xs"
											/>
											<span className="min-w-0 shrink-0 basis-48">
												<span className="block truncate font-semibold">
													{group.game.name}
												</span>
												<span className="block text-xs text-muted-foreground">
													{group.count}{" "}
													{group.count === 1 ? "campaign" : "campaigns"} ·{" "}
													{group.ready} ready
												</span>
											</span>
											{/* Which brands have this game, and how far each is. */}
											<span className="hidden min-w-0 flex-1 flex-wrap items-center justify-end gap-1.5 md:flex">
												{group.brands.map(
													({ brand, ready, campaigns: rows }) => (
														<BrandChip
															key={brand.id}
															brand={brand}
															ready={ready}
															total={rows.length}
														/>
													),
												)}
											</span>
										</CollapsibleTrigger>
										<Button
											variant="ghost"
											size="sm"
											asChild
											className="shrink-0"
										>
											<Link
												to="/campaigns/new"
												search={{ game: group.game.slug }}
												aria-label={`New ${group.game.name} campaign`}
											>
												<Plus data-icon="inline-start" />
												<span className="hidden sm:inline">New</span>
											</Link>
										</Button>
									</div>
									{/* Layout sits on an inner div, so the content element only shows or hides. */}
									<CollapsibleContent className="border-t">
										<ColumnHeader />
										<div className="flex flex-col divide-y">
											{group.brands.map(({ brand, ready, campaigns: rows }) => (
												<section
													key={brand.id}
													aria-label={`${group.game.name}, ${brand.name}`}
													className="grid gap-x-3 sm:grid-cols-[9rem_minmax(0,1fr)]"
												>
													<h3 className="flex items-center gap-2 px-3 pt-2.5 sm:flex-col sm:items-start sm:justify-center sm:gap-1 sm:py-2.5">
														<BrandLogo name={brand.name} logo={brand.logo} />
														<span className="text-xs font-normal text-muted-foreground">
															<span className="sr-only">{brand.name}: </span>
															{ready} of {rows.length} ready
														</span>
													</h3>
													<ul className="flex flex-col divide-y sm:border-l">
														{rows.map((c) => (
															<li key={c.id}>
																<CampaignRow campaign={c} />
															</li>
														))}
													</ul>
												</section>
											))}
										</div>
									</CollapsibleContent>
								</Collapsible>
							))}
						</div>
					)}
				</>
			)}
		</div>
	);
}

/** A brand in a game's header: its logo and how many of its campaigns are ready. */
function BrandChip({
	brand,
	ready,
	total,
}: {
	brand: Row["brand"];
	ready: number;
	total: number;
}) {
	const done = ready === total;
	return (
		<span
			title={`${brand.name}: ${ready} of ${total} ready`}
			className={cn(
				"inline-flex h-6 items-center gap-1.5 rounded-md border px-1.5 text-xs tabular-nums",
				done ? "text-foreground" : "text-muted-foreground",
			)}
		>
			<BrandLogo
				name={brand.name}
				logo={brand.logo}
				className="h-3.5 text-xs"
			/>
			{done ? (
				<CheckCircle2 aria-label="all ready" className="size-3.5" />
			) : (
				<span>
					{ready}/{total}
				</span>
			)}
		</span>
	);
}

type Row = ReturnType<typeof api.useLoaderData>[number];

const OPEN_KEY = "bedlam:campaigns:open";
/** With more games than this, they start folded so the list can be scanned. */
const OPEN_ALL_UP_TO = 4;

/**
 * Which games are open on this device. A short list starts open and a long
 * one folded (each header says which brands are done); a search or filter
 * opens what it found. A person's own folds and unfolds win and are
 * remembered in localStorage, applied after mount so hydration matches;
 * blocked storage just means nothing is remembered.
 */
function useOpenGames(openByDefault: boolean) {
	const [chosen, setChosen] = useState<Record<string, boolean>>({});
	useEffect(() => {
		try {
			const saved = JSON.parse(localStorage.getItem(OPEN_KEY) ?? "{}");
			if (saved && typeof saved === "object" && !Array.isArray(saved))
				setChosen(
					Object.fromEntries(
						Object.entries(saved).filter(([, v]) => typeof v === "boolean"),
					) as Record<string, boolean>,
				);
		} catch {
			// Nothing remembered.
		}
	}, []);
	const setAll = useCallback((gameIds: string[], open: boolean) => {
		setChosen((prev) => {
			const next = { ...prev };
			for (const id of gameIds) next[id] = open;
			try {
				localStorage.setItem(OPEN_KEY, JSON.stringify(next));
			} catch {
				// Not remembered; it still applies now.
			}
			return next;
		});
	}, []);
	const setOpen = useCallback(
		(gameId: string, open: boolean) => setAll([gameId], open),
		[setAll],
	);
	const isOpen = useCallback(
		(gameId: string) => chosen[gameId] ?? openByDefault,
		[chosen, openByDefault],
	);
	return { isOpen, setOpen, setAll };
}

/**
 * The columns every campaign row and the header above them share, so
 * nothing in one row can run into the next column.
 */
const ROW_COLUMNS =
	"md:grid md:grid-cols-[minmax(9rem,1.1fr)_5rem_6.5rem_minmax(13rem,1.6fr)_4rem] md:items-center md:gap-x-4";

const person = (email: string) => email.split("@")[0];

/** What the columns are, once per open game. Rows say it themselves on phones. */
function ColumnHeader() {
	return (
		<div
			aria-hidden="true"
			className="hidden gap-x-3 border-b bg-muted/40 text-xs text-muted-foreground md:grid md:grid-cols-[9rem_minmax(0,1fr)]"
		>
			<span className="px-3 py-1.5">Brand</span>
			<span className={cn("px-3 py-1.5", ROW_COLUMNS)}>
				<span>Market</span>
				<span>Type</span>
				<span>Channel</span>
				<span>Next step</span>
				<span className="text-right">Updated</span>
			</span>
		</div>
	);
}

/** One campaign: where it runs, what it is, and how far it has got. */
function CampaignRow({ campaign: c }: { campaign: Row }) {
	const kind: keyof typeof KIND_LABELS = c.kind;
	const KindIcon = kind === "static" ? ImageIcon : Clapperboard;
	const updated = dateFormat.format(new Date(c.updatedAt));
	return (
		<Link
			to="/campaigns/$campaignId"
			params={{ campaignId: c.id }}
			className={cn(
				"flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm outline-none hover:bg-accent/50 focus-visible:ring-[3px] focus-visible:ring-ring/50",
				ROW_COLUMNS,
			)}
		>
			<span className="flex min-w-0 basis-full flex-col">
				<MarketLabel
					market={c.market}
					className="font-medium"
					flagClassName="h-2 w-auto"
				/>
				<span className="truncate text-xs text-muted-foreground">
					<span className="sr-only">Last changed </span>by {person(c.updatedBy)}
					{c.pgm && " · with YouTube"}
					{c.parentId && " · reused"}
				</span>
			</span>
			<span className="flex min-w-0 items-center gap-1.5">
				<KindIcon
					aria-hidden="true"
					className="size-3.5 shrink-0 text-muted-foreground"
				/>
				<span className="truncate">{KIND_LABELS[kind]}</span>
			</span>
			<span
				className={cn(
					"min-w-0 truncate",
					!c.channelChosen && "text-muted-foreground",
				)}
			>
				<span className="text-muted-foreground md:hidden">· </span>
				{c.channelChosen ? c.channel.toUpperCase() : "Not chosen"}
				<span className="sr-only">
					{c.channelChosen ? " channel" : ": OSMM or PSMM"}
				</span>
			</span>
			<span className="order-last min-w-0 basis-full md:order-none">
				<ProgressCell progress={c.progress} />
			</span>
			<span className="min-w-0 text-xs text-muted-foreground tabular-nums md:text-right">
				<span className="md:hidden">· </span>
				<span className="md:sr-only">Updated </span>
				{updated}
			</span>
		</Link>
	);
}

function FilterSelect({
	id,
	label,
	value,
	onChange,
	all,
	options,
}: {
	id: string;
	label: string;
	value: string | null;
	onChange: (value: string | undefined) => void;
	all: string;
	options: { value: string; label: string; icon?: ReactNode }[];
}) {
	return (
		<Select
			value={value ?? ALL}
			onValueChange={(v) => onChange(v === ALL ? undefined : v)}
		>
			<SelectTrigger
				id={id}
				aria-label={label}
				// A filter in use stands out from the ones left on "all".
				className={cn(
					"w-auto max-w-48 min-w-0",
					value && "border-foreground/40 bg-accent",
				)}
			>
				<SelectValue />
			</SelectTrigger>
			<SelectContent>
				<SelectGroup>
					<SelectItem value={ALL}>{all}</SelectItem>
					{options.map((o) => (
						<SelectItem key={o.value} value={o.value}>
							{o.icon}
							<span className="truncate">{o.label}</span>
						</SelectItem>
					))}
				</SelectGroup>
			</SelectContent>
		</Select>
	);
}

const flagIcon = { working: Clock, stuck: TriangleAlert, failed: CircleX };

/**
 * Where the campaign is: "Videos ready" (or "Files ready"), else the next
 * step with a meter of the steps done, plus anything working, stuck or
 * failed. Each says so in words; colour only repeats it.
 */
function ProgressCell({ progress }: { progress: Progress }) {
	const total = progress.steps.length;
	return (
		<span className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-0.5">
			{progress.next ? (
				<>
					<span className="min-w-0 truncate">{progress.label}</span>
					<Meter
						aria-label="Steps done"
						value={progress.doneCount}
						max={total}
						getValueLabel={(done) => `${done} of ${total} steps done`}
						className="flex w-auto min-w-0 shrink-0 items-center gap-1.5"
					>
						<MeterTrack className="h-1 w-10">
							<MeterIndicator />
						</MeterTrack>
						<span
							aria-hidden="true"
							className="text-xs text-muted-foreground tabular-nums"
						>
							{progress.doneCount}/{total}
						</span>
					</Meter>
				</>
			) : (
				<span className="flex items-center gap-1.5 font-medium">
					<CheckCircle2 aria-hidden="true" className="size-4 shrink-0" />
					{progress.label}
				</span>
			)}
			{progress.flags.map((f) => {
				const Icon = flagIcon[f.kind];
				return (
					<span
						key={f.label}
						className={cn(
							"flex items-center gap-1 text-xs",
							f.kind === "working"
								? "text-muted-foreground"
								: "text-destructive",
						)}
					>
						<Icon aria-hidden="true" className="size-3.5 shrink-0" />
						{f.label}
					</span>
				);
			})}
		</span>
	);
}
