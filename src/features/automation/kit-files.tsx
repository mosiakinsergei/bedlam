import { useRouter } from "@tanstack/react-router";
import {
	ArrowLeft,
	ArrowRight,
	Download,
	Pencil,
	Trash2,
	Upload,
} from "lucide-react";
import { type FormEvent, useId, useRef, useState } from "react";
import { toast } from "sonner";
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
import { Spinner } from "#/components/ui/spinner";
import { ConfirmAction, FormError } from "#/features/admin/admin-ui";
import { formatBytes } from "#/features/assets/files";
import { uploadInParts } from "#/features/motion/upload-client";
import type { Result } from "#/lib/result";
import {
	measureImage,
	postFile,
	toastError,
	useAction,
} from "#/lib/use-action";
import {
	ACCEPTED_BRAND_EXTENSIONS,
	type ArtworkKind,
	BRAND_FILE_HINTS,
	BRAND_FILE_KINDS,
	BRAND_FILE_LABELS,
	type BrandFileKind,
	isChunkedBrandVideo,
	SINGLE_BRAND_FILE_KINDS,
} from "./brand-files";
import { deleteBrandFileFn, updateBrandFileFn } from "./brand-kit.functions";
import { fontFamilyFor } from "./font-face";
import type { BrandFileView, StoredFileView } from "./types";

type FileAction = typeof updateBrandFileFn;

interface VideoUpload {
	startUrl: string;
	maxBytes: number;
}
type DeleteAction = typeof deleteBrandFileFn;

/** One section per file kind: upload, preview, rename, download, delete. */
export function BrandFiles({
	brandId,
	files,
	maxUploadBytes,
	maxVideoBytes,
	kinds = BRAND_FILE_KINDS,
}: {
	brandId: string;
	files: BrandFileView[];
	maxUploadBytes: number;
	maxVideoBytes: number;
	kinds?: readonly BrandFileKind[];
}) {
	return (
		<div className="flex flex-col gap-6">
			{kinds.map((kind) => {
				const items = files.filter((f) => f.kind === kind);
				const single = SINGLE_BRAND_FILE_KINDS.has(kind);
				return (
					<FileSection
						key={kind}
						kind={kind}
						files={items}
						single={single}
						uploadUrl={`/api/brands/${brandId}/files`}
						maxUploadBytes={maxUploadBytes}
						video={{
							startUrl: `/api/brands/${brandId}/file-uploads`,
							maxBytes: maxVideoBytes,
						}}
						renameFn={updateBrandFileFn}
						deleteFn={deleteBrandFileFn}
						deleteHint="The file is removed from storage. Text styles that use it must change first."
					/>
				);
			})}
		</div>
	);
}

