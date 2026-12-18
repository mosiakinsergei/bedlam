import type { PlayerRef } from "@remotion/player";
import { useRouter } from "@tanstack/react-router";
import {
	Accordion,
	AccordionHeader,
	AccordionItem,
	AccordionPanel,
	AccordionTrigger,
} from "@ui-sdk/react/accordion";
import { Field as SdkField, FieldLabel as SdkLabel } from "@ui-sdk/react/field";
import {
	SegmentedControl,
	SegmentedControlIndicator,
	SegmentedControlItem,
} from "@ui-sdk/react/segmented-control";
import {
	Select as SdkSelect,
	SelectContent as SdkSelectContent,
	SelectItem as SdkSelectItem,
	SelectTrigger as SdkSelectTrigger,
	SelectValue as SdkSelectValue,
} from "@ui-sdk/react/select";
import { Switch, SwitchThumb } from "@ui-sdk/react/switch";
import {
	Download,
	FileDown,
	Film,
	ImageIcon,
	Plus,
	RotateCcw,
	Save,
	Trash2,
} from "lucide-react";
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { ChecksNote } from "#/components/error-note";
import { LeaveGuard } from "#/components/leave-guard";
import { NumberField } from "#/components/number-field";
import { SnapSlider } from "#/components/snap-slider";
import { Button } from "#/components/ui/button";
import { Field, FieldDescription, FieldLabel } from "#/components/ui/field";
import { Input } from "#/components/ui/input";
import { Spinner } from "#/components/ui/spinner";
import { FormError } from "#/features/admin/admin-ui";
import { formatsFor, type Version } from "#/features/automation/formats";
import { CopyTimingFields, Playback } from "#/features/resizer/copy-timeline";
import { describeError, useAction } from "#/lib/use-action";
import { cn } from "#/lib/utils";
import { ActsAd, actsAdFrames, closingLogoPlace } from "#/render/ActsAd";
import { ACTS_SFX } from "#/render/acts-sound";
import {
	ACT_TRANSITION_LABELS,
	ACT_TRANSITIONS,
	type ActsAdProps,
	type ActTransition,
	actStartSeconds,
} from "#/render/acts-timing";
import { type FormatId, FPS } from "#/render/types";
import { ZoneOverlay } from "#/render/zone-overlay";
import type { RenderView } from "#/server/db/campaign-renders.server";
import {
	type ActsAssembly,
	type ActsScript,
	type ActsText,
	type AssemblyFormat,
	addTextAt,
	assemblyOf,
	autoSpeed,
	MAX_SPEED,
	MIN_SPEED,
	PLACE_KEYS,
	type PlaceKey,
	type ResolvedAssembly,
	textPlaceOf,
	textTiming,
} from "./acts";
import { getActsPreviewFn, startActsRendersFn } from "./acts.functions";
import { saveRenderSettingsFn } from "./campaigns.functions";
import { ChannelChoice } from "./channel-choice";
import { type GameLogoChoice, GameLogoPicker } from "./game-logo-picker";
import { measureActs } from "./preview-measure";
import type { RenderSettings } from "./render-settings";
import type { SoundView } from "./sound";
import { SoundPanel } from "./sound-panel";
import type { StaticSettings } from "./static";
import type { CanvasElement } from "./static-canvas";
import { useStaticPlacement } from "./static-placement";

const StaticCanvas = lazy(() => import("./static-canvas"));

const FORMAT_LABELS: Record<FormatId, string> = {
	reels: "Reels",
	stories: "Stories",
	portrait: "4:5",
	square: "1:1",
	landscape: "1200×628",
	youtube: "YouTube 16:9",
};

const ELEMENT_LABELS: Partial<Record<CanvasElement, string>> = {
	copy: "Copy",
	logo: "Brand logo",
	gameLogo: "Game logo",
	art: "Picture",
};

/** The video as the renderer draws it, with the format's zones over it. */
function PreviewActs({
	showSafe,
	...props
}: ActsAdProps & { showSafe: boolean }) {
	return (
		<>
			<ActsAd {...props} />
			{showSafe && <ZoneOverlay format={props.format} outlineSafe />}
		</>
	);
}

