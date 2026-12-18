import { useRouter } from "@tanstack/react-router";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@ui-sdk/react/menu";
import {
	SegmentedControl,
	SegmentedControlIndicator,
	SegmentedControlItem,
} from "@ui-sdk/react/segmented-control";
import {
	Select as SdkSelect,
	SelectContent as SdkSelectContent,
	SelectItem as SdkSelectItem,
	SelectTrigger as SdkSelectTrigger,
	SelectValue as SdkSelectValue,
} from "@ui-sdk/react/select";
import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs";
import {
	ArrowLeft,
	ArrowRight,
	Check,
	Clapperboard,
	Ellipsis,
	Film,
	ImageIcon,
	LockOpen,
	Plus,
	Sparkles,
	Trash2,
	Wand2,
} from "lucide-react";
import {
	type Dispatch,
	type ReactNode,
	type SetStateAction,
	useEffect,
	useState,
} from "react";
import { NumberField } from "#/components/number-field";
import { Badge } from "#/components/ui/badge";
import { Button } from "#/components/ui/button";
import { Field, FieldDescription, FieldLabel } from "#/components/ui/field";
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
import { Textarea } from "#/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "#/components/ui/toggle-group";
import { ConfirmAction, FormError } from "#/features/admin/admin-ui";
import { describeError, toastError, useAction } from "#/lib/use-action";
import { cn } from "#/lib/utils";
import type {
	ActFootageChoice,
	ActJobView,
	ActsView,
} from "#/server/db/campaign-acts.server";
import {
	ACT_KIND_LABELS,
	ACT_KINDS,
	type ActKind,
	type ActsScript,
	addAct,
	MAX_ACT_SECONDS,
	MAX_ACTS,
	MIN_ACT_SECONDS,
	MIN_ACTS,
	moveAct,
	removeAct,
	type ScriptAct,
} from "./acts";
import {
	approveStoryboardFn,
	clearActClipsFn,
	editActStillFn,
	makeActStillFn,
	refreshActJobsFn,
	selectActClipFn,
	selectActStillFn,
	startActClipsFn,
} from "./acts.functions";
import {
	type CampaignModels,
	IMAGE_MODELS,
	type ImageModelId,
	VIDEO_MODELS,
	type VideoModelId,
} from "./ai-models";
import { FootageTrim } from "./footage-trim";
import { ModelPicker } from "./model-picker";

const busyJob = (j: ActJobView) =>
	j.status === "queued" || j.status === "running";

/**
 * The acts of a video, one at a time (owner, 2026-11-19: the page grew
 * endless with a grid of stills and another of videos). A strip of the
 * acts runs across the top; the act picked shows its still, its video and
 * its words side by side. Stills are made from the saved script; the
 * storyboard is approved before videos; a new or newly picked still
 * reopens it.
 */