/** A labelled grid of uploaded files of one kind, with its upload button. */
export function FileSection({
	kind,
	files,
	single = false,
	uploadUrl,
	maxUploadBytes,
	video,
	renameFn,
	deleteFn,
	deleteHint,
	headingLevel = "h2",
	moveFn,
}: {
	kind: ArtworkKind;
	files: StoredFileView<ArtworkKind>[];
	single?: boolean;
	uploadUrl: string;
	maxUploadBytes: number;
	/** Where videos upload in parts; without it every file goes in one request. */
	video?: VideoUpload;
	renameFn: FileAction;
	deleteFn: DeleteAction;
	deleteHint: string;
	headingLevel?: "h2" | "h3";
	/** Files whose order matters (badges) can move earlier or later. */
	moveFn?: (opts: {
		data: { id: string; direction: "earlier" | "later" };
	}) => Promise<Result>;
}) {
	const remove = useAction(deleteFn, { success: "File deleted" });
	const move = useAction(
		moveFn ?? (async () => ({ ok: true as const, value: undefined })),
	);
	const [renaming, setRenaming] = useState<StoredFileView<ArtworkKind> | null>(
		null,
	);
	const headingId = useId();
	const Heading = headingLevel;
	return (
		<section aria-labelledby={headingId} className="flex flex-col gap-3">
			<div className="flex flex-wrap items-end gap-3">
				<div className="min-w-0 flex-1">
					<Heading id={headingId} className="text-sm font-semibold">
						{BRAND_FILE_LABELS[kind]}{" "}
						<span className="font-normal text-muted-foreground">
							{files.length}
						</span>
					</Heading>
					<p className="text-xs text-muted-foreground">
						{BRAND_FILE_HINTS[kind]}
					</p>
				</div>
				<UploadButton
					url={uploadUrl}
					kind={kind}
					single={single}
					replace={single && files.length > 0}
					maxUploadBytes={maxUploadBytes}
					video={video}
				/>
			</div>
			<FormError error={remove.error ?? move.error} />
			{files.length > 0 && (
				<ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
					{files.map((file, index) => (
						<li
							key={file.id}
							className="flex flex-col overflow-hidden rounded-xl border"
						>
							<Preview file={file} />
							<div className="flex items-center gap-1 border-t p-2 pl-3">
								<div className="min-w-0 flex-1">
									<p className="truncate text-sm font-medium">{file.label}</p>
									<p className="truncate text-xs text-muted-foreground">
										{file.filename} · {formatBytes(file.byteSize)}
										{file.width && file.height
											? ` · ${file.width}×${file.height}`
											: ""}
									</p>
								</div>
								{moveFn && (
									<>
										<Button
											variant="ghost"
											size="icon-sm"
											aria-label={`Move ${file.label} earlier`}
											disabled={move.pending || index === 0}
											onClick={() =>
												void move.run({ id: file.id, direction: "earlier" })
											}
										>
											<ArrowLeft />
										</Button>
										<Button
											variant="ghost"
											size="icon-sm"
											aria-label={`Move ${file.label} later`}
											disabled={move.pending || index === files.length - 1}
											onClick={() =>
												void move.run({ id: file.id, direction: "later" })
											}
										>
											<ArrowRight />
										</Button>
									</>
								)}
								<Button
									variant="ghost"
									size="icon-sm"
									aria-label={`Download ${file.label}`}
									asChild
								>
									<a href={file.downloadUrl} download>
										<Download />
									</a>
								</Button>
								<Button
									variant="ghost"
									size="icon-sm"
									aria-label={`Rename ${file.label}`}
									onClick={() => setRenaming(file)}
								>
									<Pencil />
								</Button>
								<ConfirmAction
									trigger={
										<Button
											variant="ghost"
											size="icon-sm"
											aria-label={`Delete ${file.label}`}
										>
											<Trash2 />
										</Button>
									}
									title={`Delete ${file.label}?`}
									description={deleteHint}
									onConfirm={() => remove.run({ id: file.id })}
								/>
							</div>
						</li>
					))}
				</ul>
			)}
			{renaming && (
				<RenameDialog
					file={renaming}
					renameFn={renameFn}
					onClose={() => setRenaming(null)}
				/>
			)}
		</section>
	);
}

function Preview({ file }: { file: StoredFileView<ArtworkKind> }) {
	const frame =
		"flex aspect-video items-center justify-center overflow-hidden bg-[repeating-conic-gradient(var(--muted)_0_25%,transparent_0_50%)] bg-[length:16px_16px]";
	if (!file.previewUrl)
		return (
			<div className={frame}>
				<span className="text-xs text-muted-foreground">No preview</span>
			</div>
		);
	if (file.mimeType.startsWith("font/"))
		return (
			<div className="flex aspect-video items-center justify-center bg-muted/40 p-4">
				<p
					className="text-center text-3xl"
					style={{ fontFamily: `"${fontFamilyFor(file.id)}", sans-serif` }}
				>
					Aa 1.000 kr 100%
				</p>
			</div>
		);
	if (file.mimeType.startsWith("video/"))
		return (
			// biome-ignore lint/a11y/useMediaCaption: reference footage has no captions.
			<video
				src={file.previewUrl}
				controls
				preload="metadata"
				className="aspect-video w-full bg-black object-contain"
			/>
		);
	return (
		<div className={frame}>
			<img
				src={file.previewUrl}
				alt={file.label}
				loading="lazy"
				className="size-full object-contain p-3"
			/>
		</div>
	);
}

