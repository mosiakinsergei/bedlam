import { useRouter } from "@tanstack/react-router";
import {
	CheckCircle2,
	CircleAlert,
	FileImage,
	RefreshCw,
	Sparkles,
	X,
} from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { toast } from "sonner";
import { FileDrop } from "#/components/file-drop";
import { LeaveGuard } from "#/components/leave-guard";
import { Button } from "#/components/ui/button";
import { Spinner } from "#/components/ui/spinner";
import {
	describeNewAssetFn,
	finishGameFn,
} from "#/features/manifest/describe.functions";
import { invalidateSearchIndex } from "#/features/search/search-cache";
import { briefError } from "#/lib/friendly-error";
import {
	describeError,
	measureImage,
	postFile,
	toastError,
} from "#/lib/use-action";
import { ACCEPTED_EXTENSIONS, formatBytes, UPLOAD_CONCURRENCY } from "./files";

/**
 * Upload, and the AI does the rest. Files go to the library first; the model
 * then describes each one with the game and its other assets in mind, and
 * the answer is saved straight away. When the batch is done the game's
 * profile is written if it has none and its manifest is rebuilt, so
 * campaigns can use the files at once. Nobody checks the descriptions
 * (owner, 2026-10-15); a wrong one can be fixed from the file's own menu.
 */

type Status =
	| "queued"
	| "uploading"
	| "describing"
	| "described"
	| "undescribed"
	| "error";

interface Item {
	key: string;
	file: File;
	previewUrl: string | null;
	status: Status;
	assetId?: string;
	label: string;
	/** Why the model couldn't describe it, shown on the card. */
	note?: string;
	message?: string;
}

const defaultLabel = (name: string) =>
	name
		.replace(/\.[^.]+$/, "")
		.replace(/[_-]+/g, " ")
		.trim() || name;

const PREVIEWABLE = /^image\/(png|jpeg|gif|webp|avif)$/;

export function AssetUploader({
	gameId,
	maxUploadBytes,
}: {
	gameId: string;
	maxUploadBytes: number;
}) {
	const router = useRouter();
	const inputId = useId();
	const [items, setItems] = useState<Item[]>([]);
	const [running, setRunning] = useState(false);

	// Release local previews when the uploader goes away.
	const latest = useRef(items);
	latest.current = items;
	useEffect(
		() => () => {
			for (const item of latest.current)
				if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
		},
		[],
	);

	const patch = (key: string, change: Partial<Item>) =>
		setItems((list) =>
			list.map((item) => (item.key === key ? { ...item, ...change } : item)),
		);

	function add(files: FileList | File[]) {
		const next = [...files].map(
			(file): Item => ({
				key: crypto.randomUUID(),
				file,
				previewUrl: PREVIEWABLE.test(file.type)
					? URL.createObjectURL(file)
					: null,
				label: defaultLabel(file.name),
				status: file.size > maxUploadBytes ? "error" : "queued",
				message:
					file.size > maxUploadBytes
						? `Larger than ${formatBytes(maxUploadBytes)}`
						: undefined,
			}),
		);
		setItems((list) => [...list, ...next]);
	}

	function remove(item: Item) {
		if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
		setItems((list) => list.filter((x) => x.key !== item.key));
	}

	async function describe(item: Item, assetId: string) {
		patch(item.key, { status: "describing", assetId, message: undefined });
		try {
			const result = await describeNewAssetFn({ data: { assetId } });
			patch(
				item.key,
				result.ok
					? {
							status: "described",
							label: result.value.label || item.label,
							note: undefined,
						}
					: { status: "undescribed", note: briefError(result.message) },
			);
		} catch (cause) {
			patch(item.key, {
				status: "undescribed",
				note: briefError(describeError(cause)),
			});
		}
	}

	async function process(item: Item) {
		if (item.assetId) return describe(item, item.assetId);
		patch(item.key, { status: "uploading", message: undefined });
		const size = await measureImage(item.file);
		const result = await postFile(`/api/games/${gameId}/assets`, item.file, {
			category: "assets",
			label: item.label,
			width: size?.width,
			height: size?.height,
		});
		if (!result.ok) {
			patch(item.key, { status: "error", message: result.message });
			return;
		}
		await describe(item, (result.value as { id: string }).id);
	}

	async function run(batch: Item[]) {
		if (batch.length === 0) return;
		setRunning(true);
		let next = 0;
		await Promise.all(
			Array.from(
				{ length: Math.min(UPLOAD_CONCURRENCY, batch.length) },
				async () => {
					while (next < batch.length) await process(batch[next++]);
				},
			),
		);
		// The profile (first time) and the manifest follow the new files.
		try {
			const finished = await finishGameFn({ data: { gameId } });
			if (!finished.ok) toastError(`Game description: ${finished.message}`);
			else if (finished.value.wroteProfile)
				toast.success("Described the game for campaigns");
		} catch (cause) {
			toastError(describeError(cause));
		}
		setRunning(false);
		invalidateSearchIndex();
		await router.invalidate();
	}

	const queued = items.filter((i) => i.status === "queued");
	const done = items.filter(
		(i) => i.status === "described" || i.status === "undescribed",
	);

	return (
		<section
			className="flex flex-col gap-3 rounded-xl border p-4"
			aria-labelledby={`${inputId}-heading`}
		>
			<LeaveGuard
				when={running || queued.length > 0}
				title={
					running ? "Images are still uploading" : "Images not uploaded yet"
				}
				description={
					running
						? "Leaving now stops the upload. Images already uploaded stay in the library."
						: `${queued.length} chosen ${queued.length === 1 ? "image hasn't" : "images haven't"} been uploaded. Leaving drops the list.`
				}
			/>
			<div>
				<h2 id={`${inputId}-heading`} className="text-sm font-semibold">
					Add images
				</h2>
				<p className="text-xs text-muted-foreground">
					PNG, JPEG, WebP, AVIF, GIF, SVG, PSD, TIFF · up to{" "}
					{formatBytes(maxUploadBytes)} each. The AI describes each image, and
					campaigns can use it straight away.
				</p>
			</div>
			<FileDrop
				multiple
				accept={ACCEPTED_EXTENSIONS}
				title="Drop images here"
				hint="Or paste them while this box has focus."
				browseLabel="Choose images"
				onFiles={add}
			/>

			{items.length > 0 && (
				<ul className="flex flex-col gap-3">
					{items.map((item) => (
						<UploadCard
							key={item.key}
							item={item}
							busy={running}
							onRemove={() => remove(item)}
							onRetry={() => run([item])}
						/>
					))}
				</ul>
			)}

			{items.length > 0 && (
				<div className="flex flex-wrap items-center gap-2">
					{queued.length > 0 && (
						<Button disabled={running} onClick={() => run(queued)}>
							{running ? (
								<Spinner data-icon="inline-start" />
							) : (
								<Sparkles data-icon="inline-start" />
							)}
							Upload and describe {queued.length} file
							{queued.length === 1 ? "" : "s"}
						</Button>
					)}
					{done.length > 0 && (
						<Button
							variant="ghost"
							disabled={running}
							onClick={() => done.forEach(remove)}
						>
							Clear finished
						</Button>
					)}
				</div>
			)}
		</section>
	);
}

