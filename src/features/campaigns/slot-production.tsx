import { useRouter } from "@tanstack/react-router";
import {
	Check,
	ChevronDown,
	Film,
	Info,
	MoreHorizontal,
	RotateCcw,
	TriangleAlert,
	Wand2,
	X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ErrorNote } from "#/components/error-note";
import { Button } from "#/components/ui/button";
import {
	Collapsible,
	CollapsibleContent,
	CollapsibleTrigger,
} from "#/components/ui/collapsible";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "#/components/ui/dropdown-menu";
import {
	Field,
	FieldDescription,
	FieldLabel,
	FieldLegend,
	FieldSet,
} from "#/components/ui/field";
import { Spinner } from "#/components/ui/spinner";
import { Textarea } from "#/components/ui/textarea";
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "#/components/ui/tooltip";
import { FormError } from "#/features/admin/admin-ui";
import { explainError } from "#/lib/friendly-error";
import { useAction } from "#/lib/use-action";
import { cn } from "#/lib/utils";
import type { SlotView } from "#/server/db/campaign-slots.server";
import type { LoadedPage } from "./campaign-page";
import {
	dismissSlotFn,
	editSlotFn,
	refreshSlotsFn,
	selectSlotFn,
	startSlotsFn,
} from "./campaigns.functions";
import {
	isSlotModel,
	SLOT_MODELS,
	type SlotModelId,
	slotModelLabel,
} from "./slot-models";

const busy = (s: SlotView) => s.status === "queued" || s.status === "running";
const cutting = (s: SlotView) =>
	s.cutout === "queued" || s.cutout === "running";

/**
 * Slot production runs in the background from the moment the script is
 * written: it starts the takes the script's gameplay moment doesn't have
 * yet and checks on them every few seconds while the campaign is open.
 * Returns what the page shows about it.
 */
export function useSlotProduction(page: LoadedPage) {
	const { campaign, setup } = page;
	const router = useRouter();
	const current = page.slots.filter((s) => s.current);
	// Takes being made, or cut out of their background.
	const active = current.some(
		(s) =>
			busy(s) ||
			cutting(s) ||
			(s.status === "done" && s.mediaUrl !== null && s.cutout === null),
	);
	const [error, setError] = useState<string | null>(null);

	// Once per moment; a new script moment starts new takes.
	const startedFor = useRef<string | null>(null);
	const moment = `${campaign.id}:${campaign.revision}`;
	const scripted = campaign.hasScript;
	const none = current.length === 0;
	useEffect(() => {
		if (!scripted || !none || !setup.clips) return;
		if (startedFor.current === moment) return;
		startedFor.current = moment;
		void startSlotsFn({ data: { id: campaign.id, again: [] } })
			.then((result) => {
				if (!result.ok) setError(result.message);
				return router.invalidate();
			})
			.catch(() => setError("Slot production couldn't start."));
	}, [scripted, none, setup.clips, moment, campaign.id, router]);

	useEffect(() => {
		if (!active) return;
		const timer = window.setInterval(async () => {
			await refreshSlotsFn({ data: { id: campaign.id } });
			await router.invalidate();
		}, 6000);
		return () => window.clearInterval(timer);
	}, [active, campaign.id, router]);

	// Failed and removed takes aren't offered, so they don't count.
	const offered = current.filter((s) => s.status !== "failed" && !s.dismissed);
	const done = offered.filter((s) => s.status === "done").length;
	return { current, offered, active, done, error };
}

/**
 * "3 of 6 ready · 2 still making": the one line on the takes, shared by the
 * preview card and the working area.
 */
function takesLine(offered: SlotView[]) {
	const ready = offered.filter((s) => s.status === "done").length;
	const making = offered.filter(busy).length;
	return `${ready} of ${offered.length} ready${making > 0 ? ` · ${making} still making` : ""}`;
}

/** One line on where slot production is, for the preview card. */
export function SlotStatus({
	production,
}: {
	production: ReturnType<typeof useSlotProduction>;
}) {
	const { active, error, offered } = production;
	if (error) return <ErrorNote message={error} />;
	if (offered.length === 0) return null;
	return (
		<p className="flex items-center gap-2 text-sm text-muted-foreground">
			{active ? <Spinner /> : <Film className="size-4" />}
			Slot takes: {takesLine(offered)}. Pick one in the working area.
		</p>
	);
}

