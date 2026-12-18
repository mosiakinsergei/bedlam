import type { TextStyleLike } from "../features/automation/text-style-css";
import type { BuiltGame } from "./built-slot/scene";
import type { SceneSpec } from "./built-slot/schema";
import type { OfferLayout, OfferText } from "./offer";
import type { RenderSound } from "./sound";
import type { WarningGeometry, WarningText } from "./warning-box";

/**
 * Everything one render needs, resolved by the Worker before the job is
 * queued: absolute URLs, exact text and timings. Templates never query the
 * database or make choices the script and the manifest didn't make.
 */

/**
 * The templates' formats. Which channel uses which is the owner's list in
 * `VALID_FORMATS` (src/features/automation/formats.ts); `landscape`
 * (1200x628) is legacy since 2026-10-23, kept so old renders and settings
 * still read. `youtube` (1920x1080) is the PGM version's only format.
 */
export type FormatId =
	| "square"
	| "portrait"
	| "landscape"
	| "reels"
	| "stories"
	| "youtube";

/** Landscape formats: they use the wide art, hook, closing shot and logo. */
export const isWideFormat = (id: FormatId) =>
	id === "youtube" || id === "landscape";
export type Rect = [x: number, y: number, w: number, h: number];

export interface RenderFormat {
	id: FormatId;
	width: number;
	height: number;
	/** The channel's zones from ad_formats. */
	safe: Rect[];
	disclaimer: Rect | null;
	offer: Rect | null;
	/** false: no brand logo in this channel's format (OSMM Stories). */
	brandLogo?: boolean;
	/** What a cover shows where the platform crops it; a guide only. */
	cover?: Rect;
	/** The market's warning box, when it has one (./warning-box). */
	warning?: WarningGeometry;
}

export type StyleRole =
	| "headline"
	| "subline"
	| "offer"
	| "win_counter"
	| "cta"
	| "disclaimer";

export interface RenderFont {
	id: string;
	url: string;
}

export interface RenderImage {
	url: string;
	width: number;
	height: number;
	/** Visible (non-transparent) area, so padded artwork is sized by its content. */
	trim?: Rect;
}

export interface RenderVideo {
	url: string;
	width: number;
	height: number;
	seconds: number;
}

/** The brand styles copy and added text may use (never the disclaimer's). */
export const COPY_ROLES = [
	"headline",
	"subline",
	"offer",
	"win_counter",
	"cta",
] as const;
export type CopyRole = (typeof COPY_ROLES)[number];
export const TEXT_ALIGNS = ["left", "center", "right"] as const;
export type TextAlign = (typeof TEXT_ALIGNS)[number];
/** "upper": capitals; "typed": as the person typed it. Absent: the style's own. */
export const CASE_CHOICES = ["upper", "typed"] as const;
export type CaseChoice = (typeof CASE_CHOICES)[number];

/** How far a person may take typography, shared by the editor and the schema. */
export const LOOK_LIMITS = {
	/** A line's size as a multiple of its style's. */
	size: { min: 0.2, max: 4, step: 0.05 },
	/** Extra letter spacing in ems, on top of the style's. */
	tracking: { min: -0.1, max: 0.5, step: 0.01 },
	/** Line spacing as a multiple of the style's line height. */
	lineGap: { min: 0.6, max: 2.5, step: 0.05 },
	rotate: { min: -180, max: 180, step: 1 },
} as const;

/** One copy line's typography; anything absent is the template's. */
export interface LineLook {
	/** Which of the brand's styles draws the line. */
	role?: CopyRole;
	size?: number;
	tracking?: number;
	letterCase?: CaseChoice;
}

/** One copy block's typography (the opening or the closing copy). */
export interface CopyLook {
	lines?: [LineLook, LineLook];
	align?: TextAlign;
	lineGap?: number;
}

/** The video's sections, in order. */
export const VIDEO_SECTIONS = ["hook", "slot", "closing"] as const;
export type VideoSection = (typeof VIDEO_SECTIONS)[number];

/**
 * A text a person added, in any of the brand's styles, placed anywhere:
 * drawn at the size set (it never shrinks or wraps on its own), centred on
 * `x`/`y` (shares of the canvas), in the sections ticked.
 */
export interface TextLayer {
	id: string;
	/** Lines are separated by "\n". */
	text: string;
	role: CopyRole;
	x: number;
	y: number;
	/** A multiple of the style's size. */
	size: number;
	rotate: number;
	tracking?: number;
	lineGap?: number;
	align?: TextAlign;
	letterCase?: CaseChoice;
	/** The soft shadow behind it, as an opacity. */
	shade?: number;
	show: Record<VideoSection, boolean>;
}

