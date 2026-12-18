import { Player, type PlayerRef } from "@remotion/player";
import { Link } from "@tanstack/react-router";
import {
	Check,
	CircleAlert,
	Plus,
	Redo2,
	RotateCcw,
	SlidersHorizontal,
	Undo2,
} from "lucide-react";
import {
	type KeyboardEvent,
	type PointerEvent,
	type ReactNode,
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { AbsoluteFill } from "remotion";
import { SnapOverlay } from "#/components/snap";
import { Button } from "#/components/ui/button";
import { Field, FieldGroup, FieldLabel } from "#/components/ui/field";
import { Input } from "#/components/ui/input";
import { Spinner } from "#/components/ui/spinner";
import { Switch } from "#/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "#/components/ui/toggle-group";
import { formatsFor, type Version } from "#/features/automation/formats";
import { BuiltHandles } from "#/features/slot-studio/built-handles";
import { useBuiltSlot } from "#/features/slot-studio/built-slot-store";
import { briefError } from "#/lib/friendly-error";
import { describeError } from "#/lib/use-action";
import { cn } from "#/lib/utils";
import { loadRenderFonts } from "#/render/fonts";
import { layoutOf } from "#/render/layout";
import { SlotAd, slotShown } from "#/render/SlotAd";
import { PLAYER_AUDIO_TAGS } from "#/render/SoundTrack";
import {
	type Box,
	boxOfRect,
	FREE_MOVE_KEY,
	GRID_PX,
	type Guide,
	gridOf,
	NEAR_PX,
	type SnapRules,
	snapMove,
	snapResize,
	snapTargets,
} from "#/render/snap";
import { textLayerFrom, textLayerSet } from "#/render/text-layers";
import {
	CLOSING_COPY_KEYS,
	type CopyLook,
	closingCopyOf,
	type FormatId,
	FPS,
	footageSeconds,
	hookSeconds,
	LOOK_LIMITS,
	type Rect,
	type RenderProps,
	sectionAt,
	TWEAKS,
	type TweakKey,
	totalFrames,
	tweaksOf,
	VIDEO_SECTIONS,
	type VideoSection,
} from "#/render/types";
import { ZoneOverlay } from "#/render/zone-overlay";
import type { SlotView } from "#/server/db/campaign-slots.server";
import type { CampaignPage } from "#/server/db/campaigns.server";
import { useAutosaved, useCampaignAutosave } from "./autosave";
import { getPreviewFn, saveRenderSettingsFn } from "./campaigns.functions";
import { type DisclaimerChoice, DisclaimerPicker } from "./disclaimer-picker";
import { SaveState, SelectionCard, SettingsSection } from "./editor-parts";
import { type GameLogoChoice, GameLogoPicker } from "./game-logo-picker";
import { GameplayPicker } from "./gameplay-picker";
import { OfferEditor } from "./offer-editor";
import { PLACEHOLDER_LINES } from "./placeholder";
import { measureProps } from "./preview-measure";
import {
	type AddedText,
	DEFAULT_TEXT_PLACE,
	MAX_TEXTS,
	type RenderSettings,
	SETTING_FORMATS,
	type TextPlace,
	textPlaceIn,
	textsFor,
	tweaksFor,
} from "./render-settings";
import { SlotPicker } from "./slot-production";
import type { SoundView } from "./sound";
import { SoundPanel } from "./sound-panel";
import {
	EMPTY_OFFER,
	hasOffer,
	type OfferInput,
	type OfferLayoutId,
	offerForBrand,
} from "./static";
import { saveOfferFn, suggestOfferFn } from "./static.functions";
import {
	Amount,
	CopyTypography,
	PlaceFields,
	SECTION_LABELS,
	TextFields,
} from "./typography-controls";
import { useUndo } from "./use-undo";

const FORMAT_LABELS: Record<FormatId, string> = {
	square: "Square",
	portrait: "4:5",
	landscape: "1200×628 (legacy)",
	reels: "Reels",
	stories: "Stories",
	youtube: "YouTube 16:9",
};

/**
 * What the working area shows right now: "Render videos" sends exactly
 * this (owner, 2026-10-23). It saves itself as people work.
 */
export interface WorkingState {
	settings: RenderSettings;
	/** PSMM: the welcome offer as typed; null for OSMM copy. */
	offer: { text: OfferInput; layout: OfferLayoutId } | null;
	/** The formats the preview offers, in render order. */
	formats: FormatId[];
	/** Saves anything not saved yet; false when that failed. */
	save: () => Promise<boolean>;
	/** The sound is being made; videos rendered now would miss it. */
	soundBusy: boolean;
}
type Copy = { headline: [string, string]; packshot: [string, string] };
type PreviewProps = RenderProps & { showSafe: boolean };
/** What the template places; added texts are elements too (`text:<id>`). */
type Fixed = "logo" | "copy" | "packCopy" | "pack" | "slot" | "art";
type TextElement = `text:${string}`;
type Element = Fixed | TextElement;
const isText = (e: Element | null): e is TextElement =>
	Boolean(e?.startsWith("text:"));
const textIdOf = (e: TextElement) => e.slice(5);

/** The ad with the format's safe zones drawn over it, for the preview only. */
function PreviewAd({ showSafe, ...props }: PreviewProps) {
	return (
		<AbsoluteFill>
			<SlotAd {...props} />
			{showSafe && <ZoneOverlay format={props.format} />}
		</AbsoluteFill>
	);
}

const MOVES: Record<Fixed, [TweakKey, TweakKey]> = {
	logo: ["logoX", "logoY"],
	copy: ["textX", "textY"],
	packCopy: ["packTextX", "packTextY"],
	pack: ["packX", "packY"],
	slot: ["slotX", "slotY"],
	art: ["packArtX", "packArtY"],
};
/** What a corner pull (or + and -) sizes. */
const SIZES: Record<Fixed, TweakKey> = {
	logo: "logoSize",
	copy: "textSize",
	packCopy: "packTextSize",
	pack: "packLogoSize",
	slot: "slotSize",
	art: "packArtScale",
};
/** Places and sizes: each format's own, set on its preview. */
/** What turns: the copy blocks (and the offer, which sits in the copy's place). */
const ROTATES: Partial<Record<Fixed, TweakKey>> = {
	copy: "textRotate",
	packCopy: "packTextRotate",
};
const PLACE_KEYS = new Set<TweakKey>([
	...Object.values(MOVES).flat(),
	...Object.values(SIZES),
	...Object.values(ROTATES),
]);
/** The rest of each element's settings, shown while it is selected. */
const OWN_KEYS: Record<Fixed, TweakKey[]> = {
	logo: ["logoShadowOpacity"],
	copy: ["copyShadowOpacity", "wordSpacing"],
	packCopy: ["copyShadowOpacity", "wordSpacing"],
	pack: [],
	slot: ["slotTrimTop", "slotTrimBottom"],
	art: ["packArtScale"],
};
const LABELS: Record<Fixed, string> = {
	logo: "Brand logo",
	copy: "Opening copy",
	packCopy: "Closing copy",
	pack: "Game logo",
	slot: "Slot",
	art: "Closing image",
};
/** Shorter names inside the selection card. */
const OWN_LABELS: Partial<Record<TweakKey, string>> = {
	logoShadowOpacity: "Shadow",
	copyShadowOpacity: "Shadow",
	slotTrimTop: "Trim the top",
	slotTrimBottom: "Trim the bottom",
	packArtScale: "Size",
	wordSpacing: "Word spacing",
};
/** The preview's height: the window less the header, toolbar and render row. */
const PLAYER_HEIGHT = "max(22rem, calc(100dvh - 15.5rem))";
type SectionId =
	| "copy"
	| "texts"
	| "slot"
	| "sound"
	| "logo"
	| "disclaimer"
	| "more";
/** The settings group that belongs to an element selected in the video. */
const SECTION_OF: Partial<Record<Fixed, SectionId>> = {
	copy: "copy",
	packCopy: "copy",
	slot: "slot",
	pack: "logo",
};
/** A new text's id: short, lower case, unique enough within one video. */
const newTextId = () => Math.random().toString(36).slice(2, 10).padEnd(4, "0");
const SECTION_SHORT: Record<VideoSection, string> = SECTION_LABELS;
/** The player's control bar, in screen pixels, which the image handle leaves free. */
const CONTROLS_PX = 56;
/** The closing image snaps from further, as the static ad's art does. */
const ART_SNAP = 0.04;
/** Rarely needed; folded under "More". */
const MORE_KEYS: TweakKey[] = [
	"hookSeconds",
	"packshotSeconds",
	"effects",
	"disclaimerShadowOpacity",
];

const clampTo = (key: TweakKey, v: number) =>
	Math.min(TWEAKS[key].max, Math.max(TWEAKS[key].min, v));

/** The first offer for a campaign is asked for once per page, however many editors mount. */
const offerAsked = new Set<string>();

/**
 * The videos live in the browser from the renderer's own template (owner,
 * 2026-10-26 rework). Everything placed is placed on the preview: select
 * the brand logo, the copy, the slot (and its parts, for a built slot), or
 * in the closing shot the game logo and image; drag to move, pull a corner
 * or press + and - to size, arrows to nudge. Drags always snap (⌥/Alt
 * frees one). The selected element's own settings show beside it; the
 * copy or welcome offer, the gameplay, the game logo and the disclaimer
 * follow. Changes save themselves.
 */
export default function VideoEditor({
	campaignId,
	revision,
	saved,
	original,
	channel,
	psmm,
	offer: savedOffer,
	offerLayout,
	offerLayouts,
	gameLogos,
	gameLogoId,
	disclaimer,
	slots,
	isAdmin = false,
	gameplay,
	videos,
	sound,
	soundAvailable = false,
	toolbar,
	actions,
}: {
	campaignId: string;
	revision: number;
	saved: RenderSettings;
	/** The script's copy, which edited copy replaces. */
	original: Copy;
	/** OSMM, PSMM or YouTube PGM: its zones, disclaimer, layout and formats load with the specs. */
	channel: Version;
	psmm: boolean;
	/** PSMM: the campaign's one offer and its arrangement. */
	offer: OfferInput | null;
	offerLayout: OfferLayoutId;
	offerLayouts: OfferLayoutId[];
	gameLogos: GameLogoChoice[];
	gameLogoId: string | null;
	disclaimer: DisclaimerChoice;
	slots: SlotView[];
	/** Admins also see why slot models failed, in the providers' words. */
	isAdmin?: boolean;
	/** The video's gameplay moment as saved, and the game's videos. */
	gameplay: CampaignPage["gameplay"];
	videos: NonNullable<CampaignPage["manifest"]>["motion"];
	/** The campaign's music and effects, and whether ElevenLabs is set up. */
	sound: SoundView;
	soundAvailable?: boolean;
	toolbar?: ReactNode;
	actions?: (state: WorkingState) => ReactNode;
}) {
	const [showSafe, setShowSafe] = useState(false);
	const builtSlot = useBuiltSlot();
	// A new slot pick (or its first take arriving) changes the specs.
	const picked = slots.find((s) => s.current && s.selected);
	// Its cut-out arriving changes the specs too.
	const pickedSlot = picked ? `${picked.id}:${picked.cutout ?? ""}` : null;
	const [specs, setSpecs] = useState<Partial<
		Record<FormatId, RenderProps>
	> | null>(null);
	const [loadError, setLoadError] = useState<string | null>(null);
	const [format, setFormat] = useState<FormatId>("reels");
	const [selected, setSelected] = useState<Element | null>(null);
	// The settings column's groups; selecting something in the video opens its own.
	const [open, setOpen] = useState<Record<SectionId, boolean>>({
		copy: true,
		texts: false,
		slot: false,
		sound: false,
		logo: false,
		disclaimer: false,
		more: false,
	});
	const select = useCallback((element: Element | null) => {
		setSelected(element);
		const id = isText(element)
			? "texts"
			: element && SECTION_OF[element as Fixed];
		if (id) setOpen((o) => (o[id] ? o : { ...o, [id]: true }));
	}, []);
	// "Opening / Slot / Closing": the player goes there and stops, so what
	// belongs to that part of the video can be selected (owner, 2026-11-27:
	// the closing copy and game logo could only be caught while they played).
	const [jump, setJump] = useState<{ frame: number; n: number } | null>(null);
	const [nowSection, setNowSection] = useState<VideoSection>("hook");
	// A new sound (made again, switched off or on) loads the specs again.
	const [soundVersion, setSoundVersion] = useState(0);
	const [soundBusy, setSoundBusy] = useState(false);
	const soundChanged = useCallback(() => setSoundVersion((v) => v + 1), []);

	// Settings and the offer save as people work, one save at a time.
	const autosave = useCampaignAutosave(revision);
	const [settings, storeSettings, flushSettings] = useAutosaved<RenderSettings>(
		{
			saved,
			save: async (next) => {
				let ok = false;
				await autosave.run(async (rev) => {
					const result = await saveRenderSettingsFn({
						data: { id: campaignId, revision: rev, settings: next },
					});
					ok = result.ok;
					return result;
				});
				return ok;
			},
		},
	);
	// Every change to places, sizes, typography and added texts can be undone.
	const history = useUndo(settings, storeSettings);
	const setSettings = history.change;
	const [offerDraft, setOfferDraft, flushOffer] = useAutosaved<{
		text: OfferInput;
		layout: OfferLayoutId;
	}>({
		saved: { text: savedOffer ?? EMPTY_OFFER, layout: offerLayout },
		// An offer needs its amounts; until then the copy shows.
		canSave: (o) => psmm && Boolean(o.text.top.trim()),
		save: async (next) => {
			let ok = false;
			await autosave.run(async (rev) => {
				const result = await saveOfferFn({
					data: {
						id: campaignId,
						revision: rev,
						offer: next.text,
						layout: next.layout,
					},
				});
				ok = result.ok;
				return result;
			});
			return ok;
		},
	});
	// Leaving with a save on its way asks first.
	useEffect(() => {
		if (autosave.status !== "saving") return;
		const warn = (e: BeforeUnloadEvent) => e.preventDefault();
		window.addEventListener("beforeunload", warn);
		return () => window.removeEventListener("beforeunload", warn);
	}, [autosave.status]);

	// PSMM shows the market's welcome offer from the start (owner,
	// 2026-10-26: it showed OSMM copy until someone typed one). The AI reads
	// it from the market's PSMM disclaimer once; the server saves it.
	const [reading, setReading] = useState(false);
	const [readError, setReadError] = useState<string | null>(null);
	const { run: runSave } = autosave;
	useEffect(() => {
		if (!psmm || hasOffer(savedOffer) || offerAsked.has(campaignId)) return;
		offerAsked.add(campaignId);
		setReading(true);
		void runSave(async () => {
			const result = await suggestOfferFn({ data: { id: campaignId } });
			if (!result.ok) setReadError(result.message);
			// It saved itself (a revision step) or saved nothing: either way
			// the page reloads, and nothing is retried.
			return { ok: true as const, value: undefined };
		}).finally(() => setReading(false));
	}, [psmm, savedOffer, campaignId, runSave]);

	// biome-ignore lint/correctness/useExhaustiveDependencies: a new game logo, disclaimer language, AI label or channel changes the specs, so they load again.
	useEffect(() => {
		let live = true;
		setLoadError(null);
		getPreviewFn({ data: { id: campaignId } })
			.then(async (result) => {
				if (!result.ok) throw new Error(result.message);
				const measured = await Promise.all(
					result.value.specs.map(
						async (s) =>
							[s.formatId, await measureProps(s.props, s.trim)] as const,
					),
				);
				if (live) setSpecs(Object.fromEntries(measured));
			})
			.catch((cause) => live && setLoadError(briefError(describeError(cause))));
		return () => {
			live = false;
		};
	}, [
		campaignId,
		gameLogoId,
		disclaimer.variant,
		disclaimer.aiLabel,
		pickedSlot,
		channel,
		builtSlot?.method,
		soundVersion,
		sound.off,
		sound.voice,
	]);

	const copy: Copy = {
		headline: settings.copy?.headline ?? original.headline,
		packshot: settings.copy?.packshot ?? original.packshot,
	};
	const offerTop = offerDraft.text.top.trim();
	const offerShown = useMemo(
		() =>
			psmm && offerTop
				? {
						text: offerForBrand(offerDraft.text, offerLayouts),
						layout: offerDraft.layout,
					}
				: null,
		[psmm, offerTop, offerDraft, offerLayouts],
	);
	// The built slot as approved, at once after a change on the preview.
	const inVideo =
		builtSlot?.method === "built" ? builtSlot.state?.built?.inVideo : null;
	const base = specs?.[format];
	const showGameLogo = settings.showGameLogo ?? true;
	const props = useMemo<PreviewProps | null>(() => {
		if (!base) return null;
		const built = base.footage.built;
		return {
			...base,
			// Switched off, the closing shot has no game logo at once.
			game: showGameLogo ? base.game : { ...base.game, logo: null },
			footage:
				built && inVideo
					? { ...base.footage, built: { ...built, spec: inVideo } }
					: base.footage,
			copy: {
				headline: settings.copy?.headline ?? original.headline,
				packshot: settings.copy?.packshot ?? original.packshot,
			},
			offer: offerShown,
			tweaks: tweaksFor(settings, format),
			copyLook: settings.copyLook,
			texts: textsFor(settings, format),
			showSafe,
		};
	}, [
		base,
		settings,
		format,
		showSafe,
		offerShown,
		original,
		inVideo,
		showGameLogo,
	]);
	// The version's own formats only (VALID_FORMATS): what Render videos
	// may send. Specs of the other version, while they reload, don't count.
	const shownFormats = formatsFor(channel).filter((id) => specs?.[id]);
	const firstShown = shownFormats[0];
	// A version without the previewed format shows its first one instead.
	useEffect(() => {
		if (firstShown && !shownFormats.includes(format)) setFormat(firstShown);
	}, [firstShown, shownFormats, format]);
	const working: WorkingState = {
		settings,
		offer: offerShown,
		formats: shownFormats,
		save: async () => {
			flushSettings();
			flushOffer();
			return autosave.idle();
		},
		soundBusy,
	};
	/** What a format uses: the closing copy follows the opening's until set. */
	const effectiveOf = (s: RenderSettings) => {
		const tweaks = tweaksFor(s, format);
		const closing = closingCopyOf({ tweaks });
		return {
			...tweaksOf({ tweaks }),
			packTextX: closing.x,
			packTextY: closing.y,
			packTextSize: closing.size,
			packTextRotate: closing.rotate,
		};
	};
	const effective = effectiveOf(settings);
	const current = (key: TweakKey) => effective[key];
	// The brand's fonts measure the added texts' frames; the player loads the
	// same ones, so this is ready with it.
	const fonts = base?.brand.fonts;
	const [fontsReady, setFontsReady] = useState(false);
	useEffect(() => {
		if (!fonts) return;
		let live = true;
		loadRenderFonts(fonts).then(
			() => live && setFontsReady(true),
			() => undefined,
		);
		return () => {
			live = false;
		};
	}, [fonts]);
	/**
	 * Sets values, each kept in range. There is no "which formats" choice
	 * (owner, 2026-10-26): a place or size is the format on screen's own, as
	 * it is placed on that format's preview; every other setting (shadows,
	 * spacing, trims, effects, packshot length) is one for all formats, and
	 * any format's own old value of it goes.
	 */
	const setValues = (values: Partial<Record<TweakKey, number>>) =>
		setSettings((s) => {
			const next: RenderSettings = { ...s };
			// The opening and closing copy are placed apart: the first change
			// to one leaves the other where it is.
			const before = effectiveOf(s);
			for (const [own, from] of Object.entries(CLOSING_COPY_KEYS) as [
				TweakKey,
				TweakKey,
			][])
				if (
					from in values &&
					s[format]?.[own] === undefined &&
					s.all?.[own] === undefined
				)
					next[format] = { ...next[format], [own]: before[own] };
			for (const [k, v] of Object.entries(values) as [TweakKey, number][]) {
				const value = clampTo(k, v);
				if (PLACE_KEYS.has(k)) next[format] = { ...next[format], [k]: value };
				else {
					next.all = { ...next.all, [k]: value };
					for (const f of SETTING_FORMATS)
						if (next[f]?.[k] !== undefined) {
							const { [k]: _drop, ...rest } = next[f] ?? {};
							next[f] = rest;
						}
				}
			}
			return next;
		});
	const setValue = (key: TweakKey, value: number) =>
		setValues({ [key]: value });
	/** The game logo is optional: off, the closing shot has none in any format. */
	const setShowGameLogo = (on: boolean) => {
		setSettings((s) => ({ ...s, showGameLogo: on }));
		if (!on && selected === "pack") setSelected(null);
	};

	// Added texts: any brand style, anywhere, in the sections ticked.
	const texts = settings.texts ?? [];
	const patchText = (id: string, patch: Partial<AddedText>) =>
		setSettings((s) => ({
			...s,
			texts: (s.texts ?? []).map((t) => (t.id === id ? { ...t, ...patch } : t)),
		}));
	const clampPlace = (p: TextPlace): TextPlace => ({
		x: Math.min(1.5, Math.max(-0.5, p.x)),
		y: Math.min(1.5, Math.max(-0.5, p.y)),
		size: Math.min(
			LOOK_LIMITS.size.max,
			Math.max(LOOK_LIMITS.size.min, p.size),
		),
		rotate: Math.min(180, Math.max(-180, p.rotate)),
	});
	/** Places a text in the format on screen only, like everything else. */
	const placeText = (id: string, patch: Partial<TextPlace>) =>
		setSettings((s) => ({
			...s,
			texts: (s.texts ?? []).map((t) =>
				t.id === id
					? {
							...t,
							place: {
								...t.place,
								[format]: clampPlace({ ...textPlaceIn(t, format), ...patch }),
							},
						}
					: t,
			),
		}));
	const addText = () => {
		const id = newTextId();
		setSettings((s) => ({
			...s,
			texts: [
				...(s.texts ?? []),
				{
					id,
					// The placeholder stops files being made until it is written
					// over (owner, 2026-10-15: lorem ipsum, so nobody forgets).
					text: PLACEHOLDER_LINES[0],
					// The brand's call-to-action style, which the template never used.
					role: "cta",
					show: { hook: true, slot: true, closing: true },
					// Each format has its own place from the start.
					place: Object.fromEntries(
						SETTING_FORMATS.map((f) => [f, DEFAULT_TEXT_PLACE]),
					),
				},
			],
		}));
		select(`text:${id}`);
	};
	const removeText = (id: string) => {
		setSettings((s) => ({
			...s,
			texts: (s.texts ?? []).filter((t) => t.id !== id),
		}));
		setSelected(null);
	};
	const setCopyLook = (part: keyof Copy, look: CopyLook) =>
		setSettings((s) => ({ ...s, copyLook: { ...s.copyLook, [part]: look } }));
	/** Back to the template: places and sizes in the format on screen, the rest everywhere. */
	const resetKeys = (keys: TweakKey[]) =>
		setValues(Object.fromEntries(keys.map((k) => [k, TWEAKS[k].value])));
	const resetPlacement = () => resetKeys([...PLACE_KEYS]);
	const setLine = (part: keyof Copy, index: 0 | 1, text: string) =>
		setSettings((s) => {
			const lines: [string, string] = [...copy[part]];
			lines[index] = text;
			return { ...s, copy: { ...s.copy, [part]: lines } };
		});

	// Drags start from where the element was; the player has already snapped them.
	const dragFrom = useRef<[number, number]>([0, 0]);
	const textOf = (element: TextElement) =>
		texts.find((t) => t.id === textIdOf(element));
	const startDrag = (element: Element): [number, number] => {
		if (isText(element)) {
			const t = textOf(element);
			const at = t ? textPlaceIn(t, format) : DEFAULT_TEXT_PLACE;
			dragFrom.current = [at.x, at.y];
			// Its "own place" to snap back to is the middle of the frame.
			return [at.x - 0.5, at.y - 0.5];
		}
		const [kx, ky] = MOVES[element];
		dragFrom.current = [effective[kx], effective[ky]];
		return dragFrom.current;
	};
	const drag = (element: Element, totalX: number, totalY: number) => {
		if (isText(element))
			return placeText(textIdOf(element), {
				x: dragFrom.current[0] + totalX,
				y: dragFrom.current[1] + totalY,
			});
		const [kx, ky] = MOVES[element];
		let x = dragFrom.current[0] + totalX;
		let y = dragFrom.current[1] + totalY;
		// The closing image covers the frame, so it snaps only back to its place.
		if (element === "art") {
			if (Math.abs(x) < ART_SNAP) x = 0;
			if (Math.abs(y) < ART_SNAP) y = 0;
		}
		setValues({ [kx]: x, [ky]: y });
	};
	// Corner pulls size an element from its size when the pull began.
	const sizeFrom = useRef(1);
	const sizeOfText = (element: TextElement) => {
		const t = textOf(element);
		return t ? textPlaceIn(t, format) : DEFAULT_TEXT_PLACE;
	};
	const startResize = (element: Element) => {
		sizeFrom.current = isText(element)
			? sizeOfText(element).size
			: effective[SIZES[element]];
	};
	const resize = (element: Element, ratio: number) => {
		const size = Math.round(sizeFrom.current * ratio * 1000) / 1000;
		if (isText(element)) placeText(textIdOf(element), { size });
		else setValue(SIZES[element], size);
	};
	const resizeKey = (element: Element, grow: boolean, big: boolean) => {
		if (isText(element)) {
			const step = LOOK_LIMITS.size.step * (big ? 2 : 1);
			return placeText(textIdOf(element), {
				size: sizeOfText(element).size + (grow ? step : -step),
			});
		}
		const key = SIZES[element];
		const step = TWEAKS[key].step * (big ? 2 : 1);
		setValue(key, effective[key] + (grow ? step : -step));
	};
	const nudge = (element: Element, dx: number, dy: number) => {
		if (isText(element)) {
			const at = sizeOfText(element);
			return placeText(textIdOf(element), { x: at.x + dx, y: at.y + dy });
		}
		const [kx, ky] = MOVES[element];
		setValues({ [kx]: effective[kx] + dx, [ky]: effective[ky] + dy });
	};

	const slider = (key: TweakKey, label: string = TWEAKS[key].label) => {
		const t = TWEAKS[key];
		const unit =
			key === "wordSpacing"
				? "em"
				: key === "packshotSeconds" || key === "hookSeconds"
					? "s"
					: key === "textRotate" || key === "packTextRotate"
						? "°"
						: "%";
		return (
			<Amount
				key={key}
				label={label}
				unit={unit}
				shown={unit === "%" ? 100 : 1}
				value={current(key)}
				min={t.min}
				max={t.max}
				step={t.step}
				onChange={(v) => setValue(key, v)}
			/>
		);
	};

	if (loadError)
		return (
			<p className="text-sm text-muted-foreground">
				The preview isn't available yet: {loadError}
			</p>
		);
	if (!specs)
		return (
			<p className="flex items-center gap-2 text-sm text-muted-foreground">
				<Spinner /> Loading the preview…
			</p>
		);

	const built = builtSlot?.method === "built" ? builtSlot.state?.built : null;
	const builderLink = (
		<Button size="sm" variant="outline" className="self-start" asChild>
			<Link
				to="/campaigns/$campaignId/slot"
				params={{ campaignId }}
				search={{ version: builtSlot?.state?.version }}
			>
				<SlidersHorizontal data-icon="inline-start" />
				Open the slot builder
			</Link>
		</Button>
	);

	const lengths = props
		? {
				hook: hookSeconds(props),
				slot: footageSeconds(props.footage),
				pack: tweaksOf(props).packshotSeconds,
			}
		: null;
	const total = lengths ? lengths.hook + lengths.slot + lengths.pack : 0;
	/** A frame of each section where what belongs to it has come in. */
	const goTo = (section: VideoSection) => {
		if (!lengths) return;
		const hookF = Math.round(lengths.hook * FPS);
		const slotF = Math.round(lengths.slot * FPS);
		const packF = Math.round(lengths.pack * FPS);
		const frame =
			section === "hook"
				? Math.min(hookF - 1, 45)
				: section === "slot"
					? hookF + Math.min(slotF - 1, 30)
					: hookF + slotF + Math.min(packF - 1, 45);
		setJump((j) => ({ frame: Math.max(0, frame), n: (j?.n ?? 0) + 1 }));
	};
	// The selected element's frame, wherever the player is: its place can
	// be typed while another part of the video is on screen.
	const layout = props ? layoutOf(props) : null;
	const selectedText = isText(selected) ? textOf(selected) : undefined;
	const selectedRect: Rect | null =
		!props || !layout || !selected
			? null
			: isText(selected)
				? selectedText && fontsReady
					? textLayerSet(props, {
							...selectedText,
							...textPlaceIn(selectedText, format),
						}).rect
					: null
				: selected === "logo"
					? layout.logo
					: selected === "copy"
						? layout.headline
						: selected === "packCopy"
							? layout.packHeadline
							: selected === "pack"
								? layout.packLogo
								: selected === "slot"
									? slotShown(props)
									: null;
	const selectedLabel = !selected
		? null
		: isText(selected)
			? `Text: ${selectedText?.text.split("\n")[0].slice(0, 24) || "empty"}`
			: selected === "copy" && psmm && offerShown
				? "Welcome offer"
				: LABELS[selected];
	/** Moves the selected element's middle to a canvas pixel. */
	const moveSelectedTo = (x: number, y: number) => {
		if (!selected || !selectedRect || !props) return;
		const [rx, ry, rw, rh] = selectedRect;
		nudge(
			selected,
			(x - (rx + rw / 2)) / props.format.width,
			(y - (ry + rh / 2)) / props.format.height,
		);
	};
	const section = (id: SectionId) => ({
		open: open[id],
		onOpenChange: (next: boolean) => setOpen((o) => ({ ...o, [id]: next })),
	});
	const copySummary = psmm
		? offerDraft.text.top.trim()
		: [...copy.headline, ...copy.packshot].filter(Boolean).join(" · ");

	return (
		// The columns follow the room the editor has, not the window's: with
		// the app's sidebar open the settings column used to be cut off.
		<div className="@container">
			<div className="grid gap-6 @4xl:grid-cols-[minmax(0,1fr)_20rem]">
				{/* The preview stays in view below the header and always fits the
				window with its controls: nothing in this column scrolls. */}
				<div className="flex min-w-0 flex-col gap-3 @4xl:sticky @4xl:top-[4.5rem] @4xl:self-start">
					<div className="flex flex-wrap items-center gap-x-3 gap-y-2">
						{toolbar}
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
								id="show-safe"
								checked={showSafe}
								onCheckedChange={setShowSafe}
							/>
							<FieldLabel htmlFor="show-safe">Safe zones</FieldLabel>
						</Field>
						<div className="flex items-center">
							<Button
								size="icon-sm"
								variant="ghost"
								aria-label="Undo"
								title="Undo (⌘Z / Ctrl+Z)"
								disabled={!history.canUndo}
								onClick={history.undo}
							>
								<Undo2 />
							</Button>
							<Button
								size="icon-sm"
								variant="ghost"
								aria-label="Redo"
								title="Redo (⇧⌘Z / Ctrl+Y)"
								disabled={!history.canRedo}
								onClick={history.redo}
							>
								<Redo2 />
							</Button>
						</div>
						{lengths && (
							<p
								className="ml-auto text-sm tabular-nums text-muted-foreground"
								title="Opening + slot + closing. Lengths are under Timing and effects; a built slot's is set by its spins in the slot builder."
							>
								<span className="font-medium text-foreground">
									{total.toFixed(1)} s
								</span>{" "}
								· {lengths.hook.toFixed(1)} + {lengths.slot.toFixed(1)} +{" "}
								{lengths.pack.toFixed(1)}
							</p>
						)}
					</div>
					{built?.draftChanged && builtSlot && (
						<div
							role="status"
							className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm"
						>
							<CircleAlert
								aria-hidden
								className="size-4 shrink-0 text-amber-600"
							/>
							<span className="min-w-0 flex-1">
								The slot builder has changes that aren't in the video yet (the
								video shows the approved slot).
							</span>
							{built.approved && (
								<Button
									size="sm"
									variant="ghost"
									disabled={builtSlot.saving}
									onClick={() => void builtSlot.discardDraft()}
								>
									Discard them
								</Button>
							)}
							<Button
								size="sm"
								disabled={builtSlot.saving}
								onClick={() => void builtSlot.approve()}
							>
								{builtSlot.saving ? (
									<Spinner data-icon="inline-start" />
								) : (
									<Check data-icon="inline-start" />
								)}
								Approve into the video
							</Button>
						</div>
					)}
					{props && lengths && (
						// Each part of the video, by name: pressing one goes there
						// and stops, so its copy, logo and texts can be placed.
						<div className="flex flex-wrap items-center gap-2">
							<span className="text-sm text-muted-foreground">Go to</span>
							{VIDEO_SECTIONS.map((section) => (
								<Button
									key={section}
									size="sm"
									variant={nowSection === section ? "secondary" : "outline"}
									aria-pressed={nowSection === section}
									onClick={() => goTo(section)}
								>
									{SECTION_SHORT[section]}
									<span className="tabular-nums text-muted-foreground">
										{(section === "hook"
											? lengths.hook
											: section === "slot"
												? lengths.slot
												: lengths.pack
										).toFixed(1)}{" "}
										s
									</span>
								</Button>
							))}
							<Button
								size="sm"
								variant="outline"
								className="ml-auto"
								disabled={texts.length >= MAX_TEXTS}
								onClick={addText}
							>
								<Plus data-icon="inline-start" />
								Add text
							</Button>
						</div>
					)}
					{props && (
						<div className="rounded-md bg-muted p-2">
							<LivePlayer
								props={props}
								texts={texts}
								fontsReady={fontsReady}
								jump={jump}
								onSection={setNowSection}
								selected={selected}
								onSelect={select}
								onDragStart={startDrag}
								onDrag={drag}
								onNudge={nudge}
								onResizeStart={startResize}
								onResize={resize}
								onResizeKey={resizeKey}
							/>
						</div>
					)}
					{actions?.(working)}
				</div>

				<div className="flex min-w-0 flex-col gap-3 @4xl:sticky @4xl:top-[4.5rem] @4xl:max-h-[calc(100dvh-5.5rem)] @4xl:self-start @4xl:overflow-y-auto @4xl:overscroll-contain @4xl:pr-2">
					<SaveState
						status={autosave.status}
						error={autosave.error}
						onRetry={() => {
							flushSettings();
							flushOffer();
						}}
					/>

					<SelectionCard
						label={selectedLabel}
						hint="Click something in the video to select it: drag to move, pull a corner or press + and − to size, arrows to nudge. Everything snaps; hold ⌥/Alt to move freely. Go to Opening, Slot or Closing to reach what shows there."
						onClose={() => setSelected(null)}
						onReset={() => {
							if (!selected) return;
							if (isText(selected))
								return placeText(textIdOf(selected), DEFAULT_TEXT_PLACE);
							const rotate = ROTATES[selected];
							resetKeys([
								...MOVES[selected],
								SIZES[selected],
								...(rotate ? [rotate] : []),
								...OWN_KEYS[selected],
							]);
							if (selected === "copy" || selected === "packCopy")
								setSettings((s) => ({
									...s,
									copyLook: {
										...s.copyLook,
										[selected === "copy" ? "headline" : "packshot"]: undefined,
									},
								}));
						}}
					>
						{selected && selectedRect && props && (
							<PlaceFields
								x={selectedRect[0] + selectedRect[2] / 2}
								y={selectedRect[1] + selectedRect[3] / 2}
								width={props.format.width}
								height={props.format.height}
								onMove={moveSelectedTo}
							/>
						)}
						{selected && !isText(selected) && (
							<>
								{selected !== "art" && slider(SIZES[selected], "Size")}
								{ROTATES[selected] &&
									slider(ROTATES[selected] as TweakKey, "Rotation")}
								{(selected === "copy" || selected === "packCopy") &&
									!offerShown &&
									base && (
										<CopyTypography
											brand={base.brand}
											lines={
												copy[selected === "copy" ? "headline" : "packshot"]
											}
											look={
												settings.copyLook?.[
													selected === "copy" ? "headline" : "packshot"
												]
											}
											onChange={(look) =>
												setCopyLook(
													selected === "copy" ? "headline" : "packshot",
													look,
												)
											}
										/>
									)}
								{OWN_KEYS[selected].map((key) => slider(key, OWN_LABELS[key]))}
							</>
						)}
						{isText(selected) && selectedText && base && (
							<TextFields
								text={selectedText}
								place={textPlaceIn(selectedText, format)}
								brand={base.brand}
								onChange={(patch) => patchText(selectedText.id, patch)}
								onPlace={(patch) => placeText(selectedText.id, patch)}
								onRemove={() => removeText(selectedText.id)}
							/>
						)}
						{selected === "slot" && built && (
							<p className="text-sm text-muted-foreground">
								{built.draftChanged
									? "The slot builder has changes not approved yet. Approve or discard them there to move the slot's parts here."
									: "Its parts (characters, the win title, counters) move and size here too, in the format on screen only."}
							</p>
						)}
					</SelectionCard>

					<div className="flex flex-col">
						<SettingsSection
							title={psmm ? "Welcome offer" : "Copy"}
							summary={copySummary}
							{...section("copy")}
						>
							{psmm ? (
								<>
									<OfferEditor
										value={offerDraft.text}
										layout={offerDraft.layout}
										layouts={offerLayouts}
										brand={base?.brand ?? null}
										reading={reading}
										onChange={(text, layout) => setOfferDraft({ text, layout })}
									/>
									{readError && !offerShown && (
										<p className="text-sm text-muted-foreground">
											{readError} Until it has its first amount, the video shows
											the copy.
										</p>
									)}
								</>
							) : (
								<>
									{(["headline", "packshot"] as const).map((part) => (
										<div key={part} className="flex flex-col gap-2">
											<span className="text-sm text-muted-foreground">
												{part === "headline" ? "Opening" : "Closing"}
											</span>
											{([0, 1] as const).map((i) => (
												<Input
													key={i}
													aria-label={`${part === "headline" ? "Opening" : "Closing"}, ${i === 0 ? "first" : "second"} line`}
													placeholder={i === 0 ? "First line" : "Second line"}
													value={copy[part][i]}
													maxLength={80}
													onChange={(e) => setLine(part, i, e.target.value)}
												/>
											))}
										</div>
									))}
									<p className="text-xs text-muted-foreground">
										Each field is one line in the video. Click the copy in the
										video to give each line any of the brand's styles, its own
										size, spacing and alignment. The opening and the closing
										copy are placed apart.
									</p>
								</>
							)}
						</SettingsSection>

						<SettingsSection
							title="Added text"
							summary={
								texts.length ? `${texts.length} of ${MAX_TEXTS}` : "None"
							}
							{...section("texts")}
						>
							<p className="text-sm text-muted-foreground">
								Extra lines in any of the brand's styles, placed anywhere and
								shown in the parts of the video you tick: a call to action, a
								second offer line, a tag.
							</p>
							{texts.length > 0 && (
								<ul className="flex flex-col gap-1">
									{texts.map((t) => {
										const on = selected === `text:${t.id}`;
										return (
											<li key={t.id}>
												<Button
													variant={on ? "secondary" : "ghost"}
													size="sm"
													aria-pressed={on}
													className="w-full justify-start"
													onClick={() => {
														select(`text:${t.id}`);
														// Bring it on screen when the player is elsewhere.
														if (!t.show[nowSection]) {
															const first = VIDEO_SECTIONS.find(
																(v) => t.show[v],
															);
															if (first) goTo(first);
														}
													}}
												>
													<span className="min-w-0 flex-1 truncate text-start">
														{t.text.split("\n")[0] || "Empty text"}
													</span>
													<span className="text-muted-foreground">
														{VIDEO_SECTIONS.filter((v) => t.show[v])
															.map((v) => SECTION_SHORT[v])
															.join(", ") || "Hidden"}
													</span>
												</Button>
											</li>
										);
									})}
								</ul>
							)}
							<Button
								size="sm"
								variant="outline"
								className="self-start"
								disabled={texts.length >= MAX_TEXTS}
								onClick={addText}
							>
								<Plus data-icon="inline-start" />
								Add text
							</Button>
						</SettingsSection>

						<SettingsSection
							title="Slot"
							summary={
								built
									? built.approved
										? "Built, approved"
										: "Built, game default"
									: "AI remake"
							}
							{...section("slot")}
						>
							{/* A built slot plays its own spins; the gameplay video is only
							for the AI remake (owner, 2026-10-26). */}
							{built ? (
								<>
									<p className="text-sm text-muted-foreground">
										{built.approved
											? "Set up in the slot builder and approved."
											: "The game's default slot until one is approved in the slot builder."}
									</p>
									{builderLink}
								</>
							) : (
								<>
									<GameplayPicker
										value={settings.gameplay}
										resolved={gameplay}
										videos={videos}
										onChange={(next) =>
											setSettings((s) => ({ ...s, gameplay: next }))
										}
									/>
									<SlotPicker
										campaignId={campaignId}
										slots={slots}
										isAdmin={isAdmin}
									/>
								</>
							)}
						</SettingsSection>

						{props && (
							<SettingsSection
								title="Sound"
								summary={
									sound.off
										? "Off"
										: props.sound
											? "Music and effects"
											: "None yet"
								}
								{...section("sound")}
							>
								<SoundPanel
									campaignId={campaignId}
									sound={sound}
									available={soundAvailable}
									props={props}
									onChanged={soundChanged}
									onBusy={setSoundBusy}
								/>
							</SettingsSection>
						)}

						<SettingsSection
							title="Game logo"
							summary={showGameLogo ? "Shown" : "Hidden"}
							{...section("logo")}
						>
							<GameLogoPicker
								campaignId={campaignId}
								choices={gameLogos}
								value={gameLogoId}
								shown={showGameLogo}
								onShownChange={setShowGameLogo}
							/>
						</SettingsSection>

						<SettingsSection title="Disclaimer" {...section("disclaimer")}>
							<DisclaimerPicker campaignId={campaignId} choice={disclaimer} />
						</SettingsSection>

						<SettingsSection
							title="Timing and effects"
							summary={`${total.toFixed(1)} s`}
							{...section("more")}
						>
							<FieldGroup className="gap-4">
								{MORE_KEYS.map((key) => slider(key))}
								<Button
									variant="outline"
									size="sm"
									className="self-start"
									onClick={resetPlacement}
								>
									<RotateCcw data-icon="inline-start" />
									Reset every place and size in {FORMAT_LABELS[format]}
								</Button>
							</FieldGroup>
						</SettingsSection>
					</div>
				</div>
			</div>
		</div>
	);
}

