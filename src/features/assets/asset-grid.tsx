import { Download, FileImage, Pencil, Sparkles } from "lucide-react";
import { useState } from "react";
import { Badge } from "#/components/ui/badge";
import { Button } from "#/components/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "#/components/ui/dialog";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyMedia,
	EmptyTitle,
} from "#/components/ui/empty";
import { useCanModifyCheck } from "#/features/auth/use-can-modify";
import type { AssetView } from "#/features/games/detail-types";
import { ASSET_GROUPS, GROUP_LABELS } from "#/features/manifest/describe";
import { USE_IN_LABELS } from "#/features/manifest/schema";
import { DescribeDialog } from "./describe-dialog";
import { formatBytes } from "./files";

/** Why a symbol is marked AI-made: the provider's pack didn't have it. */
const GENERATED_TITLE =
	"Made with AI in the game's style, because the provider's pack didn't include it";

export function formatLabel(mime: string) {
	const map: Record<string, string> = {
		"image/vnd.adobe.photoshop": "PSD",
		"image/tiff": "TIFF",
		"image/svg+xml": "SVG",
		"image/jpeg": "JPEG",
	};
	return map[mime] ?? mime.replace(/^image\//, "").toUpperCase();
}

export function AssetPreview({
	asset,
	className,
}: {
	asset: AssetView;
	className?: string;
}) {
	const [failed, setFailed] = useState(false);
	if (!asset.previewUrl || failed) {
		return (
			<div
				className={`flex flex-col items-center justify-center gap-1 text-muted-foreground ${className ?? ""}`}
			>
				<FileImage className="size-8" aria-hidden="true" />
				<span className="text-xs">
					{failed
						? "Preview unavailable"
						: `${formatLabel(asset.mimeType)} · download to open`}
				</span>
			</div>
		);
	}
	return (
		<img
			src={asset.previewUrl}
			alt={asset.label}
			loading="lazy"
			decoding="async"
			onError={() => setFailed(true)}
			className={`object-contain ${className ?? ""}`}
		/>
	);
}

export function AssetGrid({
	assets,
	gameId,
}: {
	assets: AssetView[];
	/** Lets people fix descriptions of their own files; omit for a read-only grid. */
	gameId?: string;
}) {
	const canModify = useCanModifyCheck();
	const [openId, setOpenId] = useState<string | null>(null);
	const [describing, setDescribing] = useState<AssetView | null>(null);
	// Follow the asset through reloads so a saved description shows at once.
	const open = assets.find((a) => a.id === openId) ?? null;
	const setOpen = (a: AssetView | null) => setOpenId(a?.id ?? null);
	if (assets.length === 0) {
		return (
			<Empty className="border">
				<EmptyHeader>
					<EmptyMedia variant="icon">
						<FileImage />
					</EmptyMedia>
					<EmptyTitle>No static assets yet</EmptyTitle>
					<EmptyDescription>
						Logos, characters, and other images will appear here once uploaded.
					</EmptyDescription>
				</EmptyHeader>
			</Empty>
		);
	}
	return (
		<div className="flex flex-col gap-8">
			{ASSET_GROUPS.map((group) => {
				const items = assets.filter((a) => a.group === group);
				// Empty groups are hidden: a game without a character shows no Characters.
				if (items.length === 0) return null;
				return (
					<section
						key={group}
						aria-labelledby={`assets-${group}`}
						className="flex flex-col gap-3"
					>
						<h2 id={`assets-${group}`} className="text-sm font-semibold">
							{GROUP_LABELS[group]}{" "}
							<span className="font-normal text-muted-foreground">
								{items.length}
							</span>
						</h2>
						{
							<ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-6">
								{items.map((asset) => (
									<li
										key={asset.id}
										className="flex flex-col overflow-hidden rounded-xl border bg-card"
									>
										<button
											type="button"
											onClick={() => setOpen(asset)}
											className="bg-checker relative flex aspect-square items-center justify-center p-3 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset"
											aria-label={`Open larger preview of ${asset.label}`}
										>
											<AssetPreview
												asset={asset}
												className="max-h-full max-w-full"
											/>
										</button>
										<div className="flex items-center gap-2 p-2">
											<div className="min-w-0 flex-1">
												<p
													className="flex items-center gap-1.5 text-sm font-medium"
													title={asset.label}
												>
													<span className="truncate">{asset.label}</span>
													{asset.origin === "generated" && (
														<Badge
															variant="secondary"
															className="shrink-0"
															title={GENERATED_TITLE}
														>
															AI-made
														</Badge>
													)}
												</p>
												<p className="truncate text-xs text-muted-foreground">
													{formatLabel(asset.mimeType)} ·{" "}
													{formatBytes(asset.byteSize)}
													{asset.width && asset.height
														? ` · ${asset.width}×${asset.height}`
														: ""}
												</p>
											</div>
											<Button variant="ghost" size="icon-sm" asChild>
												<a
													href={asset.downloadUrl}
													download={asset.filename}
													aria-label={`Download ${asset.filename}`}
												>
													<Download />
												</a>
											</Button>
										</div>
									</li>
								))}
							</ul>
						}
					</section>
				);
			})}

			<Dialog
				open={open !== null}
				onOpenChange={(value) => !value && setOpen(null)}
			>
				<DialogContent className="sm:max-w-4xl">
					{open && (
						<>
							<DialogHeader>
								<DialogTitle>{open.label}</DialogTitle>
								<DialogDescription className="flex flex-wrap items-center gap-2">
									<span className="truncate">{open.filename}</span>
									<Badge variant="outline">{formatLabel(open.mimeType)}</Badge>
									<span>{formatBytes(open.byteSize)}</span>
									{open.hasPreviewDerivative && (
										<Badge variant="secondary">Preview image</Badge>
									)}
									{open.origin === "generated" && (
										<Badge variant="secondary" title={GENERATED_TITLE}>
											AI-made
										</Badge>
									)}
								</DialogDescription>
							</DialogHeader>
							<div className="bg-checker flex h-[min(60vh,36rem)] items-center justify-center rounded-lg p-4">
								<AssetPreview asset={open} className="max-h-full max-w-full" />
							</div>
							<DescriptionSummary asset={open} />
							<div className="flex flex-wrap justify-end gap-2">
								{gameId && canModify(open.createdBy) && (
									<Button variant="outline" onClick={() => setDescribing(open)}>
										{open.description ? (
											<Pencil data-icon="inline-start" />
										) : (
											<Sparkles data-icon="inline-start" />
										)}
										{open.description ? "Edit description" : "Describe"}
									</Button>
								)}
								<Button asChild>
									<a href={open.downloadUrl} download={open.filename}>
										<Download data-icon="inline-start" />
										Download original
									</a>
								</Button>
							</div>
						</>
					)}
				</DialogContent>
			</Dialog>
			{describing && gameId && (
				<DescribeDialog
					gameId={gameId}
					asset={describing}
					onClose={() => setDescribing(null)}
				/>
			)}
		</div>
	);
}

/** What the AI knows about the image, in plain words. */
function DescriptionSummary({ asset }: { asset: AssetView }) {
	const d = asset.description?.description;
	if (!d)
		return (
			<p className="text-sm text-muted-foreground">
				Not described yet, so the AI doesn't use it in ads.
			</p>
		);
	return (
		<div className="flex flex-col gap-1 text-sm">
			<p>{d.description}</p>
			{d.use_in.length > 0 && (
				<p className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
					Use in
					{d.use_in.map((u) => (
						<Badge key={u} variant="secondary">
							{USE_IN_LABELS[u]}
						</Badge>
					))}
				</p>
			)}
			{d.notes && <p className="text-xs text-muted-foreground">{d.notes}</p>}
		</div>
	);
}