// A type alias (not an interface) so Remotion accepts it as component props.
export type RenderProps = {
	format: RenderFormat;
	/** The version: OSMM, PSMM or YouTube PGM. */
	channel: "osmm" | "psmm" | "pgm";
	brand: {
		name: string;
		/** Logo for dark backgrounds. */
		logo: RenderImage;
		fonts: RenderFont[];
		styles: Partial<Record<StyleRole, TextStyleLike>>;
		/** The kit's offer box and its ribbon ("plaque"); older specs have none. */
		offerArt?: { box: RenderImage | null; ribbon: RenderImage | null };
	};
	game: {
		name: string;
		/** null: no game logo on the closing shot (switched off, or none). */
		logo: RenderImage | null;
		background: RenderImage;
		/** Art behind the game logo on the packshot, such as the scatter. */
		packHero: RenderImage | null;
		/** Cut-out symbols that burst out of the reels when the win lands. */
		symbols?: RenderImage[];
		/** How the game draws its win amounts; a slot gold look when absent. */
		winStyle?: {
			font: "rounded" | "serif" | "brand";
			gradient: string[];
			stroke: string;
			glow: string;
		};
	};
	/**
	 * The character the script picked. `clip` is the generated video of it
	 * doing what the script describes; until one exists the still is animated.
	 */
	hook: {
		image: RenderImage;
		clip: RenderVideo | null;
		/** The character's head as fractions of the image (the clip shares its framing). */
		focus?: [number, number];
	};
	/**
	 * A still composed for the closing shot, in this format's shape (tall or
	 * wide); the hook still stands in when there is none.
	 */
	packshot?: RenderImage | null;
	footage: {
		url: string;
		width: number;
		height: number;
		/** The part of the frame to show (the reels and game logo, no UI bar). */
		crop: Rect;
		/** Source seconds to play. */
		start: number;
		end: number;
		playbackRate: number;
		/**
		 * Source second the win starts, and the amount the campaign shows for
		 * this market (no currency). The popup covers the game's own counter.
		 */
		win: { start: number; amount: number } | null;
		/**
		 * The described spin of the moment, in source seconds, so the sound
		 * lands on it: the spin starting and each reel stopping. Renders from
		 * before sound have none.
		 */
		events?: { spinStart: number; reelStops: number[] } | null;
		/**
		 * The campaign's picked slot take: reels a video model remade from this
		 * moment, already showing the market's win. It plays whole in place of
		 * the cropped footage, with no frame or win popup of the template's.
		 * `transparent`: the take cut out of its background (a VP9 WebM with
		 * alpha), set into the scene.
		 */
		clip?: (RenderVideo & { transparent?: boolean }) | null;
		/**
		 * The built slot ("Built from game art"), in place of a take or the
		 * footage: the game's own art animated by the scene spec, drawn as a
		 * transparent layer with its reels in the slot box. `seconds` is the
		 * spec's timeline length.
		 */
		built?: {
			game: BuiltGame;
			spec: SceneSpec;
			seconds: number;
		} | null;
	};
	copy: {
		/** First line (subline style), then second line (headline style). */
		headline: [string, string];
		packshot: [string, string];
	};
	/** A person's typography for the opening and the closing copy. */
	copyLook?: { headline?: CopyLook; packshot?: CopyLook };
	/** Texts a person added, as placed in this format. */
	texts?: TextLayer[];
	disclaimer: {
		text: string;
		/** The first badge, for renderers from before `badges`. */
		badge: RenderImage | null;
		/** Every badge of the market, in order, all shown. */
		badges?: RenderImage[];
		/** The market's size for the badges in this format (missing: 1). */
		badgeScale?: number;
		/** The warning box's texts (Spain); a video shows them in turn. */
		warnings?: WarningText[];
		/** The one a still shows, and a video starts with (missing: the first). */
		warningIndex?: number;
	};
	/** The AI label (European markets, switched on per campaign). */
	aiLabel?: RenderImage | null;
	/** The market forbids money imagery: the win bursts gems, not coins. */
	noMoney?: boolean;
	/** PSMM: the welcome offer, the same over the whole video, in place of the copy. */
	offer?: {
		text: OfferText;
		layout: OfferLayout;
		/** The brand's free spins icon; specs from before it have none. */
		icon?: RenderImage | null;
	} | null;
	locale: { thousandsSeparator: string; decimalSeparator: string };
	/** A person's adjustments from the campaign page; defaults when absent. */
	tweaks?: Partial<RenderTweaks>;
	/** The campaign's music and effects (./sound); absent or null: silent. */
	sound?: RenderSound | null;
};

