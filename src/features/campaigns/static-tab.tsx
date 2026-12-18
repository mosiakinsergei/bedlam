import {
	ChevronDown,
	Download,
	ImageIcon,
	RefreshCw,
	RotateCcw,
	Sparkles,
	TriangleAlert,
	Wand2,
} from "lucide-react";
import {
	lazy,
	type ReactNode,
	Suspense,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { toast } from "sonner";
import { ErrorNote } from "#/components/error-note";
import { Alert, AlertDescription, AlertTitle } from "#/components/ui/alert";
import { Badge } from "#/components/ui/badge";
import { Button } from "#/components/ui/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "#/components/ui/card";
import { Checkbox } from "#/components/ui/checkbox";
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
import { Textarea } from "#/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "#/components/ui/toggle-group";
import { FormError } from "#/features/admin/admin-ui";
import type { Version } from "#/features/automation/formats";
import { briefError } from "#/lib/friendly-error";
import { type ActionFailure, describeError, useAction } from "#/lib/use-action";
import { cn } from "#/lib/utils";
import {
	artPlacement,
	leavesGaps,
	STATIC_TWEAKS,
	type StaticProps,
	type StaticTweakKey,
} from "#/render/static";
import type { FormatId, RenderImage } from "#/render/types";
import type {
	StaticPart,
	StaticRenderView,
} from "#/server/db/static-campaigns.server";
import {
	type CampaignModels,
	IMAGE_MODELS,
	type ImageModelId,
	modelLabel,
} from "./ai-models";
import { useAutosaved, useCampaignAutosave } from "./autosave";
import { setHeroFn } from "./campaigns.functions";
import { ChannelChoice } from "./channel-choice";
import { DisclaimerPicker } from "./disclaimer-picker";
import { DragHint, SaveState, SelectionCard } from "./editor-parts";
import { GameLogoPicker } from "./game-logo-picker";
import { type HeroChoice, HeroPicker, heroName } from "./hero-picker";
import { ModelPicker } from "./model-picker";
import { offerFieldsFor } from "./offer-editor";
import { OfferLayoutPicker } from "./offer-sample";
import { measureStatic } from "./preview-measure";
import { SETTING_FORMATS } from "./render-settings";
import {
	type CopyLines,
	EMPTY_OFFER,
	hasOffer,
	type LogoVersion,
	type OfferInput,
	offerForBrand,
	offerLayoutFor,
	type StaticSettings,
	staticTweaksFor,
} from "./static";
import {
	editArtFn,
	expandForFormatFn,
	getStaticPreviewFn,
	getStaticRendersFn,
	makeWideFn,
	saveStaticFn,
	selectImageFn,
	setSlotImageFn,
	startStaticFn,
	startStaticRendersFn,
	suggestOfferFn,
} from "./static.functions";
import type { CanvasElement } from "./static-canvas";
import {
	MOVES,
	OWN_KEYS,
	OWN_LABELS,
	PLACE_KEYS,
	SIZES,
	useStaticPlacement,
} from "./static-placement";

const StaticCanvas = lazy(() => import("./static-canvas"));

const FORMAT_LABELS: Record<FormatId, string> = {
	square: "Square",
	portrait: "4:5",
	landscape: "1200×628 (legacy)",
	reels: "Reels",
	stories: "Stories",
	youtube: "YouTube 16:9",
};

type Loaded = StaticPart & { setup: { ai: boolean; render: boolean } };
type Preview = {
	formats: Partial<Record<FormatId, StaticProps>>;
	logos: Partial<Record<LogoVersion, RenderImage>>;
	disclaimers: Record<string, StaticProps["disclaimer"]>;
	/** The AI label the campaign can switch on, or null where it can't. */
	aiLabel: RenderImage | null;
};

/** The model's short name for a changed art option ("Nano Banana 2.1"). */
const modelName = (id: string) =>
	IMAGE_MODELS.find((m) => m.id === id)?.name ?? modelLabel(id);

const NEW_ART = "Picking makes three new art options; the ones you have stay.";

/**
 * The static part of a campaign: pick the art and the copy the AI suggested,
 * adjust them on the live ad, then make the files.
 */
export function StaticTab({
	campaignId,
	revision,
	part,
	models,
	heroes,
	heroAssetId,
}: {
	campaignId: string;
	revision: number;
	part: Loaded;
	models: CampaignModels;
	/** The game's characters, and the one a person picked (null: the AI's). */
	heroes: HeroChoice[];
	heroAssetId: string | null;
}) {
	const start = useAction(startStaticFn, { success: "Art and copy are ready" });
	const pick = useAction(setHeroFn);
	const pickSlot = useAction(setSlotImageFn);
	const slotLed = part.focus === "slot";
	const slotImage =
		part.slotImages.find((i) => i.assetId === part.slotAssetId) ??
		part.slotImages[0] ??
		null;
	// A new slot image makes three art options built on it.
	const chooseSlot = async (id: string | null) => {
		const result = await pickSlot.run({
			id: campaignId,
			revision,
			slotAssetId: id,
		});
		if (!result?.ok) return;
		await start.run({ id: campaignId });
	};
	// A new pick makes three art options with that character.
	const pickHero = async (id: string | null) => {
		const result = await pick.run({
			id: campaignId,
			revision,
			heroAssetId: id,
			rewrite: false,
		});
		if (!result?.ok) return;
		await start.run({ id: campaignId });
	};
	const tall = part.images.filter((i) => i.shape === "tall");
	// The person's own art from New campaign is the art; the AI writes copy.
	const ownArt = tall.some((i) => i.own);
	// Own art arrives before its copy; the editor opens once the copy exists.
	const needsCopy = ownArt && part.copy.options.length === 0;

	// A new campaign starts on its own: the person came here to see art.
	const started = useRef(false);
	const fresh =
		part.copy.options.length === 0 && (part.images.length === 0 || ownArt);
	useEffect(() => {
		if (started.current || !fresh || !part.setup.ai) return;
		started.current = true;
		void start.run({ id: campaignId });
	}, [fresh, part.setup.ai, campaignId, start]);

	if (!part.setup.ai)
		return (
			<Alert>
				<TriangleAlert />
				<AlertTitle>Image generation isn't set up</AlertTitle>
				<AlertDescription>
					Add the <code>OPENROUTER_API_KEY</code> secret to the Worker, then
					reload.
				</AlertDescription>
			</Alert>
		);

	return (
		<div className="flex flex-col gap-6">
			<FormError error={start.error ?? pick.error ?? pickSlot.error} />
			{!ownArt && (slotLed || heroes.length > 0) && (
				<div className="flex flex-col gap-3 rounded-xl border px-4 py-2">
					{slotLed &&
						(part.slotImages.length > 1 ? (
							<HeroPicker
								label="Slot image"
								noneLabel="The first one"
								autoLabel="first one"
								wide
								choices={part.slotImages}
								value={part.slotAssetId}
								aiPick={part.slotImages[0]?.assetId ?? null}
								hint={NEW_ART}
								disabled={pickSlot.pending || start.pending}
								onPick={(id) => void chooseSlot(id)}
							/>
						) : (
							<div className="flex flex-wrap items-center gap-2 text-sm">
								<span className="text-muted-foreground">Slot image</span>
								<span className="font-medium">
									{slotImage ? heroName(slotImage.subject) : "None found"}
								</span>
							</div>
						))}
					{heroes.length > 0 && (
						<HeroPicker
							label={slotLed ? "Character beside the slot" : "Character"}
							noneLabel={slotLed ? "Just the slot" : "Let the AI choose"}
							choices={heroes}
							value={heroAssetId}
							hint={NEW_ART}
							disabled={pick.pending || start.pending}
							onPick={(id) => void pickHero(id)}
						/>
					)}
				</div>
			)}
			{start.pending && (tall.length === 0 || needsCopy) ? (
				<Card>
					<CardHeader>
						<CardTitle className="flex items-center gap-2">
							<Spinner />{" "}
							{ownArt
								? "Writing the copy for your art"
								: "Making three art options and the copy"}
						</CardTitle>
						<CardDescription>
							This takes about a minute. Keep this page open.
						</CardDescription>
					</CardHeader>
					{!ownArt && (
						<CardContent className="grid grid-cols-3 gap-3 sm:max-w-md">
							{[0, 1, 2].map((i) => (
								<Skeleton key={i} className="aspect-[2/3] w-full" />
							))}
						</CardContent>
					)}
				</Card>
			) : tall.length === 0 || needsCopy ? (
				<Card>
					<CardHeader>
						<CardTitle>{ownArt ? "Copy" : "Art and copy"}</CardTitle>
						<CardDescription>
							{ownArt
								? "The AI writes three copy options for your art."
								: "The AI looks at the game's assets and makes three art options and three copy options."}
						</CardDescription>
					</CardHeader>
					<CardContent className="flex flex-col gap-4">
						{!ownArt && (
							<ModelPicker
								campaignId={campaignId}
								models={models}
								kind="image"
							/>
						)}
						<Button
							className="self-start"
							disabled={start.pending}
							onClick={() => void start.run({ id: campaignId })}
						>
							<Sparkles data-icon="inline-start" />
							{ownArt ? "Write the copy" : "Make art and copy"}
						</Button>
					</CardContent>
				</Card>
			) : (
				<Editor
					campaignId={campaignId}
					revision={revision}
					part={part}
					models={models}
					onMore={
						ownArt
							? null
							: async () => {
									await start.run({ id: campaignId });
								}
					}
					making={start.pending}
				/>
			)}
		</div>
	);
}

const LABELS: Record<CanvasElement, string> = {
	logo: "Brand logo",
	gameLogo: "Game logo",
	copy: "Copy",
	art: "Art",
	win: "Win amount",
};

type Draft = {
	/** Without the disclaimer's language: the disclaimer picker sets that. */
	settings: StaticSettings;
	lines: CopyLines | null;
	offer: OfferInput | null;
};

/**
 * The static ads, laid out as the video working area is (owner,
 * 2026-10-28): select an element on the ad to move, size or adjust it,
 * drags snap, places and sizes belong to the format on screen and the rest
 * to every format, and changes save themselves. Art that already carries
 * its own text and logo (a resize of an existing ad) can go without the
 * game logo and the copy.
 */
function Editor({
	campaignId,
	revision,
	part,
	models,
	onMore,
	making,
}: {
	campaignId: string;
	revision: number;
	part: Loaded;
	models: CampaignModels;
	/** More AI art options; null with the person's own art. */
	onMore: (() => Promise<void>) | null;
	making: boolean;
}) {
	// PSMM where the market allows an offer; Ontario PSMM shows copy.
	const psmm = part.offerAllowed;
	const autosave = useCampaignAutosave(revision);
	const { disclaimer: _language, ...savedSettings } = part.settings;
	const [draft, setDraft, flush] = useAutosaved<Draft>({
		saved: {
			settings: savedSettings,
			lines: part.copy.lines,
			offer: part.copy.offer,
		},
		save: async (next) => {
			let ok = false;
			await autosave.run(async (rev) => {
				const result = await saveStaticFn({
					data: { id: campaignId, revision: rev, ...next },
				});
				ok = result.ok;
				return result;
			});
			return ok;
		},
	});
	const { settings, lines, offer } = draft;
	const setSettings = (change: (s: StaticSettings) => StaticSettings) =>
		setDraft((d) => ({ ...d, settings: change(d.settings) }));
	const setLines = (next: CopyLines) =>
		setDraft((d) => ({ ...d, lines: next }));
	// Leaving with a save on its way asks first.
	useEffect(() => {
		if (autosave.status !== "saving") return;
		const warn = (e: BeforeUnloadEvent) => e.preventDefault();
		window.addEventListener("beforeunload", warn);
		return () => window.removeEventListener("beforeunload", warn);
	}, [autosave.status]);

	// Switched to PSMM without an offer yet: the first one comes from the
	// market's PSMM disclaimer, as in the video preview.
	const suggest = useAction(suggestOfferFn);
	const suggested = useRef(false);
	useEffect(() => {
		if (!psmm || hasOffer(part.copy.offer) || suggested.current) return;
		suggested.current = true;
		void suggest.run({ id: campaignId });
	}, [psmm, part.copy.offer, campaignId, suggest]);

	const [format, setFormat] = useState<FormatId>("reels");
	const [showSafe, setShowSafe] = useState(false);
	const [selected, setSelected] = useState<CanvasElement | null>(null);
	const [preview, setPreview] = useState<Preview | null>(null);
	const [loadError, setLoadError] = useState<string | null>(null);
	const select = useAction(selectImageFn);
	const copyInput = useRef<HTMLInputElement>(null);

	const tall = part.images.filter((i) => i.shape === "tall");
	const picked = tall.find((i) => i.selected) ?? null;
	// The newest wide version of the pick (images come newest first): the
	// YouTube PGM version's 16:9 art, or an older campaign's 1200×628 one.
	const wideImage =
		part.images.find((i) => i.expanded && i.parentId === picked?.id) ?? null;
	const wideReady = wideImage !== null;
	// Landscape is no longer part of the default pack (owner, 2026-10-23):
	// only a campaign with the YouTube PGM version makes the 16:9 art, from
	// each pick, without asking.
	const makeWide = useAction(makeWideFn, {
		success: "The YouTube art is ready",
	});
	// An older campaign's 1200×628 expansion doesn't count: YouTube is 16:9.
	const youtubeReady =
		wideImage?.width && wideImage.height
			? Math.abs(wideImage.width / wideImage.height - 16 / 9) < 0.05
			: wideReady;
	const widenedFor = useRef<string | null>(null);
	useEffect(() => {
		if (!part.pgm || !picked || youtubeReady || !part.setup.ai) return;
		if (widenedFor.current === picked.id) return;
		widenedFor.current = picked.id;
		void makeWide.run({ id: campaignId, again: wideReady });
	}, [
		part.pgm,
		picked,
		youtubeReady,
		wideReady,
		part.setup.ai,
		campaignId,
		makeWide,
	]);
	// How many changed art options are on their way.
	const [changing, setChanging] = useState(0);

	// The saved specs, measured, with every logo and disclaimer to switch to.
	// They change with the pick and when its wide version arrives.
	const pickKey = picked
		? `${picked.id}:${wideImage?.id ?? ""}:${part.gameLogoId ?? "auto"}:${part.version}:${JSON.stringify(part.settings.formatArt ?? {})}`
		: "";
	useEffect(() => {
		// Nothing to preview until an art option is picked.
		if (!pickKey) return;
		let live = true;
		setLoadError(null);
		getStaticPreviewFn({ data: { id: campaignId } })
			.then(async (result) => {
				if (!result.ok) throw new Error(result.message);
				const { formats, logos, disclaimers, aiLabel, trim } = result.value;
				const measured: Preview = {
					formats: {},
					logos: {},
					disclaimers: {},
					aiLabel: null,
				};
				for (const f of formats)
					measured.formats[f.formatId] = await measureStatic(f.props, trim);
				// Logos and badges measured through a throwaway prop set.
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
	}, [campaignId, pickKey]);

	// A version without the previewed format (PGM: YouTube only) shows its
	// first one instead.
	const shownFormats = SETTING_FORMATS.filter((id) => preview?.formats[id]);
	const firstFormat = shownFormats[0];
	useEffect(() => {
		if (firstFormat && !preview?.formats[format]) setFormat(firstFormat);
	}, [firstFormat, preview, format]);

	const showGameLogo = settings.showGameLogo ?? true;
	const showCopy = settings.showCopy ?? true;
	const showWin = settings.win ?? true;
	const base = preview?.formats[format];
	const props = useMemo<StaticProps | null>(() => {
		if (!base || !preview) return null;
		const logo = settings.logo ? preview.logos[settings.logo] : undefined;
		const disclaimer =
			preview.disclaimers[part.settings.disclaimer ?? "default"] ??
			Object.values(preview.disclaimers)[0];
		return {
			...base,
			brand: logo ? { ...base.brand, logo } : base.brand,
			gameLogo: showGameLogo ? base.gameLogo : null,
			// Another language keeps the market's badge size for this format.
			disclaimer: disclaimer
				? { ...disclaimer, badgeScale: base.disclaimer.badgeScale }
				: base.disclaimer,
			copy: showCopy ? (lines ?? ["", ""]) : ["", ""],
			offer:
				showCopy && psmm && offer
					? {
							text: offerForBrand(offer, part.offerLayouts),
							layout: offerLayoutFor(settings.offerLayout, part.offerLayouts),
						}
					: null,
			win: showWin ? base.win : null,
			aiLabel: part.aiLabel ? preview.aiLabel : null,
			tweaks: staticTweaksFor(settings, format),
		};
	}, [
		base,
		preview,
		settings,
		lines,
		offer,
		psmm,
		showGameLogo,
		showCopy,
		showWin,
		format,
		part.aiLabel,
		part.settings.disclaimer,
		part.offerLayouts,
	]);
	// Something switched off can't stay selected.
	const shown = (element: CanvasElement) =>
		element === "gameLogo"
			? Boolean(props?.gameLogo)
			: element === "copy"
				? showCopy
				: element === "win"
					? Boolean(props?.win)
					: element === "logo"
						? props?.format.brandLogo !== false
						: true;
	const selectedShown = selected && props && shown(selected) ? selected : null;

	// Art made smaller leaves gaps (a blurred copy of it); the AI can paint
	// the scene out to fill this format (owner, 2026-10-28).
	const expand = useAction(expandForFormatFn, {
		success: "The art is expanded",
	});
	const [expanding, setExpanding] = useState<FormatId | null>(null);
	const gaps =
		props !== null &&
		leavesGaps(
			artPlacement(props.art, props.format, props.tweaks),
			props.format,
		);
	const fitted = Boolean(settings.formatArt?.[format]);
	const expandArt = async () => {
		setExpanding(format);
		try {
			// It paints out the art as placed, so the placement is saved first.
			flush();
			if (await autosave.idle()) await expand.run({ id: campaignId, format });
		} finally {
			setExpanding(null);
		}
	};
	const placement = useStaticPlacement({
		settings,
		setSettings,
		format,
		formats: SETTING_FORMATS,
	});
	const { current, setValue, resetKeys, backToPick } = placement;

	const pick = (imageId: string) => select.run({ campaignId, imageId });

	const slider = (
		key: StaticTweakKey,
		label: string = STATIC_TWEAKS[key].label,
	) => {
		const t = STATIC_TWEAKS[key];
		const value = current(key);
		return (
			<Field key={key}>
				<div className="flex items-center justify-between gap-2">
					<FieldLabel id={`static-${key}`}>{label}</FieldLabel>
					<span className="text-sm tabular-nums text-muted-foreground">
						{Math.round(value * 100)}%
					</span>
				</div>
				<Slider
					aria-labelledby={`static-${key}`}
					min={t.min}
					max={t.max}
					step={t.step}
					value={[value]}
					onValueChange={([v]) => setValue(key, v)}
				/>
			</Field>
		);
	};

	const setOfferPart = (key: keyof OfferInput, value: string) =>
		setDraft((d) => ({
			...d,
			offer: { ...(d.offer ?? EMPTY_OFFER), [key]: value },
		}));
	const copyEditor: ReactNode = psmm ? (
		<FieldGroup className="gap-3">
			{offerFieldsFor(part.offerLayouts).map(([key, label]) => (
				<Field key={key}>
					<FieldLabel htmlFor={`static-offer-${key}`}>{label}</FieldLabel>
					<Input
						id={`static-offer-${key}`}
						ref={key === "top" ? copyInput : undefined}
						value={offer?.[key] ?? ""}
						maxLength={60}
						onChange={(e) => setOfferPart(key, e.target.value)}
					/>
				</Field>
			))}
		</FieldGroup>
	) : (
		<FieldGroup className="gap-3">
			{([0, 1] as const).map((i) => (
				<Field key={i}>
					<FieldLabel htmlFor={`static-copy-${i}`}>
						{i === 0 ? "First line" : "Second line"}
					</FieldLabel>
					<Input
						id={`static-copy-${i}`}
						ref={i === 0 ? copyInput : undefined}
						value={lines?.[i] ?? ""}
						maxLength={60}
						onChange={(e) => {
							const next: CopyLines = [...(lines ?? ["", ""])] as CopyLines;
							next[i] = e.target.value;
							setLines(next);
						}}
					/>
				</Field>
			))}
		</FieldGroup>
	);
	const copyName = psmm ? "Welcome offer" : "Copy";
	const showsWinSwitch = part.focus === "slot" && part.showsWin;
	const hasGameLogo = Boolean(base?.gameLogo);
	const labelFor = (element: CanvasElement) =>
		element === "copy" ? copyName : LABELS[element];

	return (
		<div className="flex flex-col gap-6">
			<ArtStrip
				campaignId={campaignId}
				models={models}
				images={tall}
				wide={part.pgm ? wideImage : null}
				pgm={part.pgm}
				picked={picked}
				changing={changing}
				making={making}
				onMore={onMore}
				onPick={(id) => void pick(id)}
				picking={select.pending}
				makingWide={makeWide.pending}
				onWide={() => void makeWide.run({ id: campaignId, again: wideReady })}
				error={select.error ?? makeWide.error}
			/>
			<div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_21rem]">
				{/* On wide screens the preview stays in view below the header while
				the settings column scrolls on its own. */}
				<div className="flex min-w-0 flex-col gap-3 lg:sticky lg:top-[4.5rem] lg:max-h-[calc(100dvh-5.5rem)] lg:self-start lg:overflow-y-auto">
					<div className="flex flex-wrap items-center gap-3">
						<ChannelChoice
							id="static-version"
							campaignId={campaignId}
							channel={part.version}
							chosen={part.channelChosen}
							pgm={part.pgm}
							inline
						/>
						<ToggleGroup
							type="single"
							variant="outline"
							size="sm"
							value={format}
							onValueChange={(v) => v && setFormat(v as FormatId)}
							aria-label="Format to preview"
							className="flex-wrap"
						>
							{shownFormats.map((id) => (
								<ToggleGroupItem key={id} value={id}>
									{FORMAT_LABELS[id]}
								</ToggleGroupItem>
							))}
						</ToggleGroup>
						<Field orientation="horizontal" className="w-auto">
							<Switch
								id="static-safe"
								checked={showSafe}
								onCheckedChange={setShowSafe}
							/>
							<FieldLabel htmlFor="static-safe">Safe zones</FieldLabel>
						</Field>
					</div>
					{loadError ? (
						<Alert>
							<TriangleAlert />
							<AlertTitle>The preview isn't ready</AlertTitle>
							<AlertDescription>{loadError}</AlertDescription>
						</Alert>
					) : !props ? (
						<Skeleton className="mx-auto aspect-[4/5] w-full max-w-md" />
					) : (
						<Suspense
							fallback={
								<Skeleton className="mx-auto aspect-[4/5] w-full max-w-md" />
							}
						>
							<div className="rounded-md bg-muted p-2">
								<StaticCanvas
									props={props}
									showSafe={showSafe}
									selected={selectedShown}
									onSelect={setSelected}
									{...placement.canvas}
									onEditCopy={() => {
										copyInput.current?.focus();
										copyInput.current?.select();
									}}
								/>
							</div>
						</Suspense>
					)}
					{(gaps || expanding === format || fitted) && (
						<div
							role="status"
							className="flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2 text-sm"
						>
							<span className="min-w-0 flex-1 text-muted-foreground">
								{expanding === format
									? `Painting the art out to fill ${FORMAT_LABELS[format]}. This takes up to a minute.`
									: gaps
										? `The art doesn't fill ${FORMAT_LABELS[format]}. The AI can paint the scene out around it.`
										: `${FORMAT_LABELS[format]} uses art the AI painted out. The other formats keep the picked art.`}
							</span>
							{fitted && expanding !== format && (
								<Button size="sm" variant="ghost" onClick={backToPick}>
									<RotateCcw data-icon="inline-start" />
									Back to the picked art
								</Button>
							)}
							{(gaps || expanding === format) && (
								<Button
									size="sm"
									disabled={expanding !== null}
									onClick={() => void expandArt()}
								>
									{expanding === format ? (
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
					<DragHint />
					<Downloads
						campaignId={campaignId}
						initial={part.renders}
						ready={part.setup.render}
						channel={part.version}
						channelChosen={part.channelChosen}
						picked={picked !== null}
						wideReady={wideReady}
						save={async () => {
							flush();
							return autosave.idle();
						}}
					/>
				</div>

				<div className="flex flex-col gap-6 lg:sticky lg:top-[4.5rem] lg:max-h-[calc(100dvh-5.5rem)] lg:self-start lg:overflow-y-auto lg:overscroll-contain lg:pr-2">
					<SaveState
						status={autosave.status}
						error={autosave.error}
						onRetry={flush}
					/>

					<SelectionCard
						label={selectedShown && labelFor(selectedShown)}
						hint="Select something on the ad to move, size or adjust it: the brand logo, the game logo, the copy or the art."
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
						{selectedShown === "logo" &&
							part.logos.light &&
							part.logos.dark && (
								<ToggleGroup
									type="single"
									variant="outline"
									size="sm"
									value={settings.logo ?? "light"}
									onValueChange={(v) =>
										v && setSettings((s) => ({ ...s, logo: v as LogoVersion }))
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
								<FieldDescription>
									It follows the copy when the copy moves.
								</FieldDescription>
								<GameLogoPicker
									campaignId={campaignId}
									choices={part.gameLogos}
									value={part.gameLogoId}
									shown={showGameLogo}
									onShownChange={(on) =>
										setSettings((s) => ({ ...s, showGameLogo: on }))
									}
								/>
							</>
						)}
						{selectedShown === "win" && (
							<FieldDescription>
								The campaign's win ({part.winAmount.toLocaleString("en")}), in
								the game's own win lettering.
							</FieldDescription>
						)}
					</SelectionCard>

					<FieldSet>
						<FieldLegend variant="label">On the ads</FieldLegend>
						<FieldDescription>
							Resizing art that already has its own logo or text? Switch them
							off. The brand logo and the disclaimer always show.
						</FieldDescription>
						{hasGameLogo && (
							<Field orientation="horizontal">
								<Switch
									id="static-show-game-logo"
									checked={showGameLogo}
									onCheckedChange={(on) =>
										setSettings((s) => ({ ...s, showGameLogo: on }))
									}
								/>
								<FieldLabel htmlFor="static-show-game-logo">
									Game logo
								</FieldLabel>
							</Field>
						)}
						<Field orientation="horizontal">
							<Switch
								id="static-show-copy"
								checked={showCopy}
								onCheckedChange={(on) =>
									setSettings((s) => ({ ...s, showCopy: on }))
								}
							/>
							<FieldLabel htmlFor="static-show-copy">{copyName}</FieldLabel>
						</Field>
						{showsWinSwitch && (
							<Field orientation="horizontal">
								<Switch
									id="static-win"
									checked={showWin}
									onCheckedChange={(on) =>
										setSettings((s) => ({ ...s, win: on }))
									}
								/>
								<FieldLabel htmlFor="static-win">
									Win amount ({part.winAmount.toLocaleString("en")})
								</FieldLabel>
							</Field>
						)}
					</FieldSet>

					{showCopy && (
						<FieldSet>
							<FieldLegend variant="label">{copyName}</FieldLegend>
							{psmm && (
								<>
									<OfferLayoutPicker
										value={offerLayoutFor(
											settings.offerLayout,
											part.offerLayouts,
										)}
										onChange={(v) =>
											setSettings((s) => ({ ...s, offerLayout: v }))
										}
										layouts={part.offerLayouts}
										brand={base?.brand ?? null}
										offer={offer}
									/>
									{part.copy.intros.length > 0 && (
										<div className="flex flex-wrap gap-2">
											{part.copy.intros.map((intro) => (
												<Button
													key={intro}
													size="sm"
													variant={
														offer?.intro === intro ? "secondary" : "outline"
													}
													onClick={() => setOfferPart("intro", intro)}
												>
													{intro}
												</Button>
											))}
											{offer?.intro && (
												<Button
													size="sm"
													variant="ghost"
													onClick={() => setOfferPart("intro", "")}
												>
													No intro
												</Button>
											)}
										</div>
									)}
								</>
							)}
							{!psmm && part.copy.options.length > 0 && (
								<div className="flex flex-col gap-2">
									{part.copy.options.map((option) => {
										const on =
											lines?.[0] === option[0] && lines?.[1] === option[1];
										return (
											<button
												key={option.join("|")}
												type="button"
												aria-pressed={on}
												onClick={() => setLines(option)}
												className={cn(
													"rounded-md border px-3 py-2 text-start text-sm outline-none hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring",
													on && "border-primary bg-muted",
												)}
											>
												<span className="block text-muted-foreground">
													{option[0]}
												</span>
												<span className="block font-semibold">{option[1]}</span>
											</button>
										);
									})}
								</div>
							)}
							{copyEditor}
							<FormError error={suggest.error} />
						</FieldSet>
					)}

					{picked && (
						<ArtChange
							campaignId={campaignId}
							image={picked}
							onPending={setChanging}
						/>
					)}

					{selectedShown !== "gameLogo" && showGameLogo && (
						<GameLogoPicker
							campaignId={campaignId}
							choices={part.gameLogos}
							value={part.gameLogoId}
						/>
					)}

					<DisclaimerPicker
						id="static"
						campaignId={campaignId}
						choice={{
							variants: part.disclaimerVariants,
							variant: part.settings.disclaimer ?? null,
							aiLabel: part.aiLabel,
							usesAiLabel: part.usesAiLabel,
							aiLabelUploaded: part.aiLabelUploaded,
						}}
					/>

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
				</div>
			</div>
		</div>
	);
}

/**
 * The art options in one row above the ad, large enough to compare, with
 * "three more", and, for a campaign with the YouTube PGM version, the
 * pick's 16:9 version beside them, which can be made again.
 */
function ArtStrip({
	campaignId,
	models,
	images,
	wide,
	pgm,
	picked,
	changing,
	making,
	onMore,
	onPick,
	picking,
	makingWide,
	onWide,
	error,
}: {
	campaignId: string;
	models: CampaignModels;
	images: StaticPart["images"];
	wide: StaticPart["images"][number] | null;
	/** Whether the campaign has the YouTube PGM version. */
	pgm: boolean;
	picked: StaticPart["images"][number] | null;
	changing: number;
	making: boolean;
	onMore: (() => Promise<void>) | null;
	onPick: (id: string) => void;
	picking: boolean;
	makingWide: boolean;
	onWide: () => void;
	error: ActionFailure | null;
}) {
	return (
		<section aria-labelledby="art-heading" className="flex flex-col gap-3">
			<div className="flex flex-wrap items-end justify-between gap-3">
				<h2 id="art-heading" className="font-semibold">
					Art
				</h2>
				<div className="flex flex-wrap items-end gap-2">
					{onMore && (
						<ModelPicker
							campaignId={campaignId}
							models={models}
							kind="image"
							hint={false}
						/>
					)}
					{onMore && (
						<Button
							size="sm"
							variant="outline"
							disabled={making}
							onClick={() => void onMore()}
						>
							{making ? (
								<Spinner data-icon="inline-start" />
							) : (
								<Sparkles data-icon="inline-start" />
							)}
							Three more options
						</Button>
					)}
				</div>
			</div>
			<FormError error={error} />
			<ul className="flex gap-3 overflow-x-auto pb-1">
				{images.map((image) => (
					<li key={image.id} className="shrink-0">
						<button
							type="button"
							onClick={() => onPick(image.id)}
							disabled={picking}
							aria-pressed={image.selected}
							aria-label={`Art option${image.editedWith ? `, changed by ${modelLabel(image.editedWith)}` : ""}${image.selected ? ", picked" : ""}`}
							title={image.request ?? undefined}
							className={cn(
								"relative block overflow-hidden rounded-md border outline-none focus-visible:ring-2 focus-visible:ring-ring",
								image.selected && "ring-2 ring-primary",
							)}
						>
							<img
								src={image.mediaUrl}
								alt=""
								loading="lazy"
								className="aspect-[2/3] h-48 w-auto bg-muted object-cover"
							/>
							{image.selected && (
								<Badge className="absolute top-1 left-1">Picked</Badge>
							)}
							{image.editedWith && (
								<span className="absolute inset-x-0 bottom-0 truncate bg-black/60 px-1 py-0.5 text-[11px] text-white">
									{modelName(image.editedWith)}
								</span>
							)}
						</button>
					</li>
				))}
				{Array.from({ length: changing + (making ? 3 : 0) }, (_, i) => (
					// biome-ignore lint/suspicious/noArrayIndexKey: placeholders.
					<li key={`wait-${i}`} className="shrink-0">
						<Skeleton className="aspect-[2/3] h-48" />
					</li>
				))}
				{pgm && picked && (
					<li className="relative shrink-0">
						{wide && !makingWide ? (
							<img
								src={wide.mediaUrl}
								alt="The YouTube (16:9) version of the picked art"
								loading="lazy"
								className="aspect-video h-48 w-auto rounded-md border bg-muted object-contain"
							/>
						) : (
							<Skeleton className="aspect-video h-48" />
						)}
						<Badge variant="secondary" className="absolute top-1 left-1">
							YouTube
						</Badge>
						<Button
							size="icon-sm"
							variant="secondary"
							className="absolute top-1 right-1"
							disabled={makingWide}
							aria-label="Make the YouTube art again"
							title="Make the YouTube art again"
							onClick={onWide}
						>
							{makingWide ? <Spinner /> : <RefreshCw />}
						</Button>
					</li>
				)}
			</ul>
		</section>
	);
}

/**
 * Change the picked art in words. Every model ticked makes its own version
 * at once, so they can be compared; each lands among the art options and
 * none is picked for the person.
 */
function ArtChange({
	campaignId,
	image,
	onPending,
}: {
	campaignId: string;
	image: StaticPart["images"][number];
	onPending: (count: number) => void;
}) {
	const edit = useAction(editArtFn);
	const [request, setRequest] = useState("");
	const [picked, setPicked] = useState<ImageModelId[]>(
		IMAGE_MODELS.map((m) => m.id),
	);
	const run = async () => {
		onPending(picked.length);
		const result = await edit.run({
			campaignId,
			imageId: image.id,
			request,
			models: picked,
		});
		onPending(0);
		if (!result?.ok) return;
		setRequest("");
		const { images, failed } = result.value;
		if (failed > 0)
			toast.warning(
				`${images} of ${images + failed} changes are ready. The other model${failed === 1 ? "" : "s"} didn't come back.`,
			);
		else
			toast.success(
				images === 1 ? "The change is ready" : `${images} changes are ready`,
			);
	};
	return (
		<FieldSet>
			<FieldLegend variant="label">Change the picked art</FieldLegend>
			<div className="flex items-start gap-3">
				<img
					src={image.mediaUrl}
					alt=""
					className="aspect-[2/3] w-12 shrink-0 rounded border object-cover"
				/>
				<Field>
					<FieldLabel htmlFor="art-change" className="sr-only">
						What should change?
					</FieldLabel>
					<Textarea
						id="art-change"
						rows={3}
						maxLength={500}
						value={request}
						disabled={edit.pending}
						placeholder="What should change? For example: night instead of day, brighter gold, more coins in the foreground"
						onChange={(e) => setRequest(e.target.value)}
						onKeyDown={(e) => {
							if (
								e.key === "Enter" &&
								(e.metaKey || e.ctrlKey) &&
								request.trim() &&
								picked.length > 0 &&
								!edit.pending
							) {
								e.preventDefault();
								void run();
							}
						}}
					/>
				</Field>
			</div>
			<FieldGroup className="gap-2" data-sc="checkbox-group">
				{IMAGE_MODELS.map((m) => (
					<Field key={m.id} orientation="horizontal">
						<Checkbox
							id={`art-change-${m.id}`}
							checked={picked.includes(m.id)}
							disabled={edit.pending}
							onCheckedChange={(on) =>
								setPicked((ids) =>
									on ? [...ids, m.id] : ids.filter((id) => id !== m.id),
								)
							}
						/>
						<FieldLabel htmlFor={`art-change-${m.id}`} className="font-normal">
							{m.name} · {m.provider}
						</FieldLabel>
					</Field>
				))}
			</FieldGroup>
			<FormError error={edit.error} />
			<Button
				size="sm"
				variant="outline"
				className="self-start"
				disabled={!request.trim() || picked.length === 0 || edit.pending}
				onClick={() => void run()}
			>
				{edit.pending ? (
					<Spinner data-icon="inline-start" />
				) : (
					<Wand2 data-icon="inline-start" />
				)}
				{edit.pending
					? "Changing…"
					: picked.length === 1
						? "Change with 1 model"
						: `Change with ${picked.length} models`}
			</Button>
		</FieldSet>
	);
}

function Downloads({
	campaignId,
	initial,
	ready,
	channel,
	channelChosen,
	picked,
	wideReady,
	save,
}: {
	campaignId: string;
	initial: StaticRenderView[];
	ready: boolean;
	/** The version shown. */
	channel: Version;
	channelChosen: boolean;
	/** Whether an art option is picked, for the art-only download. */
	picked: boolean;
	wideReady: boolean;
	/** Saves what the editor has not saved yet; false when that failed. */
	save: () => Promise<boolean>;
}) {
	const [fileType, setFileType] = useState<"png" | "jpeg">("png");
	const [renders, setRenders] = useState(initial);
	// A new channel or a reload brings new rows from the loader.
	useEffect(() => setRenders(initial), [initial]);
	const make = useAction(startStaticRendersFn);
	const [saving, setSaving] = useState(false);
	// The PGM version needs no OSMM or PSMM choice to make its files.
	const pgm1 = channel === "pgm";
	const busy = renders.some(
		(r) => r.status === "queued" || r.status === "rendering",
	);
	useEffect(() => {
		if (!busy) return;
		const timer = setInterval(() => {
			void getStaticRendersFn({ data: { id: campaignId } }).then(setRenders);
		}, 3000);
		return () => clearInterval(timer);
	}, [busy, campaignId]);
	// The latest files per version: one set of visuals makes them all.
	const groups = (["osmm", "psmm", "pgm"] as const)
		.map((c) => ({ channel: c, rows: renders.filter((r) => r.channel === c) }))
		.filter((g) => g.rows.length > 0);

	return (
		<div className="flex flex-col gap-4 rounded-lg border p-3">
			<div className="flex flex-wrap items-center gap-3">
				<ToggleGroup
					type="single"
					variant="outline"
					size="sm"
					value={fileType}
					onValueChange={(v) => v && setFileType(v as "png" | "jpeg")}
					aria-label="File type"
				>
					<ToggleGroupItem value="png">PNG</ToggleGroupItem>
					<ToggleGroupItem value="jpeg">JPEG</ToggleGroupItem>
				</ToggleGroup>
				<Button
					disabled={
						!ready || busy || make.pending || saving || !(channelChosen || pgm1)
					}
					onClick={async () => {
						// The files are made from what's saved: save what isn't first.
						setSaving(true);
						const saved = await save();
						setSaving(false);
						if (!saved) return;
						const result = await make.run({ id: campaignId, fileType });
						if (result?.ok)
							setRenders(
								await getStaticRendersFn({ data: { id: campaignId } }),
							);
					}}
				>
					{busy || make.pending || saving ? (
						<Spinner data-icon="inline-start" />
					) : (
						<ImageIcon data-icon="inline-start" />
					)}
					{busy
						? "Making the files…"
						: channelChosen || pgm1
							? `Make the ${channel.toUpperCase()} files`
							: "Make the files"}
				</Button>
			</div>
			<FormError error={make.error} />
			{!channelChosen && !pgm1 && (
				<p className="text-sm text-muted-foreground">
					Choose OSMM or PSMM above first.
				</p>
			)}
			{!ready && (
				<p className="text-sm text-muted-foreground">
					Files can't be made yet: rendering isn't set up. Tell an admin.
				</p>
			)}
			{groups.map((group) => {
				const done = group.rows.every((r) => r.status === "done");
				return (
					<section
						key={group.channel}
						aria-label={`${group.channel.toUpperCase()} files`}
						className="flex flex-col gap-2"
					>
						<h3 className="text-sm font-medium">
							{group.channel.toUpperCase()} files
						</h3>
						<ul className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
							{group.rows.map((r) => (
								<li key={r.id} className="flex flex-col gap-1">
									<div className="flex aspect-square items-center justify-center overflow-hidden rounded-md bg-muted">
										{r.status === "done" && r.mediaUrl ? (
											<img
												src={r.mediaUrl}
												alt={`${FORMAT_LABELS[r.formatId]} ad`}
												loading="lazy"
												className="size-full object-contain"
											/>
										) : r.status === "failed" ? (
											<span className="text-destructive">Failed</span>
										) : (
											<span className="flex items-center gap-1 text-muted-foreground">
												<Spinner />{" "}
												{r.status === "queued" ? "Waiting" : "Making"}
											</span>
										)}
									</div>
									<div className="flex items-center justify-between gap-1">
										<span className="truncate">
											{FORMAT_LABELS[r.formatId]}
										</span>
										{r.status === "done" && r.downloadUrl && (
											<Button size="icon-sm" variant="ghost" asChild>
												<a
													href={r.downloadUrl}
													aria-label={`Download ${FORMAT_LABELS[r.formatId]} ${r.fileType.toUpperCase()}`}
												>
													<Download />
												</a>
											</Button>
										)}
									</div>
								</li>
							))}
						</ul>
						<ErrorNote
							message={group.rows.find((r) => r.status === "failed")?.error}
							boxed
						/>
						{done && (
							<Button variant="outline" className="self-start" asChild>
								<a href={`/media/static-batches/${group.rows[0].batchId}`}>
									<Download data-icon="inline-start" />
									Download all {group.channel.toUpperCase()} (ZIP)
								</a>
							</Button>
						)}
					</section>
				);
			})}
			{picked && (
				<section
					aria-label="Art only"
					className="flex flex-col gap-2 border-t pt-4"
				>
					<h3 className="text-sm font-medium">Art only</h3>
					<p className="text-sm text-muted-foreground">
						{wideReady
							? "The picked art in its default and wide sizes, without logos or text."
							: "The picked art in its default size, without logos or text."}
					</p>
					<Button variant="outline" className="self-start" asChild>
						<a href={`/media/static-art/${campaignId}`}>
							<Download data-icon="inline-start" />
							Download the art (ZIP)
						</a>
					</Button>
				</section>
			)}
		</div>
	);
}
