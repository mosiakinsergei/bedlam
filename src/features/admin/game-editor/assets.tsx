import { useRouter } from "@tanstack/react-router";
import { ImagePlus, Pencil, RefreshCw, Sparkles, Trash2 } from "lucide-react";
import { type FormEvent, useRef, useState } from "react";
import { toast } from "sonner";
import { Badge } from "#/components/ui/badge";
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
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "#/components/ui/tooltip";
import { AssetPreview, formatLabel } from "#/features/assets/asset-grid";
import { AssetUploader } from "#/features/assets/asset-uploader";
import { DescribeDialog } from "#/features/assets/describe-dialog";
import { ACCEPTED_EXTENSIONS, formatBytes } from "#/features/assets/files";
import { useCanModify } from "#/features/auth/use-can-modify";
import type { AssetView } from "#/features/games/detail-types";
import { ASSET_GROUPS, GROUP_LABELS } from "#/features/manifest/describe";
import {
	measureImage,
	postFile,
	toastError,
	useAction,
} from "#/lib/use-action";
import { ConfirmAction, FormError } from "../admin-ui";
import { deleteAssetFn, updateAssetFn } from "../content.functions";

export function AssetManager({
	gameId,
	assets,
	maxUploadBytes,
}: {
	gameId: string;
	assets: AssetView[];
	maxUploadBytes: number;
}) {
	return (
		<div className="flex flex-col gap-8">
			<AssetUploader gameId={gameId} maxUploadBytes={maxUploadBytes} />
			{ASSET_GROUPS.map((group) => {
				const items = assets.filter((a) => a.group === group);
				if (items.length === 0) return null;
				return (
					<section
						key={group}
						className="flex flex-col gap-3"
						aria-labelledby={`manage-${group}`}
					>
						<h2 id={`manage-${group}`} className="text-sm font-semibold">
							{GROUP_LABELS[group]}{" "}
							<span className="font-normal text-muted-foreground">
								{items.length}
							</span>
						</h2>
						<ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
							{items.map((asset) => (
								<AssetRow
									key={asset.id}
									gameId={gameId}
									asset={asset}
									maxUploadBytes={maxUploadBytes}
								/>
							))}
						</ul>
					</section>
				);
			})}
		</div>
	);
}

