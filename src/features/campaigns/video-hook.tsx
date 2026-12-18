import { useRouter } from "@tanstack/react-router";
import {
	CheckCircle2,
	ChevronDown,
	Clapperboard,
	ImagePlus,
	Sparkles,
	TriangleAlert,
	Wand2,
} from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Alert, AlertDescription, AlertTitle } from "#/components/ui/alert";
import { Badge } from "#/components/ui/badge";
import { Button } from "#/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "#/components/ui/card";
import { Checkbox } from "#/components/ui/checkbox";
import {
	Collapsible,
	CollapsibleContent,
	CollapsibleTrigger,
} from "#/components/ui/collapsible";
import { Field, FieldLabel } from "#/components/ui/field";
import { Spinner } from "#/components/ui/spinner";
import { Textarea } from "#/components/ui/textarea";
import { FormError } from "#/features/admin/admin-ui";
import { useAction } from "#/lib/use-action";
import { cn } from "#/lib/utils";
import type { JobView } from "#/server/db/campaigns.server";
import type { LoadedPage } from "./campaign-page";
import {
	editStillFn,
	makeConceptsFn,
	makePackshotsFn,
	makeWideHookFn,
	refreshJobsFn,
	selectJobFn,
	startHookClipFn,
} from "./campaigns.functions";
import { ModelPicker } from "./model-picker";

/** Most game assets a change can use, besides the still itself. */
const MAX_ASSETS = 4;

const isStill = (j: JobView) => j.kind === "character_image";
const isClip = (j: JobView) => j.kind === "hook_clip";
const busy = (j: JobView) => j.status === "queued" || j.status === "running";
/** The person's own art, uploaded in New campaign. */
const isOwnArt = (j: JobView) => j.model === "upload";

type Panel = "stills" | "packs" | "clips";

/**
 * The hook in one compact row (owner, 2026-10-23: three near-identical
 * sections took far too much room): the picked opening shot, closing shot
 * and animated take side by side. Each opens its options below the row,
 * one at a time, with the model and "three more" there. Packshots are made
 * from the picks without asking; with the YouTube PGM version, so are its
 * 16:9 take and wide closing shot (nothing wide is made otherwise, owner
 * 2026-10-23).
 */