/** The server's props with the editor's unsaved assembly laid over them. */
function withAssembly(
	base: ActsAdProps,
	resolved: ResolvedAssembly,
	script: ActsScript,
): ActsAdProps {
	const place =
		resolved.place[base.format.id as keyof ResolvedAssembly["place"]] ?? {};
	const generated = new Set(
		script.acts.filter((a) => a.kind === "generated").map((a) => a.id),
	);
	return {
		...base,
		tweaks: place,
		acts: base.acts.map((a) => ({
			...a,
			transition: resolved.transitions[a.id] ?? a.transition,
			media:
				a.media.kind === "video" && generated.has(a.id)
					? {
							...a.media,
							start: resolved.trims[a.id] ?? 0,
							rate: resolved.speeds[a.id] ?? 1,
						}
					: a.media,
		})),
		texts: resolved.texts.map((t) => ({
			id: t.id,
			copy: t.lines,
			offer: base.offer,
			tweaks: textPlaceOf(t, base.format.id, place),
			timing: textTiming(t),
		})),
	};
}

/** The closing, as a pick in the cut strip beside the acts. */
const CLOSING = "closing";
const AUTO = "auto";

/**
 * A select's list: as wide as its longest choice, within sane bounds. Set
 * outright because the default (at least the trigger's width) came out as
 * wide as the window in Firefox.
 */
const POPUP = "w-max min-w-40! max-w-80";

const TRANSITION_ITEMS = ACT_TRANSITIONS.map((value) => ({
	value,
	label: ACT_TRANSITION_LABELS[value],
}));

/**
 * The acts put together: the live video with the copy, the brand logo and
 * the picture moved and sized on it as in the other editors; the cut, act
 * by act, with the transition between each pair; the copy with when and
 * how it comes in and goes out; then Render videos. An act without a video
 * yet plays its still, so the cut can be judged early.
 */
