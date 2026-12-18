import { useRouter } from "@tanstack/react-router";
import { AudioLines, Download, Film } from "lucide-react";
import { lazy, Suspense, useEffect, useState } from "react";
import { ErrorNote } from "#/components/error-note";
import { Badge } from "#/components/ui/badge";
import { Button } from "#/components/ui/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "#/components/ui/card";
import { Spinner } from "#/components/ui/spinner";
import { ToggleGroup, ToggleGroupItem } from "#/components/ui/toggle-group";
import { FormError } from "#/features/admin/admin-ui";
import { useAction } from "#/lib/use-action";
import type { FormatId } from "#/render/types";
import type { RenderView } from "#/server/db/campaign-renders.server";
import { AeExportButton } from "./ae-export-button";
import type { LoadedPage } from "./campaign-page";
import { addSoundFn, startRendersFn } from "./campaigns.functions";
import { ChannelChoice } from "./channel-choice";
import type { WorkingState } from "./video-editor";

// The player and templates are heavy; they load with the working area.
const VideoEditor = lazy(() => import("./video-editor"));

const FORMATS: Record<
	RenderView["formatId"],
	{ label: string; short: string; size: string; aspect: string }
> = {
	square: {
		label: "Square",
		short: "Square",
		size: "1080×1080",
		aspect: "1 / 1",
	},
	portrait: {
		label: "Portrait 4:5",
		short: "4:5",
		size: "1080×1350",
		aspect: "4 / 5",
	},
	landscape: {
		label: "Landscape (legacy)",
		short: "1200×628",
		size: "1200×628",
		aspect: "1200 / 628",
	},
	reels: {
		label: "Reels",
		short: "Reels",
		size: "1080×1920",
		aspect: "9 / 16",
	},
	stories: {
		label: "Stories",
		short: "Stories",
		size: "1080×1920",
		aspect: "9 / 16",
	},
	youtube: {
		label: "YouTube",
		short: "YouTube 16:9",
		size: "1920×1080",
		aspect: "16 / 9",
	},
};

const RENDER_STATUS = {
	queued: "Waiting",
	rendering: "Rendering",
	done: "Ready",
	failed: "Failed",
} as const;

/**
 * The campaign's main working area (owner, 2026-10-23): the videos play
 * from the renderer's own template, open from the start. People adjust
 * them here, pick the version and formats, render them and export them to
 * After Effects; the finished videos list below.
 */
export function WorkingArea({ page }: { page: LoadedPage }) {
	const { campaign, jobs, setup } = page;
	const ready = jobs.some(
		(j) => j.kind === "hook_clip" && j.aspect === "tall" && j.selected,
	);
	return (
		<Card>
			<CardHeader>
				<CardTitle>Video</CardTitle>
				{!ready && (
					<CardDescription>
						The videos play here once an animated take of the hook is picked.
					</CardDescription>
				)}
			</CardHeader>
			<CardContent className="flex flex-col gap-6">
				{ready && (
					<Suspense
						fallback={
							<p className="flex items-center gap-2 text-sm text-muted-foreground">
								<Spinner /> Loading the preview…
							</p>
						}
					>
						<VideoEditor
							campaignId={campaign.id}
							revision={campaign.revision}
							saved={campaign.renderSettings}
							original={{
								headline: campaign.script?.hook.headline ?? ["", ""],
								packshot: campaign.script?.packshot.headline ?? ["", ""],
							}}
							channel={campaign.version}
							psmm={page.offerAllowed}
							offer={page.staticOffer}
							offerLayout={page.offerLayout}
							offerLayouts={page.offerLayouts}
							gameLogos={page.gameLogos}
							gameLogoId={page.gameLogoId}
							disclaimer={page.disclaimer}
							slots={page.slots}
							isAdmin={page.isAdmin}
							gameplay={page.gameplay}
							videos={page.manifest?.motion ?? []}
							sound={page.sound}
							soundAvailable={setup.sound}
							toolbar={
								<ChannelChoice
									id="working-version"
									campaignId={campaign.id}
									channel={campaign.version}
									chosen={campaign.channelChosen}
									pgm={campaign.pgm}
									shownAsPicked
									inline
								/>
							}
							actions={(state) => <RenderControls page={page} state={state} />}
						/>
					</Suspense>
				)}
				<Videos page={page} />
			</CardContent>
		</Card>
	);
}