function AssetRow({
	gameId,
	asset,
	maxUploadBytes,
}: {
	gameId: string;
	asset: AssetView;
	maxUploadBytes: number;
}) {
	const router = useRouter();
	const [editing, setEditing] = useState(false);
	const [describing, setDescribing] = useState(false);
	const [replacement, setReplacement] = useState<File | null>(null);
	const [busy, setBusy] = useState<"replace" | "preview" | null>(null);
	const replaceInput = useRef<HTMLInputElement>(null);
	const previewInput = useRef<HTMLInputElement>(null);
	const remove = useAction(deleteAssetFn, { success: "Asset deleted" });
	const mine = useCanModify(asset.createdBy);

	async function sendFile(file: File, target: "original" | "preview") {
		if (file.size > maxUploadBytes) {
			toast.error(`${file.name} is larger than ${formatBytes(maxUploadBytes)}`);
			return;
		}
		setBusy(target === "original" ? "replace" : "preview");
		const size = target === "original" ? await measureImage(file) : null;
		const result = await postFile(
			`/api/assets/${asset.id}/file?target=${target}`,
			file,
			{
				revision: asset.revision,
				width: size?.width,
				height: size?.height,
			},
		);
		setBusy(null);
		if (result.ok) {
			toast.success(
				target === "original" ? "Original replaced" : "Preview image added",
			);
			await router.invalidate();
		} else {
			toastError(result.message);
			if (result.code === "conflict") await router.invalidate();
		}
	}

	return (
		<li className="flex gap-3 rounded-xl border p-2">
			<div className="bg-checker flex size-24 shrink-0 items-center justify-center rounded-lg p-1">
				<AssetPreview asset={asset} className="max-h-full max-w-full" />
			</div>
			<div className="flex min-w-0 flex-1 flex-col gap-1">
				<p className="truncate text-sm font-medium" title={asset.label}>
					{asset.label}
				</p>
				<p
					className="truncate text-xs text-muted-foreground"
					title={asset.filename}
				>
					{asset.filename}
				</p>
				{asset.description && (
					<p
						className="line-clamp-2 text-xs text-muted-foreground"
						title={asset.description.description.description}
					>
						{asset.description.description.description}
					</p>
				)}
				<p className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
					<Badge variant="outline">{formatLabel(asset.mimeType)}</Badge>
					{formatBytes(asset.byteSize)}
					{asset.hasPreviewDerivative && (
						<Badge variant="secondary">Preview image</Badge>
					)}
					{asset.downloadOnly && (
						<Tooltip>
							<TooltipTrigger asChild>
								<Badge variant="secondary" tabIndex={0}>
									Download only
								</Badge>
							</TooltipTrigger>
							<TooltipContent>
								Not shown on the game page; included in Download all assets
							</TooltipContent>
						</Tooltip>
					)}
				</p>
				{mine && (
					<div className="mt-auto flex flex-wrap gap-1">
						<Button
							size="xs"
							variant="outline"
							onClick={() => setEditing(true)}
						>
							Rename
						</Button>
						<Button
							size="xs"
							variant="outline"
							onClick={() => setDescribing(true)}
						>
							{asset.description ? (
								<Pencil data-icon="inline-start" />
							) : (
								<Sparkles data-icon="inline-start" />
							)}
							{asset.description ? "Description" : "Describe"}
						</Button>
						<input
							ref={replaceInput}
							type="file"
							accept={ACCEPTED_EXTENSIONS}
							className="sr-only"
							tabIndex={-1}
							onChange={(e) => {
								const file = e.target.files?.[0];
								e.target.value = "";
								if (file) setReplacement(file);
							}}
						/>
						<Button
							size="xs"
							variant="outline"
							disabled={busy !== null}
							onClick={() => replaceInput.current?.click()}
						>
							{busy === "replace" ? (
								<Spinner data-icon="inline-start" />
							) : (
								<RefreshCw data-icon="inline-start" />
							)}
							Replace
						</Button>
						{(!asset.previewUrl || asset.hasPreviewDerivative) && (
							<>
								<input
									ref={previewInput}
									type="file"
									accept=".png,.jpg,.jpeg,.webp,.avif,.gif"
									className="sr-only"
									tabIndex={-1}
									onChange={(e) => {
										const file = e.target.files?.[0];
										e.target.value = "";
										if (file) void sendFile(file, "preview");
									}}
								/>
								<Button
									size="xs"
									variant="outline"
									disabled={busy !== null}
									onClick={() => previewInput.current?.click()}
								>
									{busy === "preview" ? (
										<Spinner data-icon="inline-start" />
									) : (
										<ImagePlus data-icon="inline-start" />
									)}
									{asset.hasPreviewDerivative
										? "Change preview"
										: "Add preview"}
								</Button>
							</>
						)}
						<ConfirmAction
							trigger={
								<Button
									size="xs"
									variant="ghost"
									aria-label={`Delete ${asset.label}`}
								>
									<Trash2 />
								</Button>
							}
							title={`Delete ${asset.label}?`}
							description="The original file and any preview image are removed permanently."
							onConfirm={() => remove.run({ id: asset.id })}
						/>
					</div>
				)}
			</div>
			<ConfirmAction
				open={replacement !== null}
				onOpenChange={(open) => open || setReplacement(null)}
				title={`Replace ${asset.label}?`}
				description={
					<>
						<span className="font-medium text-foreground">
							{asset.filename}
						</span>{" "}
						is replaced by{" "}
						<span className="font-medium text-foreground">
							{replacement?.name}
						</span>
						. The current file can't be brought back.
					</>
				}
				confirmLabel="Replace file"
				onConfirm={() => replacement && sendFile(replacement, "original")}
			/>
			{editing && (
				<AssetDialog asset={asset} onClose={() => setEditing(false)} />
			)}
			{describing && (
				<DescribeDialog
					gameId={gameId}
					asset={asset}
					onClose={() => setDescribing(false)}
				/>
			)}
		</li>
	);
}

function AssetDialog({
	asset,
	onClose,
}: {
	asset: AssetView;
	onClose: () => void;
}) {
	const update = useAction(updateAssetFn, { success: "Asset saved" });
	const [label, setLabel] = useState(asset.label);
	async function submit(e: FormEvent) {
		e.preventDefault();
		const result = await update.run({
			id: asset.id,
			revision: asset.revision,
			label,
			category: asset.category,
		});
		if (result?.ok) onClose();
	}
	return (
		<Dialog open onOpenChange={(open) => !open && onClose()}>
			<DialogContent>
				<form onSubmit={submit} className="flex flex-col gap-4">
					<DialogHeader>
						<DialogTitle>Rename asset</DialogTitle>
						<DialogDescription>
							Downloads keep the original filename: {asset.filename}
						</DialogDescription>
					</DialogHeader>
					<FieldGroup>
						<Field>
							<FieldLabel htmlFor="asset-label">Display label</FieldLabel>
							<Input
								id="asset-label"
								value={label}
								onChange={(e) => setLabel(e.target.value)}
								required
								maxLength={200}
							/>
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
