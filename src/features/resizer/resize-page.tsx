import { getRouteApi, useNavigate } from "@tanstack/react-router";
import {
	Download,
	ImageIcon,
	Plus,
	Trash2,
	TriangleAlert,
	X,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { ErrorNote } from "#/components/error-note";
import { MarketFlag } from "#/components/market-flag";
import { Badge } from "#/components/ui/badge";
import { Button } from "#/components/ui/button";
import { Checkbox } from "#/components/ui/checkbox";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	DialogTrigger,
} from "#/components/ui/dialog";
import {
	Field,
	FieldDescription,
	FieldGroup,
	FieldLabel,
	FieldLegend,
	FieldSet,
} from "#/components/ui/field";
import { Input } from "#/components/ui/input";
import {
	Select,
	SelectContent,
	SelectGroup,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "#/components/ui/select";
import { Spinner } from "#/components/ui/spinner";
import { Switch } from "#/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "#/components/ui/toggle-group";
import { ConfirmAction, FormError } from "#/features/admin/admin-ui";
import { useAction } from "#/lib/use-action";
import { cn } from "#/lib/utils";
import type { ExportView, ResizeRenderView } from "#/server/db/resizes.server";
import { ExportEditor, FORMAT_LABELS } from "./export-editor";
import { GamePicker } from "./game-picker";
import {
	addExportsFn,
	deleteResizeFn,
	getResizeRendersFn,
	removeExportFn,
	renameResizeFn,
	setResizeGameFn,
	startResizeRendersFn,
} from "./resizer.functions";
import {
	ADD_CHANNELS,
	type AddChannel,
	exportChannelLabel,
	layoutOf,
} from "./schemas";

const routeApi = getRouteApi("/_app/resizer/$resizeId");

const exportName = (e: ExportView) =>
	`${e.brand.name} · ${e.market.code.toUpperCase()} · ${exportChannelLabel(e.channel, e.formats)}`;

const ADD_LABELS: Record<AddChannel, string> = {
	osmm: "OSMM",
	psmm: "PSMM",
	pgm: "YouTube (PGM)",
};

/**
 * One resize: the design, the game it is for (optional), the brands,
 * markets and channels it is made for (its exports), the live ad of the
 * export picked, and the files.
 */
export function ResizePage() {
	const data = routeApi.useLoaderData();
	const { resize, exports, canEdit } = data;
	const [exportId, setExportId] = useState<string | null>(
		exports[0]?.id ?? null,
	);
	// A removed export, or the first one added, picks another.
	useEffect(() => {
		if (!exports.some((e) => e.id === exportId))
			setExportId(exports[0]?.id ?? null);
	}, [exports, exportId]);
	const current = exports.find((e) => e.id === exportId) ?? null;
	const saver = useRef<() => Promise<boolean>>(async () => true);
	const onSaver = useCallback((save: () => Promise<boolean>) => {
		saver.current = save;
	}, []);
	const layout = current ? layoutOf(data.layouts, current.channel) : {};
	const gameSave = useGameSave();

	return (
		<div className="flex flex-col gap-6">
			<Header />
			<div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_21rem]">
				<Exports
					exports={exports}
					selected={exportId}
					onSelect={setExportId}
					renders={data.renders}
					canEdit={canEdit}
				/>
				<GameCard />
			</div>
			{current ? (
				<ExportEditor
					key={current.id}
					resizeId={resize.id}
					revision={resize.revision}
					exp={current}
					savedLayout={layout}
					canEdit={canEdit}
					aiReady={data.setup.ai}
					video={
						resize.kind === "video" ? { seconds: resize.seconds ?? 1 } : null
					}
					upload={
						resize.width && resize.height
							? { width: resize.width, height: resize.height }
							: null
					}
					aiLabelUploaded={data.aiLabelUploaded}
					videoJobs={data.videoJobs}
					previewKey={JSON.stringify([
						layout.formatArt ?? {},
						layout.formatVideo ?? {},
						layout.keepOriginal ?? {},
						data.showGameLogo,
						data.gameLogoId,
						data.game?.id ?? null,
					])}
					exportsInChannel={
						exports.filter((e) => e.channel === current.channel).length
					}
					onSaver={onSaver}
					onHideGameLogo={
						canEdit ? () => gameSave.run({ showGameLogo: false }) : undefined
					}
				/>
			) : (
				<p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
					{canEdit
						? "Add a brand and its markets above to see the ads."
						: "No brands or markets are added yet."}
				</p>
			)}
			<Files
				resizeId={resize.id}
				video={resize.kind === "video"}
				exports={exports}
				initial={data.renders}
				ready={data.setup.render}
				canEdit={canEdit}
				currentId={current?.id ?? null}
				save={() => saver.current()}
			/>
		</div>
	);
}