export function HookCard({ page }: { page: LoadedPage }) {
	const { campaign, jobs, setup } = page;
	const router = useRouter();
	const concepts = useAction(makeConceptsFn, { success: "Concepts ready" });
	const packshots = useAction(makePackshotsFn);
	const wide = useAction(makeWideHookFn);
	const animate = useAction(startHookClipFn, { success: "Animating 3 takes" });
	const select = useAction(selectJobFn);

	const stills = jobs.filter(
		(j) => isStill(j) && j.aspect === "tall" && j.role === "hook",
	);
	const concept = stills.find((j) => j.selected) ?? null;
	// The person's own art from New campaign: new options are takes on it.
	const ownArt = stills.some(isOwnArt);
	// Wide closing shots belong to the PGM version; older campaigns' 1200x628
	// ones stay out of view without it.
	const packs = jobs.filter(
		(j) =>
			isStill(j) &&
			j.role === "packshot" &&
			(j.aspect === "tall" || campaign.pgm),
	);
	const clips = jobs.filter((j) => isClip(j) && j.aspect === "tall");
	const clip = clips.find((j) => j.selected && j.status === "done") ?? null;
	const wideClips = jobs.filter((j) => isClip(j) && j.aspect === "wide");
	const active = jobs.some(busy);
	const animating = clips.some(busy);

	// While fal.ai works, check every few seconds and refresh the page data.
	useEffect(() => {
		if (!active) return;
		const timer = window.setInterval(async () => {
			await refreshJobsFn({ data: { id: campaign.id } });
			await router.invalidate();
		}, 6000);
		return () => window.clearInterval(timer);
	}, [active, campaign.id, router]);

	// Packshots follow the picked concept, once per concept.
	const packedFor = useRef<string | null>(null);
	// Packshots from before parents were recorded count when picked.
	const hasPacks = Boolean(
		concept &&
			packs.some(
				(p) =>
					p.parentJobId === concept.id ||
					(p.parentJobId === null && p.selected),
			),
	);
	useEffect(() => {
		if (!concept || hasPacks || !setup.script) return;
		if (packedFor.current === concept.id) return;
		packedFor.current = concept.id;
		void packshots.run({ id: campaign.id });
	}, [concept, hasPacks, setup.script, campaign.id, packshots]);

	// PGM added after the tall closing shot: its wide one follows, once per
	// concept.
	const wideNeeded =
		campaign.pgm &&
		hasPacks &&
		Boolean(concept) &&
		!packs.some(
			(p) =>
				p.aspect === "wide" &&
				(p.parentJobId === concept?.id ||
					(p.parentJobId === null && p.selected)),
		);
	const widePackedFor = useRef<string | null>(null);
	useEffect(() => {
		if (!concept || !wideNeeded || !setup.script || packshots.pending) return;
		if (widePackedFor.current === concept.id) return;
		widePackedFor.current = concept.id;
		void packshots.run({ id: campaign.id, wideOnly: true });
	}, [concept, wideNeeded, setup.script, campaign.id, packshots]);

	// The YouTube (PGM) hook follows the picked clip, once per clip, only
	// for a campaign with the PGM version.
	const widenedFor = useRef<string | null>(null);
	const wideOf = clip
		? (wideClips.find(
				(w) =>
					w.parentJobId === clip.id || (w.parentJobId === null && w.selected),
			) ?? null)
		: null;
	const hasWide = Boolean(wideOf);
	useEffect(() => {
		if (!campaign.pgm || !clip || hasWide || active || !setup.clips) return;
		if (widenedFor.current === clip.id) return;
		widenedFor.current = clip.id;
		void wide.run({ id: campaign.id });
	}, [campaign.pgm, clip, hasWide, active, setup.clips, campaign.id, wide]);

	// One options panel at a time, below the row.
	const [panel, setPanel] = useState<Panel | null>(null);
	const toggle = (next: Panel) => setPanel((p) => (p === next ? null : next));
	// Which still a change applies to; the change box opens when asked for.
	const [target, setTarget] = useState<string | null>(null);
	const [changeOpen, setChangeOpen] = useState(false);
	const changeStill = (id: string) => {
		setTarget(id);
		setChangeOpen(true);
	};
	const changing =
		jobs.find((j) => j.id === target && isStill(j)) ?? concept ?? null;

	const pick = (jobId: string) =>
		select.run({ campaignId: campaign.id, jobId });
	const wideState =
		!clip || !campaign.pgm
			? null
			: wideOf
				? wideOf.status === "failed"
					? "failed"
					: busy(wideOf)
						? "making"
						: "ready"
				: wide.pending
					? "making"
					: null;
	const pickedPacks = packs.filter((p) => p.selected);
	const conceptPacks = concept
		? packs.filter((p) => p.parentJobId === concept.id || p.selected)
		: [];
	const shownClips = clips.filter((j) => j.status !== "failed");
	const clipsNote = animating ? null : lastRoundFailed(clips);

	const moreStills = (
		<Button
			size="sm"
			variant={stills.length ? "outline" : "default"}
			disabled={!setup.script || concepts.pending}
			onClick={() => void concepts.run({ id: campaign.id })}
		>
			{concepts.pending ? (
				<Spinner data-icon="inline-start" />
			) : (
				<Sparkles data-icon="inline-start" />
			)}
			{concepts.pending
				? "Making 3 options…"
				: ownArt
					? "3 options from your art"
					: stills.length
						? "Three more options"
						: "Make 3 options"}
		</Button>
	);
	const moreClips = (
		<Button
			size="sm"
			variant={clips.length ? "outline" : "default"}
			disabled={!setup.clips || animating || animate.pending}
			onClick={() => void animate.run({ id: campaign.id })}
		>
			{animating || animate.pending ? (
				<Spinner data-icon="inline-start" />
			) : (
				<Clapperboard data-icon="inline-start" />
			)}
			{animating
				? "Animating…"
				: clips.some((c) => c.status === "done")
					? "Three more takes"
					: "Animate (3 takes)"}
		</Button>
	);

	return (
		<Card>
			<CardHeader>
				<CardTitle>Hook</CardTitle>
			</CardHeader>
			<CardContent className="flex flex-col gap-4">
				{!setup.script && (
					<Alert>
						<TriangleAlert />
						<AlertTitle>Image generation isn't set up</AlertTitle>
						<AlertDescription>
							Add the <code>OPENROUTER_API_KEY</code> secret to the Worker.
						</AlertDescription>
					</Alert>
				)}
				<FormError
					error={
						concepts.error ??
						select.error ??
						packshots.error ??
						animate.error ??
						wide.error
					}
				/>

				<div className="grid gap-3 sm:grid-cols-3">
					<PickTile
						id="hook-shot"
						title="Opening shot"
						count={stills.length}
						open={panel === "stills"}
						onToggle={() => toggle("stills")}
						action={
							concept ? (
								<Button
									size="sm"
									variant="ghost"
									onClick={() => changeStill(concept.id)}
								>
									<Wand2 data-icon="inline-start" />
									Change
								</Button>
							) : null
						}
					>
						{concept?.mediaUrl ? (
							<Media src={concept.mediaUrl} label="The picked opening shot" />
						) : stills.length > 0 ? (
							<Placeholder>
								<Button size="sm" onClick={() => setPanel("stills")}>
									Pick one of {stills.length}
								</Button>
							</Placeholder>
						) : (
							<Placeholder>{moreStills}</Placeholder>
						)}
					</PickTile>

					<PickTile
						id="hook-pack"
						title="Closing shot"
						count={conceptPacks.length}
						open={panel === "packs"}
						onToggle={() => toggle("packs")}
						action={
							pickedPacks[0] ? (
								<Button
									size="sm"
									variant="ghost"
									onClick={() => changeStill(pickedPacks[0].id)}
								>
									<Wand2 data-icon="inline-start" />
									Change
								</Button>
							) : null
						}
					>
						{pickedPacks.some((p) => p.mediaUrl) ? (
							<div className="flex h-full items-center justify-center gap-2">
								{pickedPacks.map(
									(p) =>
										p.mediaUrl && (
											<Media
												key={p.id}
												src={p.mediaUrl}
												label={`The picked closing shot${p.aspect === "wide" ? ", YouTube" : ""}`}
												className={p.aspect === "wide" ? "w-1/2" : undefined}
											/>
										),
								)}
							</div>
						) : (
							<Placeholder>
								{packshots.pending || packs.some(busy) ? (
									<span className="flex items-center gap-2">
										<Spinner /> Making it from your pick…
									</span>
								) : concept ? (
									"None picked"
								) : (
									"Follows the opening shot"
								)}
							</Placeholder>
						)}
					</PickTile>

					<PickTile
						id="hook-clip"
						title="Animated take"
						count={shownClips.length}
						canOpen={clips.length > 0}
						open={panel === "clips"}
						onToggle={() => toggle("clips")}
						note={
							wideState === "making"
								? "Making the YouTube take…"
								: wideState === "failed"
									? "No YouTube take: YouTube uses this one."
									: clipsNote
						}
					>
						{clip?.mediaUrl ? (
							<video
								src={clip.mediaUrl}
								controls
								loop
								muted
								playsInline
								aria-label="The picked animated take"
								className="h-full w-full rounded-md object-contain"
							/>
						) : (
							<Placeholder>
								{animating ? (
									<span className="flex items-center gap-2">
										<Spinner /> Animating 3 takes…
									</span>
								) : !concept ? (
									"Follows the opening shot"
								) : shownClips.some((c) => c.status === "done") ? (
									<Button size="sm" onClick={() => setPanel("clips")}>
										Pick a take
									</Button>
								) : !setup.clips ? (
									"Animating needs the FAL_KEY secret."
								) : (
									moreClips
								)}
							</Placeholder>
						)}
					</PickTile>
				</div>

				{panel === "stills" && (
					<OptionsPanel
						label="Opening shot options"
						controls={
							<>
								<ModelPicker
									campaignId={campaign.id}
									models={campaign.aiModels}
									kind="image"
									hint={false}
								/>
								{moreStills}
							</>
						}
					>
						<StillOptions
							jobs={stills}
							onPick={pick}
							onChange={changeStill}
							picking={select.pending}
						/>
					</OptionsPanel>
				)}
				{panel === "packs" && (
					<OptionsPanel label="Closing shot options">
						<StillOptions
							jobs={conceptPacks}
							onPick={pick}
							onChange={changeStill}
							picking={select.pending}
						/>
					</OptionsPanel>
				)}
				{panel === "clips" && (
					<OptionsPanel
						label="Animated takes"
						controls={
							<>
								<ModelPicker
									campaignId={campaign.id}
									models={campaign.aiModels}
									kind="video"
									hint={false}
								/>
								{concept && moreClips}
							</>
						}
					>
						<ul className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
							{shownClips.map((job) => (
								<li key={job.id} className="flex flex-col gap-2">
									<div
										className={cn(
											"overflow-hidden rounded-md bg-muted",
											job.selected && "ring-2 ring-primary",
										)}
									>
										{job.mediaUrl ? (
											<video
												src={job.mediaUrl}
												controls
												loop
												muted
												playsInline
												aria-label="Animated take"
												className="aspect-[2/3] w-full object-contain"
											/>
										) : (
											<div className="flex aspect-[2/3] items-center justify-center text-sm text-muted-foreground">
												<Spinner />
											</div>
										)}
									</div>
									{job.status === "done" &&
										(job.selected ? (
											<Badge className="self-start">
												<CheckCircle2 data-icon="inline-start" />
												In the videos
											</Badge>
										) : (
											<Button
												size="sm"
												variant="outline"
												className="self-start"
												disabled={select.pending}
												onClick={() => void pick(job.id)}
											>
												Use this take
											</Button>
										))}
								</li>
							))}
						</ul>
					</OptionsPanel>
				)}

				{changing && changeOpen && (
					<div className="flex flex-col gap-2">
						<ChangePanel page={page} still={changing} />
						<Button
							variant="ghost"
							size="sm"
							className="self-start"
							onClick={() => setChangeOpen(false)}
						>
							Close
						</Button>
					</div>
				)}
			</CardContent>
		</Card>
	);
}