export function ActsWorkspace({
	campaign,
	acts,
	ready,
	clipsReady,
	script,
	setScript,
	dirty,
	saveButton,
	selected,
	onSelect,
}: {
	campaign: { id: string; revision: number; aiModels: CampaignModels };
	acts: ActsView;
	/** Stills are set up (the OpenRouter key). */
	ready: boolean;
	/** Videos are set up (the fal key). */
	clipsReady: boolean;
	script: ActsScript;
	setScript: Dispatch<SetStateAction<ActsScript>>;
	dirty: boolean;
	saveButton: ReactNode;
	selected: string | null;
	onSelect: (actId: string) => void;
}) {
	const router = useRouter();
	const [making, setMaking] = useState<ReadonlySet<string>>(new Set());
	const approve = useAction(approveStoryboardFn);
	const start = useAction(startActClipsFn);
	const clear = useAction(clearActClipsFn, { success: "Videos cleared" });
	const approved = Boolean(acts.approvedAt) && !dirty;

	const stills = (actId: string) =>
		acts.jobs.filter((j) => j.actId === actId && j.kind === "still");
	const clips = (actId: string) =>
		acts.jobs.filter((j) => j.actId === actId && j.kind === "clip");
	const still = (actId: string) =>
		stills(actId).find((j) => j.selected && j.mediaUrl);
	const clip = (actId: string) =>
		clips(actId).find((j) => j.selected && j.status === "done" && j.mediaUrl);
	const generated = script.acts.filter((a) => a.kind === "generated");
	const noStill = generated.filter((a) => !still(a.id));
	const noClip = generated.filter(
		(a) => !clips(a.id).some((c) => c.status !== "failed"),
	);
	const anyClips = acts.jobs.some((j) => j.kind === "clip");
	const clipsBusy = acts.jobs.some((j) => j.kind === "clip" && busyJob(j));
	const current =
		script.acts.find((a) => a.id === selected) ?? script.acts[0] ?? null;

	// While fal.ai works, check every few seconds and refresh the page data.
	useEffect(() => {
		if (!clipsBusy) return;
		const timer = window.setInterval(async () => {
			await refreshActJobsFn({ data: { id: campaign.id } });
			await router.invalidate();
		}, 6000);
		return () => window.clearInterval(timer);
	}, [clipsBusy, campaign.id, router]);

	/** Makes one still per act, marking each act busy while its still is made. */
	async function makeStills(actIds: string[], model?: ImageModelId) {
		setMaking((b) => new Set([...b, ...actIds]));
		const results = await Promise.all(
			actIds.map(async (actId) => {
				try {
					const result = await makeActStillFn({
						data: { campaignId: campaign.id, actId, ...(model && { model }) },
					});
					if (!result.ok) toastError(result.message);
					return result.ok;
				} catch (cause) {
					toastError(describeError(cause));
					return false;
				} finally {
					setMaking((b) => {
						const next = new Set(b);
						next.delete(actId);
						return next;
					});
				}
			}),
		);
		await router.invalidate();
		return results.every(Boolean);
	}

	/**
	 * Every act without a still: the first one alone when nothing sets the
	 * look yet (the others match its grade and set), then the rest together.
	 */
	async function makeStoryboard() {
		const ids = noStill.map((a) => a.id);
		if (ids.length === 0) return;
		if (generated.some((a) => still(a.id))) return void (await makeStills(ids));
		setMaking(new Set(ids));
		if (await makeStills([ids[0]])) await makeStills(ids.slice(1));
		else setMaking(new Set());
	}

	const update = (actId: string, patch: Partial<ScriptAct>) =>
		setScript((s) => ({
			...s,
			acts: s.acts.map((a) => (a.id === actId ? { ...a, ...patch } : a)),
		}));

	// What the next step waits for, said beside its button.
	const next = dirty
		? "Save the script first: stills and videos are made from what is saved."
		: noStill.length > 0
			? null
			: !approved
				? "Every act has a still. Approve the storyboard to make the videos."
				: noClip.length > 0
					? null
					: "Every act has its video. Put them together under Edit and render.";

	return (
		<div className="flex flex-col gap-5">
			<FormError error={approve.error ?? start.error ?? clear.error} />
			<div className="flex flex-wrap items-end gap-x-4 gap-y-3">
				<ModelPicker
					campaignId={campaign.id}
					models={campaign.aiModels}
					kind="image"
					hint={false}
				/>
				<ModelPicker
					campaignId={campaign.id}
					models={campaign.aiModels}
					kind="video"
					hint={false}
				/>
				<div className="flex flex-wrap items-center gap-2 pb-0.5">
					{dirty && saveButton}
					{!dirty && noStill.length > 0 && (
						<Button
							disabled={!ready || making.size > 0}
							onClick={() => void makeStoryboard()}
						>
							{making.size > 0 ? (
								<Spinner data-icon="inline-start" />
							) : (
								<Sparkles data-icon="inline-start" />
							)}
							{making.size > 0
								? "Making stills…"
								: noStill.length === generated.length
									? "Make the storyboard"
									: `Make the ${noStill.length} missing ${noStill.length === 1 ? "still" : "stills"}`}
						</Button>
					)}
					{!dirty && noStill.length === 0 && !approved && (
						<Button
							disabled={approve.pending || making.size > 0}
							onClick={() =>
								void approve.run({
									id: campaign.id,
									revision: campaign.revision,
									approved: true,
								})
							}
						>
							{approve.pending ? (
								<Spinner data-icon="inline-start" />
							) : (
								<Check data-icon="inline-start" />
							)}
							Approve storyboard
						</Button>
					)}
					{approved && (
						<>
							<Badge variant="secondary">
								<Check />
								Storyboard approved
							</Badge>
							{noClip.length > 0 && (
								<Button
									disabled={!clipsReady || start.pending}
									onClick={() =>
										void start.run({
											campaignId: campaign.id,
											actIds: noClip.map((a) => a.id),
										})
									}
								>
									{start.pending ? (
										<Spinner data-icon="inline-start" />
									) : (
										<Clapperboard data-icon="inline-start" />
									)}
									{noClip.length === generated.length
										? "Make the videos"
										: `Make the ${noClip.length} missing ${noClip.length === 1 ? "video" : "videos"}`}
								</Button>
							)}
							<Button
								variant="ghost"
								size="sm"
								disabled={approve.pending}
								onClick={() =>
									void approve.run({
										id: campaign.id,
										revision: campaign.revision,
										approved: false,
									})
								}
							>
								<LockOpen data-icon="inline-start" />
								Reopen
							</Button>
						</>
					)}
					{anyClips && (
						<ConfirmAction
							trigger={
								<Button variant="ghost" size="sm" disabled={clear.pending}>
									<Trash2 data-icon="inline-start" />
									Clear all videos
								</Button>
							}
							title="Clear every act's videos?"
							description="All takes are deleted, and any being made are cancelled. The storyboard stays. Pick a video model, then make them again."
							confirmLabel="Clear"
							onConfirm={() => clear.run({ campaignId: campaign.id })}
						/>
					)}
				</div>
			</div>
			{next && <p className="text-muted-foreground text-sm">{next}</p>}

			{current && (
				<Tabs
					value={current.id}
					onValueChange={(value) => onSelect(String(value))}
					className="flex flex-col gap-4"
				>
					<div className="flex items-stretch gap-2 overflow-x-auto pb-1">
						<TabsList aria-label="Acts" className="flex h-auto gap-2 p-1">
							{script.acts.map((act, i) => {
								const picture = still(act.id);
								const video = clip(act.id);
								const working =
									making.has(act.id) || clips(act.id).some(busyJob);
								return (
									<TabsTab
										key={act.id}
										value={act.id}
										className="flex h-auto w-24 shrink-0 flex-col items-stretch gap-1.5 p-1.5 text-start"
									>
										<span className="relative flex aspect-[2/3] items-center justify-center overflow-hidden rounded bg-muted">
											{picture?.mediaUrl ? (
												<img
													src={picture.mediaUrl}
													alt=""
													loading="lazy"
													className="size-full object-cover"
												/>
											) : act.kind === "footage" ? (
												<Film className="text-muted-foreground" aria-hidden />
											) : (
												<ImageIcon
													className="text-muted-foreground"
													aria-hidden
												/>
											)}
											{working && (
												<span className="absolute inset-0 flex items-center justify-center bg-background/70">
													<Spinner />
												</span>
											)}
											{video && (
												<span className="absolute end-1 bottom-1 rounded bg-background/85 p-0.5">
													<Clapperboard className="size-3" aria-hidden />
													<span className="sr-only">has a video</span>
												</span>
											)}
										</span>
										<span className="truncate text-xs">
											<span className="text-muted-foreground tabular-nums">
												{i + 1}
											</span>{" "}
											{act.title}
										</span>
										<span className="text-muted-foreground text-xs">
											{act.seconds} s
										</span>
									</TabsTab>
								);
							})}
						</TabsList>
						{script.acts.length < MAX_ACTS && (
							<Button
								variant="outline"
								className="h-auto w-24 shrink-0 flex-col gap-1 text-xs"
								onClick={() => {
									const added = addAct(script, current.id);
									setScript(added);
									const fresh = added.acts.find(
										(a) => !script.acts.some((b) => b.id === a.id),
									);
									if (fresh) onSelect(fresh.id);
								}}
							>
								<Plus />
								Add an act
							</Button>
						)}
					</div>
					{script.acts.map((act, i) => (
						<TabsPanel key={act.id} value={act.id}>
							<ActPanel
								campaignId={campaign.id}
								act={act}
								index={i}
								count={script.acts.length}
								cast={script.cast}
								stills={stills(act.id)}
								clips={clips(act.id)}
								footage={acts.footage}
								canStill={ready && !dirty}
								canClip={clipsReady && approved}
								approved={approved}
								making={making.has(act.id)}
								starting={start.pending || clear.pending}
								onChange={(patch) => update(act.id, patch)}
								onMove={(by) => setScript((s) => moveAct(s, act.id, by))}
								onRemove={() => {
									const at = script.acts.findIndex((a) => a.id === act.id);
									const neighbour = script.acts[at + 1] ?? script.acts[at - 1];
									setScript((s) => removeAct(s, act.id));
									if (neighbour) onSelect(neighbour.id);
								}}
								models={campaign.aiModels}
								onMakeStill={(model) => void makeStills([act.id], model)}
								onMakeClip={(direction, model) =>
									start.run({
										campaignId: campaign.id,
										actIds: [act.id],
										...(direction && { direction }),
										...(model && { model }),
									})
								}
								onClearClips={(jobId) =>
									void clear.run(
										jobId
											? { campaignId: campaign.id, jobId }
											: { campaignId: campaign.id, actIds: [act.id] },
									)
								}
							/>
						</TabsPanel>
					))}
				</Tabs>
			)}
		</div>
	);
}