/**
 * The player with handles over the brand logo, the copy, the slot (and a
 * built slot's parts) and, in the closing shot, the game logo and image.
 * Handles take pointer and keyboard input; the rest of the frame keeps the
 * player's own controls.
 */
function LivePlayer({
	props,
	texts,
	fontsReady,
	jump,
	onSection,
	selected,
	onSelect,
	onDragStart,
	onDrag,
	onNudge,
	onResizeStart,
	onResize,
	onResizeKey,
}: {
	props: PreviewProps;
	/** The added texts, for their handles' names. */
	texts: AddedText[];
	/** The brand's fonts are in: added texts can be measured. */
	fontsReady: boolean;
	/** Go to this frame and stop there (a new `n` each time). */
	jump: { frame: number; n: number } | null;
	/** The part of the video on screen changed. */
	onSection: (section: VideoSection) => void;
	selected: Element | null;
	onSelect: (element: Element | null) => void;
	/** Returns the element's offset when the drag began, as shares of the canvas. */
	onDragStart: (element: Element) => [number, number];
	onDrag: (element: Element, totalX: number, totalY: number) => void;
	onNudge: (element: Element, dx: number, dy: number) => void;
	onResizeStart: (element: Element) => void;
	/** A corner pull: the size as a multiple of the size when it began. */
	onResize: (element: Element, ratio: number) => void;
	/** + (grow) or - from the keyboard; `big` with Shift. */
	onResizeKey: (element: Element, grow: boolean, big: boolean) => void;
}) {
	const { width, height } = props.format;
	const player = useRef<PlayerRef>(null);
	const frameBox = useRef<HTMLDivElement>(null);
	const [scale, setScale] = useState(0);
	const [frame, setFrame] = useState(0);
	useEffect(() => {
		const node = frameBox.current;
		if (!node) return;
		const observer = new ResizeObserver(([entry]) =>
			setScale(entry.contentRect.width / width),
		);
		observer.observe(node);
		return () => observer.disconnect();
	}, [width]);
	// biome-ignore lint/correctness/useExhaustiveDependencies: a new format is a new Player
	useEffect(() => {
		const p = player.current;
		if (!p) return;
		const onFrame = (e: { detail: { frame: number } }) =>
			setFrame(e.detail.frame);
		p.addEventListener("frameupdate", onFrame);
		return () => p.removeEventListener("frameupdate", onFrame);
	}, [props.format.id]);

	const jumpN = jump?.n;
	// biome-ignore lint/correctness/useExhaustiveDependencies: a new `n` is a new jump, even to the same frame
	useEffect(() => {
		if (!jump) return;
		player.current?.pause();
		player.current?.seekTo(jump.frame);
	}, [jumpN]);

	const layout = layoutOf(props);
	const sectionNow = sectionAt(props, frame).id;
	useEffect(() => onSection(sectionNow), [sectionNow, onSection]);
	// The closing shot starts after the hook and the gameplay.
	const closing = sectionNow === "closing";
	const gameplay = sectionNow === "slot";
	// Added texts on screen now, each in the frame its lines fill.
	const textRects: Partial<Record<Element, Rect>> = {};
	const rotations: Partial<Record<Element, number>> = {
		copy: tweaksOf(props).textRotate,
		packCopy: closingCopyOf(props).rotate,
	};
	if (fontsReady)
		for (const layer of props.texts ?? []) {
			if (textLayerFrom(props, layer, frame) === null) continue;
			const [x, y, w, h] = textLayerSet(props, layer).rect;
			// An empty or tiny text still has something to catch.
			const min = 48;
			textRects[`text:${layer.id}`] = [
				x - Math.max(0, min - w) / 2,
				y - Math.max(0, min - h) / 2,
				Math.max(min, w),
				Math.max(min, h),
			];
			rotations[`text:${layer.id}`] = layer.rotate;
		}
	// The closing image first, so the handles over it stay on top.
	const rects: Partial<Record<Element, Rect>> = {
		// Above the player's controls, which stay usable.
		...(closing && scale > 0
			? { art: [0, 0, width, height - CONTROLS_PX / scale] as Rect }
			: {}),
		...(gameplay ? { slot: slotShown(props) } : {}),
		// OSMM Stories carry no brand logo.
		...(props.format.brandLogo === false ? {} : { logo: layout.logo }),
		// The offer stays in the copy's place over the whole video; the copy
		// has an opening and a closing block, each with its own place.
		...(props.offer || !closing ? { copy: layout.headline } : {}),
		...(closing && !props.offer ? { packCopy: layout.packHeadline } : {}),
		...(closing && props.game.logo ? { pack: layout.packLogo } : {}),
		...textRects,
	};
	const labelOf = (element: Element) => {
		if (!isText(element))
			return element === "copy" && props.offer
				? "Welcome offer"
				: LABELS[element];
		const text = texts.find((t) => t.id === textIdOf(element))?.text ?? "";
		return `Text "${text.split("\n")[0].slice(0, 30)}"`;
	};
	// A selection off screen (another section) stays selected in the panel;
	// its handle shows again with it.
	const shownSelected = selected && rects[selected] ? selected : null;

	// Moving and resizing snap (owner, 2026-10-25) to the grid, the centre
	// lines, the safe zones, the other elements and the element's own place.
	const [guides, setGuides] = useState<Guide[] | null>(null);
	const grid = gridOf(GRID_PX, width, height);
	const rulesFor = (element: Element, home: Box | null): SnapRules => ({
		targets: snapTargets({
			safe: props.format.safe.map((r) => boxOfRect(r, width, height)),
			others: [
				...(Object.entries(rects) as [Element, Rect][])
					.filter(([k]) => k !== element && k !== "art")
					.map(([, r]) => boxOfRect(r, width, height)),
				...(home ? [home] : []),
			],
		}),
		grid,
		near: { x: NEAR_PX / (scale * width), y: NEAR_PX / (scale * height) },
	});
	const drag = useRef<{
		element: Element;
		x: number;
		y: number;
		box: Box | null;
		rules: SnapRules | null;
	} | null>(null);
	const down = (element: Element) => (e: PointerEvent<HTMLElement>) => {
		if (e.button !== 0) return;
		e.preventDefault();
		e.stopPropagation();
		player.current?.pause();
		onSelect(element);
		e.currentTarget.focus({ preventScroll: true });
		e.currentTarget.setPointerCapture(e.pointerId);
		const [ox, oy] = onDragStart(element);
		const r = rects[element];
		const box = r && element !== "art" ? boxOfRect(r, width, height) : null;
		// Where the template puts it (offset 0) is a place to snap back to.
		const home = box && {
			x0: box.x0 - ox,
			y0: box.y0 - oy,
			x1: box.x1 - ox,
			y1: box.y1 - oy,
		};
		drag.current = {
			element,
			x: e.clientX,
			y: e.clientY,
			box,
			rules: box ? rulesFor(element, home) : null,
		};
	};
	const move = (e: PointerEvent<HTMLElement>) => {
		const d = drag.current;
		if (!d || !scale) return;
		const total = {
			x: (e.clientX - d.x) / scale / width,
			y: (e.clientY - d.y) / scale / height,
		};
		if (!e[FREE_MOVE_KEY] && d.box && d.rules) {
			const s = snapMove(d.box, total, d.rules);
			setGuides(s.guides);
			onDrag(d.element, s.x, s.y);
			return;
		}
		setGuides(null);
		onDrag(d.element, total.x, total.y);
	};
	const up = () => {
		drag.current = null;
		setGuides(null);
	};
	// A corner of the selected element's frame: sizes it about its centre,
	// keeping its shape, by how far the pointer is from the centre.
	const sizing = useRef<{
		element: Element;
		rect: Rect;
		from: [number, number];
		rules: SnapRules;
	} | null>(null);
	const toCanvas = (e: PointerEvent<HTMLElement>): [number, number] => {
		const box = frameBox.current?.getBoundingClientRect();
		return box && scale
			? [(e.clientX - box.left) / scale, (e.clientY - box.top) / scale]
			: [0, 0];
	};
	const cornerDown = (element: Element) => (e: PointerEvent<HTMLElement>) => {
		const rect = rects[element];
		if (sizing.current || drag.current || !rect) return;
		e.preventDefault();
		e.stopPropagation();
		player.current?.pause();
		e.currentTarget.setPointerCapture(e.pointerId);
		sizing.current = {
			element,
			rect,
			from: toCanvas(e),
			rules: rulesFor(element, null),
		};
		onResizeStart(element);
	};
	const cornerMove = (e: PointerEvent<HTMLElement>) => {
		const s = sizing.current;
		if (!s) return;
		const to = toCanvas(e);
		const [bx, by, bw, bh] = s.rect;
		const cx = bx + bw / 2;
		const cy = by + bh / 2;
		const d0 = Math.hypot(s.from[0] - cx, s.from[1] - cy);
		if (d0 < 1) return;
		const ratio = Math.hypot(to[0] - cx, to[1] - cy) / d0;
		if (e[FREE_MOVE_KEY]) {
			setGuides(null);
			return onResize(s.element, ratio);
		}
		// The frame's corner nearest the pull moves away from the centre.
		const snapped = snapResize({
			fixed: { x: cx / width, y: cy / height },
			corner: {
				x: (s.from[0] < cx ? bx : bx + bw) / width,
				y: (s.from[1] < cy ? by : by + bh) / height,
			},
			ratio,
			rules: s.rules,
		});
		setGuides(snapped.guides);
		onResize(s.element, snapped.ratio);
	};
	const cornerUp = () => {
		sizing.current = null;
		setGuides(null);
	};
	const keys = (element: Element) => (e: KeyboardEvent<HTMLElement>) => {
		if (e.key === "Escape") return onSelect(null);
		if (["+", "=", "-", "_"].includes(e.key)) {
			e.preventDefault();
			onResizeKey(element, e.key === "+" || e.key === "=", e.shiftKey);
			return;
		}
		// One grid step (Shift: ten).
		const steps = e.shiftKey ? 10 : 1;
		const sx = steps * grid.x;
		const sy = steps * grid.y;
		const d: Record<string, [number, number]> = {
			ArrowLeft: [-sx, 0],
			ArrowRight: [sx, 0],
			ArrowUp: [0, -sy],
			ArrowDown: [0, sy],
		};
		const delta = d[e.key];
		if (!delta) return;
		e.preventDefault();
		onNudge(element, delta[0], delta[1]);
	};

	return (
		<div
			ref={frameBox}
			className="relative mx-auto w-full"
			style={{
				aspectRatio: `${width} / ${height}`,
				// As tall as the window allows beside the header, the toolbar
				// above and the render row below, so the column never scrolls.
				maxHeight: PLAYER_HEIGHT,
				maxWidth: `calc(${PLAYER_HEIGHT} * ${width / height})`,
			}}
		>
			<Player
				ref={player}
				// A new format is a new composition size.
				key={props.format.id}
				component={PreviewAd}
				inputProps={props}
				durationInFrames={totalFrames(props)}
				fps={FPS}
				compositionWidth={width}
				compositionHeight={height}
				controls
				loop
				// The campaign's music and effects overlap (src/render/sound.ts).
				numberOfSharedAudioTags={PLAYER_AUDIO_TAGS}
				errorFallback={({ error }) => (
					<div className="flex size-full items-center justify-center p-6 text-center text-muted-foreground text-sm">
						The preview stopped: {error.message} Reload the page to start it
						again.
					</div>
				)}
				style={{ width: "100%", height: "100%" }}
			/>
			{scale > 0 && (
				<div className="pointer-events-none absolute inset-0">
					{(Object.keys(rects) as Element[]).map((element) => {
						const r = rects[element] as Rect;
						const on = shownSelected === element;
						return (
							<button
								key={element}
								type="button"
								aria-label={`${labelOf(element)}: drag or use the arrow keys to move, ${element === "art" ? "" : "drag a corner or "}press + and - to size`}
								aria-pressed={on}
								onPointerDown={down(element)}
								onPointerMove={move}
								onPointerUp={up}
								onPointerCancel={up}
								onKeyDown={keys(element)}
								onFocus={() => onSelect(element)}
								className={cn(
									"pointer-events-auto absolute touch-none rounded-sm outline-none",
									element === "art"
										? "cursor-grab focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset active:cursor-grabbing"
										: element === "slot"
											? // The slot's frame is always drawn while it plays, so it reads as a box to pull.
												"cursor-move border border-dashed border-white/60 shadow-[0_0_0_1px_rgba(0,0,0,0.35)] hover:border-white focus-visible:ring-2 focus-visible:ring-ring"
											: "cursor-move hover:ring-1 hover:ring-white/70 focus-visible:ring-2 focus-visible:ring-ring",
									on &&
										(element === "art"
											? "ring-2 ring-white/60 ring-inset"
											: element === "slot"
												? "border-solid border-white ring-2 ring-white/90"
												: "ring-2 ring-white/90"),
								)}
								style={{
									left: r[0] * scale,
									top: r[1] * scale,
									width: r[2] * scale,
									height: r[3] * scale,
									// Turned with what it frames.
									rotate: rotations[element]
										? `${rotations[element]}deg`
										: undefined,
								}}
							/>
						);
					})}
					{guides && (
						<SnapOverlay
							guides={guides}
							grid={grid}
							widthPx={scale * width}
							heightPx={scale * height}
						/>
					)}
				</div>
			)}
			{/* A built slot's parts, over the slot's own frame. */}
			<BuiltHandles player={player} frame={frame} active={gameplay} inVideo />
			{/* The selected frame's corners above everything, the slot's parts
			included: on 4:5 they covered the slot's corners (owner, 2026-10-26). */}
			{scale > 0 && shownSelected && shownSelected !== "art" && (
				<div className="pointer-events-none absolute inset-0 z-30">
					<Corners
						rect={rects[shownSelected] as Rect}
						rotate={rotations[shownSelected] ?? 0}
						scale={scale}
						onPointerDown={cornerDown(shownSelected)}
						onPointerMove={cornerMove}
						onPointerUp={cornerUp}
					/>
				</div>
			)}
		</div>
	);
}