/** The name (editable by the owner), the design and its download, delete. */
function Header() {
	const { resize, canEdit } = routeApi.useLoaderData();
	const navigate = useNavigate();
	const [name, setName] = useState(resize.name);
	useEffect(() => setName(resize.name), [resize.name]);
	const rename = useAction(renameResizeFn);
	const remove = useAction(deleteResizeFn, { success: "Resize deleted" });
	const saveName = () => {
		const next = name.trim();
		if (!next || next === resize.name) return setName(resize.name);
		void rename.run({ id: resize.id, name: next });
	};
	return (
		<div className="flex flex-wrap items-center gap-4">
			<a
				href={`${resize.previewUrl}?download=1`}
				className="flex h-20 w-12 shrink-0 items-center justify-center overflow-hidden rounded-md border bg-[repeating-conic-gradient(var(--muted)_0_25%,transparent_0_50%)] bg-[length:8px_8px]"
				aria-label="Download the design"
				title="Download the design"
			>
				{resize.kind === "video" ? (
					<video
						src={resize.previewUrl}
						muted
						preload="metadata"
						className="size-full object-contain"
					/>
				) : (
					<img
						src={resize.previewUrl}
						alt=""
						className="size-full object-contain"
					/>
				)}
			</a>
			<div className="flex min-w-0 flex-1 flex-col gap-1">
				{canEdit ? (
					<Input
						value={name}
						onChange={(e) => setName(e.target.value)}
						onBlur={saveName}
						onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
						maxLength={120}
						aria-label="Resize name"
						className="h-auto max-w-xl border-transparent px-1 text-xl font-semibold shadow-none hover:border-input"
					/>
				) : (
					<h1 className="text-xl font-semibold tracking-tight">
						{resize.name}
					</h1>
				)}
				<p className="px-1 text-sm text-muted-foreground">
					{resize.kind === "video" ? "Video" : "Still"}
					{resize.width && resize.height
						? `, ${resize.width}×${resize.height}`
						: ""}
					{resize.seconds ? `, ${resize.seconds.toFixed(1)} s` : ""} · by{" "}
					{resize.createdBy}
				</p>
				<FormError error={rename.error} />
			</div>
			{canEdit && (
				<ConfirmAction
					trigger={
						<Button variant="ghost" size="sm">
							<Trash2 data-icon="inline-start" />
							Delete
						</Button>
					}
					title={`Delete ${resize.name}?`}
					description="The design, every export and every file made from it are removed. This can't be undone."
					confirmLabel="Delete resize"
					onConfirm={async () => {
						const result = await remove.run({ id: resize.id });
						if (result?.ok) await navigate({ to: "/resizer" });
					}}
				/>
			)}
			<FormError error={remove.error} />
		</div>
	);
}

/** Saves the game, its logo pick and whether the logo shows, as one. */
function useGameSave() {
	const data = routeApi.useLoaderData();
	const save = useAction(setResizeGameFn);
	const run = (next: {
		gameId?: string | null;
		gameLogoId?: string | null;
		showGameLogo?: boolean;
	}) => {
		const gameId =
			next.gameId !== undefined ? next.gameId : (data.game?.id ?? null);
		const changedGame = gameId !== (data.game?.id ?? null);
		void save.run({
			id: data.resize.id,
			gameId,
			gameLogoId: changedGame
				? null
				: next.gameLogoId !== undefined
					? next.gameLogoId
					: data.gameLogoId,
			showGameLogo: changedGame
				? false
				: (next.showGameLogo ?? data.showGameLogo),
		});
	};
	return { save, run };
}