/**
 * Failed takes are hidden, so when the latest round made nothing, says why
 * in plain words instead of leaving the tile empty. A model refusing the
 * still (fal's content check, as Seedance does with faces it reads as real
 * people) fails every take the same way.
 */
function lastRoundFailed(clips: JobView[]): string | null {
	const round = [...clips]
		.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
		.slice(0, 3);
	if (!round.length || round.some((j) => j.status !== "failed")) return null;
	const refused = round.some((j) =>
		/content_policy|likeness|real people/i.test(j.error ?? ""),
	);
	return refused
		? "The video model refused this opening shot (it reads as a real person). Pick another video model or opening shot."
		: "The last takes failed. Try again, or pick another video model.";
}

/** One pick of the hook: its title, its options toggle and the pick itself. */
function PickTile({
	id,
	title,
	count,
	canOpen,
	open,
	onToggle,
	action,
	note,
	children,
}: {
	id: string;
	title: string;
	count: number;
	/** Opens with nothing to show yet, for the settings in its panel. */
	canOpen?: boolean;
	open: boolean;
	onToggle: () => void;
	action?: ReactNode;
	note?: string | null;
	children: ReactNode;
}) {
	return (
		<section
			aria-labelledby={id}
			className="flex min-w-0 flex-col gap-2 rounded-lg border p-2"
		>
			<div className="flex items-center justify-between gap-2">
				<h3 id={id} className="truncate text-sm font-medium">
					{title}
				</h3>
				{(count > 0 || canOpen) && (
					<Button
						size="sm"
						variant="ghost"
						aria-expanded={open}
						aria-label={
							count > 0
								? `${open ? "Hide" : "Show"} all ${count} ${title.toLowerCase()} options`
								: `${open ? "Hide" : "Show"} ${title.toLowerCase()} settings`
						}
						onClick={onToggle}
					>
						<ChevronDown
							data-icon="inline-start"
							className={cn(open && "rotate-180")}
						/>
						{count > 0 ? count : "Settings"}
					</Button>
				)}
			</div>
			<div className="h-56 rounded-md bg-muted">{children}</div>
			{(action || note) && (
				<div className="flex min-h-7 flex-wrap items-center gap-2">
					{action}
					{note && (
						<p className="text-xs text-muted-foreground" aria-live="polite">
							{note}
						</p>
					)}
				</div>
			)}
		</section>
	);
}

