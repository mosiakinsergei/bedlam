import { getRouteApi, Link } from "@tanstack/react-router";
import { Check, Search, X } from "lucide-react";
import { useState } from "react";
import { GameThumb } from "#/components/game-thumb";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "#/components/ui/card";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "#/components/ui/empty";
import {
	InputGroup,
	InputGroupAddon,
	InputGroupButton,
	InputGroupInput,
} from "#/components/ui/input-group";
import { Label } from "#/components/ui/label";
import { ToggleGroup, ToggleGroupItem } from "#/components/ui/toggle-group";
import { cn } from "#/lib/utils";
import { PageHeader } from "./admin-ui";
import {
	COVERAGE_CHECKS,
	COVERAGE_TOTAL,
	type CoverageFilter,
	checkCounts,
	coverageRows,
	type DashboardSearch,
	summarizeCoverage,
} from "./coverage";

const routeApi = getRouteApi("/_app/admin/dashboard");

const percent = (part: number, whole: number) =>
	whole === 0 ? 0 : Math.round((part / whole) * 100);

export function AdminDashboard() {
	const games = routeApi.useLoaderData();
	const search = routeApi.useSearch();
	const navigate = routeApi.useNavigate();
	const summary = summarizeCoverage(games);
	const rows = coverageRows(games, search);
	const show = search.show ?? "all";
	const [find, setFind] = useState(search.find ?? "");

	const update = (patch: Partial<DashboardSearch>) =>
		void navigate({
			search: (prev) => ({ ...prev, ...patch }),
			replace: true,
		});

	if (summary.total === 0) {
		return (
			<>
				<PageHeader title="Dashboard" />
				<Empty className="border">
					<EmptyHeader>
						<EmptyTitle>No active games</EmptyTitle>
						<EmptyDescription>
							Content coverage appears here once games are added.
						</EmptyDescription>
					</EmptyHeader>
				</Empty>
			</>
		);
	}

	return (
		<>
			<PageHeader
				title="Dashboard"
				description={`How completely each active game is filled. A check means at least one record exists${summary.archived ? `; ${summary.archived} archived ${summary.archived === 1 ? "game is" : "games are"} excluded` : ""}.`}
			/>

			<section
				aria-label="Totals"
				className="grid grid-cols-2 gap-3 lg:grid-cols-4"
			>
				<Stat label="Games" value={summary.total} note="active in library" />
				<Stat
					label="Fully packed"
					value={summary.complete}
					note={`${percent(summary.complete, summary.total)}% have all ${COVERAGE_TOTAL}`}
					onSelect={() => update({ show: "complete" })}
				/>
				<Stat
					label="Partially filled"
					value={summary.partial}
					note={`${percent(summary.partial, summary.total)}% of games`}
					onSelect={() => update({ show: "partial" })}
				/>
				<Stat
					label="Empty"
					value={summary.empty}
					note={`${percent(summary.empty, summary.total)}% have nothing yet`}
					onSelect={() => update({ show: "empty" })}
				/>
			</section>

			<div className="grid gap-3 lg:grid-cols-2">
				<Card className="gap-4">
					<CardHeader>
						<CardTitle>Coverage by section</CardTitle>
						<CardDescription>
							Games with at least one record ·{" "}
							{Math.round(summary.filled * 100)}% of all checks filled
						</CardDescription>
					</CardHeader>
					<CardContent>
						<ul className="flex flex-col gap-3">
							{COVERAGE_CHECKS.map(({ key, label }) => (
								<Meter
									key={key}
									label={label}
									value={summary.byCheck[key]}
									total={summary.total}
								/>
							))}
						</ul>
					</CardContent>
				</Card>
				<Card className="gap-4">
					<CardHeader>
						<CardTitle>Games by completeness</CardTitle>
						<CardDescription>
							Number of the {COVERAGE_TOTAL} checks each game passes
						</CardDescription>
					</CardHeader>
					<CardContent>
						<ul className="flex flex-col gap-3">
							{summary.byLevel
								.map((count, level) => ({ count, level }))
								.reverse()
								.map(({ count, level }) => (
									<Meter
										key={level}
										label={`${level} / ${COVERAGE_TOTAL}`}
										value={count}
										total={summary.total}
										muted={level < COVERAGE_TOTAL}
									/>
								))}
						</ul>
					</CardContent>
				</Card>
			</div>

			<section className="flex flex-col gap-3" aria-labelledby="matrix-title">
				<div className="flex flex-wrap items-end gap-3">
					<h2 id="matrix-title" className="flex-1 text-sm font-semibold">
						All games{" "}
						<span className="font-normal text-muted-foreground">
							· {rows.length} shown
						</span>
					</h2>
					<div className="flex w-full flex-col gap-1.5 sm:w-56">
						<Label htmlFor="coverage-find">Name</Label>
						<InputGroup>
							<InputGroupAddon>
								<Search aria-hidden="true" />
							</InputGroupAddon>
							<InputGroupInput
								id="coverage-find"
								value={find}
								placeholder="Filter by game name"
								autoComplete="off"
								onChange={(e) => {
									setFind(e.target.value);
									update({ find: e.target.value.trim() || undefined });
								}}
							/>
							{find && (
								<InputGroupAddon align="inline-end">
									<InputGroupButton
										size="icon-xs"
										aria-label="Clear name filter"
										onClick={() => {
											setFind("");
											update({ find: undefined });
										}}
									>
										<X />
									</InputGroupButton>
								</InputGroupAddon>
							)}
						</InputGroup>
					</div>
					<ChoiceGroup
						label="Show"
						value={show}
						options={[
							["all", "All"],
							["complete", "Packed"],
							["partial", "Partial"],
							["empty", "Empty"],
						]}
						onChange={(v) =>
							update({ show: v === "all" ? undefined : (v as CoverageFilter) })
						}
					/>
					<ChoiceGroup
						label="Order"
						value={search.order ?? "level"}
						options={[
							["level", "Least filled"],
							["name", "A–Z"],
						]}
						onChange={(v) =>
							update({ order: v === "level" ? undefined : "name" })
						}
					/>
				</div>

				{rows.length === 0 ? (
					<Empty className="border">
						<EmptyHeader>
							<EmptyTitle>No matching games</EmptyTitle>
							<EmptyDescription>
								Change the filters to see more games.
							</EmptyDescription>
						</EmptyHeader>
					</Empty>
				) : (
					// Containment and positioning keep the wide table (and its sr-only
					// labels) from widening the page.
					<div className="relative overflow-x-auto rounded-xl border contain-inline-size">
						<table className="w-full min-w-[44rem] text-sm">
							<caption className="sr-only">
								Content checks per game. Checked cells have recorded content.
							</caption>
							<thead className="border-b bg-muted text-xs text-muted-foreground">
								<tr>
									<th
										scope="col"
										className="sticky left-0 z-10 bg-muted p-2 pl-3 text-left font-medium"
									>
										Game
									</th>
									{COVERAGE_CHECKS.map(({ key, label, short }) => (
										<th
											key={key}
											scope="col"
											className="w-20 p-2 text-center font-medium"
										>
											<abbr title={label} className="no-underline">
												{short}
											</abbr>
										</th>
									))}
									<th
										scope="col"
										className="w-32 p-2 pr-3 text-left font-medium"
									>
										Filled
									</th>
								</tr>
							</thead>
							<tbody className="divide-y">
								{rows.map(({ game, level }) => {
									const counts = checkCounts(game);
									return (
										<tr key={game.id}>
											<th
												scope="row"
												className="sticky left-0 z-10 bg-background p-2 pl-3 text-left font-normal"
											>
												<div className="flex items-center gap-2">
													<GameThumb
														name={game.name}
														src={game.iconUrl}
														className="size-8"
													/>
													<div className="min-w-0">
														<Link
															to="/admin/games/$gameId"
															params={{ gameId: game.id }}
															className="block truncate font-medium underline-offset-4 hover:underline"
														>
															{game.name}
														</Link>
														<span className="block truncate text-xs text-muted-foreground">
															{game.providerName}
														</span>
													</div>
												</div>
											</th>
											{COVERAGE_CHECKS.map(({ key, label }) => (
												<td key={key} className="p-2 text-center">
													<CheckCell
														label={label}
														count={counts[key]}
														showCount={key !== "thumbnail"}
													/>
												</td>
											))}
											<td className="p-2 pr-3">
												<LevelBar level={level} />
											</td>
										</tr>
									);
								})}
							</tbody>
						</table>
					</div>
				)}
			</section>
		</>
	);
}