/** The game (optional) and whether its logo shows on the ads. */
function GameCard() {
	const data = routeApi.useLoaderData();
	const { save, run } = useGameSave();
	return (
		<FieldSet
			disabled={!data.canEdit || save.pending}
			className="rounded-lg border p-3"
		>
			<FieldLegend variant="label">Game</FieldLegend>
			<Field>
				<FieldLabel htmlFor="resize-game" className="sr-only">
					Game
				</FieldLabel>
				<GamePicker
					id="resize-game"
					value={data.game?.id ?? null}
					onChange={(gameId) => run({ gameId })}
					disabled={!data.canEdit || save.pending}
				/>
				<FieldDescription>
					Optional. The video or still needn't be about a slot.
				</FieldDescription>
			</Field>
			{data.game && (
				<>
					<Field orientation="horizontal">
						<Switch
							id="resize-game-logo"
							checked={data.showGameLogo}
							disabled={data.gameLogos.length === 0}
							onCheckedChange={(on) => run({ showGameLogo: on })}
						/>
						<FieldLabel htmlFor="resize-game-logo">
							Game logo on the ads
						</FieldLabel>
					</Field>
					{data.gameLogos.length === 0 ? (
						<FieldDescription>
							This game has no logo in the library.
						</FieldDescription>
					) : (
						data.showGameLogo &&
						data.gameLogos.length > 1 && (
							<Field>
								<FieldLabel htmlFor="resize-game-logo-pick">Logo</FieldLabel>
								<Select
									value={data.gameLogoId ?? "auto"}
									onValueChange={(v) =>
										run({ gameLogoId: v === "auto" ? null : v })
									}
								>
									<SelectTrigger id="resize-game-logo-pick" className="w-full">
										<SelectValue />
									</SelectTrigger>
									<SelectContent>
										<SelectGroup>
											<SelectItem value="auto">The squarest</SelectItem>
											{data.gameLogos.map((l) => (
												<SelectItem key={l.assetId} value={l.assetId}>
													{l.label}
												</SelectItem>
											))}
										</SelectGroup>
									</SelectContent>
								</Select>
							</Field>
						)
					)}
				</>
			)}
			<FormError error={save.error} />
		</FieldSet>
	);
}

/** The brand, market and channel pairs, grouped by brand; one is on screen. */
function Exports({
	exports,
	selected,
	onSelect,
	renders,
	canEdit,
}: {
	exports: ExportView[];
	selected: string | null;
	onSelect: (id: string) => void;
	renders: ResizeRenderView[];
	canEdit: boolean;
}) {
	const remove = useAction(removeExportFn, { success: "Export removed" });
	const brands = [...new Set(exports.map((e) => e.brand.id))];
	return (
		<section aria-labelledby="resize-exports" className="flex flex-col gap-3">
			<div className="flex flex-wrap items-center gap-2">
				<h2 id="resize-exports" className="flex-1 text-sm font-medium">
					Brands and markets
				</h2>
				{canEdit && <AddExports />}
			</div>
			{brands.length === 0 && (
				<p className="text-sm text-muted-foreground">
					Nothing added yet. Each brand, market and channel gets its own copy
					and disclaimer, and the files in every size.
				</p>
			)}
			{brands.map((brandId) => {
				const rows = exports.filter((e) => e.brand.id === brandId);
				const brand = rows[0].brand;
				return (
					<div key={brandId} className="flex flex-col gap-2">
						<div className="flex items-center gap-2 text-sm">
							{brand.logoUrl ? (
								<img
									src={brand.logoUrl}
									alt=""
									className="h-5 max-w-20 rounded-sm bg-muted object-contain px-1"
								/>
							) : null}
							<span className="font-medium">{brand.name}</span>
						</div>
						<ul className="flex flex-wrap gap-2">
							{rows.map((e) => {
								const files = renders.filter((r) => r.exportId === e.id);
								const state = files.some(
									(r) => r.status === "queued" || r.status === "rendering",
								)
									? "making"
									: files.some((r) => r.status === "failed")
										? "failed"
										: files.length && files.every((r) => r.status === "done")
											? "done"
											: null;
								const on = e.id === selected;
								return (
									<li key={e.id} className="flex items-center">
										<button
											type="button"
											aria-pressed={on}
											onClick={() => onSelect(e.id)}
											className={cn(
												"flex items-center gap-2 rounded-md border px-2.5 py-1.5 text-sm outline-none hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring",
												on && "border-primary bg-muted",
												canEdit && "rounded-r-none",
											)}
										>
											<MarketFlag code={e.market.code} />
											<span>{e.market.code.toUpperCase()}</span>
											<Badge variant="outline">
												{exportChannelLabel(e.channel, e.formats)}
											</Badge>
											{state === "making" && (
												<Spinner aria-label="Making files" />
											)}
											{state === "failed" && (
												<TriangleAlert
													className="size-4 text-destructive"
													aria-label="A file failed"
												/>
											)}
											{state === "done" && (
												<ImageIcon
													className="size-4 text-muted-foreground"
													aria-label="Files ready"
												/>
											)}
										</button>
										{canEdit && (
											<ConfirmAction
												trigger={
													<Button
														variant="outline"
														size="icon"
														className="size-[34px] rounded-l-none border-l-0"
														aria-label={`Remove ${exportName(e)}`}
														disabled={remove.pending}
													>
														<X />
													</Button>
												}
												title={`Remove ${exportName(e)}?`}
												description="Its copy, layout and every file made for it are removed. This can't be undone."
												confirmLabel="Remove export"
												onConfirm={() => remove.run({ id: e.id })}
											/>
										)}
									</li>
								);
							})}
						</ul>
					</div>
				);
			})}
			<FormError error={remove.error} />
		</section>
	);
}

