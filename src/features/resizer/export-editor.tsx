import type { PlayerRef } from "@remotion/player";
import {
	ChevronDown,
	EyeOff,
	RotateCcw,
	TriangleAlert,
	Wand2,
} from "lucide-react";
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { Alert, AlertDescription, AlertTitle } from "#/components/ui/alert";
import { Button } from "#/components/ui/button";
import {
	Collapsible,
	CollapsibleContent,
	CollapsibleTrigger,
} from "#/components/ui/collapsible";
import {
	Field,
	FieldDescription,
	FieldGroup,
	FieldLabel,
	FieldLegend,
	FieldSet,
} from "#/components/ui/field";
import { Input } from "#/components/ui/input";
import { Skeleton } from "#/components/ui/skeleton";
import { Slider } from "#/components/ui/slider";
import { Spinner } from "#/components/ui/spinner";
import { Switch } from "#/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "#/components/ui/toggle-group";
import { FormError } from "#/features/admin/admin-ui";
import type { Channel } from "#/features/automation/formats";
import {
	useAutosaved,
	useCampaignAutosave,
} from "#/features/campaigns/autosave";
import { DisclaimerPicker } from "#/features/campaigns/disclaimer-picker";
import {
	DragHint,
	SaveState,
	SelectionCard,
} from "#/features/campaigns/editor-parts";
import { offerFieldsFor } from "#/features/campaigns/offer-editor";
import { OfferLayoutPicker } from "#/features/campaigns/offer-sample";
import { measureStatic } from "#/features/campaigns/preview-measure";
import {
	type CopyLines,
	EMPTY_OFFER,
	type LogoVersion,
	type OfferInput,
	offerForBrand,
	offerLayoutFor,
	staticTweaksFor,
} from "#/features/campaigns/static";
import type { CanvasElement } from "#/features/campaigns/static-canvas";
import {
	MOVES,
	OWN_KEYS,
	OWN_LABELS,
	PLACE_KEYS,
	SIZES,
	useStaticPlacement,
} from "#/features/campaigns/static-placement";
import { briefError } from "#/lib/friendly-error";
import { describeError, useAction } from "#/lib/use-action";
import {
	artPlacement,
	artWindow,
	leavesGaps,
	PANEL,
	STATIC_TWEAKS,
	type StaticProps,
	type StaticTweakKey,
} from "#/render/static";
import { type FormatId, FPS, type RenderImage } from "#/render/types";
import type { VideoJobView } from "#/server/db/resize-video-jobs.server";
import type { ExportView } from "#/server/db/resizes.server";
import { Playback } from "./copy-timeline";
import {
	expandResizeFormatFn,
	getExportPreviewFn,
	saveExportCopyFn,
	saveResizeLayoutFn,
	setExportDisclaimerFn,
	setExportFormatsFn,
} from "./resizer.functions";
import {
	type BlockWords,
	type ExportCopy,
	type ExportFormatId,
	panelFor,
	RESIZE_FORMATS,
	type ResizeLayout,
	type TextBlock,
} from "./schemas";
import {
	addBlockAt,
	applyBlockPlace,
	blockLabel,
	blocksOf,
	blockTweaks,
	defaultStyle,
	withBlockPlace,
	wordsOf,
} from "./text-blocks";
import { TextBlocksPanel } from "./text-blocks-panel";
import { VideoExpand } from "./video-expand";
import {
	outputSize,
	placeSource,
	sourceOnCanvas,
	sourceRect,
} from "./video-models";

const StaticCanvas = lazy(() => import("#/features/campaigns/static-canvas"));

export const FORMAT_LABELS: Record<FormatId, string> = {
	reels: "Reels",
	stories: "Stories",
	portrait: "4:5",
	square: "1:1",
	landscape: "1200×628 (legacy)",
	youtube: "YouTube 16:9",
};

/** Formats a video model can paint the 9:16 upload out to. */
const EXTENDS = ["portrait", "square", "youtube"] as const;
const extendable = (f: FormatId): f is (typeof EXTENDS)[number] =>
	(EXTENDS as readonly FormatId[]).includes(f);

const LABELS: Record<CanvasElement, string> = {
	logo: "Brand logo",
	gameLogo: "Game logo",
	copy: "Copy",
	art: "Design",
	win: "Win amount",
};