/** Section lengths in seconds at 30 fps. */
export const FPS = 30;
export const HOOK_SECONDS = 2.5;
export const PACKSHOT_SECONDS = 4;
/** How long the win popup counts up before it lands. */
export const WIN_COUNT_SECONDS = 1.4;

/** A slot take plays whole, up to this long. */
export const SLOT_CLIP_MAX_SECONDS = 8;

export function footageSeconds(f: RenderProps["footage"]) {
	if (f.built) return f.built.seconds;
	if (f.clip?.seconds) return Math.min(SLOT_CLIP_MAX_SECONDS, f.clip.seconds);
	return (f.end - f.start) / f.playbackRate;
}

/**
 * Image-to-video models drift towards slow motion; the hook plays the clip a
 * little faster so the character's action lands with energy.
 */
export const HOOK_CLIP_RATE = 1.2;
/** Where the character's head usually is in a concept still (head about a fifth from the top, as the still prompt asks). */
export const DEFAULT_FOCUS: [number, number] = [0.5, 0.2];

/**
 * A generated clip sets the hook's length, from 2 seconds up to the
 * "Opening length" tweak: 4 by default, so a video comes to about 15
 * seconds (3-4 opening, 7-9 slot, 3-4 closing; owner, 2026-11-10). A longer
 * clip is cut there, on the dive into the slot.
 */
export function hookSeconds(props: RenderProps) {
	const clip = props.hook.clip;
	return clip
		? Math.min(
				tweaksOf(props).hookSeconds,
				Math.max(2, clip.seconds / HOOK_CLIP_RATE),
			)
		: HOOK_SECONDS;
}

export function totalFrames(props: RenderProps) {
	return Math.round(
		(hookSeconds(props) +
			footageSeconds(props.footage) +
			packshotSeconds(props)) *
			FPS,
	);
}

/** How long the packshot holds, from the tweaks. */
export function packshotSeconds(props: RenderProps) {
	return tweaksOf(props).packshotSeconds;
}

/**
 * The adjustments a person can make before rendering, with their ranges.
 * Sizes and strengths are multipliers of the template's own; word spacing is
 * extra space in ems; positions move a block by a share of the canvas; the
 * shadows behind the logos, the copy and the disclaimer are opacities.
 */