function ActPanel({
	campaignId,
	act,
	index,
	count,
	cast,
	stills,
	clips,
	footage,
	canStill,
	canClip,
	approved,
	making,
	starting,
	onChange,
	onMove,
	onRemove,
	models,
	onMakeStill,
	onMakeClip,
	onClearClips,
}: {
	campaignId: string;
	act: ScriptAct;
	index: number;
	count: number;
	cast: ActsScript["cast"];
	stills: ActJobView[];
	clips: ActJobView[];
	footage: ActFootageChoice[];
	/** The script is saved and stills are set up. */
	canStill: boolean;
	/** The storyboard is approved and videos are set up. */
	canClip: boolean;
	approved: boolean;
	making: boolean;
	starting: boolean;
	onChange: (patch: Partial<ScriptAct>) => void;
	onMove: (by: -1 | 1) => void;
	onRemove: () => void;
	models: CampaignModels;
	onMakeStill: (model?: ImageModelId) => void;
	onMakeClip: (direction?: string, model?: VideoModelId) => Promise<unknown>;
	/** One take, or every video of the act without an id. */
	onClearClips: (jobId?: string) => void;
}) {
	const n = index + 1;
	const id = (field: string) => `act-${act.id}-${field}`;
	const isFootage = act.kind === "footage";
	const playUrl =
		footage.find((f) => f.motionFileId === act.footage?.motionFileId)
			?.playUrl ?? null;

	function setKind(kind: ActKind) {
		if (kind === "generated") return onChange({ kind, footage: null });
		const first = footage[0];
		onChange({
			kind,
			footage:
				act.footage ??
				(first
					? { motionFileId: first.motionFileId, start: 0, end: act.seconds }
					: null),
		});
	}

	return (
		<div className="flex flex-col gap-4 rounded-lg border p-4">
			<div className="flex flex-wrap items-center gap-2">
				<span className="font-medium text-muted-foreground text-sm tabular-nums">
					Act {n}
				</span>
				<Input
					aria-label={`Act ${n}: name`}
					className="h-8 max-w-xs"
					value={act.title}
					onChange={(e) => onChange({ title: e.target.value })}
				/>
				<div className="ms-auto flex items-center gap-1">
					<Button
						variant="ghost"
						size="sm"
						disabled={index === 0}
						onClick={() => onMove(-1)}
					>
						<ArrowLeft data-icon="inline-start" />
						Earlier
					</Button>
					<Button
						variant="ghost"
						size="sm"
						disabled={index === count - 1}
						onClick={() => onMove(1)}
					>
						Later
						<ArrowRight data-icon="inline-end" />
					</Button>
					<ConfirmAction
						trigger={
							<Button variant="ghost" size="sm" disabled={count <= MIN_ACTS}>
								<Trash2 data-icon="inline-start" />
								Remove
							</Button>
						}
						title={`Remove act ${n}?`}
						description="The act leaves the script once you save."
						confirmLabel="Remove"
						onConfirm={onRemove}
					/>
				</div>
			</div>

			<div className="grid gap-5 lg:grid-cols-[minmax(0,13rem)_minmax(0,13rem)_minmax(0,1fr)]">
				{isFootage ? (
					<section
						aria-label={`Act ${n}: game footage`}
						className="flex flex-col gap-3 lg:col-span-2"
					>
						<h3 className="font-medium text-sm">Game footage</h3>
						{act.footage ? (
							<div className="flex max-w-xl flex-col gap-3">
								<Field>
									<FieldLabel htmlFor={id("video")}>Game video</FieldLabel>
									<Select
										value={act.footage.motionFileId}
										onValueChange={(motionFileId) =>
											act.footage &&
											onChange({ footage: { ...act.footage, motionFileId } })
										}
									>
										<SelectTrigger id={id("video")} className="w-full">
											<SelectValue placeholder="Pick a video" />
										</SelectTrigger>
										<SelectContent>
											<SelectGroup>
												{footage.map((f) => (
													<SelectItem
														key={f.motionFileId}
														value={f.motionFileId}
													>
														{f.file}
													</SelectItem>
												))}
											</SelectGroup>
										</SelectContent>
									</Select>
								</Field>
								{playUrl ? (
									<FootageTrim
										key={playUrl}
										label={`Act ${n}`}
										src={playUrl}
										value={act.footage}
										onChange={(piece) =>
											act.footage &&
											onChange({
												footage: { ...act.footage, ...piece },
												// The act plays its piece whole, as long as an act may.
												seconds: Math.min(
													MAX_ACT_SECONDS,
													Math.max(
														MIN_ACT_SECONDS,
														Math.round((piece.end - piece.start) * 10) / 10,
													),
												),
											})
										}
									/>
								) : (
									<p className="text-muted-foreground text-sm">
										That video is gone. Pick another.
									</p>
								)}
							</div>
						) : (
							<p className="text-muted-foreground text-sm">
								Pick the game video this act plays.
							</p>
						)}
					</section>
				) : (
					<>
						<StillColumn
							campaignId={campaignId}
							n={n}
							title={act.title}
							stills={stills}
							canStill={canStill}
							making={making}
							model={models.image}
							onMake={onMakeStill}
						/>
						<VideoColumn
							campaignId={campaignId}
							n={n}
							title={act.title}
							seconds={act.seconds}
							still={stills.find((s) => s.selected && s.mediaUrl)}
							clips={clips}
							canClip={canClip}
							approved={approved}
							starting={starting}
							model={models.video}
							onMake={onMakeClip}
							onClear={onClearClips}
						/>
					</>
				)}

				<section aria-label={`Act ${n}: words`} className="flex flex-col gap-4">
					<Field>
						<FieldLabel htmlFor={id("what")}>What happens</FieldLabel>
						<Textarea
							id={id("what")}
							rows={5}
							className="min-h-32"
							value={act.what}
							// The still and video follow these words: prompts written
							// for the old words would no longer match, so they go.
							onChange={(e) =>
								onChange({
									what: e.target.value,
									stillPrompt: "",
									videoPrompt: "",
								})
							}
						/>
						<FieldDescription>
							Every take of this act is made from this. The box under a picture
							steers only the next take.
						</FieldDescription>
					</Field>
					<div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_6rem_minmax(0,14rem)]">
						<Field>
							<FieldLabel htmlFor={id("shot")}>Shot</FieldLabel>
							<Input
								id={id("shot")}
								placeholder="macro, top-down, low-angle medium…"
								value={act.shot}
								onChange={(e) => onChange({ shot: e.target.value })}
							/>
						</Field>
						<Field>
							<FieldLabel htmlFor={id("seconds")}>Seconds</FieldLabel>
							<NumberField
								id={id("seconds")}
								min={MIN_ACT_SECONDS}
								max={MAX_ACT_SECONDS}
								step={0.5}
								value={act.seconds}
								onValueChange={(seconds) => onChange({ seconds })}
							/>
						</Field>
						<Field>
							<FieldLabel htmlFor={id("kind")}>Made from</FieldLabel>
							<Select
								value={act.kind}
								onValueChange={(v) => setKind(v as ActKind)}
							>
								<SelectTrigger id={id("kind")} className="w-full">
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									<SelectGroup>
										{ACT_KINDS.map((k) => (
											<SelectItem
												key={k}
												value={k}
												disabled={k === "footage" && footage.length === 0}
											>
												{k === "generated"
													? "A generated shot"
													: ACT_KIND_LABELS[k]}
												{k === "footage" && footage.length === 0
													? " (the game has no video that plays)"
													: ""}
											</SelectItem>
										))}
									</SelectGroup>
								</SelectContent>
							</Select>
						</Field>
					</div>
					{!isFootage && cast.length > 0 && (
						<Field>
							<FieldLabel id={id("shows")}>Cast in the still</FieldLabel>
							<ToggleGroup
								type="multiple"
								variant="outline"
								size="sm"
								className="flex-wrap justify-start"
								aria-labelledby={id("shows")}
								value={act.shows}
								onValueChange={(shows) => onChange({ shows })}
							>
								{cast.map((c) => (
									<ToggleGroupItem key={c.id} value={c.id}>
										{c.name}
									</ToggleGroupItem>
								))}
							</ToggleGroup>
							<FieldDescription>
								Who and what the next still is told to show. With no person
								picked, it is told to show none.
							</FieldDescription>
						</Field>
					)}
				</section>
			</div>
		</div>
	);
}