function Media({
	src,
	label,
	className,
}: {
	src: string;
	label: string;
	className?: string;
}) {
	return (
		<img
			src={src}
			alt={label}
			loading="lazy"
			className={cn("h-full w-full object-contain", className)}
		/>
	);
}

function Placeholder({ children }: { children: ReactNode }) {
	return (
		<div className="flex h-full items-center justify-center p-3 text-center text-sm text-muted-foreground">
			{children}
		</div>
	);
}

/** The options of one pick, opened under the row. */
function OptionsPanel({
	label,
	controls,
	children,
}: {
	label: string;
	controls?: ReactNode;
	children: ReactNode;
}) {
	return (
		<section
			aria-label={label}
			className="flex flex-col gap-3 rounded-lg border bg-muted/30 p-3"
		>
			{controls && (
				<div className="flex flex-wrap items-end justify-between gap-3">
					{controls}
				</div>
			)}
			{children}
		</section>
	);
}

/** Stills to pick from, small, with a "Change" action on each. */
function StillOptions({
	jobs,
	onPick,
	onChange,
	picking,
}: {
	jobs: JobView[];
	onPick: (id: string) => void;
	onChange: (id: string) => void;
	picking: boolean;
}) {
	return (
		<ul className="grid grid-cols-3 gap-3 sm:grid-cols-5 lg:grid-cols-8">
			{jobs.map((job) => (
				<li key={job.id} className="flex flex-col gap-1">
					{job.mediaUrl ? (
						<button
							type="button"
							onClick={() => onPick(job.id)}
							disabled={picking || job.selected}
							aria-pressed={job.selected}
							aria-label={job.selected ? "Picked" : "Use this one"}
							title={job.request ? `Changed: ${job.request}` : undefined}
							className={cn(
								"overflow-hidden rounded-md bg-muted outline-none focus-visible:ring-2 focus-visible:ring-ring",
								job.selected && "ring-2 ring-primary",
							)}
						>
							<img
								src={job.mediaUrl}
								alt=""
								loading="lazy"
								className="w-full object-contain"
								style={{
									aspectRatio: job.aspect === "wide" ? "3 / 2" : "2 / 3",
								}}
							/>
						</button>
					) : (
						<div className="flex aspect-[2/3] items-center justify-center rounded-md bg-muted">
							<Spinner />
						</div>
					)}
					<div className="flex items-center justify-between gap-1">
						{job.selected ? (
							<Badge>Picked</Badge>
						) : isOwnArt(job) ? (
							<span className="text-xs text-muted-foreground">Your art</span>
						) : (
							<span />
						)}
						{job.mediaUrl && (
							<Button
								size="icon-sm"
								variant="ghost"
								aria-label="Change this one"
								onClick={() => onChange(job.id)}
							>
								<Wand2 />
							</Button>
						)}
					</div>
				</li>
			))}
		</ul>
	);
}