/**
 * The four corner grips of the selected element's frame. Each is a 24px
 * touch target around a small square; pulling any of them sizes the element
 * about its centre (the keyboard does the same with + and -).
 */
function Corners({
	rect,
	rotate,
	scale,
	onPointerDown,
	onPointerMove,
	onPointerUp,
}: {
	rect: Rect;
	/** Degrees the frame is turned, about its middle. */
	rotate: number;
	scale: number;
	onPointerDown: (e: PointerEvent<HTMLElement>) => void;
	onPointerMove: (e: PointerEvent<HTMLElement>) => void;
	onPointerUp: () => void;
}) {
	const [x0, y0, w, h] = rect.map((v) => v * scale);
	// Each corner turned with the frame, about its middle.
	const cx = x0 + w / 2;
	const cy = y0 + h / 2;
	const a = (rotate * Math.PI) / 180;
	const turn = (px: number, py: number) => ({
		left: cx + (px - cx) * Math.cos(a) - (py - cy) * Math.sin(a),
		top: cy + (px - cx) * Math.sin(a) + (py - cy) * Math.cos(a),
	});
	const corners = [
		{ id: "nw", ...turn(x0, y0), cursor: "cursor-nwse-resize" },
		{ id: "ne", ...turn(x0 + w, y0), cursor: "cursor-nesw-resize" },
		{ id: "sw", ...turn(x0, y0 + h), cursor: "cursor-nesw-resize" },
		{ id: "se", ...turn(x0 + w, y0 + h), cursor: "cursor-nwse-resize" },
	];
	return corners.map((c) => (
		<div
			key={c.id}
			aria-hidden
			onPointerDown={onPointerDown}
			onPointerMove={onPointerMove}
			onPointerUp={onPointerUp}
			onPointerCancel={onPointerUp}
			className={cn(
				"pointer-events-auto absolute z-10 flex size-6 -translate-x-1/2 -translate-y-1/2 touch-none items-center justify-center",
				c.cursor,
			)}
			style={{ left: c.left, top: c.top }}
		>
			<span className="size-2.5 rounded-[2px] border border-black/50 bg-white shadow-sm" />
		</div>
	));
}