export default function ActsAssemblyEditor({
	campaign,
	script,
	stamp,
	thumbs,
	gameLogos,
	gameLogoId,
	sound,
	soundAvailable,
	renders,
	canRender,
}: {
	campaign: {
		id: string;
		revision: number;
		version: Version;
		channelChosen: boolean;
		pgm: boolean;
		renderSettings: RenderSettings;
	};
	/** The saved script. */
	script: ActsScript;
	/** Changes when the acts' picked stills or videos change. */
	stamp: string;
	/** Each act's picked still, for the cut strip. */
	thumbs: Record<string, string | null>;
	/** The game's logos to pick from, and the pick (null: automatic). */
	gameLogos: GameLogoChoice[];
	gameLogoId: string | null;
	/** The campaign's sound, and whether sound can be made at all. */
	sound: SoundView;
	soundAvailable: boolean;
	renders: RenderView[];
	/** The render Worker is set up. */
	canRender: boolean;
}) {
	const router = useRouter();
	const playerRef = useRef<PlayerRef | null>(null);
	const firstLine = useRef<HTMLInputElement | null>(null);
	const saved = campaign.renderSettings.acts ?? {};
	const [assembly, setAssembly] = useState<ActsAssembly>(saved);
	const [specs, setSpecs] = useState<
		{ formatId: FormatId; props: ActsAdProps }[] | null
	>(null);
	const [checks, setChecks] = useState<string[]>([]);
	const [gameBackground, setGameBackground] = useState<string | null>(null);
	const [names, setNames] = useState({
		brand: "",
		market: "",
		game: "",
		channel: "osmm",
	});
	// The After Effects export: what it is doing, or null when idle.
	const [exporting, setExporting] = useState<string | null>(null);
	const [loadError, setLoadError] = useState<string | null>(null);
	const [format, setFormat] = useState<FormatId | null>(null);
	const [textId, setTextIdRaw] = useState<string | null>(null);
	const [actId, setActIdRaw] = useState<string | null>(null);
	// One thing is edited at a time: opening the copy closes an act's or the
	// closing's settings and the other way round, so what is being edited
	// stays beside the preview instead of under another panel.
	// The two sections fold; the one being worked in opens and the other
	// closes, and either can be folded by hand.
	const [sections, setSections] = useState<string[]>(["cut"]);
	const setTextId = (id: string | null) => {
		setTextIdRaw(id);
		if (id) {
			setActIdRaw(null);
			setSections(["copy"]);
		}
	};
	const setActId = (id: string | null) => {
		setActIdRaw(id);
		if (id) {
			setTextIdRaw(null);
			setSections(["cut"]);
		}
	};
	const [element, setElement] = useState<CanvasElement | null>(null);
	const [showSafe, setShowSafe] = useState(false);
	// Sound made or switched here: the preview loads it; Render waits for it.
	const [soundStamp, setSoundStamp] = useState(0);
	const [soundBusy, setSoundBusy] = useState(false);
	const save = useAction(saveRenderSettingsFn, { success: "Video saved" });
	const start = useAction(startActsRendersFn, {
		success: "Rendering the videos",
	});
	const dirty = JSON.stringify(assembly) !== JSON.stringify(saved);
	const resolved = useMemo(
		() => assemblyOf(assembly, script),
		[assembly, script],
	);
	const starts = useMemo(() => actStartSeconds(script.acts), [script]);

	// The props per format, measured as the render container would.
	// biome-ignore lint/correctness/useExhaustiveDependencies: reloads on the stamp.
	useEffect(() => {
		let live = true;
		setLoadError(null);
		void (async () => {
			try {
				const result = await getActsPreviewFn({ data: { id: campaign.id } });
				if (!live) return;
				if (!result.ok) {
					setSpecs(null);
					setLoadError(result.message);
					return;
				}
				const measured = await Promise.all(
					result.value.specs.map(async (s) => ({
						formatId: s.formatId,
						props: await measureActs(s.props, s.trim),
					})),
				);
				if (!live) return;
				setSpecs(measured);
				setChecks(result.value.checks);
				setGameBackground(result.value.gameBackgroundUrl);
				setNames(result.value.names);
				setFormat((f) =>
					f && measured.some((s) => s.formatId === f)
						? f
						: (measured[0]?.formatId ?? null),
				);
			} catch (cause) {
				if (live)
					setLoadError(
						cause instanceof Error ? cause.message : "The preview didn't load.",
					);
			}
		})();
		return () => {
			live = false;
		};
	}, [
		campaign.id,
		campaign.revision,
		campaign.version,
		stamp,
		gameLogoId,
		soundStamp,
	]);

	const shown: FormatId = format ?? "reels";
	const base = specs?.find((s) => s.formatId === format)?.props ?? null;
	const props = useMemo(() => {
		if (!base) return null;
		const cut = withAssembly(base, resolved, script);
		// The closing as chosen here, before it is saved: an act's still or
		// the game's background, with the person's blur, darkness and size.
		const want = resolved.closing.background;
		const still = want && want !== "game" ? thumbs[want] : null;
		const background = still
			? { url: still, width: 1024, height: 1536 }
			: want === "game" && gameBackground
				? { url: gameBackground, width: 0, height: 0 }
				: cut.closing.background;
		const own = background !== cut.closing.background;
		return {
			...cut,
			closing: {
				...cut.closing,
				background,
				blur:
					resolved.closing.blur ?? (own ? (still ? 0.3 : 0) : cut.closing.blur),
				dim:
					resolved.closing.dim ??
					(own ? (still ? 0.35 : 0.2) : cut.closing.dim),
				logoSize: resolved.closing.logoSize ?? cut.closing.logoSize,
			},
		};
	}, [base, resolved, script, thumbs, gameBackground]);
	const setClosing = (patch: NonNullable<ActsAssembly["closing"]>) =>
		setAssembly((a) => ({ ...a, closing: { ...a.closing, ...patch } }));
	const backgrounds = [
		{ value: AUTO, label: "Automatic" },
		...(gameBackground
			? [{ value: "game", label: "The game's background" }]
			: []),
		...script.acts
			.filter((a) => thumbs[a.id])
			.map((a) => ({
				value: a.id,
				label: `Act ${script.acts.indexOf(a) + 1}'s still`,
			})),
	];

	const text = resolved.texts.find((t) => t.id === textId) ?? null;
	// The piece of copy the preview's handle moves: the one being edited,
	// else the first. Each piece has its own place per format.
	const placed = text ?? resolved.texts[0] ?? null;
	const sharedPlace = resolved.place[shown as AssemblyFormat] ?? {};
	const copyPlace = placed
		? textPlaceOf(placed, shown, sharedPlace)
		: { textX: 0, textY: 0, textSize: 1 };
	// The copy, the logos and the picture are placed on the preview, per
	// format, by the hook the static and Resizer editors use. What it
	// writes for the copy goes to that piece; the rest to the format.
	const placement = useStaticPlacement({
		settings: { [shown]: { ...sharedPlace, ...copyPlace } } as StaticSettings,
		setSettings: (change) =>
			setAssembly((a) => {
				const texts = assemblyOf(a, script).texts;
				const at = texts.find((t) => t.id === placed?.id) ?? null;
				const shared = a.place?.[shown as AssemblyFormat] ?? {};
				const start = at ? textPlaceOf(at, shown, shared) : copyPlace;
				const after =
					change({ [shown]: { ...shared, ...start } } as StaticSettings)[
						shown
					] ?? {};
				const { textX, textY, textSize, ...rest } = after;
				const own = Object.fromEntries(
					PLACE_KEYS.flatMap((k) =>
						k.startsWith("text") || rest[k as keyof typeof rest] === undefined
							? []
							: [[k, rest[k as keyof typeof rest]]],
					),
				);
				const moved =
					at &&
					(textX !== start.textX ||
						textY !== start.textY ||
						textSize !== start.textSize);
				return {
					...a,
					place: { ...a.place, [shown]: own },
					...(moved && {
						texts: texts.map((t) =>
							t.id === at.id
								? {
										...t,
										place: {
											...t.place,
											[shown]: {
												x: textX ?? 0,
												y: textY ?? 0,
												size: textSize ?? 1,
											},
										},
									}
								: t,
						),
					}),
				};
			}),
		format: shown,
		formats: [shown],
	});

	const setTexts = (texts: ActsText[]) => setAssembly((a) => ({ ...a, texts }));
	const patchText = (id: string, patch: Partial<ActsText>) =>
		setTexts(resolved.texts.map((t) => (t.id === id ? { ...t, ...patch } : t)));
	const act = script.acts.find((a) => a.id === actId) ?? null;
	const actShot = props?.acts.find((a) => a.id === actId) ?? null;
	const seek = (seconds: number) =>
		playerRef.current?.seekTo(Math.round(seconds * FPS));
	const hasPlacement =
		PLACE_KEYS.some(
			(k: PlaceKey) =>
				resolved.place[shown as AssemblyFormat]?.[k] !== undefined,
		) || resolved.texts.some((t) => t.place?.[shown as AssemblyFormat]);

	const formats = formatsFor(campaign.version);
	const making = new Set(
		renders
			.filter(
				(r) =>
					r.channel === campaign.version &&
					(r.status === "queued" || r.status === "rendering"),
			)
			.map((r) => r.formatId),
	);
	const allMaking = formats.every((f) => making.has(f));
	const active = renders.some(
		(r) => r.status === "queued" || r.status === "rendering",
	);
	// The render Worker updates the rows; refresh while it works.
	useEffect(() => {
		if (!active) return;
		const timer = window.setInterval(() => void router.invalidate(), 5000);
		return () => window.clearInterval(timer);
	}, [active, router]);

	// The game logo can be grabbed only while it is on screen, in the
	// closing; before that a click there is on the picture.
	const [inClosing, setInClosing] = useState(false);
	const [playerReady, setPlayerReady] = useState(false);
	const closingFrom = resolved.total - script.closing.seconds;
	useEffect(() => {
		const timer = window.setInterval(() => {
			const frame = playerRef.current?.getCurrentFrame() ?? 0;
			setInClosing(frame / FPS >= closingFrom - 0.01);
			// The player loads after the page: once it is there, the
			// timeline is drawn again so it starts following it.
			setPlayerReady(Boolean(playerRef.current));
		}, 200);
		return () => window.clearInterval(timer);
	}, [closingFrom]);

	const waits = !canRender
		? "Rendering isn't set up."
		: soundBusy
			? "The sound is being made; rendering waits for it."
			: dirty
				? "Save the video first: files are made from what is saved."
				: null;

	return (
		<div className="flex flex-col gap-6">
			<LeaveGuard
				when={dirty}
				title="Leave without saving the video?"
				description="Your cuts, copy and placement aren't saved yet."
			/>
			<FormError error={save.error ?? start.error} />
			{loadError && (
				<p className="text-muted-foreground text-sm" role="status">
					{loadError}
				</p>
			)}
			{!specs && !loadError && (
				<p className="flex items-center gap-2 text-muted-foreground text-sm">
					<Spinner /> Loading the preview…
				</p>
			)}
			{props && format && (
				<>
					<div className="flex flex-wrap items-center gap-x-6 gap-y-3">
						<ChannelChoice
							id="acts-version"
							campaignId={campaign.id}
							channel={campaign.version}
							chosen={campaign.channelChosen}
							pgm={campaign.pgm}
							shownAsPicked
							inline
						/>
						<SegmentedControl
							aria-label="Format shown"
							value={format}
							onValueChange={(v) => v && setFormat(v as FormatId)}
						>
							<SegmentedControlIndicator />
							{(specs ?? []).map((s) => (
								<SegmentedControlItem key={s.formatId} value={s.formatId}>
									{FORMAT_LABELS[s.formatId]}
								</SegmentedControlItem>
							))}
						</SegmentedControl>
						<SdkField className="flex-row items-center gap-2">
							<Switch checked={showSafe} onCheckedChange={setShowSafe}>
								<SwitchThumb />
							</Switch>
							<SdkLabel className="text-sm">Safe zones</SdkLabel>
						</SdkField>
						<Button
							className="ms-auto"
							variant={dirty ? "default" : "outline"}
							disabled={!dirty || save.pending}
							onClick={() =>
								void save.run({
									id: campaign.id,
									revision: campaign.revision,
									settings: { ...campaign.renderSettings, acts: assembly },
								})
							}
						>
							{save.pending ? (
								<Spinner data-icon="inline-start" />
							) : (
								<Save data-icon="inline-start" />
							)}
							{dirty ? "Save the video" : "Saved"}
						</Button>
						<Button
							disabled={
								!canRender ||
								dirty ||
								checks.length > 0 ||
								start.pending ||
								allMaking ||
								soundBusy
							}
							onClick={() => void start.run({ id: campaign.id })}
						>
							{start.pending || allMaking ? (
								<Spinner data-icon="inline-start" />
							) : (
								<Film data-icon="inline-start" />
							)}
							{allMaking
								? "Rendering…"
								: `Render ${formats.map((f) => FORMAT_LABELS[f]).join(" and ")}`}
						</Button>
					</div>

					<div className="grid gap-6 lg:grid-cols-[minmax(0,24rem)_minmax(0,1fr)]">
						<div className="flex flex-col gap-3 self-start lg:sticky lg:top-4">
							<div className="rounded-md bg-muted p-2">
								<Suspense fallback={<Spinner />}>
									<StaticCanvas
										props={props}
										showSafe={showSafe}
										selected={element}
										onSelect={(picked) => {
											setElement(picked);
											// The logo is the closing's: its settings open with it.
											if (picked === "gameLogo") setActId(CLOSING);
											// The copy picked on the preview opens for editing.
											if (picked === "copy")
												setTextId(textId ?? resolved.texts[0]?.id ?? null);
										}}
										gameLogoAt={
											inClosing && props.closing.logo
												? closingLogoPlace(props)
												: null
										}
										{...placement.canvas}
										copyAt={{
											tweaks: copyPlace,
											offer: Boolean(props.offer),
										}}
										video={{
											durationInFrames: actsAdFrames(props),
											playerRef,
											player: { component: PreviewActs, inputProps: props },
										}}
										onEditCopy={() => {
											if (!textId && resolved.texts[0])
												setTextId(resolved.texts[0].id);
											window.setTimeout(() => firstLine.current?.focus(), 0);
										}}
									/>
								</Suspense>
							</div>
							<Playback
								key={playerReady ? "ready" : "loading"}
								playerRef={playerRef}
								seconds={resolved.total}
								segments={resolved.texts.map((t, i) => ({
									id: t.id,
									label: `Copy ${i + 1}`,
									in: t.in,
									out: t.out,
								}))}
								selected={textId}
								onSelect={setTextId}
								snaps={[
									...new Set([
										...Object.values(starts),
										closingFrom,
										...resolved.texts.flatMap((t) =>
											t.out === null ? [t.in] : [t.in, t.out],
										),
									]),
								].filter((t) => t > 0)}
							/>
							<div className="flex flex-wrap items-center gap-2 text-muted-foreground text-sm">
								<p className="min-w-0 flex-1">
									{element
										? `${ELEMENT_LABELS[element] ?? "Selected"}: drag to move, arrow keys to nudge, + and − to size.`
										: "Click the copy, a logo or the picture on the preview to move and size it."}
								</p>
								{hasPlacement && (
									<Button
										variant="ghost"
										size="sm"
										onClick={() =>
											setAssembly((a) => ({
												...a,
												place: { ...a.place, [shown]: {} },
												// Every piece of copy goes back to the format's place.
												...(a.texts && {
													texts: a.texts.map((t) => {
														const {
															[shown as AssemblyFormat]: _drop,
															...rest
														} = t.place ?? {};
														return { ...t, place: rest };
													}),
												}),
											}))
										}
									>
										<RotateCcw data-icon="inline-start" />
										Reset {FORMAT_LABELS[shown]}
									</Button>
								)}
							</div>
						</div>

						<Accordion
							value={sections}
							onValueChange={(v) => setSections(v as string[])}
							// ui-sdk caps an accordion at 28rem; here it is the column.
							className="min-w-0 max-w-none"
						>
							<AccordionItem value="cut">
								<AccordionHeader>
									<AccordionTrigger>
										Transitions
										<span className="me-auto ps-2 font-normal text-muted-foreground">
											{script.acts.length} acts and the closing
										</span>
									</AccordionTrigger>
								</AccordionHeader>
								<AccordionPanel className="flex flex-col gap-4">
									<FieldDescription>
										Pick how each act hands over to the next. Click an act to
										set its speed, or the logo to change the closing.
									</FieldDescription>
									<ol className="flex flex-wrap items-center gap-x-1 gap-y-3">
										{script.acts.map((a, i) => (
											<li
												key={a.id}
												className="flex shrink-0 items-center gap-1"
											>
												<button
													type="button"
													aria-pressed={a.id === actId}
													aria-label={`Act ${i + 1}: ${a.title}, ${a.seconds} seconds`}
													onClick={() => {
														setActId(a.id);
														seek(starts[a.id] ?? 0);
													}}
													className={cn(
														"flex w-16 flex-col gap-1 rounded-md border-2 p-1 text-start outline-none focus-visible:ring-2 focus-visible:ring-ring",
														a.id === actId
															? "border-primary"
															: "border-transparent hover:border-border",
													)}
												>
													<span className="flex aspect-[2/3] items-center justify-center overflow-hidden rounded bg-muted">
														{thumbs[a.id] ? (
															<img
																src={thumbs[a.id] ?? ""}
																alt=""
																loading="lazy"
																className="size-full object-cover"
															/>
														) : a.kind === "footage" ? (
															<Film
																className="size-4 text-muted-foreground"
																aria-hidden
															/>
														) : (
															<ImageIcon
																className="size-4 text-muted-foreground"
																aria-hidden
															/>
														)}
													</span>
													<span className="truncate text-xs tabular-nums">
														{i + 1} · {a.seconds} s
													</span>
												</button>
												<SdkSelect
													items={TRANSITION_ITEMS}
													value={resolved.transitions[a.id]}
													onValueChange={(v) =>
														v &&
														setAssembly((s) => ({
															...s,
															transitions: {
																...s.transitions,
																[a.id]: v as ActTransition,
															},
														}))
													}
												>
													<SdkSelectTrigger
														aria-label={`After act ${i + 1}`}
														className="h-8 w-28 justify-between text-xs"
													>
														<SdkSelectValue />
													</SdkSelectTrigger>
													<SdkSelectContent className={POPUP}>
														{TRANSITION_ITEMS.map((item) => (
															<SdkSelectItem
																key={item.value}
																value={item.value}
															>
																{item.value === "burst" && props.noMoney
																	? "Burst of gems"
																	: item.label}
															</SdkSelectItem>
														))}
													</SdkSelectContent>
												</SdkSelect>
											</li>
										))}
										<li className="shrink-0">
											<button
												type="button"
												aria-pressed={actId === CLOSING}
												aria-label={`The closing: the game's logo, ${script.closing.seconds} seconds`}
												onClick={() => {
													setActId(CLOSING);
													seek(closingFrom + 1);
												}}
												className={cn(
													"flex w-16 flex-col gap-1 rounded-md border-2 p-1 text-start outline-none focus-visible:ring-2 focus-visible:ring-ring",
													actId === CLOSING
														? "border-primary"
														: "border-transparent hover:border-border",
												)}
											>
												<span className="flex aspect-[2/3] items-center justify-center rounded bg-muted px-1 text-center text-muted-foreground text-xs">
													Logo
												</span>
												<span className="truncate text-xs tabular-nums">
													{script.closing.seconds} s
												</span>
											</button>
										</li>
									</ol>
									{act && (
										<div className="flex flex-wrap items-end gap-4 rounded-lg border p-3">
											<p className="min-w-0 flex-1 basis-48 text-sm">
												<span className="font-medium">{act.title}</span>
												<span className="block text-muted-foreground">
													{actShot?.media.kind === "video"
														? act.kind === "footage"
															? "The game's own footage."
															: "Its video, played from a start second at a speed."
														: "No video yet: its still plays."}
												</span>
											</p>
											{act.kind === "generated" &&
												actShot?.media.kind === "video" && (
													<>
														<Field className="w-28">
															<FieldLabel htmlFor="asm-speed">
																Speed (×)
															</FieldLabel>
															<NumberField
																id="asm-speed"
																min={MIN_SPEED}
																max={MAX_SPEED}
																step={0.25}
																value={resolved.speeds[act.id]}
																onValueChange={(v) =>
																	setAssembly((s) => ({
																		...s,
																		speeds: { ...s.speeds, [act.id]: v },
																	}))
																}
															/>
														</Field>
														<Field className="w-28">
															<FieldLabel htmlFor="asm-start">
																Starts at (s)
															</FieldLabel>
															<NumberField
																id="asm-start"
																min={0}
																max={30}
																step={0.1}
																value={resolved.trims[act.id]}
																onValueChange={(v) =>
																	setAssembly((s) => ({
																		...s,
																		trims: { ...s.trims, [act.id]: v },
																	}))
																}
															/>
														</Field>
														{resolved.speeds[act.id] !==
															autoSpeed(act.seconds) && (
															<Button
																variant="ghost"
																size="sm"
																onClick={() =>
																	setAssembly((s) => {
																		const { [act.id]: _drop, ...speeds } =
																			s.speeds ?? {};
																		return { ...s, speeds };
																	})
																}
															>
																<RotateCcw data-icon="inline-start" />
																Automatic speed
															</Button>
														)}
													</>
												)}
										</div>
									)}
									{actId === CLOSING && (
										<div className="flex flex-col gap-5 rounded-lg border p-3">
											<Field className="max-w-xs">
												<FieldLabel id="asm-closing-bg">
													Behind the logo
												</FieldLabel>
												<SdkSelect
													items={backgrounds}
													value={assembly.closing?.background ?? AUTO}
													onValueChange={(v) =>
														v &&
														setClosing({
															background: v === AUTO ? undefined : String(v),
														})
													}
												>
													<SdkSelectTrigger
														aria-labelledby="asm-closing-bg"
														className="w-full justify-between"
													>
														<SdkSelectValue />
													</SdkSelectTrigger>
													<SdkSelectContent className={POPUP}>
														{backgrounds.map((item) => (
															<SdkSelectItem
																key={item.value}
																value={item.value}
															>
																{item.label}
															</SdkSelectItem>
														))}
													</SdkSelectContent>
												</SdkSelect>
											</Field>
											<div className="grid gap-x-6 gap-y-4 sm:grid-cols-3">
												<SnapSlider
													label="Blur"
													min={0}
													max={1}
													step={0.01}
													snaps={[0, 0.25, 0.5, 0.75, 1]}
													format={{ style: "percent" }}
													value={props.closing.blur ?? 0}
													onValueChange={(blur) => setClosing({ blur })}
												/>
												<SnapSlider
													label="Darken"
													min={0}
													max={1}
													step={0.01}
													snaps={[0, 0.25, 0.5, 0.75, 1]}
													format={{ style: "percent" }}
													value={props.closing.dim ?? 0}
													onValueChange={(dim) => setClosing({ dim })}
												/>
												<SnapSlider
													label="Logo size"
													min={0.4}
													max={1.6}
													step={0.01}
													snaps={[0.5, 0.75, 1, 1.25, 1.5]}
													format={{ style: "percent" }}
													value={props.closing.logoSize ?? 1}
													onValueChange={(logoSize) => setClosing({ logoSize })}
												/>
											</div>
											<GameLogoPicker
												campaignId={campaign.id}
												choices={gameLogos}
												value={gameLogoId}
											/>
										</div>
									)}
								</AccordionPanel>
							</AccordionItem>

							<AccordionItem value="copy">
								<AccordionHeader>
									<AccordionTrigger>
										Copy
										<span className="me-auto ps-2 font-normal text-muted-foreground">
											{resolved.texts.length === 1
												? "1 piece"
												: `${resolved.texts.length} pieces`}
										</span>
									</AccordionTrigger>
								</AccordionHeader>
								<AccordionPanel className="flex flex-col gap-4">
									{props.offer && (
										<FieldDescription>
											PSMM shows the welcome offer at these times in place of
											the words; the offer itself is edited under Static ads.
										</FieldDescription>
									)}
									<div className="flex flex-wrap gap-2">
										{resolved.texts.map((t, i) => (
											<Button
												key={t.id}
												variant={t.id === textId ? "secondary" : "outline"}
												size="sm"
												aria-pressed={t.id === textId}
												onClick={() => {
													setTextId(t.id);
													seek(t.in + 0.6);
												}}
											>
												Copy {i + 1}: {t.lines.join(" ").trim() || "empty"}
											</Button>
										))}
										{resolved.texts.length < 8 && (
											<Button
												variant="outline"
												size="sm"
												onClick={() => {
													const at =
														Math.round(
															((playerRef.current?.getCurrentFrame() ?? 0) /
																FPS) *
																10,
														) / 10;
													const id = `t-${Date.now().toString(36)}`;
													setTexts(addTextAt(resolved.texts, at, id));
													setTextId(id);
												}}
											>
												<Plus data-icon="inline-start" />
												Add copy at the playhead
											</Button>
										)}
									</div>
									{text && (
										<div className="flex flex-col gap-4 rounded-lg border p-3">
											{!props.offer && (
												<div className="grid gap-3 sm:grid-cols-2">
													<Field>
														<FieldLabel htmlFor="asm-line-1">
															First line
														</FieldLabel>
														<Input
															id="asm-line-1"
															ref={firstLine}
															value={text.lines[0]}
															onChange={(e) =>
																patchText(text.id, {
																	lines: [e.target.value, text.lines[1]],
																})
															}
														/>
													</Field>
													<Field>
														<FieldLabel htmlFor="asm-line-2">
															Second line
														</FieldLabel>
														<Input
															id="asm-line-2"
															value={text.lines[1]}
															onChange={(e) =>
																patchText(text.id, {
																	lines: [text.lines[0], e.target.value],
																})
															}
														/>
													</Field>
												</div>
											)}
											<CopyTimingFields
												timing={textTiming(text)}
												seconds={resolved.total}
												playerRef={playerRef}
												onChange={(next) => patchText(text.id, next)}
											/>
											<Button
												variant="ghost"
												size="sm"
												className="self-start"
												onClick={() => {
													setTexts(
														resolved.texts.filter((t) => t.id !== text.id),
													);
													setTextId(null);
												}}
											>
												<Trash2 data-icon="inline-start" />
												Remove this copy
											</Button>
										</div>
									)}
								</AccordionPanel>
							</AccordionItem>
							<AccordionItem value="sound">
								<AccordionHeader>
									<AccordionTrigger>
										Sound
										<span className="me-auto ps-2 font-normal text-muted-foreground">
											{sound.off
												? "off"
												: sound.making || soundBusy
													? "being made"
													: sound.music.ready
														? "music and effects"
														: "not made yet"}
										</span>
									</AccordionTrigger>
								</AccordionHeader>
								<AccordionPanel>
									<SoundPanel
										campaignId={campaign.id}
										sound={sound}
										available={soundAvailable}
										plan={{
											timeline: {
												cut1: script.acts[0]?.seconds ?? 0,
												cut2: closingFrom,
												total: resolved.total,
												// The round's result: where the last act begins.
												win: starts[script.acts.at(-1)?.id ?? ""] ?? null,
											},
											effects: ACTS_SFX.length,
										}}
										onChanged={() => setSoundStamp((n) => n + 1)}
										onBusy={setSoundBusy}
									/>
								</AccordionPanel>
							</AccordionItem>
						</Accordion>
					</div>
				</>
			)}

			{specs && (
				<div className="flex flex-col gap-4 border-t pt-4">
					<div className="flex flex-wrap items-center gap-3">
						<Button
							variant="outline"
							disabled={dirty || exporting !== null}
							onClick={async () => {
								setExporting("Preparing…");
								try {
									const { exportActsPackage } = await import(
										"./ae-export/acts-package"
									);
									const done = await exportActsPackage(
										{ specs, names },
										(message) => setExporting(message),
									);
									toast.success("After Effects package saved", {
										description: `${done.name}.zip, ${done.formats} formats${
											done.skipped.length
												? `; ${done.skipped.length} files couldn't be downloaded (listed in the package)`
												: ""
										}.`,
									});
								} catch (cause) {
									toast.error("The After Effects export failed", {
										description: describeError(cause),
									});
								} finally {
									setExporting(null);
								}
							}}
						>
							{exporting ? (
								<Spinner data-icon="inline-start" />
							) : (
								<FileDown data-icon="inline-start" />
							)}
							{exporting ?? "Export to After Effects"}
						</Button>
						{waits && <p className="text-muted-foreground text-sm">{waits}</p>}
					</div>
					{!dirty && (
						<ChecksNote items={checks} title="Before the files" boxed={false} />
					)}
					<Renders
						renders={renders.filter((r) => r.channel === campaign.version)}
					/>
				</div>
			)}
		</div>
	);
}

/** The version's videos: being made, finished (watch, download) or failed. */
function Renders({ renders }: { renders: RenderView[] }) {
	if (renders.length === 0) return null;
	return (
		<ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
			{renders.map((r) => (
				<li key={r.id} className="flex flex-col gap-2">
					<p className="font-medium text-sm">{FORMAT_LABELS[r.formatId]}</p>
					{r.status === "done" && r.mediaUrl ? (
						<>
							{/* biome-ignore lint/a11y/useMediaCaption: an ad without speech. */}
							<video
								src={r.mediaUrl}
								controls
								playsInline
								preload="metadata"
								className="max-h-80 w-full rounded-md bg-black object-contain"
							/>
							{r.downloadUrl && (
								<Button variant="outline" size="sm" asChild>
									<a href={r.downloadUrl}>
										<Download data-icon="inline-start" />
										Download
									</a>
								</Button>
							)}
						</>
					) : r.status === "failed" ? (
						<p className="text-destructive text-sm" role="alert">
							{r.error ?? "The render failed."}
						</p>
					) : (
						<p className="flex items-center gap-2 text-muted-foreground text-sm">
							<Spinner />
							{r.status === "rendering"
								? `Rendering${r.progress ? ` ${Math.round(r.progress * 100)}%` : ""}…`
								: "Waiting for a render server…"}
						</p>
					)}
				</li>
			))}
		</ul>
	);
}