/**
 * Change the chosen still in words, optionally showing the AI game assets
 * to use. The result is added next to it and picked.
 */
function ChangePanel({ page, still }: { page: LoadedPage; still: JobView }) {
	const { campaign, manifest, setup } = page;
	const edit = useAction(editStillFn, { success: "Changed" });
	const [request, setRequest] = useState("");
	const [assetIds, setAssetIds] = useState<string[]>([]);
	const assets = manifest?.assets ?? [];
	const label =
		still.role === "packshot"
			? still.aspect === "wide"
				? "closing shot (YouTube)"
				: "closing shot"
			: "opening shot";
	return (
		<section
			className="flex flex-col gap-3 rounded-lg border bg-muted/30 p-3"
			aria-labelledby="change-still"
		>
			<div className="flex items-center gap-3">
				{still.mediaUrl && (
					<img
						src={still.mediaUrl}
						alt=""
						className="h-16 w-auto rounded bg-muted object-contain"
					/>
				)}
				<h3 id="change-still" className="text-sm font-semibold">
					Change the {label}
				</h3>
			</div>
			<FormError error={edit.error} />
			<Field>
				<FieldLabel htmlFor="change-request">What should change?</FieldLabel>
				<Textarea
					id="change-request"
					rows={2}
					maxLength={500}
					value={request}
					placeholder="For example: make him look more menacing, night instead of day, add gold coins in the foreground"
					onChange={(e) => setRequest(e.target.value)}
				/>
			</Field>
			{assets.length > 0 && (
				<Collapsible>
					<CollapsibleTrigger asChild>
						<Button size="sm" variant="ghost" className="self-start">
							<ImagePlus data-icon="inline-start" />
							Game assets to use
							{assetIds.length > 0 ? ` (${assetIds.length})` : " (optional)"}
						</Button>
					</CollapsibleTrigger>
					<CollapsibleContent className="pt-2">
						<ul className="grid max-h-72 grid-cols-3 gap-2 overflow-y-auto p-1 sm:grid-cols-5 lg:grid-cols-6">
							{assets.map((a) => {
								const checked = assetIds.includes(a.assetId);
								const full = !checked && assetIds.length >= MAX_ASSETS;
								return (
									<li key={a.assetId}>
										<label
											htmlFor={`asset-${a.assetId}`}
											className={cn(
												"flex cursor-pointer flex-col gap-1 rounded-md border p-1 text-xs has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring",
												checked && "border-primary bg-muted",
												full && "cursor-not-allowed opacity-50",
											)}
										>
											<span className="bg-checker flex aspect-square items-center justify-center rounded">
												<img
													src={a.previewUrl}
													alt=""
													loading="lazy"
													className="max-h-full max-w-full object-contain"
												/>
											</span>
											<span className="flex items-center gap-1">
												<Checkbox
													id={`asset-${a.assetId}`}
													checked={checked}
													disabled={full}
													onCheckedChange={(on) =>
														setAssetIds((ids) =>
															on
																? [...ids, a.assetId]
																: ids.filter((id) => id !== a.assetId),
														)
													}
												/>
												<span className="truncate">
													{a.subject.replaceAll("-", " ")}
												</span>
											</span>
										</label>
									</li>
								);
							})}
						</ul>
						<p className="mt-1 text-xs text-muted-foreground">
							Up to {MAX_ASSETS}. Only needed when the change brings in
							something from the game.
						</p>
					</CollapsibleContent>
				</Collapsible>
			)}
			<Button
				className="self-start"
				disabled={!setup.script || !request.trim() || edit.pending}
				onClick={async () => {
					const result = await edit.run({
						campaignId: campaign.id,
						jobId: still.id,
						request,
						assetIds,
					});
					if (result?.ok) {
						setRequest("");
						setAssetIds([]);
					}
				}}
			>
				{edit.pending ? (
					<Spinner data-icon="inline-start" />
				) : (
					<Wand2 data-icon="inline-start" />
				)}
				{edit.pending ? "Changing…" : "Change it"}
			</Button>
		</section>
	);
}