/**
 * "Wan 3.0 Prime" for a take, "Wan 3.0 Prime, edited by Seedance 2.5" for an
 * edit of one: an edit is the picked take changed, not a new take.
 */
export function takeLabel(slot: SlotView) {
	const own = slotModelLabel(slot.model);
	return slot.parentModel
		? `${slotModelLabel(slot.parentModel)}, edited by ${own}`
		: own;
}

/**
 * The slot takes for the script's gameplay moment, one per model (or the
 * game's flat recording), to pick from like the game logo. Each shows its
 * model, so people learn which models do best. Failed takes aren't shown
 * as takes, removed ones neither, and takes replaced by an edit fold under
 * "Earlier versions".
 *
 * Owner, 2026-10-26: the panel was "super cluttered". It is now a heading
 * with one status line, the grid (clicking a take picks it; Make again and
 * Remove sit in each take's menu), one quiet line for the models that
 * didn't work, and the edit box folded behind "Change this take…". The
 * explanation lives in the heading's info tooltip.
 */
export function SlotPicker({
	campaignId,
	slots,
	isAdmin = false,
}: {
	campaignId: string;
	slots: SlotView[];
	/** Admins also see the providers' raw answers for failed models. */
	isAdmin?: boolean;
}) {
	const select = useAction(selectSlotFn, { success: "Slot take picked" });
	const again = useAction(startSlotsFn, { success: "Making it again" });
	const edit = useAction(editSlotFn, { success: "Editing the take" });
	const dismiss = useAction(dismissSlotFn, { success: "Take removed" });
	const [request, setRequest] = useState("");
	const [editing, setEditing] = useState(false);
	const [showEarlier, setShowEarlier] = useState(false);
	const [showFailed, setShowFailed] = useState(false);
	const [reduced, setReduced] = useState(false);
	useEffect(() => {
		setReduced(window.matchMedia("(prefers-reduced-motion: reduce)").matches);
	}, []);

	const offered = slots.filter(
		(s) => s.current && !s.dismissed && s.status !== "failed",
	);
	// A take with a finished edit is an earlier version, unless it is picked.
	const replaced = (s: SlotView) =>
		!s.selected &&
		offered.some((c) => c.parentId === s.id && c.status === "done");
	const shown = offered.filter((s) => !replaced(s));
	const earlier = offered.filter(replaced);
	const picked = offered.find((s) => s.selected) ?? null;
	// Models whose latest take failed, so people see they didn't run and can
	// make them again (Wan and MiniMax were refused on Big Bass Splash, unseen).
	const latestOf = (model: string) =>
		slots.filter((s) => s.current && s.model === model && !s.parentId).at(-1);
	const failed = SLOT_MODELS.filter((m) => latestOf(m.id)?.status === "failed");
	const editable = picked?.mediaUrl ? picked : null;
	const retry = (model: string) =>
		isSlotModel(model) &&
		void again.run({ id: campaignId, again: [model as SlotModelId] });

	// Every model's take can fail at once (an upload that broke): the line
	// shows then too, or nothing would let people start again. One quiet
	// line, each model's reason folded inside it (owner, 2026-10-26).
	const failedLine = failed.length > 0 && (
		<Collapsible open={showFailed} onOpenChange={setShowFailed}>
			<CollapsibleTrigger asChild>
				<Button
					variant="ghost"
					size="xs"
					className="self-start text-muted-foreground"
				>
					<TriangleAlert data-icon="inline-start" />
					{failed.length === 1
						? "1 model didn't work"
						: `${failed.length} models didn't work`}
					<ChevronDown
						data-icon="inline-end"
						className={cn(
							"transition-transform motion-reduce:transition-none",
							showFailed && "rotate-180",
						)}
					/>
				</Button>
			</CollapsibleTrigger>
			<CollapsibleContent className="flex flex-col gap-2 pt-1">
				<ul className="flex flex-col gap-2">
					{failed.map((m) => {
						const raw = latestOf(m.id)?.error ?? "";
						const friendly = raw ? explainError(raw) : null;
						return (
							<li key={m.id} className="flex items-start gap-2 text-xs">
								<div className="flex min-w-0 flex-1 flex-col gap-0.5">
									<span className="font-medium">{m.name}</span>
									<span className="text-muted-foreground">
										{friendly
											? `${friendly.title}. ${friendly.hint}`
											: raw || "It didn't say why."}
									</span>
									{isAdmin && friendly && (
										<details className="text-muted-foreground">
											<summary className="w-fit cursor-pointer rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring">
												Technical details
											</summary>
											<p className="mt-1 font-mono break-all whitespace-pre-wrap">
												{friendly.raw}
											</p>
										</details>
									)}
								</div>
								<Button
									variant="outline"
									size="xs"
									aria-label={`Try ${m.name} again`}
									disabled={again.pending}
									onClick={() => retry(m.id)}
								>
									<RotateCcw data-icon="inline-start" />
									Try again
								</Button>
							</li>
						);
					})}
				</ul>
				{failed.length > 1 && (
					<Button
						variant="outline"
						size="xs"
						className="self-start"
						disabled={again.pending}
						onClick={() =>
							void again.run({
								id: campaignId,
								again: failed.map((m) => m.id),
							})
						}
					>
						{again.pending ? (
							<Spinner data-icon="inline-start" />
						) : (
							<RotateCcw data-icon="inline-start" />
						)}
						Try all {failed.length} again
					</Button>
				)}
			</CollapsibleContent>
		</Collapsible>
	);

	const tile = (slot: SlotView) => {
		const label = takeLabel(slot);
		const canAgain = isSlotModel(slot.model) && !slot.parentId && !busy(slot);
		const canRemove = !slot.selected && !busy(slot);
		return (
			<div key={slot.id} className="flex min-w-0 flex-col gap-1">
				{slot.status === "done" ? (
					<button
						type="button"
						aria-pressed={slot.selected}
						aria-label={`Slot take: ${label}${slot.request ? `, edited: ${slot.request}` : ""}`}
						disabled={select.pending}
						onClick={() => void select.run({ campaignId, slotId: slot.id })}
						className={cn(
							"relative flex aspect-video items-center justify-center overflow-hidden rounded-md border outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60",
							slot.cutoutUrl
								? "bg-[repeating-conic-gradient(var(--muted)_0_25%,transparent_0_50%)] bg-[length:12px_12px]"
								: "bg-black",
							slot.selected
								? "ring-2 ring-primary"
								: "hover:border-foreground/40",
						)}
					>
						{slot.selected && (
							<span className="absolute top-1 left-1 z-10 flex items-center gap-1 rounded bg-primary px-1 text-[10px] font-medium text-primary-foreground">
								<Check className="size-3" /> Picked
							</span>
						)}
						{cutting(slot) && (
							<span className="absolute top-1 right-1 z-10 flex items-center gap-1 rounded bg-background/80 px-1 text-[10px]">
								<Spinner className="size-3" /> Cutting out
							</span>
						)}
						{slot.mediaUrl ? (
							<video
								src={slot.cutoutUrl ?? slot.mediaUrl}
								muted
								loop
								playsInline
								autoPlay={!reduced}
								preload="metadata"
								className="size-full object-contain"
							/>
						) : (
							<span className="flex flex-col items-center gap-1 text-xs text-white/80">
								<Film className="size-4" />
								As recorded
							</span>
						)}
					</button>
				) : (
					<div className="flex aspect-video flex-col items-center justify-center gap-1 rounded-md border border-dashed p-2 text-center text-xs text-muted-foreground">
						<Spinner />
						{slot.parentId
							? "Editing"
							: slot.status === "queued"
								? "Waiting"
								: "Making"}
					</div>
				)}
				<div className="flex min-w-0 items-center gap-1">
					<span
						className={cn(
							"min-w-0 flex-1 truncate text-xs",
							slot.selected && "font-medium",
						)}
						title={`${label}${slot.request ? ` · “${slot.request}”` : ""}`}
					>
						{label}
						{slot.request ? ` · “${slot.request}”` : ""}
					</span>
					{(canAgain || canRemove) && (
						<DropdownMenu>
							<Tooltip>
								<TooltipTrigger asChild>
									<DropdownMenuTrigger asChild>
										<Button
											variant="ghost"
											size="icon-xs"
											aria-label={`More for the ${label} take`}
										>
											<MoreHorizontal />
										</Button>
									</DropdownMenuTrigger>
								</TooltipTrigger>
								<TooltipContent>
									{canAgain && canRemove
										? "Make again or remove"
										: canAgain
											? "Make again"
											: "Remove"}
								</TooltipContent>
							</Tooltip>
							<DropdownMenuContent align="end">
								{canAgain && (
									<DropdownMenuItem
										disabled={again.pending}
										onSelect={() => retry(slot.model)}
									>
										<RotateCcw />
										Make again
									</DropdownMenuItem>
								)}
								{canRemove && (
									<DropdownMenuItem
										disabled={dismiss.pending}
										onSelect={() =>
											void dismiss.run({ campaignId, slotId: slot.id })
										}
									>
										<X />
										Remove
									</DropdownMenuItem>
								)}
							</DropdownMenuContent>
						</DropdownMenu>
					)}
				</div>
			</div>
		);
	};

	return (
		// A fieldset is never narrower than its widest line by default; a long
		// edit request widened the whole settings column (2026-10-15).
		<FieldSet className="min-w-0 gap-3">
			<FieldLegend variant="label" className="mb-0 flex items-center gap-1">
				Slot takes
				<Tooltip>
					<TooltipTrigger asChild>
						<Button
							variant="ghost"
							size="icon-xs"
							aria-label="How slot takes are made"
						>
							<Info />
						</Button>
					</TooltipTrigger>
					<TooltipContent className="max-w-xs">
						Each video model remakes the game's reels with this market's win,
						then the slot is cut out of its background. Check the amount before
						you pick. Click a take to pick it.
					</TooltipContent>
				</Tooltip>
			</FieldLegend>
			{offered.length === 0 ? (
				<>
					<FieldDescription>
						{slots.some((s) => s.current)
							? "No usable takes yet. Make them again, or ask an admin to check the Details."
							: "The slot takes start once the script is written."}
					</FieldDescription>
					{failedLine}
					<FormError error={again.error} />
				</>
			) : (
				<>
					<p
						className="truncate text-xs text-muted-foreground"
						aria-live="polite"
						title={
							picked
								? `Picked: ${takeLabel(picked)}${picked.request ? ` · “${picked.request}”` : ""}`
								: undefined
						}
					>
						{takesLine(offered)}
						{picked ? "" : " · none picked yet"}
					</p>
					<div className="grid grid-cols-2 gap-2">{shown.map(tile)}</div>
					{failedLine}
					{earlier.length > 0 && (
						<Collapsible open={showEarlier} onOpenChange={setShowEarlier}>
							<CollapsibleTrigger asChild>
								<Button
									variant="ghost"
									size="xs"
									className="self-start text-muted-foreground"
								>
									<ChevronDown
										data-icon="inline-start"
										className={cn(
											"transition-transform motion-reduce:transition-none",
											showEarlier && "rotate-180",
										)}
									/>
									Earlier versions ({earlier.length})
								</Button>
							</CollapsibleTrigger>
							<CollapsibleContent className="grid grid-cols-2 gap-2 pt-2">
								{earlier.map(tile)}
							</CollapsibleContent>
						</Collapsible>
					)}
					{editable && (
						<Collapsible open={editing} onOpenChange={setEditing}>
							{!editing && (
								<CollapsibleTrigger asChild>
									<Button variant="outline" size="sm" className="self-start">
										<Wand2 data-icon="inline-start" />
										Change this take…
									</Button>
								</CollapsibleTrigger>
							)}
							<CollapsibleContent>
								<Field>
									<FieldLabel htmlFor="slot-edit">
										What to change in {takeLabel(editable)}
									</FieldLabel>
									<Textarea
										id="slot-edit"
										rows={2}
										maxLength={1000}
										placeholder="The amounts on the reels still read €; the reels should spin…"
										value={request}
										onChange={(e) => setRequest(e.target.value)}
									/>
									<FieldDescription className="text-xs">
										Seedance and Gemini each make an “edited by” version,
										changing only what you ask. Your pick stays until you pick
										another.
									</FieldDescription>
									<div className="flex gap-2">
										<Button
											variant="outline"
											size="sm"
											disabled={!request.trim() || edit.pending}
											onClick={async () => {
												const result = await edit.run({
													campaignId,
													slotId: editable.id,
													request,
												});
												if (result?.ok) {
													setRequest("");
													setEditing(false);
												}
											}}
										>
											{edit.pending ? (
												<Spinner data-icon="inline-start" />
											) : (
												<Wand2 data-icon="inline-start" />
											)}
											Edit this take
										</Button>
										<Button
											variant="ghost"
											size="sm"
											onClick={() => setEditing(false)}
										>
											Cancel
										</Button>
									</div>
								</Field>
							</CollapsibleContent>
						</Collapsible>
					)}
					<FormError
						error={select.error ?? again.error ?? edit.error ?? dismiss.error}
					/>
				</>
			)}
		</FieldSet>
	);
}