type Preview = {
	formats: Partial<Record<FormatId, StaticProps>>;
	logos: Partial<Record<LogoVersion, RenderImage>>;
	disclaimers: Record<string, StaticProps["disclaimer"]>;
	/** YouTube's: PGM's own text per variant, else OSMM's. */
	pgmDisclaimers: Record<string, StaticProps["disclaimer"]>;
	aiLabel: RenderImage | null;
};

const REVISION = { routeId: "/_app/resizer/$resizeId", record: "resize" };

/**
 * One export on the live ad: its brand, market and channel, its own copy,
 * and the channel's layout, which every export of that channel shares.
 * Places and sizes belong to the format on screen, as in the static
 * campaign editor; changes save themselves.
 */
export function ExportEditor({
	resizeId,
	revision,
	exp,
	savedLayout,
	canEdit,
	aiReady,
	video,
	upload,
	videoJobs,
	aiLabelUploaded,
	previewKey,
	exportsInChannel,
	onSaver,
	onHideGameLogo,
}: {
	resizeId: string;
	revision: number;
	exp: ExportView;
	savedLayout: ResizeLayout;
	canEdit: boolean;
	aiReady: boolean;
	/** A video resize: its length. Null for a still. */
	video: { seconds: number } | null;
	/** The upload's pixel size, as read when it came in. */
	upload: { width: number; height: number } | null;
	/** A video's painted-out versions, every format's. */
	videoJobs: VideoJobView[];
	aiLabelUploaded: boolean;
	/** Changes when something the preview is built from changes on the server. */
	previewKey: string;
	/** How many exports share this channel's layout. */
	exportsInChannel: number;
	/** Hands the page a way to save what isn't saved yet (before making files). */
	onSaver: (save: () => Promise<boolean>) => void;
	/** Switches the game logo off on every ad (the Game card switches it back on). */
	onHideGameLogo?: () => void;
}) {
	const channel: Channel = exp.channel;
	const formats = exp.formats;
	const layoutSave = useCampaignAutosave(revision, REVISION);
	const [layout, setLayout, flushLayout] = useAutosaved<ResizeLayout>({
		saved: savedLayout,
		canSave: () => canEdit,
		save: async (next) => {
			let ok = false;
			await layoutSave.run(async (rev) => {
				const result = await saveResizeLayoutFn({
					data: { id: resizeId, revision: rev, channel, layout: next },
				});
				ok = result.ok;
				return result;
			});
			return ok;
		},
	});
	// The copy has no revision of its own: the export is its own record.
	const copySave = useCampaignAutosave(0, REVISION);
	const [copy, setCopy, flushCopy] = useAutosaved<ExportCopy>({
		saved: exp.copy,
		canSave: () => canEdit,
		save: async (next) => {
			let ok = false;
			await copySave.run(async () => {
				const result = await saveExportCopyFn({
					data: { id: exp.id, copy: next },
				});
				ok = result.ok;
				return result;
			});
			return ok;
		},
	});
	const saveAll = async () => {
		flushLayout();
		flushCopy();
		const [a, b] = await Promise.all([layoutSave.idle(), copySave.idle()]);
		return a && b;
	};
	const saveRef = useRef(saveAll);
	saveRef.current = saveAll;
	useEffect(() => onSaver(() => saveRef.current()), [onSaver]);

	const status =
		layoutSave.status === "failed" || copySave.status === "failed"
			? "failed"
			: layoutSave.status === "saving" || copySave.status === "saving"
				? "saving"
				: "saved";
	useEffect(() => {
		if (status !== "saving") return;
		const warn = (e: BeforeUnloadEvent) => e.preventDefault();
		window.addEventListener("beforeunload", warn);
		return () => window.removeEventListener("beforeunload", warn);
	}, [status]);

	const [format, setFormat] = useState<FormatId>(formats[0] ?? "reels");
	// A size switched off picks the first one left.
	useEffect(() => {
		if (!formats.includes(format)) setFormat(formats[0] ?? "reels");
	}, [formats, format]);
	const sizes = useAction(setExportFormatsFn);
	const [showSafe, setShowSafe] = useState(true);
	const [selected, setSelected] = useState<CanvasElement | null>(null);
	const [preview, setPreview] = useState<Preview | null>(null);
	const [loadError, setLoadError] = useState<string | null>(null);
	const copyInput = useRef<HTMLInputElement>(null);

	// Built again when the export, its painted-out art or the game logo changes.
	// biome-ignore lint/correctness/useExhaustiveDependencies: previewKey stands for the server's state
	useEffect(() => {
		let live = true;
		setLoadError(null);
		getExportPreviewFn({ data: { id: exp.id } })
			.then(async (result) => {
				if (!result.ok) throw new Error(result.message);
				const { formats, logos, disclaimers, pgmDisclaimers, aiLabel, trim } =
					result.value;
				const measured: Preview = {
					formats: {},
					logos: {},
					disclaimers: {},
					pgmDisclaimers: {},
					aiLabel: null,
				};
				for (const f of formats)
					measured.formats[f.formatId] = await measureStatic(f.props, trim);
				const sample = formats[0]?.props;
				if (sample) {
					for (const [version, logo] of Object.entries(logos))
						measured.logos[version as LogoVersion] = (
							await measureStatic(
								{ ...sample, brand: { ...sample.brand, logo } },
								trim,
							)
						).brand.logo;
					for (const [variant, d] of Object.entries(disclaimers))
						measured.disclaimers[variant] = (
							await measureStatic({ ...sample, disclaimer: d }, trim)
						).disclaimer;
					for (const [variant, d] of Object.entries(pgmDisclaimers))
						measured.pgmDisclaimers[variant] = (
							await measureStatic({ ...sample, disclaimer: d }, trim)
						).disclaimer;
					measured.aiLabel = (
						await measureStatic({ ...sample, aiLabel }, trim)
					).aiLabel;
				}
				if (live) setPreview(measured);
			})
			.catch((cause) => live && setLoadError(briefError(describeError(cause))));
		return () => {
			live = false;
		};
	}, [exp.id, previewKey, exp.formats.join()]);

	const withOffer = exp.offerAllowed;
	// A PSMM still's look: the offer by the market's rules unless chosen.
	const stillOffer =
		channel === "psmm" &&
		(copy.style ?? (withOffer ? "offer" : "copy")) === "offer";
	const base = preview?.formats[format];

	const playerRef = useRef<PlayerRef>(null);
	// A video's texts: the channel's blocks, this export's words in them.
	const seconds = video?.seconds ?? 0;
	const blocks = video ? blocksOf(layout, channel, withOffer, seconds) : [];
	const [blockId, setBlockId] = useState<string | null>(blocks[0]?.id ?? null);
	const block = blocks.find((b) => b.id === blockId) ?? blocks[0] ?? null;
	const setBlocks = (change: (list: TextBlock[]) => TextBlock[]) =>
		setLayout((s) => ({
			...s,
			textBlocks: change(blocksOf(s, channel, withOffer, seconds)),
		}));
	const setWords = (id: string, change: (w: BlockWords) => BlockWords) =>
		setCopy((c) => ({
			...c,
			blocks: { ...c.blocks, [id]: change(wordsOf(c, id)) },
		}));
	const addText = () => {
		const at =
			Math.round(((playerRef.current?.getCurrentFrame() ?? 0) / FPS) * 10) / 10;
		const id = crypto.randomUUID().slice(0, 8);
		setBlocks((list) =>
			addBlockAt(list, at, defaultStyle(channel, withOffer), id),
		);
		setBlockId(id);
	};
	const spinsIcon =
		(
			base as { texts?: { offer: StaticProps["offer"] }[] } | undefined
		)?.texts?.find((t) => t.offer?.icon)?.offer?.icon ?? null;
	const side = layout.panel?.side;
	const panelWidth = layout.panel?.width;
	const sidePanel = useMemo(
		() => panelFor({ panel: { side, width: panelWidth } }, format),
		[side, panelWidth, format],
	);
	const props = useMemo<StaticProps | null>(() => {
		if (!base || !preview) return null;
		const logo = layout.logo ? preview.logos[layout.logo] : undefined;
		const pool =
			format === "youtube" ? preview.pgmDisclaimers : preview.disclaimers;
		const disclaimer =
			pool[exp.disclaimerVariant ?? "default"] ?? Object.values(pool)[0];
		return {
			...base,
			brand: logo ? { ...base.brand, logo } : base.brand,
			disclaimer: disclaimer
				? { ...disclaimer, badgeScale: base.disclaimer.badgeScale }
				: base.disclaimer,
			copy: stillOffer ? ["", ""] : (copy.lines ?? ["", ""]),
			offer:
				stillOffer && copy.offer
					? {
							text: offerForBrand(copy.offer, exp.offerLayouts),
							layout: offerLayoutFor(copy.offerLayout, exp.offerLayouts),
							icon: base.offer?.icon ?? null,
						}
					: null,
			win: null,
			aiLabel: exp.aiLabel ? preview.aiLabel : null,
			tweaks: staticTweaksFor(layout, format),
			// YouTube's side panel, in the brand's colour (from its kit).
			panel: sidePanel
				? { ...sidePanel, color: base.panel?.color ?? PANEL.color }
				: null,
			...(video && {
				video,
				copy: ["", ""] as [string, string],
				offer: null,
				texts: blocksOf(layout, channel, withOffer, video.seconds).map((b) => {
					const words = wordsOf(copy, b.id);
					const offer = channel === "psmm" && b.style === "offer";
					return {
						id: b.id,
						copy: (offer ? ["", ""] : (words.lines ?? ["", ""])) as [
							string,
							string,
						],
						offer:
							offer && words.offer
								? {
										text: offerForBrand(words.offer, exp.offerLayouts),
										layout: offerLayoutFor(words.offerLayout, exp.offerLayouts),
										icon: spinsIcon,
									}
								: null,
						tweaks: blockTweaks(b, format),
						timing: {
							in: b.in,
							out: b.out,
							inAnim: b.inAnim,
							outAnim: b.outAnim,
						},
					};
				}),
			}),
		};
	}, [
		base,
		preview,
		layout,
		copy,
		withOffer,
		stillOffer,
		format,
		exp,
		video,
		channel,
		spinsIcon,
		sidePanel,
	]);

	const shown = (element: CanvasElement) =>
		element === "gameLogo"
			? Boolean(props?.gameLogo)
			: element === "win"
				? false
				: element === "logo"
					? props?.format.brandLogo !== false
					: true;
	const selectedShown = selected && props && shown(selected) ? selected : null;

	// In a video the copy handle is the selected text block: its place is
	// read from and written back to the block.
	const placement = useStaticPlacement({
		settings: video && block ? withBlockPlace(layout, block, format) : layout,
		setSettings: (change) =>
			setLayout((s) => {
				if (!video || !block) return change(s);
				const list = blocksOf(s, channel, withOffer, seconds);
				const current = list.find((b) => b.id === block.id) ?? block;
				return applyBlockPlace(
					s,
					change(withBlockPlace(s, current, format)),
					current.id,
					format,
					list,
				);
			}),
		format,
		formats,
	});
	const { current, setValue, resetKeys, backToPick } = placement;

	const expand = useAction(expandResizeFormatFn, {
		success: "The design is expanded",
	});
	const [expanding, setExpanding] = useState(false);
	// What the design has to cover: the format, or beside YouTube's panel
	// the side the panel leaves.
	const room = props ? artWindow(props.format, props.panel) : null;
	const gaps =
		props !== null &&
		room !== null &&
		leavesGaps(
			artPlacement(props.art, props.format, props.tweaks, room),
			props.format,
			room,
		);
	const fitted = Boolean(layout.formatArt?.[format]);
	// Beside YouTube's panel a 9:16 design keeps only part of its height:
	// fitting the whole design leaves a little at its sides for the AI.
	const cropped =
		props !== null &&
		format === "youtube" &&
		!layout.formatVideo?.youtube &&
		!fitted &&
		!gaps &&
		props.art.width > 0 &&
		props.art.height > 0 &&
		props.art.width / props.art.height < 1;
	/**
	 * Switching what a format shows (a painted-out video or the upload)
	 * keeps the upload where the person put it. Nothing to keep when the
	 * upload just covers the format, as it starts.
	 */
	const keepPlace = (next: VideoJobView | null, shown: VideoJobView | null) => {
		if (!props || !upload || !room) return {};
		const tweaks = staticTweaksFor(layout, format);
		if (
			!shown &&
			!leavesGaps(
				artPlacement(props.art, props.format, tweaks, room),
				props.format,
				room,
			)
		)
			return {};
		// Measured inside the art's room (the picture side beside a panel).
		const within = { width: room[2], height: room[3] };
		const target = sourceOnCanvas(
			props.art,
			within,
			tweaks,
			shown ? sourceRect(upload, shown.aspect) : [0, 0, 1, 1],
		);
		const [w, h] = next
			? outputSize(next.aspect)
			: [upload.width, upload.height];
		return placeSource(
			{ width: w, height: h },
			within,
			next ? sourceRect(upload, next.aspect) : [0, 0, 1, 1],
			target,
		);
	};
	const fitWhole = () => {
		if (!props || !room) return;
		const [, , W, H] = room;
		const { width: w, height: h } = props.art;
		setValue("artScale", Math.min(W / w, H / h) / Math.max(W / w, H / h));
		setValue("artX", 0);
		setValue("artY", 0);
	};
	const expandArt = async () => {
		setExpanding(true);
		try {
			// It paints out the design as placed, so the placement is saved first.
			flushLayout();
			if (await layoutSave.idle())
				await expand.run({
					id: resizeId,
					channel,
					format: format as
						| "reels"
						| "stories"
						| "portrait"
						| "square"
						| "youtube",
				});
		} finally {
			setExpanding(false);
		}
	};

	const slider = (
		key: StaticTweakKey,
		label: string = STATIC_TWEAKS[key].label,
	) => {
		const t = STATIC_TWEAKS[key];
		const value = current(key);
		return (
			<Field key={key}>
				<div className="flex items-center justify-between gap-2">
					<FieldLabel id={`resize-${key}`}>{label}</FieldLabel>
					<span className="text-sm tabular-nums text-muted-foreground">
						{Math.round(value * 100)}%
					</span>
				</div>
				<Slider
					aria-labelledby={`resize-${key}`}
					min={t.min}
					max={t.max}
					step={t.step}
					value={[value]}
					disabled={!canEdit}
					onValueChange={([v]) => setValue(key, v)}
				/>
			</Field>
		);
	};

	const setOfferPart = (key: keyof OfferInput, value: string) =>
		setCopy((c) => ({
			...c,
			offer: { ...(c.offer ?? EMPTY_OFFER), [key]: value },
		}));
	const setLine = (i: 0 | 1, value: string) =>
		setCopy((c) => {
			const next = [...(c.lines ?? ["", ""])] as CopyLines;
			next[i] = value;
			return { ...c, lines: next };
		});
	const copyName = stillOffer ? "Welcome offer" : "Copy";
	const channelName = channel.toUpperCase();
	// Painted-out art and video are shared by every export making the size.
	const sharedBy = format === "youtube" ? "YouTube" : channelName;
	const labelFor = (element: CanvasElement) =>
		element === "copy"
			? video && block
				? blockLabel(blocks, block.id)
				: copyName
			: LABELS[element];

	return (
		<div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_21rem]">
			<div className="flex min-w-0 flex-col gap-3 lg:sticky lg:top-[4.5rem] lg:max-h-[calc(100dvh-5.5rem)] lg:self-start lg:overflow-y-auto">
				<div className="flex flex-wrap items-center gap-3">
					<ToggleGroup
						type="single"
						variant="outline"
						size="sm"
						value={format}
						onValueChange={(v) => v && setFormat(v as FormatId)}
						aria-label="Format to preview"
						className="flex-wrap"
					>
						{formats.map((id) => (
							<ToggleGroupItem key={id} value={id}>
								{FORMAT_LABELS[id]}
							</ToggleGroupItem>
						))}
					</ToggleGroup>
					<Field orientation="horizontal" className="w-auto">
						<Switch
							id="resize-safe"
							checked={showSafe}
							onCheckedChange={setShowSafe}
						/>
						<FieldLabel htmlFor="resize-safe">Safe zones</FieldLabel>
					</Field>
				</div>
				{loadError ? (
					<Alert>
						<TriangleAlert />
						<AlertTitle>The preview isn't ready</AlertTitle>
						<AlertDescription>{loadError}</AlertDescription>
					</Alert>
				) : !props ? (
					<Skeleton className="mx-auto aspect-[9/16] w-full max-w-sm" />
				) : (
					<Suspense
						fallback={
							<Skeleton className="mx-auto aspect-[9/16] w-full max-w-sm" />
						}
					>
						<div className="rounded-md bg-muted p-2">
							<StaticCanvas
								props={props}
								showSafe={showSafe}
								selected={selectedShown}
								onSelect={setSelected}
								{...placement.canvas}
								copyAt={
									video && block
										? {
												tweaks: blockTweaks(block, format),
												offer: channel === "psmm" && block.style === "offer",
											}
										: null
								}
								video={
									video
										? {
												durationInFrames: Math.max(
													1,
													Math.round(video.seconds * FPS),
												),
												playerRef,
											}
										: undefined
								}
								onEditCopy={() => {
									copyInput.current?.focus();
									copyInput.current?.select();
								}}
							/>
						</div>
					</Suspense>
				)}
				{video && props && (
					<Playback
						playerRef={playerRef}
						seconds={video.seconds}
						segments={blocks.map((b, i) => ({
							id: b.id,
							label: `${i + 1} · ${
								channel === "psmm" && b.style === "offer" ? "Offer" : "Copy"
							}`,
							in: b.in,
							out: b.out,
						}))}
						selected={block?.id ?? null}
						onSelect={(id) => {
							setBlockId(id);
							setSelected("copy");
						}}
					/>
				)}
				{video &&
					extendable(format) &&
					(channel === "psmm" || format === "youtube") && (
						<VideoExpand
							resizeId={resizeId}
							format={format}
							formatLabel={
								format === "youtube"
									? "YouTube's picture side"
									: FORMAT_LABELS[format]
							}
							sharedBy={sharedBy}
							initial={videoJobs}
							picked={layout.formatVideo?.[format] ?? null}
							keepOriginal={Boolean(layout.keepOriginal?.[format])}
							onKeepOriginal={(on) =>
								setLayout((s) => ({
									...s,
									keepOriginal: { ...s.keepOriginal, [format]: on },
								}))
							}
							canEdit={canEdit}
							aiReady={aiReady}
							onPick={(job, shown) =>
								setLayout((s) => {
									const { [format]: _drop, ...rest } = s.formatVideo ?? {};
									const {
										artX: _x,
										artY: _y,
										artScale: _k,
										...own
									} = s[format] ?? {};
									return {
										...s,
										formatVideo: job ? { ...rest, [format]: job.id } : rest,
										// The upload stays where the person put it; unplaced,
										// the painted-out frame fills the format as it is.
										[format]: { ...own, ...keepPlace(job, shown) },
									};
								})
							}
						/>
					)}
				{canEdit && cropped && (
					<div
						role="status"
						className="flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2 text-sm"
					>
						<span className="min-w-0 flex-1 text-muted-foreground">
							The design is cropped to fill the picture side of{" "}
							{FORMAT_LABELS[format]}. Drag it to choose the part that shows, or
							fit the whole design: the gaps beside it show it blurred, or the
							AI paints the scene out around it.
						</span>
						<Button size="sm" variant="outline" onClick={fitWhole}>
							Fit the whole design
						</Button>
					</div>
				)}
				{canEdit && !video && (gaps || expanding || fitted) && (
					<div
						role="status"
						className="flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2 text-sm"
					>
						<span className="min-w-0 flex-1 text-muted-foreground">
							{expanding
								? `Painting the design out to fill ${FORMAT_LABELS[format]}. This takes up to a minute.`
								: gaps
									? `The design doesn't fill ${FORMAT_LABELS[format]}. The AI can paint the scene out around it, or drag and size it to crop.`
									: `${FORMAT_LABELS[format]} uses the design painted out by the AI, in every ${sharedBy} export.`}
						</span>
						{fitted && !expanding && (
							<Button size="sm" variant="ghost" onClick={backToPick}>
								<RotateCcw data-icon="inline-start" />
								Back to the design
							</Button>
						)}
						{(gaps || expanding) && (
							<Button
								size="sm"
								disabled={expanding || !aiReady}
								onClick={() => void expandArt()}
							>
								{expanding ? (
									<Spinner data-icon="inline-start" />
								) : (
									<Wand2 data-icon="inline-start" />
								)}
								Expand with AI
							</Button>
						)}
					</div>
				)}
				<FormError error={expand.error} />
				{canEdit && <DragHint />}
			</div>

			<div className="flex flex-col gap-6 lg:sticky lg:top-[4.5rem] lg:max-h-[calc(100dvh-5.5rem)] lg:self-start lg:overflow-y-auto lg:overscroll-contain lg:pr-2">
				{canEdit && (
					<SaveState
						status={status}
						error={layoutSave.error ?? copySave.error}
						onRetry={() => {
							flushLayout();
							flushCopy();
						}}
					/>
				)}
				{canEdit && channel === "osmm" && (
					<Field>
						<FieldLabel id="resize-sizes">Sizes</FieldLabel>
						<ToggleGroup
							type="multiple"
							variant="outline"
							size="sm"
							value={formats}
							disabled={sizes.pending}
							onValueChange={(v) =>
								v.length > 0 &&
								void sizes.run({
									id: exp.id,
									formats: v as ExportFormatId[],
								})
							}
							aria-labelledby="resize-sizes"
							className="flex-wrap"
						>
							{RESIZE_FORMATS.osmm.map((id) => (
								<ToggleGroupItem key={id} value={id}>
									{id === "youtube" ? "YouTube (PGM)" : FORMAT_LABELS[id]}
								</ToggleGroupItem>
							))}
						</ToggleGroup>
						<FieldDescription>
							YouTube follows OSMM's rules with the same copy, and takes the
							market's YouTube disclaimer where it has one.
						</FieldDescription>
						<FormError error={sizes.error} />
					</Field>
				)}
				{sidePanel && (
					<FieldSet disabled={!canEdit}>
						<FieldLegend variant="label">Panel</FieldLegend>
						<FieldDescription>
							YouTube has a panel in {exp.brand.name}'s colour for the logo, the
							copy and the disclaimer, so the design only covers the other side.
							Drag the design to place it there.
						</FieldDescription>
						<Field>
							<FieldLabel id="resize-panel-side">Side</FieldLabel>
							<ToggleGroup
								type="single"
								variant="outline"
								size="sm"
								value={sidePanel.side}
								onValueChange={(v) =>
									v &&
									setLayout((s) => ({
										...s,
										panel: { ...s.panel, side: v as "left" | "right" },
									}))
								}
								aria-labelledby="resize-panel-side"
							>
								<ToggleGroupItem value="left">Left</ToggleGroupItem>
								<ToggleGroupItem value="right">Right</ToggleGroupItem>
							</ToggleGroup>
						</Field>
						<Field>
							<div className="flex items-center justify-between gap-2">
								<FieldLabel id="resize-panel-width">Width</FieldLabel>
								<span className="text-sm tabular-nums text-muted-foreground">
									{Math.round(sidePanel.width * 100)}%
								</span>
							</div>
							<Slider
								aria-labelledby="resize-panel-width"
								min={PANEL.min}
								max={PANEL.max}
								step={PANEL.step}
								value={[sidePanel.width]}
								disabled={!canEdit}
								onValueChange={([v]) =>
									setLayout((s) => ({ ...s, panel: { ...s.panel, width: v } }))
								}
							/>
						</Field>
					</FieldSet>
				)}
				<p className="text-sm text-muted-foreground">
					{exportsInChannel > 1
						? `Places and sizes are shared by all ${exportsInChannel} ${channelName} exports. The copy and disclaimer are this export's own.`
						: `Places and sizes are shared by every ${channelName} export. The copy and disclaimer are this export's own.`}
				</p>

				{canEdit && (
					<SelectionCard
						label={selectedShown && labelFor(selectedShown)}
						hint="Select something on the ad to move, size or adjust it: the brand logo, the copy or the design."
						onClose={() => setSelected(null)}
						onReset={() =>
							selectedShown &&
							resetKeys([
								...MOVES[selectedShown],
								SIZES[selectedShown],
								...OWN_KEYS[selectedShown],
							])
						}
					>
						{selectedShown === "logo" && exp.logos.light && exp.logos.dark && (
							<ToggleGroup
								type="single"
								variant="outline"
								size="sm"
								value={layout.logo ?? "light"}
								onValueChange={(v) =>
									v && setLayout((s) => ({ ...s, logo: v as LogoVersion }))
								}
								aria-label="Logo version"
							>
								<ToggleGroupItem value="light">For dark art</ToggleGroupItem>
								<ToggleGroupItem value="dark">For light art</ToggleGroupItem>
							</ToggleGroup>
						)}
						{selectedShown &&
							OWN_KEYS[selectedShown].map((key) =>
								slider(key, OWN_LABELS[key]),
							)}
						{selectedShown === "gameLogo" && (
							<>
								{!sidePanel && (
									<FieldDescription>
										It follows the copy when the copy moves.
									</FieldDescription>
								)}
								{onHideGameLogo && (
									<Button
										size="sm"
										variant="outline"
										className="self-start"
										onClick={() => {
											setSelected(null);
											onHideGameLogo();
										}}
									>
										<EyeOff data-icon="inline-start" />
										Hide the game logo
									</Button>
								)}
							</>
						)}
					</SelectionCard>
				)}

				{video && (
					<TextBlocksPanel
						blocks={blocks}
						selected={block}
						onSelect={(id) => {
							setBlockId(id);
							setSelected("copy");
							const b = blocks.find((x) => x.id === id);
							if (b) {
								playerRef.current?.pause();
								playerRef.current?.seekTo(Math.round(b.in * FPS));
							}
						}}
						onAdd={addText}
						onChange={(id, patch) =>
							setBlocks((list) =>
								list
									.map((b) => (b.id === id ? { ...b, ...patch } : b))
									.sort((a, b) => a.in - b.in),
							)
						}
						onRemove={(id) => {
							setBlocks((list) => list.filter((b) => b.id !== id));
							setBlockId(null);
						}}
						words={block ? wordsOf(copy, block.id) : null}
						onWords={(change) => block && setWords(block.id, change)}
						channel={channel}
						offerAllowed={withOffer}
						marketName={exp.market.name}
						offerLayouts={exp.offerLayouts}
						brand={base?.brand ?? null}
						seconds={video.seconds}
						playerRef={playerRef}
						canEdit={canEdit}
						exportsInChannel={exportsInChannel}
						copyInput={copyInput}
					/>
				)}

				{!video && (
					<FieldSet disabled={!canEdit}>
						<FieldLegend variant="label">{copyName}</FieldLegend>
						{channel === "psmm" && (
							<Field>
								<FieldLabel id="still-style">Look</FieldLabel>
								<ToggleGroup
									type="single"
									variant="outline"
									size="sm"
									value={stillOffer ? "offer" : "copy"}
									onValueChange={(v) =>
										v &&
										setCopy((c) => ({ ...c, style: v as "copy" | "offer" }))
									}
									aria-labelledby="still-style"
								>
									<ToggleGroupItem value="copy">Copy</ToggleGroupItem>
									<ToggleGroupItem value="offer">Welcome offer</ToggleGroupItem>
								</ToggleGroup>
							</Field>
						)}
						{stillOffer && !withOffer && (
							<Alert>
								<TriangleAlert />
								<AlertDescription>
									{exp.market.name}'s rules don't allow the welcome offer in
									PSMM ads. You can still use it here.
								</AlertDescription>
							</Alert>
						)}
						{stillOffer ? (
							<>
								<OfferLayoutPicker
									value={offerLayoutFor(copy.offerLayout, exp.offerLayouts)}
									onChange={(v) => setCopy((c) => ({ ...c, offerLayout: v }))}
									layouts={exp.offerLayouts}
									brand={base?.brand ?? null}
									offer={copy.offer}
									disabled={!canEdit}
								/>
								<FieldGroup className="gap-3">
									{offerFieldsFor(exp.offerLayouts).map(([key, label]) => (
										<Field key={key}>
											<FieldLabel htmlFor={`resize-offer-${key}`}>
												{label}
											</FieldLabel>
											<Input
												id={`resize-offer-${key}`}
												ref={key === "top" ? copyInput : undefined}
												value={copy.offer?.[key] ?? ""}
												maxLength={60}
												onChange={(e) => setOfferPart(key, e.target.value)}
											/>
										</Field>
									))}
								</FieldGroup>
							</>
						) : (
							<FieldGroup className="gap-3">
								{([0, 1] as const).map((i) => (
									<Field key={i}>
										<FieldLabel htmlFor={`resize-copy-${i}`}>
											{i === 0 ? "First line" : "Second line"}
										</FieldLabel>
										<Input
											id={`resize-copy-${i}`}
											ref={i === 0 ? copyInput : undefined}
											value={copy.lines?.[i] ?? ""}
											maxLength={60}
											onChange={(e) => setLine(i, e.target.value)}
										/>
									</Field>
								))}
							</FieldGroup>
						)}
					</FieldSet>
				)}

				{canEdit && (
					<DisclaimerPicker
						id={`resize-${exp.id}`}
						campaignId={exp.id}
						action={setExportDisclaimerFn}
						choice={{
							variants: exp.disclaimerVariants,
							variant: exp.disclaimerVariant,
							aiLabel: exp.aiLabel,
							usesAiLabel: exp.usesAiLabel,
							aiLabelUploaded,
						}}
					/>
				)}

				{canEdit && (
					<Collapsible>
						<CollapsibleTrigger asChild>
							<Button variant="ghost" size="sm" className="-ml-2 self-start">
								<ChevronDown data-icon="inline-start" />
								More
							</Button>
						</CollapsibleTrigger>
						<CollapsibleContent>
							<FieldGroup className="gap-4 pt-2">
								{slider("disclaimerShadowOpacity")}
								<Button
									variant="outline"
									size="sm"
									className="self-start"
									onClick={() => resetKeys([...PLACE_KEYS])}
								>
									<RotateCcw data-icon="inline-start" />
									Reset every place and size in {FORMAT_LABELS[format]}
								</Button>
							</FieldGroup>
						</CollapsibleContent>
					</Collapsible>
				)}
			</div>
		</div>
	);
}