function Stat({
	label,
	value,
	note,
	onSelect,
}: {
	label: string;
	value: number;
	note: string;
	onSelect?: () => void;
}) {
	const body = (
		<>
			<span className="text-sm text-muted-foreground">{label}</span>
			<span className="text-3xl font-semibold tabular-nums">{value}</span>
			<span className="text-xs text-muted-foreground">{note}</span>
		</>
	);
	const className =
		"flex flex-col gap-1 rounded-xl border bg-card p-4 text-left text-card-foreground";
	return onSelect ? (
		<button
			type="button"
			onClick={onSelect}
			className={cn(
				className,
				"outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring",
			)}
			aria-label={`${label}: ${value}. Show these games`}
		>
			{body}
		</button>
	) : (
		<div className={className}>{body}</div>
	);
}

function Meter({
	label,
	value,
	total,
	muted = false,
}: {
	label: string;
	value: number;
	total: number;
	muted?: boolean;
}) {
	const pct = percent(value, total);
	return (
		<li className="grid grid-cols-[7.5rem_1fr_auto] items-center sm:grid-cols-[9rem_1fr_auto] gap-3 text-sm">
			<span className="truncate">{label}</span>
			<div
				aria-hidden="true"
				className="h-2 overflow-hidden rounded-full bg-muted"
			>
				<div
					className={cn(
						"h-full rounded-full",
						muted ? "bg-muted-foreground/60" : "bg-success",
					)}
					style={{ width: `${pct}%` }}
				/>
			</div>
			<span className="text-right text-xs text-muted-foreground tabular-nums">
				{value} / {total} · {pct}%
			</span>
		</li>
	);
}

