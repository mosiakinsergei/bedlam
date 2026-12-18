import { useRouter } from "@tanstack/react-router";
import {
	Progress,
	ProgressIndicator,
	ProgressTrack,
} from "@ui-sdk/react/progress";
import {
	CheckCircle2,
	CircleAlert,
	Download,
	FileVideo,
	Pencil,
	RefreshCw,
	Trash2,
	Upload,
	X,
} from "lucide-react";
import { type FormEvent, useId, useRef, useState } from "react";
import { toast } from "sonner";
import { FileDrop } from "#/components/file-drop";
import { LeaveGuard } from "#/components/leave-guard";
import { Button } from "#/components/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "#/components/ui/dialog";
import { Field, FieldGroup, FieldLabel } from "#/components/ui/field";
import { Input } from "#/components/ui/input";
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
import { formatBytes } from "#/features/assets/files";
import { useCanModifyCheck } from "#/features/auth/use-can-modify";
import type { MotionFileView } from "#/features/games/detail-types";
import {
	describeMotionFn,
	finishGameFn,
} from "#/features/manifest/describe.functions";
import {
	ACCEPTED_MOTION_EXTENSIONS,
	checkMotionName,
	MOTION_KIND_LABELS,
	MOTION_KINDS,
	MOTION_UPLOAD_CONCURRENCY,
	type MotionKind,
} from "#/features/motion/files";
import { uploadMotionFile } from "#/features/motion/upload-client";
import {
	previewInFlight,
	usePreviewRefresh,
} from "#/features/motion/use-preview-refresh";
import { DESCRIBABLE_VIDEO, videoMeta } from "#/features/motion/video-meta";
import { invalidateSearchIndex } from "#/features/search/search-cache";
import { briefError } from "#/lib/friendly-error";
import { useAction } from "#/lib/use-action";
import { ConfirmAction, FormError } from "../admin-ui";
import {
	deleteMotionFileFn,
	retryMotionPreviewFn,
	updateMotionFileFn,
} from "../content.functions";

/** Where to finish describing a video the upload couldn't. */
const LATER =
	"It is tried again on its own when the game page opens, or within the hour.";

type Status = "queued" | "uploading" | "describing" | "done" | "error";
interface QueueItem {
	key: string;
	file: File;
	kind: MotionKind;
	status: Status;
	progress: number;
	message?: string;
}

/** Guesses a kind from the file name; the admin can change it before uploading. */
function guessKind(file: File, fallback: MotionKind): MotionKind {
	const name = file.name.toLowerCase();
	if (/\.(wav|mp3|m4a|aac)$/.test(name)) return "audio";
	if (/\.aepx?$/.test(name)) return "project";
	return fallback === "audio" || fallback === "project" ? "raw" : fallback;
}

function KindSelect({
	id,
	value,
	onChange,
	disabled,
}: {
	id?: string;
	value: MotionKind;
	onChange: (kind: MotionKind) => void;
	disabled?: boolean;
}) {
	return (
		<Select
			value={value}
			onValueChange={(v) => onChange(v as MotionKind)}
			disabled={disabled}
		>
			<SelectTrigger id={id} size="sm" className="w-44" aria-label="Kind">
				<SelectValue />
			</SelectTrigger>
			<SelectContent>
				<SelectGroup>
					{MOTION_KINDS.map((k) => (
						<SelectItem key={k} value={k}>
							{MOTION_KIND_LABELS[k]}
						</SelectItem>
					))}
				</SelectGroup>
			</SelectContent>
		</Select>
	);
}

export function MotionFileManager({
	gameId,
	files,
	maxMotionBytes,
}: {
	gameId: string;
	files: MotionFileView[];
	maxMotionBytes: number;
}) {
	return (
		<div className="flex flex-col gap-4">
			<MotionUploader gameId={gameId} maxMotionBytes={maxMotionBytes} />
			<MotionFileList files={files} />
		</div>
	);
}