export function UploadButton({
	url,
	kind,
	single,
	replace,
	maxUploadBytes,
	video,
}: {
	url: string;
	kind: ArtworkKind;
	single: boolean;
	replace: boolean;
	maxUploadBytes: number;
	video?: VideoUpload;
}) {
	const router = useRouter();
	const input = useRef<HTMLInputElement>(null);
	const id = useId();
	const [busy, setBusy] = useState(false);
	async function upload(list: FileList | null) {
		const chosen = [...(list ?? [])].slice(0, single ? 1 : 20);
		if (chosen.length === 0) return;
		setBusy(true);
		let done = 0;
		for (const file of chosen) {
			const chunked = video && isChunkedBrandVideo(file.name, kind);
			const limit = chunked ? video.maxBytes : maxUploadBytes;
			if (file.size > limit) {
				toast.error(`${file.name} is larger than ${formatBytes(limit)}.`);
				continue;
			}
			const result = chunked
				? await uploadInParts(
						video.startUrl,
						{ filename: file.name, byteSize: file.size, kind },
						(uploadId) =>
							`/api/brand-file-uploads/${encodeURIComponent(uploadId)}`,
						file,
						() => {},
					)
				: await postFile(url, file, {
						kind,
						...(await measureImage(file)),
					});
			if (result.ok) done++;
			else toastError(result.message);
		}
		setBusy(false);
		if (input.current) input.current.value = "";
		if (done > 0) {
			toast.success(
				replace
					? "File replaced"
					: `Uploaded ${done} file${done > 1 ? "s" : ""}`,
			);
			await router.invalidate();
		}
	}

	return (
		<>
			<input
				ref={input}
				id={id}
				type="file"
				className="sr-only"
				accept={ACCEPTED_BRAND_EXTENSIONS[kind]}
				multiple={!single}
				onChange={(e) => void upload(e.currentTarget.files)}
				aria-label={`Upload ${BRAND_FILE_LABELS[kind].toLowerCase()}`}
			/>
			<Button
				variant="outline"
				size="sm"
				disabled={busy}
				onClick={() => input.current?.click()}
			>
				{busy ? (
					<Spinner data-icon="inline-start" />
				) : (
					<Upload data-icon="inline-start" />
				)}
				{replace ? "Replace" : "Upload"}
			</Button>
		</>
	);
}

function RenameDialog({
	file,
	renameFn,
	onClose,
}: {
	file: StoredFileView<ArtworkKind>;
	renameFn: FileAction;
	onClose: () => void;
}) {
	const [label, setLabel] = useState(file.label);
	const update = useAction(renameFn, { success: "File renamed" });
	async function submit(event: FormEvent) {
		event.preventDefault();
		const result = await update.run({
			id: file.id,
			revision: file.revision,
			label,
		});
		if (result?.ok) onClose();
	}
	return (
		<Dialog open onOpenChange={(open) => !open && onClose()}>
			<DialogContent>
				<form onSubmit={submit} className="flex flex-col gap-4">
					<DialogHeader>
						<DialogTitle>Rename file</DialogTitle>
						<DialogDescription>{file.filename}</DialogDescription>
					</DialogHeader>
					<FormError error={update.error} />
					<FieldGroup>
						<Field>
							<FieldLabel htmlFor="file-label">Label</FieldLabel>
							<Input
								id="file-label"
								value={label}
								maxLength={200}
								required
								onChange={(e) => setLabel(e.target.value)}
							/>
						</Field>
					</FieldGroup>
					<DialogFooter>
						<Button type="button" variant="outline" onClick={onClose}>
							Cancel
						</Button>
						<Button type="submit" disabled={update.pending}>
							Save
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