/**
 * A brand in some of the markets, in OSMM, PSMM and YouTube (PGM), which
 * goes on the market's OSMM export.
 */
function AddExports() {
	const data = routeApi.useLoaderData();
	const [open, setOpen] = useState(false);
	const [brandId, setBrandId] = useState("");
	const [marketIds, setMarketIds] = useState<string[]>([]);
	const [channels, setChannels] = useState<AddChannel[]>(["osmm", "psmm"]);
	const add = useAction(addExportsFn, { success: "Added" });
	const brand = data.brands.find((b) => b.id === brandId);
	// The brand's own markets first, as in New campaign.
	const own = new Set(brand?.marketIds ?? []);
	const markets = [...data.markets].sort(
		(a, b) => Number(own.has(b.id)) - Number(own.has(a.id)),
	);
	const toggle = <T,>(list: T[], value: T, on: boolean) =>
		on ? [...list, value] : list.filter((v) => v !== value);

	return (
		<Dialog
			open={open}
			onOpenChange={(next) => {
				setOpen(next);
				if (!next) {
					setBrandId("");
					setMarketIds([]);
					setChannels(["osmm", "psmm"]);
				}
			}}
		>
			<DialogTrigger asChild>
				<Button size="sm" variant="outline">
					<Plus data-icon="inline-start" />
					Add brand and markets
				</Button>
			</DialogTrigger>
			<DialogContent>
				<DialogHeader>
					<DialogTitle>Add a brand and its markets</DialogTitle>
					<DialogDescription>
						Each market and channel gets its own copy and the market's
						disclaimer and badges. Ones already added stay as they are.
					</DialogDescription>
				</DialogHeader>
				<form
					onSubmit={async (e) => {
						e.preventDefault();
						const result = await add.run({
							id: data.resize.id,
							brandId,
							marketIds,
							channels,
						});
						if (result?.ok) setOpen(false);
					}}
				>
					<FieldGroup>
						<Field>
							<FieldLabel htmlFor="resize-brand">Brand</FieldLabel>
							<Select
								value={brandId}
								onValueChange={(v) => {
									setBrandId(v);
									const picked = data.brands.find((b) => b.id === v);
									// A brand in one market starts with it ticked.
									setMarketIds(
										picked?.marketIds.length === 1 ? picked.marketIds : [],
									);
								}}
							>
								<SelectTrigger id="resize-brand" className="w-full">
									<SelectValue placeholder="Pick a brand" />
								</SelectTrigger>
								<SelectContent>
									<SelectGroup>
										{data.brands.map((b) => (
											<SelectItem key={b.id} value={b.id}>
												{b.name}
											</SelectItem>
										))}
									</SelectGroup>
								</SelectContent>
							</Select>
						</Field>
						{brand && (
							<FieldSet>
								<FieldLegend variant="label">Markets</FieldLegend>
								<div className="grid max-h-64 grid-cols-2 gap-2 overflow-y-auto p-1">
									{markets.map((m) => (
										<Field key={m.id} orientation="horizontal">
											<Checkbox
												id={`resize-market-${m.id}`}
												checked={marketIds.includes(m.id)}
												onCheckedChange={(on) =>
													setMarketIds((ids) => toggle(ids, m.id, on === true))
												}
											/>
											<FieldLabel
												htmlFor={`resize-market-${m.id}`}
												className="font-normal"
											>
												<MarketFlag code={m.code} />
												{m.name}
												{own.has(m.id) && (
													<span className="text-xs text-muted-foreground">
														{brand.name}'s
													</span>
												)}
											</FieldLabel>
										</Field>
									))}
								</div>
							</FieldSet>
						)}
						<FieldSet>
							<FieldLegend variant="label">Channels</FieldLegend>
							<div className="flex flex-wrap gap-x-4 gap-y-2">
								{ADD_CHANNELS.map((c) => (
									<Field key={c} orientation="horizontal" className="w-auto">
										<Checkbox
											id={`resize-channel-${c}`}
											checked={channels.includes(c)}
											onCheckedChange={(on) =>
												setChannels((list) => toggle(list, c, on === true))
											}
										/>
										<FieldLabel htmlFor={`resize-channel-${c}`}>
											{ADD_LABELS[c]}
										</FieldLabel>
									</Field>
								))}
							</div>
							<FieldDescription>
								YouTube is the 1920×1080 in-stream ad. It follows OSMM's rules
								and shares the market's OSMM copy.
							</FieldDescription>
						</FieldSet>
						<FormError error={add.error} />
					</FieldGroup>
					<DialogFooter className="mt-6">
						<Button
							type="submit"
							disabled={
								!brandId ||
								marketIds.length === 0 ||
								channels.length === 0 ||
								add.pending
							}
						>
							{add.pending && <Spinner data-icon="inline-start" />}
							Add
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}

/**
 * Making the files (every export, or the one on screen) and the latest
 * files of each export, with a ZIP of all of them (and of each export
 * when there is more than one).
 */
function Files({
	resizeId,
	video,
	exports,
	initial,
	ready,
	canEdit,
	currentId,
	save,
}: {
	resizeId: string;
	/** A video resize makes MP4s, with the upload's sound. */
	video: boolean;
	exports: ExportView[];
	initial: ResizeRenderView[];
	ready: boolean;
	canEdit: boolean;
	currentId: string | null;
	/** Saves what the editor has not saved yet; false when that failed. */
	save: () => Promise<boolean>;
}) {
	const [fileType, setFileType] = useState<"png" | "jpeg">("png");
	const [renders, setRenders] = useState(initial);
	useEffect(() => setRenders(initial), [initial]);
	const make = useAction(startResizeRendersFn);
	const [saving, setSaving] = useState(false);
	const busy = renders.some(
		(r) => r.status === "queued" || r.status === "rendering",
	);
	useEffect(() => {
		if (!busy) return;
		const timer = setInterval(() => {
			void getResizeRendersFn({ data: { id: resizeId } }).then(setRenders);
		}, 3000);
		return () => clearInterval(timer);
	}, [busy, resizeId]);
	const run = async (exportIds?: string[]) => {
		// The files are made from what's saved: save what isn't first.
		setSaving(true);
		const saved = await save();
		setSaving(false);
		if (!saved) return;
		const result = await make.run({ id: resizeId, exportIds, fileType });
		if (result?.ok)
			setRenders(await getResizeRendersFn({ data: { id: resizeId } }));
	};
	const groups = exports
		.map((e) => ({ exp: e, rows: renders.filter((r) => r.exportId === e.id) }))
		.filter((g) => g.rows.length > 0);
	const anyDone = renders.some((r) => r.status === "done");
	const working = busy || make.pending || saving;

	if (exports.length === 0) return null;
	return (
		<section
			aria-labelledby="resize-files"
			className="flex flex-col gap-4 rounded-lg border p-3"
		>
			<div className="flex flex-wrap items-center gap-3">
				<h2 id="resize-files" className="mr-auto text-sm font-medium">
					Files
				</h2>
				{canEdit && (
					<>
						{!video && (
							<ToggleGroup
								type="single"
								variant="outline"
								size="sm"
								value={fileType}
								onValueChange={(v) => v && setFileType(v as "png" | "jpeg")}
								aria-label="File type"
							>
								<ToggleGroupItem value="png">PNG</ToggleGroupItem>
								<ToggleGroupItem value="jpeg">JPEG</ToggleGroupItem>
							</ToggleGroup>
						)}
						{currentId && exports.length > 1 && (
							<Button
								variant="outline"
								disabled={!ready || working}
								onClick={() => void run([currentId])}
							>
								Make this one's files
							</Button>
						)}
						<Button disabled={!ready || working} onClick={() => void run()}>
							{working ? (
								<Spinner data-icon="inline-start" />
							) : (
								<ImageIcon data-icon="inline-start" />
							)}
							{busy
								? "Making the files…"
								: exports.length > 1
									? `Make the files for all ${exports.length}`
									: "Make the files"}
						</Button>
					</>
				)}
				{anyDone && (
					<Button variant="outline" asChild>
						<a href={`/media/resize-zips/${resizeId}`}>
							<Download data-icon="inline-start" />
							Download all (ZIP)
						</a>
					</Button>
				)}
			</div>
			{!ready && canEdit && (
				<p className="text-sm text-muted-foreground">
					Rendering isn't set up on this deployment.
				</p>
			)}
			<FormError error={make.error} />
			{groups.length === 0 && (
				<p className="text-sm text-muted-foreground">No files made yet.</p>
			)}
			{groups.map(({ exp, rows }) => {
				const done = rows.every((r) => r.status === "done");
				const at = rows[0];
				return (
					<section
						key={exp.id}
						aria-label={`${exportName(exp)} files`}
						className="flex flex-col gap-2"
					>
						<div className="flex flex-wrap items-center gap-2">
							<h3 className="text-sm font-medium">{exportName(exp)}</h3>
							<span className="text-xs text-muted-foreground">
								{new Date(at.createdAt).toLocaleString("en-GB", {
									dateStyle: "medium",
									timeStyle: "short",
								})}{" "}
								· {at.createdBy}
							</span>
							{/* One export: the same ZIP as Download all above. */}
							{done && groups.length > 1 && (
								<Button size="sm" variant="ghost" className="ml-auto" asChild>
									<a href={`/media/resize-zips/${resizeId}?export=${exp.id}`}>
										<Download data-icon="inline-start" />
										ZIP
									</a>
								</Button>
							)}
						</div>
						<ul className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
							{rows.map((r) => (
								<li key={r.id} className="flex flex-col gap-1">
									<div className="flex aspect-square items-center justify-center overflow-hidden rounded-md bg-muted">
										{r.status === "done" && r.mediaUrl ? (
											r.fileType === "mp4" ? (
												// biome-ignore lint/a11y/useMediaCaption: the designers' ad videos come without a caption track
												<video
													src={r.mediaUrl}
													controls
													preload="metadata"
													aria-label={`${FORMAT_LABELS[r.formatId]} video`}
													className="size-full object-contain"
												/>
											) : (
												<img
													src={r.mediaUrl}
													alt={`${FORMAT_LABELS[r.formatId]} ad`}
													loading="lazy"
													className="size-full object-contain"
												/>
											)
										) : r.status === "failed" ? (
											<span className="text-destructive">Failed</span>
										) : (
											<span className="flex items-center gap-1 text-muted-foreground">
												<Spinner />{" "}
												{r.status === "queued" ? "Waiting" : "Making"}
											</span>
										)}
									</div>
									<div className="flex items-center justify-between gap-1">
										<span className="truncate">
											{FORMAT_LABELS[r.formatId]}
										</span>
										{r.status === "done" && r.downloadUrl && (
											<Button size="icon-sm" variant="ghost" asChild>
												<a
													href={r.downloadUrl}
													aria-label={`Download ${FORMAT_LABELS[r.formatId]} ${r.fileType.toUpperCase()}`}
												>
													<Download />
												</a>
											</Button>
										)}
									</div>
								</li>
							))}
						</ul>
						<ErrorNote
							message={rows.find((r) => r.status === "failed")?.error}
							boxed
						/>
					</section>
				);
			})}
		</section>
	);
}