function MotionUploader({
	gameId,
	maxMotionBytes,
}: {
	gameId: string;
	maxMotionBytes: number;
}) {
	const router = useRouter();
	const inputId = useId();
	const [kind, setKind] = useState<MotionKind>("raw");
	const [queue, setQueue] = useState<QueueItem[]>([]);
	const [running, setRunning] = useState(false);
	const stops = useRef(new Map<string, AbortController>());

	function validate(file: File, k: MotionKind) {
		if (file.size === 0) return `${file.name} is empty`;
		if (file.size > maxMotionBytes)
			return `Larger than ${formatBytes(maxMotionBytes)}`;
		const name = checkMotionName(file.name, k);
		return name.ok ? undefined : name.message;
	}

	function add(list: FileList | File[]) {
		const items = [...list].map((file) => {
			const k = guessKind(file, kind);
			const message = validate(file, k);
			return {
				key: crypto.randomUUID(),
				file,
				kind: k,
				progress: 0,
				status: (message ? "error" : "queued") as Status,
				message,
			};
		});
		setQueue((q) => [...q, ...items]);
	}

	const patch = (key: string, change: Partial<QueueItem>) =>
		setQueue((q) =>
			q.map((item) => (item.key === key ? { ...item, ...change } : item)),
		);

	async function uploadOne(item: QueueItem) {
		patch(item.key, { status: "uploading", progress: 0, message: undefined });
		const stop = new AbortController();
		stops.current.set(item.key, stop);
		const result = await uploadMotionFile(
			gameId,
			item.file,
			item.kind,
			(p) => patch(item.key, { progress: p }),
			stop.signal,
		);
		stops.current.delete(item.key);
		if (!result.ok) {
			patch(item.key, { status: "error", message: result.message });
			return false;
		}
		// Gameplay videos describe their spins for the ad manifest.
		if (
			(item.kind === "raw" || item.kind === "edited") &&
			DESCRIBABLE_VIDEO.test(item.file.type)
		) {
			patch(item.key, { status: "describing", progress: 1 });
			const note = await describeVideo(result.value.id, item.file);
			patch(item.key, { status: "done", progress: 1, message: note });
			described++;
			return true;
		}
		patch(item.key, { status: "done", progress: 1 });
		return true;
	}

	/** Null when described, else why not (shown on the row, not an error). */
	async function describeVideo(motionFileId: string, file: File) {
		const meta = await videoMeta(file);
		if (!meta)
			return `Saved. The browser couldn't read it to find the spins; ${LATER}`;
		try {
			const result = await describeMotionFn({
				data: {
					motionFileId,
					...meta,
					width: Math.round(meta.width),
					height: Math.round(meta.height),
				},
			});
			// Another open game page is describing it already.
			if (!result.ok && result.code === "conflict") return undefined;
			return result.ok
				? undefined
				: `Saved, but the spins aren't found yet: ${briefError(result.message)}. ${LATER}`;
		} catch {
			return `Saved, but the spins aren't found yet. ${LATER}`;
		}
	}
	let described = 0;

	async function run(items: QueueItem[]) {
		if (items.length === 0) return;
		setRunning(true);
		let next = 0;
		let succeeded = 0;
		const workers = Array.from(
			{ length: Math.min(MOTION_UPLOAD_CONCURRENCY, items.length) },
			async () => {
				while (next < items.length) {
					const item = items[next++];
					if (await uploadOne(item)) succeeded++;
				}
			},
		);
		await Promise.all(workers);
		// A game's first files also get its profile; the manifest follows.
		if (described > 0) {
			const finished = await finishGameFn({ data: { gameId } }).catch(
				() => null,
			);
			if (!finished?.ok)
				toast.warning(
					"The files are in, but the game's profile wasn't updated. It's written the next time content is described.",
				);
		}
		setRunning(false);
		if (succeeded > 0) {
			invalidateSearchIndex();
			await router.invalidate();
		}
		const failed = items.length - succeeded;
		if (failed > 0)
			toast.error(
				`${failed} ${failed === 1 ? "file wasn't" : "files weren't"} uploaded. Retry below.`,
			);
		else
			toast.success(
				`Uploaded ${succeeded} ${succeeded === 1 ? "file" : "files"}`,
			);
	}

	const pending = queue.filter((q) => q.status === "queued");
	const failed = queue.filter(
		(q) => q.status === "error" && !validate(q.file, q.kind),
	);

	return (
		<section
			className="flex flex-col gap-3 rounded-xl border p-4"
			aria-labelledby={`${inputId}-heading`}
		>
			<LeaveGuard
				when={running || pending.length > 0}
				title={running ? "Files are still uploading" : "Files not uploaded yet"}
				description={
					running
						? "Leaving now stops the upload. Files already uploaded stay in the library."
						: `${pending.length} chosen ${pending.length === 1 ? "file hasn't" : "files haven't"} been uploaded. Leaving drops the list.`
				}
			/>
			<div className="flex flex-wrap items-end gap-3">
				<div className="min-w-0 flex-1">
					<h2 id={`${inputId}-heading`} className="text-sm font-semibold">
						Upload motion files
					</h2>
					<p className="text-xs text-muted-foreground">
						MP4, MOV, WebM, WAV, MP3, M4A, AAC, AEP · up to{" "}
						{formatBytes(maxMotionBytes)} each. Large files upload in parts;
						keep this tab open until they finish.
					</p>
				</div>
				<div className="flex flex-col gap-1">
					<Label htmlFor={`${inputId}-kind`} className="text-xs">
						Kind for new video files
					</Label>
					<KindSelect id={`${inputId}-kind`} value={kind} onChange={setKind} />
				</div>
			</div>
			<FileDrop
				multiple
				accept={ACCEPTED_MOTION_EXTENSIONS}
				title="Drop motion files here"
				hint="Or paste them while this box has focus."
				browseLabel="Choose motion files"
				onFiles={add}
			/>
			{queue.length > 0 && (
				<>
					<ul className="flex flex-col divide-y rounded-lg border">
						{queue.map((item) => (
							<li
								key={item.key}
								className="flex flex-wrap items-center gap-2 p-2 text-sm"
							>
								<StatusIcon status={item.status} />
								<span className="min-w-0 flex-1">
									<span className="block truncate">{item.file.name}</span>
									<span className="block text-xs text-muted-foreground">
										{formatBytes(item.file.size)}
										{item.status === "uploading" && (
											<span className="tabular-nums">
												{" "}
												· {Math.round(item.progress * 100)}%
											</span>
										)}
										{item.status === "describing" &&
											" · The AI is finding the spins"}
										{item.message && (
											<span
												className={
													item.status === "error"
														? "text-destructive"
														: undefined
												}
											>
												{" "}
												· {item.message}
											</span>
										)}
									</span>
								</span>
								<KindSelect
									value={item.kind}
									disabled={
										running ||
										item.status === "done" ||
										item.status === "uploading"
									}
									onChange={(k) =>
										patch(item.key, {
											kind: k,
											message: validate(item.file, k),
											status: validate(item.file, k) ? "error" : "queued",
										})
									}
								/>
								{item.status === "error" && !validate(item.file, item.kind) && (
									<Button
										size="sm"
										variant="outline"
										disabled={running}
										onClick={() => run([item])}
									>
										<RefreshCw data-icon="inline-start" />
										Retry
									</Button>
								)}
								{item.status === "uploading" && (
									<Button
										size="sm"
										variant="outline"
										onClick={() => stops.current.get(item.key)?.abort()}
									>
										Cancel
									</Button>
								)}
								{item.status !== "uploading" && (
									<Button
										size="icon-sm"
										variant="ghost"
										aria-label={`Remove ${item.file.name} from the queue`}
										onClick={() =>
											setQueue((q) => q.filter((x) => x.key !== item.key))
										}
									>
										<X />
									</Button>
								)}
								{item.status === "uploading" && (
									<Progress
										aria-label={`Uploading ${item.file.name}`}
										value={item.progress * 100}
										className="flex min-w-0 basis-full"
									>
										<ProgressTrack className="h-1 w-full">
											<ProgressIndicator />
										</ProgressTrack>
									</Progress>
								)}
							</li>
						))}
					</ul>
					<div className="flex gap-2">
						<Button
							disabled={running || pending.length === 0}
							onClick={() => run(pending)}
						>
							{running ? (
								<Spinner data-icon="inline-start" />
							) : (
								<Upload data-icon="inline-start" />
							)}
							{pending.length === 1
								? "Upload 1 file"
								: pending.length > 1
									? `Upload ${pending.length} files`
									: "Upload"}
						</Button>
						{failed.length > 1 && (
							<Button
								variant="outline"
								disabled={running}
								onClick={() => run(failed)}
							>
								<RefreshCw data-icon="inline-start" />
								Retry {failed.length} failed
							</Button>
						)}
						<Button
							variant="outline"
							disabled={running}
							onClick={() =>
								setQueue((q) => q.filter((x) => x.status !== "done"))
							}
						>
							Clear finished
						</Button>
					</div>
				</>
			)}
		</section>
	);
}