/**
 * Render videos and Export to After Effects, under the player. The render
 * sends what the working area shows: its version, the formats ticked here,
 * and the placement, copy and offer as they stand, saved or not.
 */
function RenderControls({
	page,
	state,
}: {
	page: LoadedPage;
	state: WorkingState;
}) {
	const { campaign, renders, setup } = page;
	const start = useAction(startRendersFn, { success: "Rendering started" });
	const busy = renders.filter(
		(r) =>
			(r.status === "queued" || r.status === "rendering") &&
			r.channel === campaign.version,
	);
	// A format on its way can't be started again; the others can (owner,
	// 2026-10-26: a failed Stories waited for Reels to finish).
	const making = new Set(busy.map((r) => r.formatId));
	// Every format the preview offers, until someone unticks one.
	const [picked, setPicked] = useState<FormatId[] | null>(null);
	const formats = (picked ?? state.formats).filter(
		(f) => state.formats.includes(f) && !making.has(f),
	);
	const blocker = !setup.render
		? "Rendering isn't set up yet: the render Worker needs to be deployed and bound."
		: !page.hasDisclaimer
			? "This market has no approved disclaimer for this version yet. An admin adds one under Compliance."
			: null;

	return (
		<div className="flex flex-col gap-2">
			<div className="flex flex-wrap items-center gap-2">
				<ToggleGroup
					type="multiple"
					variant="outline"
					size="sm"
					aria-label="Formats to render"
					className="flex-wrap"
					value={formats}
					onValueChange={(v) => setPicked(v as FormatId[])}
				>
					{state.formats.map((id) => (
						<ToggleGroupItem
							key={id}
							value={id}
							disabled={making.has(id)}
							title={`Render ${FORMATS[id].short}`}
						>
							{FORMATS[id].short}
							{making.has(id) && <Spinner data-icon="inline-end" />}
						</ToggleGroupItem>
					))}
				</ToggleGroup>
				<Button
					disabled={
						Boolean(blocker) ||
						start.pending ||
						formats.length === 0 ||
						state.soundBusy
					}
					onClick={() =>
						void start.run({
							id: campaign.id,
							revision: campaign.revision,
							channel: campaign.version,
							formats,
							settings: state.settings,
							offer: state.offer,
						})
					}
				>
					{start.pending ? (
						<Spinner data-icon="inline-start" />
					) : (
						<Film data-icon="inline-start" />
					)}
					{formats.length === 0 && busy.length > 0
						? `Rendering ${busy.length === 1 ? "1 format" : `${busy.length} formats`}…`
						: state.soundBusy
							? "Waiting for the sound…"
							: "Render videos"}
				</Button>
				<AeExportButton campaignId={campaign.id} prepare={state.save} />
			</div>
			<FormError error={start.error} />
			{blocker && <p className="text-sm text-muted-foreground">{blocker}</p>}
			{!blocker && formats.length === 0 && busy.length === 0 && (
				<p className="text-sm text-muted-foreground">
					Tick at least one format to render.
				</p>
			)}
		</div>
	);
}