/**
 * One column of an act, the same shape for its still and its video so the
 * two stay level however many takes there are: the picture, one row to
 * pick among the takes (with the rarer actions in a menu), one line about
 * the take shown, and one box that makes the next take, as written when
 * left empty or the way the person says.
 */
function TakeColumn({
	title,
	label,
	media,
	takes,
	onPick,
	picking,
	about,
	aboutTitle,
	menu,
	compose,
}: {
	title: string;
	/** "Act 2: still", for the names of its controls. */
	label: string;
	media: ReactNode;
	/** Oldest first. */
	takes: { id: string; selected: boolean }[];
	onPick: (id: string) => void;
	picking: boolean;
	/** About the take shown: its model, what it was told, what went wrong. */
	about: ReactNode;
	/** The same in full, for when two lines cut it short. */
	aboutTitle?: string;
	menu: { value: string; label: string; onSelect: () => void }[];
	compose: {
		label: string;
		placeholder: string;
		/** The models this take can be made with, the campaign's first. */
		models: { value: string; label: string }[];
		model: string;
		/** Why nothing can be made right now; null when it can. */
		waits: string | null;
		busy: boolean;
		/** With the person's words, or without for a take as written. */
		empty: string;
		filled: string;
		onSubmit: (words: string, model: string) => Promise<unknown>;
	};
}) {
	const [words, setWords] = useState("");
	const [model, setModel] = useState(compose.model);
	const picked = takes.find((t) => t.selected)?.id ?? "";
	const blocked = compose.waits !== null || compose.busy;
	// Every part has a fixed height, so the still and the video stay level
	// whatever a take was told or however many takes there are.
	return (
		<section aria-label={label} className="flex min-w-0 flex-col gap-3">
			<h3 className="font-medium text-sm">{title}</h3>
			<div className="relative flex aspect-[2/3] items-center justify-center overflow-hidden rounded-md bg-muted">
				{media}
			</div>
			<div className="flex h-8 items-center gap-2">
				{takes.length > 0 ? (
					<SegmentedControl
						aria-label={`${label}: takes`}
						value={picked}
						disabled={picking}
						onValueChange={(v) => v && v !== picked && onPick(String(v))}
						className="min-w-0 overflow-x-auto"
					>
						<SegmentedControlIndicator />
						{takes.map((t, i) => (
							<SegmentedControlItem
								key={t.id}
								value={t.id}
								aria-label={`Take ${i + 1}`}
							>
								{i + 1}
							</SegmentedControlItem>
						))}
					</SegmentedControl>
				) : (
					<span className="text-muted-foreground text-sm">No takes yet</span>
				)}
				{menu.length > 0 && (
					<Menu>
						<MenuTrigger
							aria-label={`${label}: more actions`}
							className="ms-auto size-8 shrink-0 justify-center p-0"
						>
							<Ellipsis className="size-4" aria-hidden />
						</MenuTrigger>
						<MenuContent>
							{menu.map((item) => (
								<MenuItem
									key={item.value}
									value={item.value}
									onSelect={item.onSelect}
								>
									{item.label}
								</MenuItem>
							))}
						</MenuContent>
					</Menu>
				)}
			</div>
			<p
				className="line-clamp-2 h-10 text-muted-foreground text-sm"
				title={aboutTitle}
			>
				{about}
			</p>
			<form
				className="flex flex-col gap-2"
				onSubmit={async (event) => {
					event.preventDefault();
					await compose.onSubmit(words.trim(), model);
					setWords("");
				}}
			>
				<Textarea
					aria-label={compose.label}
					rows={3}
					className="h-20 resize-none"
					placeholder={compose.waits ?? compose.placeholder}
					disabled={blocked}
					value={words}
					onChange={(e) => setWords(e.target.value)}
				/>
				<SdkSelect
					items={compose.models}
					value={model}
					onValueChange={(v) => v && setModel(String(v))}
					disabled={blocked}
				>
					<SdkSelectTrigger
						aria-label={`${label}: model for the next take`}
						className="h-8 w-full justify-between text-xs"
					>
						<SdkSelectValue />
					</SdkSelectTrigger>
					<SdkSelectContent className="w-max min-w-40! max-w-80">
						{compose.models.map((m) => (
							<SdkSelectItem key={m.value} value={m.value}>
								{m.label}
							</SdkSelectItem>
						))}
					</SdkSelectContent>
				</SdkSelect>
				<Button
					type="submit"
					variant="outline"
					size="sm"
					className="w-full"
					disabled={blocked}
				>
					{compose.busy ? (
						<Spinner data-icon="inline-start" />
					) : (
						<Wand2 data-icon="inline-start" />
					)}
					{words.trim() ? compose.filled : compose.empty}
				</Button>
			</form>
		</section>
	);
}