function StatusIcon({ status }: { status: Status }) {
	if (status === "uploading")
		return <Spinner className="size-4" aria-label="Uploading" />;
	if (status === "describing")
		return <Spinner className="size-4" aria-label="Describing the spins" />;
	if (status === "done")
		return (
			<CheckCircle2 className="size-4 text-success" aria-label="Uploaded" />
		);
	if (status === "error")
		return (
			<CircleAlert className="size-4 text-destructive" aria-label="Failed" />
		);
	return (
		<FileVideo className="size-4 text-muted-foreground" aria-label="Queued" />
	);
}

function MotionFileList({ files }: { files: MotionFileView[] }) {
	const [editing, setEditing] = useState<MotionFileView | null>(null);
	const remove = useAction(deleteMotionFileFn, { success: "File deleted" });
	const retry = useAction(retryMotionPreviewFn, {
		success: "Preview queued",
	});
	const canModify = useCanModifyCheck();
	usePreviewRefresh(files);
	if (files.length === 0)
		return (
			<p className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">
				No motion files uploaded yet.
			</p>
		);
	return (
		<section className="flex flex-col gap-3" aria-labelledby="motion-files">
			<h2 id="motion-files" className="text-sm font-semibold">
				Uploaded files
				<span className="ml-2 text-xs font-normal tabular-nums text-muted-foreground">
					{files.length}
				</span>
			</h2>
			<FormError error={remove.error ?? retry.error} />
			<ul className="flex flex-col divide-y rounded-xl border">
				{files.map((file) => (
					<li key={file.id} className="flex items-center gap-1 p-2">
						<FileVideo
							className="mx-1 size-4 shrink-0 text-muted-foreground"
							aria-hidden="true"
						/>
						<span className="min-w-0 flex-1">
							<span className="block truncate text-sm font-medium">
								{file.label}
							</span>
							<span className="block truncate text-xs text-muted-foreground">
								{MOTION_KIND_LABELS[file.kind]} · {file.filename} ·{" "}
								{formatBytes(file.byteSize)}
								{previewInFlight(file) && " · Preparing preview…"}
								{file.previewStatus === "failed" && " · Preview failed"}
								{file.downloadOnly &&
									!previewInFlight(file) &&
									" · Download only"}
							</span>
						</span>
						<Button asChild size="icon-sm" variant="ghost">
							<a href={file.downloadUrl} aria-label={`Download ${file.label}`}>
								<Download />
							</a>
						</Button>
						{canModify(file.createdBy) && (
							<>
								{file.previewStatus === "failed" && (
									<Button
										size="icon-sm"
										variant="ghost"
										aria-label={`Try the preview of ${file.label} again`}
										title="Try the preview again"
										disabled={retry.pending}
										onClick={() => retry.run({ id: file.id })}
									>
										<RefreshCw />
									</Button>
								)}
								<Button
									size="icon-sm"
									variant="ghost"
									aria-label={`Edit ${file.label}`}
									onClick={() => setEditing(file)}
								>
									<Pencil />
								</Button>
								<ConfirmAction
									trigger={
										<Button
											size="icon-sm"
											variant="ghost"
											aria-label={`Delete ${file.label}`}
										>
											<Trash2 />
										</Button>
									}
									title="Delete this file?"
									description="The file is permanently removed from the library's storage."
									confirmLabel="Delete"
									onConfirm={() => remove.run({ id: file.id })}
								/>
							</>
						)}
					</li>
				))}
			</ul>
			{editing && (
				<MotionFileDialog file={editing} onClose={() => setEditing(null)} />
			)}
		</section>
	);
}

