import { Check, RotateCcw, TriangleAlert, Wand2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Badge } from "#/components/ui/badge";
import { Button } from "#/components/ui/button";
import { Checkbox } from "#/components/ui/checkbox";
import {
	Field,
	FieldDescription,
	FieldLabel,
	FieldLegend,
	FieldSet,
} from "#/components/ui/field";
import { Spinner } from "#/components/ui/spinner";
import { Switch } from "#/components/ui/switch";
import { FormError } from "#/features/admin/admin-ui";
import { briefError } from "#/lib/friendly-error";
import { useAction } from "#/lib/use-action";
import { cn } from "#/lib/utils";
import type { VideoJobView } from "#/server/db/resize-video-jobs.server";
import { refreshVideoJobsFn, startVideoExpansionFn } from "./resizer.functions";
import {
	VIDEO_MODEL_IDS,
	VIDEO_MODELS,
	type VideoFormat,
	videoModelName,
} from "./video-models";

/**
 * Painting a video out to PSMM 4:5 or 1:1 (owner, 2026-10-28), or to the
 * picture side of YouTube beside its panel (2026-11-10: 1:1, never 16:9):
 * every model ticked runs at once, each result shows here, and the person
 * picks one; nothing is picked for them.
 */
export function VideoExpand({
	resizeId,
	format,
	formatLabel,
	sharedBy,
	initial,
	picked,
	onPick,
	keepOriginal,
	onKeepOriginal,
	canEdit,
	aiReady,
}: {
	resizeId: string;
	format: VideoFormat;
	formatLabel: string;
	/** Who shares the result: "PSMM" or "YouTube" exports. */
	sharedBy: string;
	initial: VideoJobView[];
	/** The job the format shows now, if any. */
	picked: string | null;
	/** The job to show (null: the upload) and the one shown now. */
	onPick: (next: VideoJobView | null, shown: VideoJobView | null) => void;
	/** The sharp upload drawn over the middle, blended at its edges. */
	keepOriginal: boolean;
	onKeepOriginal: (on: boolean) => void;
	canEdit: boolean;
	aiReady: boolean;
}) {
	const [jobs, setJobs] = useState(initial);
	useEffect(() => setJobs(initial), [initial]);
	const [models, setModels] = useState<string[]>(VIDEO_MODEL_IDS);
	const start = useAction(startVideoExpansionFn);
	const mine = jobs.filter((j) => j.formatId === format);
	const busy = mine.some(
		(j) => j.status === "queued" || j.status === "running",
	);
	useEffect(() => {
		if (!busy) return;
		const check = () =>
			void refreshVideoJobsFn({ data: { id: resizeId } })
				.then(setJobs)
				.catch(() => {});
		check();
		const timer = setInterval(check, 10_000);
		return () => clearInterval(timer);
	}, [busy, resizeId]);

	const run = async () => {
		const result = await start.run({ id: resizeId, format, models });
		if (result?.ok)
			setJobs(await refreshVideoJobsFn({ data: { id: resizeId } }));
	};

	return (
		<section
			aria-label={`Extend the video to ${formatLabel} with AI`}
			className="flex flex-col gap-3 rounded-lg border p-3"
		>
			<div className="flex flex-wrap items-center gap-2">
				<h3 className="mr-auto text-sm font-medium">
					{formatLabel}: extend with AI
				</h3>
				{picked && canEdit && (
					<Button
						size="sm"
						variant="ghost"
						onClick={() =>
							onPick(null, mine.find((j) => j.id === picked) ?? null)
						}
					>
						<RotateCcw data-icon="inline-start" />
						Back to the crop
					</Button>
				)}
			</div>
			<p className="text-sm text-muted-foreground">
				{picked
					? `${formatLabel} shows the video painted out by ${videoModelName(mine.find((j) => j.id === picked)?.model ?? "")}, with your upload's sound. Every ${sharedBy} export uses it.`
					: `The 9:16 video is cropped to ${formatLabel}. The AI can paint the scene out at the sides instead; the sound stays your upload's.`}
			</p>
			{picked && (
				<Field orientation="horizontal">
					<Switch
						id={`keep-original-${format}`}
						checked={keepOriginal}
						disabled={!canEdit}
						onCheckedChange={onKeepOriginal}
					/>
					<FieldLabel
						htmlFor={`keep-original-${format}`}
						className="flex-col items-start gap-0"
					>
						<span>Keep my original sharp in the middle</span>
						<span className="text-xs font-normal text-muted-foreground">
							For fine text or a packshot the model softened. The edges are
							blended, but a colour difference can still show.
						</span>
					</FieldLabel>
				</Field>
			)}
			{canEdit && (
				<FieldSet disabled={busy || start.pending || !aiReady}>
					<FieldLegend variant="label" className="sr-only">
						Models
					</FieldLegend>
					<div className="flex flex-wrap gap-x-4 gap-y-2">
						{VIDEO_MODELS.map((m) => (
							<Field key={m.id} orientation="horizontal" className="w-auto">
								<Checkbox
									id={`video-model-${format}-${m.id}`}
									checked={models.includes(m.id)}
									onCheckedChange={(on) =>
										setModels((list) =>
											on === true
												? [...list, m.id]
												: list.filter((id) => id !== m.id),
										)
									}
								/>
								<FieldLabel
									htmlFor={`video-model-${format}-${m.id}`}
									className="flex-col items-start gap-0"
								>
									<span>{m.name}</span>
									<span className="text-xs font-normal text-muted-foreground">
										{m.note}
									</span>
								</FieldLabel>
							</Field>
						))}
					</div>
					<Button
						size="sm"
						className="self-start"
						disabled={models.length === 0}
						onClick={() => void run()}
					>
						{busy || start.pending ? (
							<Spinner data-icon="inline-start" />
						) : (
							<Wand2 data-icon="inline-start" />
						)}
						{busy
							? "Painting it out… this takes several minutes"
							: mine.length
								? "Make more"
								: `Extend to ${formatLabel}`}
					</Button>
					{!aiReady && (
						<FieldDescription>
							Expanding isn't set up on this deployment (no FAL_KEY).
						</FieldDescription>
					)}
				</FieldSet>
			)}
			<FormError error={start.error} />
			{mine.length > 0 && (
				<ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
					{mine.map((j) => {
						const on = j.id === picked;
						return (
							<li
								key={j.id}
								className={cn(
									"flex flex-col gap-1 rounded-md border p-1",
									on && "border-primary",
								)}
							>
								<div className="flex aspect-square items-center justify-center overflow-hidden rounded bg-muted text-sm">
									{j.status === "done" && j.mediaUrl ? (
										<video
											src={j.mediaUrl}
											muted
											loop
											playsInline
											preload="metadata"
											aria-label={`${videoModelName(j.model)} result`}
											className="size-full object-contain"
											onMouseEnter={(e) => void e.currentTarget.play()}
											onMouseLeave={(e) => e.currentTarget.pause()}
										/>
									) : j.status === "failed" ? (
										<span className="flex flex-col items-center gap-1 p-2 text-center text-destructive">
											<TriangleAlert className="size-4" aria-hidden="true" />
											{briefError(j.error ?? "Failed")}
										</span>
									) : (
										<span className="flex items-center gap-1 text-muted-foreground">
											<Spinner />
											{j.status === "queued" ? "Waiting" : "Painting"}
										</span>
									)}
								</div>
								<div className="flex items-center justify-between gap-1 px-1">
									<span className="truncate text-xs">
										{videoModelName(j.model)}
									</span>
									{on ? (
										<Badge variant="secondary">
											<Check aria-hidden="true" />
											In use
										</Badge>
									) : (
										j.status === "done" &&
										canEdit && (
											<Button
												size="sm"
												variant="outline"
												onClick={() =>
													onPick(j, mine.find((x) => x.id === picked) ?? null)
												}
											>
												Use this
											</Button>
										)
									)}
								</div>
							</li>
						);
					})}
				</ul>
			)}
		</section>
	);
}