export const TWEAKS = {
	textSize: { label: "Text size", min: 0.2, max: 4, step: 0.05, value: 1 },
	wordSpacing: {
		label: "Word spacing",
		min: -0.2,
		max: 1,
		step: 0.02,
		value: 0,
	},
	logoSize: {
		label: "Brand logo size",
		min: 0.2,
		max: 4,
		step: 0.05,
		value: 1,
	},
	logoShadowOpacity: {
		label: "Logo shadow",
		min: 0,
		max: 1,
		step: 0.01,
		value: 0.22,
	},
	copyShadowOpacity: {
		label: "Copy shadow",
		min: 0,
		max: 1,
		step: 0.01,
		value: 0.38,
	},
	disclaimerShadowOpacity: {
		label: "Disclaimer shadow",
		min: 0,
		max: 1,
		step: 0.01,
		value: 0.55,
	},
	packLogoSize: {
		label: "Packshot logo size",
		min: 0.2,
		max: 4,
		step: 0.05,
		value: 1,
	},
	effects: { label: "Effects", min: 0, max: 2, step: 0.1, value: 1 },
	logoX: {
		label: "Brand logo, left/right",
		min: -1,
		max: 1,
		step: 0.01,
		value: 0,
	},
	logoY: {
		label: "Brand logo, up/down",
		min: -1,
		max: 1,
		step: 0.01,
		value: 0,
	},
	textX: {
		label: "Copy, left/right",
		min: -1,
		max: 1,
		step: 0.01,
		value: 0,
	},
	textY: { label: "Copy, up/down", min: -1, max: 1, step: 0.01, value: 0 },
	textRotate: {
		label: "Copy, rotation",
		min: -180,
		max: 180,
		step: 1,
		value: 0,
	},
	// The closing copy's own place, size and rotation. Until a person sets
	// them it follows the opening copy's, as it always did (closingCopyOf).
	packTextX: {
		label: "Closing copy, left/right",
		min: -1,
		max: 1,
		step: 0.01,
		value: 0,
	},
	packTextY: {
		label: "Closing copy, up/down",
		min: -1,
		max: 1,
		step: 0.01,
		value: 0,
	},
	packTextSize: {
		label: "Closing copy size",
		min: 0.2,
		max: 4,
		step: 0.05,
		value: 1,
	},
	packTextRotate: {
		label: "Closing copy, rotation",
		min: -180,
		max: 180,
		step: 1,
		value: 0,
	},
	packX: {
		label: "Packshot logo, left/right",
		min: -1,
		max: 1,
		step: 0.01,
		value: 0,
	},
	packY: {
		label: "Packshot logo, up/down",
		min: -1,
		max: 1,
		step: 0.01,
		value: 0,
	},
	slotSize: { label: "Slot size", min: 0.3, max: 3, step: 0.05, value: 1 },
	slotX: {
		label: "Slot, left/right",
		min: -1,
		max: 1,
		step: 0.01,
		value: 0,
	},
	slotY: { label: "Slot, up/down", min: -1, max: 1, step: 0.01, value: 0 },
	// The closing shot's image, like the static ad's art (owner, 2026-10-15):
	// moved by a share of the frame, sized around the character's head.
	packArtX: {
		label: "Closing image, left/right",
		min: -1,
		max: 1,
		step: 0.01,
		value: 0,
	},
	packArtY: {
		label: "Closing image, up/down",
		min: -1,
		max: 1,
		step: 0.01,
		value: 0,
	},
	packArtScale: {
		label: "Closing image size",
		min: 0.3,
		max: 4,
		step: 0.05,
		value: 1,
	},
	slotTrimTop: {
		label: "Slot: trim the top",
		min: 0,
		max: 0.4,
		step: 0.01,
		value: 0,
	},
	slotTrimBottom: {
		label: "Slot: trim the bottom",
		min: 0,
		max: 0.4,
		step: 0.01,
		value: 0,
	},
	hookSeconds: {
		label: "Opening length, at most (s)",
		min: 1,
		max: 8,
		step: 0.5,
		value: 4,
	},
	packshotSeconds: {
		label: "Closing length (s)",
		min: 1.5,
		max: 10,
		step: 0.5,
		value: PACKSHOT_SECONDS,
	},
} as const;
export type TweakKey = keyof typeof TWEAKS;
export type RenderTweaks = Record<TweakKey, number>;
export const TWEAK_KEYS = Object.keys(TWEAKS) as TweakKey[];

/** The props' tweaks over the defaults, each kept inside its range. */
export function tweaksOf(props: Pick<RenderProps, "tweaks">): RenderTweaks {
	const out = {} as RenderTweaks;
	for (const key of TWEAK_KEYS) {
		const t = TWEAKS[key];
		const v = props.tweaks?.[key];
		out[key] =
			typeof v === "number" && Number.isFinite(v)
				? Math.min(t.max, Math.max(t.min, v))
				: t.value;
	}
	return out;
}

/** The closing copy's own keys and the opening copy's they fall back to. */
export const CLOSING_COPY_KEYS = {
	packTextX: "textX",
	packTextY: "textY",
	packTextSize: "textSize",
	packTextRotate: "textRotate",
} as const satisfies Partial<Record<TweakKey, TweakKey>>;

/**
 * Where the closing copy sits: its own place, size and rotation where a
 * person set them, else the opening copy's (videos from before they were
 * placed apart keep rendering as they did).
 */
export function closingCopyOf(props: Pick<RenderProps, "tweaks">) {
	const t = tweaksOf(props);
	const own = (key: keyof typeof CLOSING_COPY_KEYS) => {
		const v = props.tweaks?.[key];
		return typeof v === "number" && Number.isFinite(v)
			? t[key]
			: t[CLOSING_COPY_KEYS[key]];
	};
	return {
		x: own("packTextX"),
		y: own("packTextY"),
		size: own("packTextSize"),
		rotate: own("packTextRotate"),
	};
}

/** The section playing at `frame`, and the frame it began on. */
export function sectionAt(
	props: RenderProps,
	frame: number,
): { id: VideoSection; from: number } {
	const cut1 = Math.round(hookSeconds(props) * FPS);
	const cut2 = cut1 + Math.round(footageSeconds(props.footage) * FPS);
	if (frame < cut1) return { id: "hook", from: 0 };
	if (frame < cut2) return { id: "slot", from: cut1 };
	return { id: "closing", from: cut2 };
}