/** The act's still: the pick among its takes, and the next take. */
function StillColumn({
	campaignId,
	n,
	title,
	stills,
	canStill,
	making,
	model,
	onMake,
}: {
	campaignId: string;
	n: number;
	title: string;
	stills: ActJobView[];
	canStill: boolean;
	making: boolean;
	/** The campaign's image model: what the next take starts on. */
	model: string;
	onMake: (model?: ImageModelId) => void;
}) {
	const select = useAction(selectActStillFn);
	const edit = useAction(editActStillFn, { success: "Still changed" });
	const done = stills.filter((s) => s.mediaUrl).reverse();
	const picked = done.find((s) => s.selected);
	const working = making || edit.pending;
	const about =
		edit.error?.message ??
		(picked?.request ? `Changed: ${picked.request}` : "");
	return (
		<TakeColumn
			title="Still"
			label={`Act ${n}: still`}
			media={
				<>
					{picked?.mediaUrl ? (
						<img
							src={picked.mediaUrl}
							alt={`Act ${n}: ${title}`}
							className="size-full object-contain"
						/>
					) : (
						<span className="px-4 text-center text-muted-foreground text-sm">
							No still yet
						</span>
					)}
					{working && (
						<div className="absolute inset-x-0 bottom-0 flex items-center gap-2 bg-background/85 px-3 py-2 text-sm">
							<Spinner />
							Making the still…
						</div>
					)}
				</>
			}
			takes={done}
			onPick={(jobId) => void select.run({ campaignId, jobId })}
			picking={select.pending}
			about={about}
			aboutTitle={about}
			menu={[]}
			compose={{
				label: `Act ${n}: what to change in the still, for the next take only`,
				placeholder: picked
					? "Next take only: say what to change, or leave empty for another take"
					: "Leave empty: the first still follows the act's words",
				models: IMAGE_MODELS.map((m) => ({ value: m.id, label: m.name })),
				model,
				waits: canStill ? null : "Save the script to make stills",
				busy: working,
				empty: stills.length ? "Another take" : "Make the still",
				filled: "Change it this way",
				onSubmit: async (words, picked_model) => {
					if (words && picked)
						await edit.run({
							campaignId,
							jobId: picked.id,
							request: words,
							model: picked_model as ImageModelId,
						});
					else onMake(picked_model as ImageModelId);
				},
			}}
		/>
	);
}

