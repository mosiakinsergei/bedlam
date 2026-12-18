import { getRouteApi, Link, useNavigate } from "@tanstack/react-router";
import {
	Progress,
	ProgressIndicator,
	ProgressLabel,
	ProgressTrack,
	ProgressValue,
} from "@ui-sdk/react/progress";
import { Plus, Scaling } from "lucide-react";
import { useRef, useState } from "react";
import { FileDrop } from "#/components/file-drop";
import { Button } from "#/components/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	DialogTrigger,
} from "#/components/ui/dialog";
import {
	Empty,
	EmptyContent,
	EmptyDescription,
	EmptyHeader,
	EmptyMedia,
	EmptyTitle,
} from "#/components/ui/empty";
import {
	Field,
	FieldDescription,
	FieldGroup,
	FieldLabel,
} from "#/components/ui/field";
import { Spinner } from "#/components/ui/spinner";
import { FormError, PageHeader } from "#/features/admin/admin-ui";
import { formatBytes } from "#/features/assets/files";
import { uploadInParts } from "#/features/motion/upload-client";
import { videoMeta } from "#/features/motion/video-meta";
import { type ActionFailure, postFile } from "#/lib/use-action";
import { GamePicker } from "./game-picker";

const routeApi = getRouteApi("/_app/resizer/");

/**
 * Every resize, newest first, and New resize: a designer's finished 9:16
 * design made into every size for the brands and markets they add.
 */
export function ResizerIndex() {
	const resizes = routeApi.useLoaderData();
	return (
		<div className="flex flex-col gap-6 p-4 md:p-6">
			<PageHeader
				title="Resizer"
				description="Upload a finished 9:16 still or video without logos, copy or disclaimers. Pick brands and markets, type the copy, and get every size."
				actions={<NewResize />}
			/>
			{resizes.length === 0 ? (
				<Empty className="border">
					<EmptyHeader>
						<EmptyMedia variant="icon">
							<Scaling />
						</EmptyMedia>
						<EmptyTitle>No resizes yet</EmptyTitle>
						<EmptyDescription>
							Start with a 9:16 still or video. Brand logos, copy and
							disclaimers are added here.
						</EmptyDescription>
					</EmptyHeader>
					<EmptyContent>
						<NewResize />
					</EmptyContent>
				</Empty>
			) : (
				<ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
					{resizes.map((r) => (
						<li key={r.id}>
							<Link
								to="/resizer/$resizeId"
								params={{ resizeId: r.id }}
								className="group flex flex-col gap-2 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring"
							>
								<span className="flex aspect-[9/16] items-center justify-center overflow-hidden rounded-lg border bg-[repeating-conic-gradient(var(--muted)_0_25%,transparent_0_50%)] bg-[length:12px_12px]">
									{r.kind === "video" ? (
										<video
											src={r.previewUrl}
											muted
											preload="metadata"
											className="size-full object-contain"
										/>
									) : (
										<img
											src={r.previewUrl}
											alt=""
											loading="lazy"
											className="size-full object-contain"
										/>
									)}
								</span>
								<span className="min-w-0">
									<span className="block truncate text-sm font-medium group-hover:underline">
										{r.name}
									</span>
									<span className="block truncate text-xs text-muted-foreground">
										{[
											r.game?.name,
											r.exports === 1 ? "1 export" : `${r.exports} exports`,
											r.files ? `${r.files} files` : null,
										]
											.filter(Boolean)
											.join(" · ")}
									</span>
								</span>
							</Link>
						</li>
					))}
				</ul>
			)}
		</div>
	);
}

const DESIGN_TYPES = [
	"image/png",
	"image/jpeg",
	"image/webp",
	"video/mp4",
	"video/webm",
	".mp4",
	".m4v",
	".webm",
];

const isVideo = (file: File) =>
	/^video\//.test(file.type) || /\.(mp4|m4v|webm|mov)$/i.test(file.name);

/**
 * The upload: the design and, optionally, the game it is for. A still goes
 * in one request; a video in parts, with its size and length read here.
 */