function CheckCell({
	label,
	count,
	showCount,
}: {
	label: string;
	count: number;
	showCount: boolean;
}) {
	const text =
		count === 0
			? `${label}: none`
			: showCount
				? `${label}: ${count} recorded`
				: `${label}: set`;
	return (
		<span className="inline-flex items-center gap-1 align-middle" title={text}>
			{count > 0 ? (
				<span className="inline-flex size-5 items-center justify-center rounded-sm bg-success text-success-foreground">
					<Check className="size-3.5" strokeWidth={3} aria-hidden="true" />
				</span>
			) : (
				<span
					className="inline-block size-5 rounded-sm border border-dashed border-muted-foreground/40 bg-muted"
					aria-hidden="true"
				/>
			)}
			{showCount && count > 0 && (
				<span
					className="w-4 text-left text-xs text-muted-foreground tabular-nums"
					aria-hidden="true"
				>
					{count}
				</span>
			)}
			{showCount && count === 0 && <span className="w-4" aria-hidden="true" />}
			<span className="sr-only">{text}</span>
		</span>
	);
}

function LevelBar({ level }: { level: number }) {
	return (
		<div className="flex items-center gap-2">
			<div className="flex gap-0.5" aria-hidden="true">
				{COVERAGE_CHECKS.map((c, i) => (
					<span
						key={c.key}
						className={cn(
							"h-2 w-2.5 rounded-sm",
							i < level ? "bg-success" : "bg-muted",
						)}
					/>
				))}
			</div>
			<span className="text-xs whitespace-nowrap tabular-nums">
				{level}/{COVERAGE_TOTAL}
				<span className="sr-only"> checks filled</span>
			</span>
		</div>
	);
}

function ChoiceGroup({
	label,
	value,
	options,
	onChange,
}: {
	label: string;
	value: string;
	options: [string, string][];
	onChange: (value: string) => void;
}) {
	const id = `coverage-${label.toLowerCase()}`;
	return (
		<div className="flex flex-col gap-1.5">
			<Label id={id}>{label}</Label>
			<ToggleGroup
				type="single"
				variant="outline"
				value={value}
				// Radix emits "" when the active item is pressed again; keep a value.
				onValueChange={(next) => next && onChange(next)}
				aria-labelledby={id}
			>
				{options.map(([v, text]) => (
					<ToggleGroupItem key={v} value={v} className="px-3">
						{text}
					</ToggleGroupItem>
				))}
			</ToggleGroup>
		</div>
	);
}