function MotionFileDialog({
	file,
	onClose,
}: {
	file: MotionFileView;
	onClose: () => void;
}) {
	const update = useAction(updateMotionFileFn, { success: "File saved" });
	const [label, setLabel] = useState(file.label);
	const [kind, setKind] = useState<MotionKind>(file.kind);

	async function submit(e: FormEvent) {
		e.preventDefault();
		const result = await update.run({
			id: file.id,
			revision: file.revision,
			kind,
			label,
		});
		if (result?.ok) onClose();
	}

	return (
		<Dialog open onOpenChange={(open) => !open && onClose()}>
			<DialogContent>
				<form onSubmit={submit} className="flex flex-col gap-4">
					<DialogHeader>
						<DialogTitle>Edit motion file</DialogTitle>
						<DialogDescription>{file.filename}</DialogDescription>
					</DialogHeader>
					<FieldGroup>
						<Field>
							<FieldLabel htmlFor="motion-label">Label</FieldLabel>
							<Input
								id="motion-label"
								value={label}
								onChange={(e) => setLabel(e.target.value)}
								required
								maxLength={200}
							/>
						</Field>
						<Field>
							<FieldLabel htmlFor="motion-kind">Kind</FieldLabel>
							<KindSelect id="motion-kind" value={kind} onChange={setKind} />
						</Field>
					</FieldGroup>
					<FormError error={update.error} />
					<DialogFooter>
						<Button type="button" variant="outline" onClick={onClose}>
							Cancel
						</Button>
						<Button type="submit" disabled={update.pending}>
							{update.pending && <Spinner data-icon="inline-start" />}
							Save
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
