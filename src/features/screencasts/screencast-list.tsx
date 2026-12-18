import { Download, ExternalLink, FileVideo, Film } from "lucide-react";
import { Button } from "#/components/ui/button";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyMedia,
	EmptyTitle,
} from "#/components/ui/empty";
import { Spinner } from "#/components/ui/spinner";
import { formatBytes } from "#/features/assets/files";
import type {
	MotionFileView,
	ScreencastView,
} from "#/features/games/detail-types";
import { MOTION_KIND_LABELS, MOTION_KINDS } from "#/features/motion/files";
import {
	previewInFlight,
	usePreviewRefresh,
} from "#/features/motion/use-preview-refresh";
import { KIND_LABELS, type ScreencastKind, screencastLabel } from "./schemas";

export function MotionAssets({
	files,
	raw,
	edited,
}: {
	files: MotionFileView[];
	raw: ScreencastView[];
	edited: ScreencastView[];
}) {
	usePreviewRefresh(files);
	if (files.length === 0 && raw.length === 0 && edited.length === 0) {
		return (
			<Empty className="border">
				<EmptyHeader>
					<EmptyMedia variant="icon">
						<Film />
					</EmptyMedia>
					<EmptyTitle>No motion assets recorded</EmptyTitle>
					<EmptyDescription>
						Uploaded videos and Google Drive links to footage will appear here.
					</EmptyDescription>
				</EmptyHeader>
			</Empty>
		);
	}
	return (
		<div className="flex flex-col gap-6">
			{MOTION_KINDS.map((kind) => {
				const ofKind = files.filter((f) => f.kind === kind);
				return ofKind.length > 0 ? (
					<MotionFileSection
						key={kind}
						id={`motion-files-${kind}`}
						title={`${MOTION_KIND_LABELS[kind]}s`}
						files={ofKind}
					/>
				) : null;
			})}
			{(raw.length > 0 || edited.length > 0) && (
				<>
					<p className="text-sm text-muted-foreground">
						Drive links open Google Drive in a new tab. Drive sharing
						permissions apply separately from this library.
					</p>
					<ScreencastSection kind="raw" links={raw} />
					<ScreencastSection kind="edited" links={edited} />
				</>
			)}
		</div>
	);
}

function MotionFileSection({
	id,
	title,
	files,
}: {
	id: string;
	title: string;
	files: MotionFileView[];
}) {
	return (
		<section className="flex flex-col gap-3" aria-labelledby={id}>
			<h2 id={id} className="text-sm font-semibold">
				{title}
				<span className="ml-2 text-xs font-normal tabular-nums text-muted-foreground">
					{files.length}
				</span>
			</h2>
			<ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
				{files.map((file) => (
					<li
						key={file.id}
						className="flex flex-col overflow-hidden rounded-xl border"
					>
						<MotionPreview file={file} />
						<div className="flex items-center gap-2 p-3">
							<span className="min-w-0 flex-1">
								<span className="block truncate text-sm font-medium">
									{file.label}
								</span>
								<span className="block truncate text-xs text-muted-foreground">
									{file.filename} · {formatBytes(file.byteSize)}
								</span>
							</span>
							<Button asChild size="sm" variant="outline">
								<a href={file.downloadUrl}>
									<Download data-icon="inline-start" />
									Download
									<span className="sr-only"> {file.label}</span>
								</a>
							</Button>
						</div>
					</li>
				))}
			</ul>
		</section>
	);
}

function MotionPreview({ file }: { file: MotionFileView }) {
	if (file.playUrl && file.mimeType.startsWith("video/")) {
		return (
			// biome-ignore lint/a11y/useMediaCaption: library footage has no captions.
			<video
				src={file.playUrl}
				controls
				preload="metadata"
				className="aspect-video w-full bg-black object-contain"
				aria-label={file.label}
			/>
		);
	}
	if (file.playUrl && file.mimeType.startsWith("audio/")) {
		return (
			<div className="flex aspect-video items-center bg-muted p-4">
				{/* biome-ignore lint/a11y/useMediaCaption: library audio has no captions. */}
				<audio
					src={file.playUrl}
					controls
					preload="metadata"
					className="w-full"
					aria-label={file.label}
				/>
			</div>
		);
	}
	if (previewInFlight(file)) {
		return (
			<div
				role="status"
				className="flex aspect-video flex-col items-center justify-center gap-2 bg-muted text-xs text-muted-foreground"
			>
				<Spinner className="size-5" aria-hidden="true" />
				Preparing preview…
			</div>
		);
	}
	return (
		<div className="flex aspect-video flex-col items-center justify-center gap-2 bg-muted px-4 text-center text-xs text-muted-foreground">
			<FileVideo className="size-6" aria-hidden="true" />
			{file.previewStatus === "failed"
				? "Couldn't make a preview. Download the original to watch it."
				: "No browser preview for this format"}
		</div>
	);
}

function ScreencastSection({
	kind,
	links,
}: {
	kind: ScreencastKind;
	links: ScreencastView[];
}) {
	const headingId = `motion-${kind}`;
	return (
		<section className="flex flex-col gap-3" aria-labelledby={headingId}>
			<h2 id={headingId} className="text-sm font-semibold">
				{KIND_LABELS[kind]}s
				<span className="ml-2 text-xs font-normal tabular-nums text-muted-foreground">
					{links.length}
				</span>
			</h2>
			{links.length === 0 ? (
				<p className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">
					No {KIND_LABELS[kind].toLowerCase()}s recorded.
				</p>
			) : (
				<ScreencastLinks links={links} />
			)}
		</section>
	);
}

function ScreencastLinks({ links }: { links: ScreencastView[] }) {
	return (
		<ul className="flex flex-col divide-y rounded-xl border">
			{links.map((link, i) => (
				<li key={link.id}>
					<a
						href={link.url}
						target="_blank"
						rel="noopener noreferrer"
						className="flex items-center gap-3 p-3 outline-none hover:bg-accent/50 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset"
					>
						<Film
							className="size-4 shrink-0 text-muted-foreground"
							aria-hidden="true"
						/>
						<span className="min-w-0 flex-1">
							<span className="block truncate text-sm font-medium">
								{screencastLabel(link, i)}
							</span>
							<span className="block truncate text-xs text-muted-foreground">
								{new URL(link.url).hostname}
							</span>
						</span>
						<span className="flex items-center gap-1 text-xs text-muted-foreground">
							Open in Drive
							<ExternalLink className="size-3.5" aria-hidden="true" />
							<span className="sr-only">(opens in a new tab)</span>
						</span>
					</a>
				</li>
			))}
		</ul>
	);
}