/** The finished videos, latest per version: watch and download. */
function Videos({ page }: { page: LoadedPage }) {
	const { campaign, renders, sound } = page;
	const router = useRouter();
	const addSound = useAction(addSoundFn, {
		success: "Adding the sound to the videos",
	});
	// Videos made before the sound (or while it was off) get it laid on,
	// their picture untouched.
	const silent = renders.filter((r) => r.status === "done" && !r.sound);
	const soundReady =
		!sound.off && !sound.making && (sound.music.ready || sound.fx.length > 0);
	const active = renders.some(
		(r) => r.status === "queued" || r.status === "rendering",
	);
	// The render Worker updates the rows; refresh while it works.
	useEffect(() => {
		if (!active) return;
		const timer = window.setInterval(() => void router.invalidate(), 5000);
		return () => window.clearInterval(timer);
	}, [active, router]);

	// The version shown first; the others' videos stay below it.
	const groups = [
		campaign.version,
		...(["osmm", "psmm", "pgm"] as const).filter((v) => v !== campaign.version),
	]
		.map((channel) => ({
			channel,
			rows: renders.filter((r) => r.channel === channel),
		}))
		.filter((g) => g.rows.length > 0);
	if (groups.length === 0) return null;

	return (
		<div className="flex flex-col gap-4">
			{silent.length > 0 && soundReady && (
				<div className="flex flex-col gap-2 rounded-lg border p-3">
					<div className="flex flex-wrap items-center gap-3">
						<p className="min-w-0 flex-1 text-sm">
							{silent.length === 1
								? "1 video has no sound yet."
								: `${silent.length} videos have no sound yet.`}{" "}
							<span className="text-muted-foreground">
								The sound is added to them as they are; the picture doesn't
								change.
							</span>
						</p>
						<Button
							size="sm"
							variant="outline"
							disabled={addSound.pending}
							onClick={() =>
								void addSound.run({
									id: campaign.id,
									renderIds: silent.map((r) => r.id),
								})
							}
						>
							{addSound.pending ? (
								<Spinner data-icon="inline-start" />
							) : (
								<AudioLines data-icon="inline-start" />
							)}
							Add sound
						</Button>
					</div>
					<FormError error={addSound.error} />
				</div>
			)}
			{groups.map((group) => (
				<section
					key={group.channel}
					aria-label={`${group.channel.toUpperCase()} videos`}
					className="flex flex-col gap-2"
				>
					<h3 className="text-sm font-medium">
						{group.channel.toUpperCase()} videos
					</h3>
					<ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
						{group.rows.map((r) => {
							const format = FORMATS[r.formatId];
							return (
								<li key={r.id} className="flex flex-col gap-2">
									<div
										className="flex w-full items-center justify-center overflow-hidden rounded-md bg-muted"
										style={{ aspectRatio: format.aspect }}
									>
										{r.mediaUrl ? (
											// biome-ignore lint/a11y/useMediaCaption: the ad's words are on screen; its sound is music and effects
											<video
												// Start at the first second so the card shows a frame.
												src={`${r.mediaUrl}#t=1`}
												controls
												playsInline
												preload="metadata"
												aria-label={`${format.label} video`}
												className="size-full object-contain"
											/>
										) : (
											<Film
												aria-hidden
												className="size-6 text-muted-foreground"
											/>
										)}
									</div>
									<div className="flex items-center justify-between gap-2">
										<p className="truncate text-sm">
											{format.label}{" "}
											<span className="text-muted-foreground">
												{format.size}
											</span>
										</p>
										{r.status !== "done" && (
											<Badge
												variant={
													r.status === "failed" ? "destructive" : "secondary"
												}
											>
												{r.status === "rendering" && (
													<Spinner data-icon="inline-start" />
												)}
												{RENDER_STATUS[r.status]}
												{r.status === "rendering" && r.progress != null
													? ` ${Math.round(r.progress * 100)}%`
													: null}
											</Badge>
										)}
									</div>
									{r.status === "failed" && <ErrorNote message={r.error} />}
									{r.downloadUrl && (
										<Button variant="outline" size="sm" asChild>
											<a href={r.downloadUrl} download>
												<Download data-icon="inline-start" />
												MP4
												{r.byteSize
													? ` (${(r.byteSize / 1024 / 1024).toFixed(1)} MB)`
													: ""}
											</a>
										</Button>
									)}
								</li>
							);
						})}
					</ul>
				</section>
			))}
		</div>
	);
}