function NewResize() {
	const navigate = useNavigate();
	const [open, setOpen] = useState(false);
	const [file, setFile] = useState<File | null>(null);
	const [gameId, setGameId] = useState<string | null>(null);
	const [pending, setPending] = useState(false);
	const [progress, setProgress] = useState<number | null>(null);
	const [error, setError] = useState<ActionFailure | null>(null);
	const stop = useRef(new AbortController());

	const upload = async (picked: File) => {
		if (!isVideo(picked)) return postFile("/api/resizes", picked, { gameId });
		const meta = await videoMeta(picked);
		if (!meta)
			return {
				ok: false as const,
				code: "validation" as const,
				message: `${picked.name}: this browser can't play it. Export it as MP4 (H.264) or WebM.`,
			};
		setProgress(0);
		return uploadInParts(
			"/api/resize-uploads",
			{
				filename: picked.name,
				byteSize: picked.size,
				gameId,
				width: meta.width,
				height: meta.height,
				durationMs: Math.round(meta.duration * 1000),
			},
			(uploadId) => `/api/resize-uploads/${encodeURIComponent(uploadId)}`,
			picked,
			setProgress,
			stop.current.signal,
		);
	};

	const submit = async () => {
		if (!file) return;
		setPending(true);
		setError(null);
		stop.current = new AbortController();
		const result = await upload(file);
		setPending(false);
		setProgress(null);
		if (!result.ok) {
			setError({ code: result.code, message: result.message });
			return;
		}
		const { id } = result.value as { id: string };
		setOpen(false);
		await navigate({ to: "/resizer/$resizeId", params: { resizeId: id } });
	};

	return (
		<Dialog
			open={open}
			onOpenChange={(next) => {
				// Closing mid-upload would leave it running out of sight.
				if (pending) return;
				setOpen(next);
				if (!next) {
					setFile(null);
					setGameId(null);
					setError(null);
				}
			}}
		>
			<DialogTrigger asChild>
				<Button>
					<Plus data-icon="inline-start" />
					New resize
				</Button>
			</DialogTrigger>
			<DialogContent>
				<DialogHeader>
					<DialogTitle>New resize</DialogTitle>
					<DialogDescription>
						The design alone: no brand logos, copy or disclaimers. They are
						added for each brand and market.
					</DialogDescription>
				</DialogHeader>
				<form
					onSubmit={(e) => {
						e.preventDefault();
						void submit();
					}}
				>
					<FieldGroup>
						<Field data-invalid={error ? true : undefined}>
							<FieldLabel id="resize-file-label">Design</FieldLabel>
							<FileDrop
								accept={DESIGN_TYPES}
								disabled={pending}
								title={
									file
										? `${file.name} · ${formatBytes(file.size)}`
										: "Drop the design here"
								}
								hint="A PNG, JPEG or WebP still, or an MP4 (H.264) or WebM video, ideally 1080×1920 (9:16). A video keeps its own sound."
								browseLabel={file ? "Choose another design" : "Choose a design"}
								onFiles={([picked]) => {
									setError(null);
									setFile(picked);
								}}
								className="p-4"
							/>
						</Field>
						<Field>
							<FieldLabel htmlFor="resize-game">Game (optional)</FieldLabel>
							<GamePicker
								id="resize-game"
								value={gameId}
								onChange={setGameId}
								disabled={pending}
							/>
							<FieldDescription>
								Only to say what it is for and to offer its logo. The game
								needn't have assets in the library.
							</FieldDescription>
						</Field>
						{progress !== null && (
							<Progress value={progress * 100}>
								<ProgressLabel>Uploading the video</ProgressLabel>
								<ProgressValue />
								<ProgressTrack>
									<ProgressIndicator />
								</ProgressTrack>
							</Progress>
						)}
						<FormError error={error} />
					</FieldGroup>
					<DialogFooter className="mt-6">
						{pending && progress !== null && (
							<Button
								type="button"
								variant="outline"
								onClick={() => stop.current.abort()}
							>
								Cancel upload
							</Button>
						)}
						<Button type="submit" disabled={!file || pending}>
							{pending && <Spinner data-icon="inline-start" />}
							{pending ? "Uploading" : "Upload"}
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