function UploadCard({
	item,
	busy,
	onRemove,
	onRetry,
}: {
	item: Item;
	busy: boolean;
	onRemove: () => void;
	onRetry: () => void;
}) {
	return (
		<li className="flex flex-col gap-3 rounded-lg border p-3 sm:flex-row">
			<div className="bg-checker flex size-28 shrink-0 items-center justify-center self-start rounded-md p-1">
				{item.previewUrl ? (
					<img
						src={item.previewUrl}
						alt=""
						className="max-h-full max-w-full object-contain"
					/>
				) : (
					<FileImage
						className="size-8 text-muted-foreground"
						aria-hidden="true"
					/>
				)}
			</div>
			<div className="flex min-w-0 flex-1 flex-col gap-2">
				<div className="flex items-start gap-2">
					<StatusIcon status={item.status} />
					<div className="min-w-0 flex-1">
						<p className="truncate text-sm font-medium" title={item.file.name}>
							{item.status === "described" ? item.label : item.file.name}
						</p>
						<p className="text-xs text-muted-foreground">
							{formatBytes(item.file.size)} · {STATUS_TEXT[item.status]}
							{item.message && (
								<span className="text-destructive"> · {item.message}</span>
							)}
						</p>
					</div>
					{((item.status === "error" && !item.message?.startsWith("Larger")) ||
						item.status === "undescribed") && (
						<Button
							size="sm"
							variant="outline"
							disabled={busy}
							onClick={onRetry}
						>
							<RefreshCw data-icon="inline-start" />
							{item.status === "undescribed" ? "Describe again" : "Retry"}
						</Button>
					)}
					{(item.status === "queued" ||
						item.status === "error" ||
						item.status === "described" ||
						item.status === "undescribed") && (
						<Button
							size="icon-sm"
							variant="ghost"
							aria-label={`Remove ${item.file.name} from the list`}
							onClick={onRemove}
						>
							<X />
						</Button>
					)}
				</div>
				{item.status === "undescribed" && item.note && (
					<p className="text-xs text-muted-foreground">
						The AI couldn't describe it ({item.note}). It's in the library;
						campaigns use it once it's described.
					</p>
				)}
			</div>
		</li>
	);
}

const STATUS_TEXT: Record<Status, string> = {
	queued: "Ready to upload",
	uploading: "Uploading",
	describing: "The AI is looking at it",
	described: "Uploaded and described",
	undescribed: "Uploaded, not described",
	error: "Not uploaded",
};

function StatusIcon({ status }: { status: Status }) {
	switch (status) {
		case "uploading":
		case "describing":
			return <Spinner aria-label={STATUS_TEXT[status]} />;
		case "described":
			return (
				<CheckCircle2 className="size-4 text-primary" aria-label="Described" />
			);
		case "error":
			return (
				<CircleAlert className="size-4 text-destructive" aria-label="Failed" />
			);
		case "undescribed":
			return (
				<CircleAlert
					className="size-4 text-muted-foreground"
					aria-label="Not described"
				/>
			);
		default:
			return (
				<FileImage
					className="size-4 text-muted-foreground"
					aria-label="Queued"
				/>
			);
	}
}