/** The act's video: the pick among its takes, and the next take. */
function VideoColumn({
	campaignId,
	n,
	title,
	seconds,
	still,
	clips,
	canClip,
	approved,
	starting,
	model,
	onMake,
	onClear,
}: {
	campaignId: string;
	n: number;
	title: string;
	seconds: number;
	still: ActJobView | undefined;
	clips: ActJobView[];
	canClip: boolean;
	approved: boolean;
	starting: boolean;
	/** The campaign's video model: what the next take starts on. */
	model: string;
	onMake: (direction?: string, model?: VideoModelId) => Promise<unknown>;
	onClear: (jobId?: string) => void;
}) {
	const select = useAction(selectActClipFn);
	const done = clips.filter((c) => c.status === "done" && c.mediaUrl).reverse();
	const picked = done.find((c) => c.selected) ?? null;
	const making = clips.some(busyJob);
	const failed = clips[0]?.status === "failed" ? clips[0] : null;
	// A still picked after the video was made: the video shows the old one.
	const stale = Boolean(
		picked?.parentJobId && still && picked.parentJobId !== still.id,
	);
	const about =
		failed && !making
			? (failed.error ?? "The last video failed.")
			: [
					picked?.modelName,
					picked?.request ? `directed: ${picked.request}` : "",
					stale ? "made from an earlier still" : "",
				]
					.filter(Boolean)
					.join(" · ");
	return (
		<TakeColumn
			title="Video"
			label={`Act ${n}: video`}
			media={
				<>
					{picked?.mediaUrl ? (
						<video
							key={picked.id}
							src={picked.mediaUrl}
							poster={still?.mediaUrl ?? undefined}
							aria-label={`Act ${n}: ${title}, its video`}
							className="size-full object-contain"
							controls
							muted
							loop
							playsInline
							preload="metadata"
						/>
					) : (
						<span className="px-4 text-center text-muted-foreground text-sm">
							{approved
								? "No video yet"
								: "Videos are made once the storyboard is approved"}
						</span>
					)}
					{making && (
						<div className="absolute inset-x-0 bottom-0 flex items-center gap-2 bg-background/85 px-3 py-2 text-sm">
							<Spinner />
							Making the video…
						</div>
					)}
				</>
			}
			takes={done}
			onPick={(jobId) => void select.run({ campaignId, jobId })}
			picking={select.pending}
			about={
				<span className={cn(failed && !making && "text-destructive")}>
					{about}
				</span>
			}
			aboutTitle={about}
			menu={[
				...(picked && done.length > 1
					? [
							{
								value: "remove",
								label: "Remove this take",
								onSelect: () => onClear(picked.id),
							},
						]
					: []),
				...(clips.length > 0
					? [
							{
								value: "clear",
								label: "Clear this act's videos",
								onSelect: () => onClear(),
							},
						]
					: []),
			]}
			compose={{
				label: `Act ${n}: how the video should go, for the next take only`,
				placeholder: `Next take only: direct these ${seconds} s, or leave empty for a take as written`,
				models: VIDEO_MODELS.map((m) => ({ value: m.id, label: m.name })),
				model,
				waits: !approved
					? "Approve the storyboard to make videos"
					: !still
						? "Make the still first"
						: !canClip
							? "Videos aren't set up"
							: null,
				busy: making || starting,
				empty: clips.length ? "Another take" : "Make the video",
				filled: "Make it this way",
				onSubmit: (words, picked_model) =>
					onMake(words || undefined, picked_model as VideoModelId),
			}}
		/>
	);
}
