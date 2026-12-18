// @ts-nocheck -- ported as is from the Slot Lab prototype (slot-studio-pixi/,
// reviewed against the real games in screenshots/v4). Typed at its edges:
// ../schema.ts (the spec) and ../index.ts (what the app calls).
// Slot Lab scene spec: the one JSON document that drives the engine.
// Shared by the browser (engine, UI, effects gallery) and the Node server
// (LLM validation, default builder). No DOM, no dependencies.
//
// validateSpec(input, ctx) -> { ok, errors: [string], spec }   (spec = normalised copy)
// ctx = { symbols: [ids], characters: [ids], backgrounds: [ids], hasFrame: bool,
//         elements: [every element id an effect may use], animated: [animated ids] }
//
// v2 (2026-10-23): money formatting (money), the effects list (effects[],
// replacing coins and win.effect), symbol/character animations, post.bloom.
// v1 specs are migrated on the way in.
//
// v3 (2026-10-23): "look", the game's own win presentation learned from its
// real clips (tools/learn-look.mjs -> data/looks/<slug>.json): 3D title
// lettering, the counter plaque, the backdrop behind the win, the coin style,
// the per-format layout and the pacing. It replaces win.lettering,
// win.colors, win.glow and win.dim; v2 specs take the game's learned look
// (ctx.look) on the way in.

import { normHud } from "../hud";

export const SPEC_VERSION = 3;

export const ENUMS = {
	mode: ["spin", "tumble", "cluster", "ways", "megaways"],
	frameKind: ["asset", "panel", "none"],
	panelStyle: [
		"metal",
		"gold",
		"wood",
		"neon",
		"glass",
		"candy",
		"jade",
		"stone",
	],
	ambient: [
		"none",
		"bubbles",
		"embers",
		"glitter",
		"candy",
		"hearts",
		"torches",
		"cash",
		"stars",
		"murk",
		"storm",
		"lanterns",
	],
	highlight: [
		"glow",
		"frame",
		"neon",
		"bubbles",
		"lightning",
		"sparkle",
		"hearts",
		"toxic",
		"candy",
		"flames",
		"none",
	],
	font: [
		"lilita",
		"luckiest",
		"titan",
		"bangers",
		"cinzel",
		"anton",
		"bebas",
		"bowlby",
		"creepster",
		"chewy",
		"russo",
		"rye",
		"sigmar",
		"orbitron",
		"audiowide",
		"rounded",
		"serif",
		"heavy",
		"comic",
		"brand",
	],
	plaque: [
		"bone",
		"pill",
		"ribbon",
		"gem",
		"scroll",
		"frame",
		"panel",
		"cloud",
		"none",
	],
	backdrop: ["burst", "starburst", "glow", "dim", "none"],
	coinStyle: ["flat", "metallic", "art"],
	coinEmblem: ["star", "crown", "currency", "letter", "heart", "none"],
	logoLand: ["top", "left", "right", "none"],
	side: ["left", "right", "center"],
	enter: ["slide", "rise", "pop"],
	rule: [
		"row",
		"line",
		"cells",
		"reel",
		"scatter",
		"cluster",
		"ways",
		"collect",
		"coins",
	],
	emblem: ["logo", "none"],
	moneyPosition: ["before", "after"],
	thousands: [",", ".", " ", "'", ""],
	decimal: [".", ","],
	effect: [
		"shower",
		"rain",
		"fountain",
		"toward",
		"burst",
		"float",
		"swirl",
		"trail",
		"confetti",
		"bubbles",
		"embers",
		"sparkles",
		"lightSweep",
		"godrays",
		"shockwave",
		"flash",
	],
	builtin: [
		"coin",
		"sparkle",
		"bubble",
		"confetti",
		"ember",
		"gem",
		"star",
		"glow",
	],
	origin: [
		"top",
		"bottom",
		"center",
		"slot",
		"slotBottom",
		"title",
		"amount",
		"winCells",
		"left",
		"right",
		"screen",
	],
	layer: ["back", "over", "top"],
	blend: ["normal", "add", "screen"],
	landAnim: ["specials", "all", "none"],
	align: ["stretch", "center", "bottom"],
	charAnchor: ["bottom", "center"],
	charLayer: ["behind-reels", "over-reels", "over-win"],
	exit: ["none", "slide", "fade"],
};
/** Format keys of per-format placements (characters[].formats, place.*.formats, effects[].formats). */
export const FORMAT_KEYS = ["9:16", "4:5", "1:1", "16:9", "stories"];
/**
 * A format's own placement fields. "stories" is the 9:16 composition with
 * its own placements on top: fields it doesn't set come from "9:16".
 */
export function formatEntry(formats, fmt) {
	if (!formats || !fmt) return {};
	if (fmt === "stories")
		return { ...(formats["9:16"] || {}), ...(formats.stories || {}) };
	return formats[fmt] || {};
}
/** Placeable groups in spec.place: an offset from the automatic spot and a size factor, per format. */
export const PLACE_KEYS = [
	"logo",
	"slot",
	"title",
	"plaque",
	"counter",
	"header",
];
export const PLACE_DOCS = {
	logo: "the game logo (header logo in tall formats, top/side logo in 16:9, logo.show)",
	slot: "the whole slot: frame or panel, reels, Megaways top reel (on top of look.layout and frame.scale/frame.y)",
	title: "the big-win title (and the logo emblem above it)",
	plaque: "the win plaque and the counted-up amount on it",
	counter:
		"the counters around the reels: hold-and-win RESPINS counter, jackpot plates and TOTAL WIN plate, and a spin's small WIN amount under the reels",
	header:
		"the header characters standing behind the logo above the reels (tall formats)",
};
const PLACE_RANGE = { dx: [-1, 1, 0], dy: [-1, 1, 0], scale: [0.2, 3, 1] };
const CHAR_FMT_RANGE = {
	x: [-0.25, 1.25],
	y: [-0.25, 1.25],
	height: [0.1, 1.6],
};
export const basePlace = () =>
	Object.fromEntries(
		PLACE_KEYS.map((k) => [k, { dx: 0, dy: 0, scale: 1, formats: {} }]),
	);
/** Effective {dx, dy, scale} of a placement (spec.place.<key> or an effect) for a format label ('9:16'…; '' = no format). */
export function placeFor(p, fmt) {
	const f = formatEntry(p && p.formats, fmt);
	return {
		dx: f.dx ?? (p && p.dx) ?? 0,
		dy: f.dy ?? (p && p.dy) ?? 0,
		scale: f.scale ?? (p && p.scale) ?? 1,
	};
}
/** Effective character placement for a format: {x, y, height} (x/y null = from "side"). */
export function charFor(ch, fmt) {
	const f = formatEntry(ch.formats, fmt);
	return {
		x: f.x ?? ch.x ?? null,
		y: f.y ?? ch.y ?? null,
		height: f.height ?? ch.height,
	};
}
const ANCHOR =
	/^(start|end|win|show|showEnd|spin:\d|land:\d)([+-]\d+(\.\d+)?)?$/;
const HEX = /^#[0-9a-fA-F]{6}$/;

/**
 * Per effect type: what it is, its defaults and how the fields read. The
 * schema text, the validator, the default builder and the effects gallery
 * are all generated from this table.
 */
export const EFFECT_TYPES = {
	shower: {
		label: "Shower",
		what: "elements fall from the top of the frame, tumbling (coins, fish, gems…)",
		d: {
			element: "coin",
			count: 150,
			size: [46, 104],
			speed: 1,
			gravity: 1,
			spin: 1,
			origin: "top",
			layer: "top",
			blend: "normal",
		},
		prompts: [
			"Make it rain gold coins when the big win appears",
			"Shower the screen with the game's money fish instead of coins",
		],
	},
	rain: { label: "Rain", what: "same as shower (alias)", alias: "shower" },
	fountain: {
		label: "Fountain",
		what: "elements shoot up from a point and fall back down",
		d: {
			element: "coin",
			count: 140,
			size: [46, 104],
			speed: 1,
			gravity: 1,
			spin: 1,
			origin: "slotBottom",
			layer: "over",
			blend: "normal",
		},
		prompts: [
			"A fountain of coins bursts from under the reels",
			"Gems spray up from the bottom of the slot like a fountain",
		],
	},
	toward: {
		label: "Toward the camera",
		what: "elements burst out of the win and fly at the camera, growing with perspective; a few pass close, huge and out of focus (the coins of most big-win screens)",
		d: {
			element: "coin",
			count: 70,
			size: [60, 120],
			speed: 1,
			gravity: 0.3,
			spin: 1,
			origin: "amount",
			layer: "top",
			blend: "normal",
		},
		prompts: [
			"Coins in the game's style fly out at the camera",
			"Fewer coins flying at the camera, but bigger",
		],
	},
	burst: {
		label: "Burst",
		what: "one explosion of elements flying out from a point",
		d: {
			element: "star",
			count: 40,
			size: [30, 80],
			speed: 1,
			gravity: 0.4,
			spin: 1,
			origin: "title",
			layer: "over",
			blend: "add",
		},
		prompts: [
			"Stars burst out of the win title when it appears",
			"An explosion of coins from the winning symbols",
		],
	},
	float: {
		label: "Float",
		what: "elements drift slowly upwards and fade, ambient",
		d: {
			element: "glow",
			count: 30,
			size: [20, 60],
			speed: 1,
			gravity: -0.2,
			spin: 0.3,
			origin: "screen",
			layer: "back",
			blend: "add",
		},
		prompts: [
			"Little glowing motes float around behind the reels the whole time",
		],
	},
	swirl: {
		label: "Swirl",
		what: "elements spiral outwards around a point",
		d: {
			element: "sparkle",
			count: 40,
			size: [24, 60],
			speed: 1,
			gravity: 0,
			spin: 1,
			origin: "title",
			layer: "over",
			blend: "add",
		},
		prompts: ["Sparkles swirl around the win title"],
	},
	trail: {
		label: "Trail",
		what: "a comet that circles the target leaving a fading trail",
		d: {
			element: "sparkle",
			count: 70,
			size: [16, 48],
			speed: 1,
			gravity: 0,
			spin: 0.5,
			origin: "title",
			layer: "top",
			blend: "add",
		},
		prompts: ["A sparkling comet circles the win amount"],
	},
	confetti: {
		label: "Confetti",
		what: "fluttering paper confetti falls (colours from tint, else festive mix)",
		d: {
			element: "confetti",
			count: 140,
			size: [18, 34],
			speed: 0.8,
			gravity: 0.6,
			spin: 1,
			origin: "top",
			layer: "top",
			blend: "normal",
		},
		prompts: ["Confetti falls when the win is shown"],
	},
	bubbles: {
		label: "Bubbles",
		what: "bubbles rise and wobble",
		d: {
			element: "bubble",
			count: 50,
			size: [20, 70],
			speed: 1,
			gravity: -0.5,
			spin: 0,
			origin: "bottom",
			layer: "over",
			blend: "normal",
		},
		prompts: ["Bubbles rise in front of the reels during the win"],
	},
	embers: {
		label: "Embers",
		what: "glowing embers rise and flicker",
		d: {
			element: "ember",
			count: 60,
			size: [10, 30],
			speed: 1,
			gravity: -0.5,
			spin: 0,
			origin: "bottom",
			layer: "over",
			blend: "add",
		},
		prompts: ["Fiery embers rise from the bottom while the win counts up"],
	},
	sparkles: {
		label: "Sparkles",
		what: "twinkling glints in an area",
		d: {
			element: "sparkle",
			count: 36,
			size: [40, 110],
			speed: 1,
			gravity: 0,
			spin: 0.5,
			origin: "title",
			layer: "top",
			blend: "add",
		},
		prompts: ["Twinkling sparkles around the win title"],
	},
	lightSweep: {
		label: "Light sweep",
		what: "a band of light sweeps across the target (title, amount, slot or the whole screen); count = number of sweeps",
		d: {
			element: null,
			count: 2,
			size: [140, 140],
			speed: 1,
			gravity: 0,
			spin: 0,
			origin: "title",
			layer: "top",
			blend: "add",
		},
		prompts: [
			"A shine sweeps across the win title",
			"A light sweep runs over the reels when they stop",
		],
	},
	godrays: {
		label: "God rays",
		what: "soft volumetric light rays turning slowly behind the target; size[1] = reach in px, speed = turning speed",
		d: {
			element: null,
			count: 1,
			size: [400, 1300],
			speed: 1,
			gravity: 0,
			spin: 0,
			origin: "title",
			layer: "over",
			blend: "add",
		},
		prompts: [
			"Soft golden god rays behind the win title",
			"No light rays behind the win",
		],
	},
	shockwave: {
		label: "Shockwave",
		what: "a ring of light (and a ripple) expanding from a point; size[1] = final radius",
		d: {
			element: null,
			count: 1,
			size: [60, 900],
			speed: 1,
			gravity: 0,
			spin: 0,
			origin: "title",
			layer: "over",
			blend: "add",
		},
		prompts: ["A shockwave ripples out when the big win hits"],
	},
	flash: {
		label: "Flash",
		what: "a quick full-screen flash of light",
		d: {
			element: null,
			count: 1,
			size: [0, 0],
			speed: 1,
			gravity: 0,
			spin: 0,
			origin: "center",
			layer: "top",
			blend: "add",
		},
		prompts: ["A white flash when the win title slams in"],
	},
};
export const BUILTIN_DOCS = {
	coin: 'the game\'s coin, drawn in look.coins (flat cartoon or metallic, its colours and emblem; the game\'s own coin art with style "art"); "tint" overrides the colour',
	sparkle: "a four-point star glint",
	bubble: "a soap/water bubble",
	confetti: "a paper confetti rectangle",
	ember: "a small glowing spark",
	gem: "a faceted cut gem",
	star: "a five-point star",
	glow: "a soft round light",
};

/** A complete effect of a type, with that type's defaults and the given fields over them. */
export function effectPreset(type, over = {}) {
	const T = EFFECT_TYPES[type] || EFFECT_TYPES.shower,
		d = (T.alias ? EFFECT_TYPES[T.alias] : T).d;
	return {
		type,
		element: d.element,
		count: d.count,
		size: d.size.slice(),
		speed: d.speed,
		gravity: d.gravity,
		spin: d.spin,
		start: "show",
		end: null,
		origin: d.origin,
		dx: 0,
		dy: 0,
		scale: 1,
		formats: {},
		layer: d.layer,
		blend: d.blend,
		tint: null,
		opacity: 1,
		depth: 0.6,
		...JSON.parse(JSON.stringify(over)),
	};
}

/** Defaults for every field. The default builder and the LLM start from a full spec anyway. */
export function baseSpec() {
	return {
		version: SPEC_VERSION,
		hud: [],
		seed: 1,
		grid: {
			cols: 5,
			rows: 3,
			reelRows: null,
			activeRows: null,
			align: "stretch",
			topReel: null,
		},
		reels: {
			mode: "spin",
			spinTime: 1.5,
			stagger: 0.14,
			bounce: 0.5,
			markers: false,
		},
		respin: null,
		timing: { intro: 0.4, hold: 1.4, outro: 0.6 },
		background: {
			file: null,
			color: "#101018",
			animate: true,
			ambient: "none",
			dim: 0.15,
			blur: 0,
		},
		frame: {
			kind: "panel",
			scale: 1,
			y: 0,
			tilt: 0,
			panel: {
				style: "metal",
				fill: "#14141c",
				fillAlpha: 0.8,
				edge: "#c9a44c",
				edge2: "#fff2c0",
				radius: 0.035,
				dividers: true,
			},
		},
		symbols: {
			pool: [],
			fill: 0.86,
			stretch: false,
			animated: { win: true, land: "specials", idle: false, winState: "win" },
		},
		spins: [],
		highlight: {
			style: "glow",
			color: "#ffd35c",
			color2: "#ffffff",
			dimOthers: 0.45,
			payline: false,
			lineColor: "#ffd35c",
			popOut: false,
		},
		money: {
			text: "$",
			position: "before",
			space: false,
			decimals: 2,
			thousands: ",",
			decimal: ".",
		},
		win: {
			show: true,
			afterSpin: -1,
			title: "BIG WIN",
			amount: 1000,
			countUp: 2.4,
			duration: 3.6,
			emblem: "none",
			titleArt: null,
			plateArt: null,
		},
		look: baseLook(),
		effects: defaultEffects({}),
		characters: [],
		camera: { zoom: 0.04, punch: 0.05, shake: 0.2, focusWin: false },
		post: { bloom: 0.6 },
		colors: { accent: "#ffd35c", glow: "#ffb040" },
		logo: { show: false, file: null },
		place: basePlace(),
	};
}

/**
 * The win presentation every game starts from before its look is learned
 * (data/looks/<slug>.json replaces it per game). Sizes in title/plaque are
 * fractions of the letter height; layout shares are of the visible frame.
 */
export function baseLook() {
	return {
		title: {
			font: "lilita",
			fill: ["#fff6c2", "#ffd35c", "#ef7a10"],
			outlines: [
				{ color: "#7a2a00", width: 0.07 },
				{ color: "#2a0e00", width: 0.06 },
			],
			extrude: { depth: 0.12, angle: 90, color: "#5a1e00" },
			bevel: 0.5,
			highlight: "#ffffff",
			glow: "#ff8a00",
			arc: 0.12,
			tilt: 0,
			size: 1,
			stack: false,
			shine: true,
		},
		plaque: {
			shape: "pill",
			size: 0.6,
			fill: ["#4a1a6a", "#1a0a2a"],
			outline: "#ffd35c",
			outlineWidth: 0.06,
			highlight: "#ffffff",
			amount: { fill: ["#ffffff", "#ffe08a"], outline: "#3a1400", font: null },
		},
		backdrop: {
			style: "burst",
			colors: ["#ff9a2a", "#3a0a00"],
			rays: 16,
			rayColor: "#ffe08a",
			dim: 0.35,
			tint: 0.5,
			blur: 0,
			spin: 0.3,
		},
		coins: {
			style: "metallic",
			colors: ["#f2c24c", "#9a6512", "#4a2c04"],
			emblem: "currency",
			letter: "",
			outline: "#3a2000",
		},
		layout: {
			portrait: {
				reels: 0.96,
				top: 0.22,
				x: 0,
				header: true,
				title: 0.3,
				amount: 0.42,
			},
			landscape: {
				reels: 0.8,
				x: 0,
				y: 0,
				logo: "top",
				title: 0.3,
				amount: 0.55,
			},
			headerCharacters: [],
		},
		pacing: { title: 0.45, plaque: 0.3, coins: 0.15 },
	};
}

/** The big-win look every game starts from (the old coins + rays, redone). */
export function defaultEffects({
	coins = "shower",
	rays = "#ffe08a",
	glow = "#ffb040",
	coinTint = null,
	coinElement = "coin",
	count = 150,
} = {}) {
	return [
		effectPreset("flash", {
			start: "show",
			end: "show+0.3",
			tint: "#fff4d6",
			opacity: 0.32,
		}),
		effectPreset("godrays", { start: "show", tint: rays }),
		effectPreset("shockwave", {
			start: "show+0.05",
			end: "show+0.75",
			tint: "#ffffff",
			opacity: 0.4,
		}),
		effectPreset(coins === "fountain" ? "fountain" : "shower", {
			element: coinElement,
			start: "show+0.1",
			count,
			size: [46, 104],
			tint: coinTint,
		}),
		effectPreset("sparkles", { start: "show+0.3", count: 26, tint: "#fff2c4" }),
		effectPreset("lightSweep", {
			start: "show+0.6",
			count: 3,
			tint: "#ffffff",
			opacity: 0.85,
		}),
	];
}

// ---------------------------------------------------------------------------
// money
/** "1,234.50", "97 KR", "kr. 1.234,50"… from a number and spec.money. */
export function formatMoney(v, M, decimals) {
	M = M || baseSpec().money;
	const dec = decimals == null ? M.decimals : decimals,
		neg = v < 0;
	const fixed = Math.abs(v).toFixed(dec),
		[ip, fp] = fixed.split(".");
	let g = "";
	for (let i = 0; i < ip.length; i++) {
		if (i && (ip.length - i) % 3 === 0) g += M.thousands;
		g += ip[i];
	}
	const n = (neg ? "-" : "") + g + (fp ? M.decimal + fp : "");
	if (!M.text) return n;
	const sp = M.space ? " " : "";
	return M.position === "after" ? n + sp + M.text : M.text + sp + n;
}

// ---------------------------------------------------------------------------
// validation helpers
const CHAR_FIELDS = [
	"id",
	"at",
	"side",
	"x",
	"y",
	"anchor",
	"height",
	"layer",
	"flip",
	"enter",
	"exit",
	"until",
	"formats",
];
const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);
const clone = (v) => JSON.parse(JSON.stringify(v));

class V {
	constructor() {
		this.errors = [];
	}
	err(path, msg) {
		if (this.errors.length < 40) this.errors.push(path + ": " + msg);
	}
	num(o, k, path, min, max, def, int) {
		let v = o[k];
		if (v === undefined) {
			o[k] = def;
			return def;
		}
		if (typeof v === "string" && v.trim() !== "" && !isNaN(+v)) v = +v;
		if (typeof v !== "number" || !isFinite(v)) {
			this.err(path + "." + k, "must be a number");
			o[k] = def;
			return def;
		}
		if (int && Math.round(v) !== v) {
			this.err(path + "." + k, "must be a whole number");
			v = Math.round(v);
		}
		if (v < min || v > max) {
			this.err(
				path + "." + k,
				"must be between " + min + " and " + max + " (got " + v + ")",
			);
			v = Math.min(max, Math.max(min, v));
		}
		o[k] = v;
		return v;
	}
	bool(o, k, path, def) {
		const v = o[k];
		if (v === undefined) {
			o[k] = def;
			return def;
		}
		if (typeof v !== "boolean") {
			this.err(path + "." + k, "must be true or false");
			o[k] = def;
			return def;
		}
		return v;
	}
	en(o, k, path, list, def) {
		const v = o[k];
		if (v === undefined) {
			o[k] = def;
			return def;
		}
		if (!list.includes(v)) {
			this.err(
				path + "." + k,
				"must be one of " +
					list.map((x) => JSON.stringify(x)).join(", ") +
					" (got " +
					JSON.stringify(v) +
					")",
			);
			o[k] = def;
			return def;
		}
		return v;
	}
	color(o, k, path, def, nullable) {
		const v = o[k];
		if (v === undefined) {
			o[k] = def;
			return def;
		}
		if (v === null && nullable) return null;
		if (typeof v !== "string" || !HEX.test(v)) {
			this.err(
				path + "." + k,
				"must be a #rrggbb colour" +
					(nullable ? " or null" : "") +
					" (got " +
					JSON.stringify(v) +
					")",
			);
			o[k] = def;
			return def;
		}
		return v;
	}
	str(o, k, path, def, max = 60, nullable = true) {
		const v = o[k];
		if (v === undefined) {
			o[k] = def;
			return def;
		}
		if (v === null && nullable) return null;
		if (typeof v !== "string") {
			this.err(path + "." + k, "must be text" + (nullable ? " or null" : ""));
			o[k] = def;
			return def;
		}
		if (v.length > max) {
			this.err(path + "." + k, "is longer than " + max + " characters");
			o[k] = v.slice(0, max);
		}
		return o[k];
	}
	obj(o, k, path, def) {
		if (o[k] === undefined) {
			o[k] = clone(def);
			return o[k];
		}
		if (!isObj(o[k])) {
			this.err(path + "." + k, "must be an object");
			o[k] = clone(def);
		}
		return o[k];
	}
	anchor(o, k, path, def, nullable) {
		const v = o[k];
		if (v === undefined) {
			o[k] = def;
			return def;
		}
		if (v === null && nullable) return null;
		if (typeof v === "number" && v >= 0 && v <= 60) return v;
		if (typeof v === "string" && ANCHOR.test(v)) return v;
		this.err(
			path + "." + k,
			'must be seconds, or "start"|"spin:N"|"land:N"|"win"|"show"|"showEnd"|"end" with an optional offset like "show+0.4"' +
				(nullable ? ", or null" : "") +
				" (got " +
				JSON.stringify(v) +
				")",
		);
		o[k] = def;
		return def;
	}
}

/** Validates {fields..., formats: {"9:16": {fields...}}} in place; R = {field: [min, max, default?]}. Fields without a default may be null. */
function checkFormats(v, o, path, R) {
	if (o.formats === undefined || o.formats === null) {
		o.formats = {};
		return;
	}
	if (!isObj(o.formats)) {
		v.err(
			path + ".formats",
			"must be an object keyed by format (" + FORMAT_KEYS.join(", ") + ")",
		);
		o.formats = {};
		return;
	}
	for (const k of Object.keys(o.formats)) {
		const f = o.formats[k],
			P = path + '.formats["' + k + '"]';
		if (!FORMAT_KEYS.includes(k)) {
			v.err(P, "unknown format (formats: " + FORMAT_KEYS.join(", ") + ")");
			delete o.formats[k];
			continue;
		}
		if (!isObj(f)) {
			v.err(P, "must be an object with some of " + Object.keys(R).join(", "));
			delete o.formats[k];
			continue;
		}
		for (const q of Object.keys(f)) {
			if (!(q in R)) {
				v.err(
					P + "." + q,
					"unknown field (fields: " + Object.keys(R).join(", ") + ")",
				);
				delete f[q];
				continue;
			}
			if (f[q] === null) {
				delete f[q];
				continue;
			}
			v.num(f, q, P, R[q][0], R[q][1], R[q][2] ?? R[q][0]);
		}
		if (!Object.keys(f).length) delete o.formats[k];
	}
}
function checkPlace(v, o, path) {
	for (const [k, [a, b, d]] of Object.entries(PLACE_RANGE))
		v.num(o, k, path, a, b, d);
	checkFormats(v, o, path, PLACE_RANGE);
}

function listHint(ids) {
	return ids.length > 40 ? ids.slice(0, 40).join(", ") + ", …" : ids.join(", ");
}

/** Rows of reel c for a spin (megaways / active rows aware). */
export function reelRowsFor(spec, spin, c) {
	const rr = (spin && spin.reelRows) || spec.grid.reelRows;
	return rr ? rr[c] : spec.grid.rows;
}
export function activeRowsFor(spec, spin) {
	const a =
		spin && spin.activeRows != null ? spin.activeRows : spec.grid.activeRows;
	return a == null ? null : a;
}
/** First row index a symbol may land in (rows above are locked, Highrise style). */
export function firstOpenRow(spec, spin, c) {
	const rows = reelRowsFor(spec, spin, c),
		a = activeRowsFor(spec, spin);
	return a == null ? 0 : Math.max(0, rows - a);
}

/** v1 -> v2: currency fields become money, coins and win.effect become effects. */
export function migrateSpec(input) {
	if (
		!isObj(input) ||
		(input.version !== 1 && input.version !== undefined) ||
		(input.version === undefined && !input.coins)
	)
		return input;
	const s = clone(input),
		w = s.win || {};
	s.version = SPEC_VERSION;
	if (!s.money)
		s.money = {
			text: w.currency != null ? w.currency : "$",
			position: w.currencyPosition === "after" ? "after" : "before",
			space: w.currencyPosition === "after",
			decimals: w.decimals != null ? w.decimals : 2,
			thousands: ",",
			decimal: ".",
		};
	if (!s.effects) {
		const co = s.coins || {},
			cols = w.colors || {};
		const fx = [];
		if (w.effect === "rays" || w.effect === "burst")
			fx.push(
				effectPreset("flash", {
					start: "show",
					end: "show+0.3",
					tint: "#fff4d6",
					opacity: 0.32,
				}),
			);
		if (w.effect === "rays" || w.effect === undefined)
			fx.push(effectPreset("godrays", { tint: cols.rays || "#ffe08a" }));
		if (w.effect === "rays" || w.effect === "burst")
			fx.push(
				effectPreset("shockwave", {
					start: "show+0.05",
					end: "show+0.75",
					tint: "#ffffff",
					opacity: 0.5,
				}),
			);
		if (w.effect === "burst")
			fx.push(effectPreset("burst", { tint: cols.rays || null }));
		if (co.on !== false && co.count !== 0) {
			const face =
				typeof co.face === "string" && co.face.length > 2 ? co.face : "coin";
			fx.push(
				effectPreset(co.style === "fountain" ? "fountain" : "shower", {
					element: face,
					start: "show+0.1",
					count: Math.min(400, co.count || 100),
					tint:
						co.metal === "silver"
							? "#d8dde6"
							: co.metal === "amber"
								? "#f08a28"
								: null,
				}),
			);
		}
		if (w.effect !== "none")
			fx.push(
				effectPreset("sparkles", {
					start: "show+0.3",
					count: 26,
					tint: "#fff2c4",
				}),
				effectPreset("lightSweep", {
					start: "show+0.6",
					count: 3,
					tint: "#ffffff",
					opacity: 0.85,
				}),
			);
		s.effects = fx;
	}
	if (w.glow === undefined) w.glow = w.effect === "none" ? 0 : 0.5;
	delete w.currency;
	delete w.currencyPosition;
	delete w.decimals;
	delete w.effect;
	delete s.coins;
	return s;
}

/** v2 -> v3: the win lettering, colours, glow and dim become "look" (the game's learned look when there is one). */
export function migrateV3(input, ctx = {}) {
	if (!isObj(input) || input.version !== 2) return input;
	const s = clone(input),
		w = s.win || {};
	s.version = SPEC_VERSION;
	if (!s.look) {
		if (ctx.look) s.look = clone(ctx.look);
		else {
			const L = baseLook(),
				l = w.lettering || {};
			if (ENUMS.font.includes(l.font)) L.title.font = l.font;
			if (Array.isArray(l.fill) && l.fill.length)
				L.title.fill = l.fill.slice(0, 5);
			if (l.stroke) L.title.outlines = [{ color: l.stroke, width: 0.1 }];
			if (l.glow) L.title.glow = l.glow;
			if (l.italic) L.title.tilt = -6;
			if (w.colors && w.colors.glow)
				L.backdrop.colors = [w.colors.glow, "#1a0800"];
			if (w.colors && w.colors.rays) L.backdrop.rayColor = w.colors.rays;
			if (typeof w.dim === "number")
				L.backdrop.dim = Math.min(0.95, w.dim * 0.7);
			s.look = L;
		}
	}
	for (const k of ["lettering", "colors", "glow", "dim"]) delete w[k];
	return s;
}

/** Validates (and completes) spec.look in place. */
function validateLook(v, L, ctx) {
	const d = baseLook(),
		P = "look";
	const hexList = (o, k, path, min, max, def) => {
		if (o[k] === undefined) {
			o[k] = clone(def);
			return;
		}
		if (
			!Array.isArray(o[k]) ||
			o[k].length < min ||
			o[k].length > max ||
			o[k].some((c) => typeof c !== "string" || !HEX.test(c))
		) {
			v.err(path + "." + k, "must be " + min + "–" + max + " #rrggbb colours");
			o[k] = clone(def);
		}
	};
	const only = (o, keys, path) => {
		for (const k of Object.keys(o))
			if (!keys.includes(k)) {
				v.err(
					path + "." + k,
					"unknown field (fields: " + keys.join(", ") + ")",
				);
				delete o[k];
			}
	};
	const T = v.obj(L, "title", P, d.title);
	v.en(T, "font", P + ".title", ENUMS.font, d.title.font);
	hexList(T, "fill", P + ".title", 1, 5, d.title.fill);
	if (T.outlines === undefined) T.outlines = clone(d.title.outlines);
	if (!Array.isArray(T.outlines) || T.outlines.length > 4) {
		v.err(P + ".title.outlines", "must be a list of up to 4 {color, width}");
		T.outlines = clone(d.title.outlines);
	}
	T.outlines = T.outlines.filter((o, i) => {
		if (!isObj(o)) {
			v.err(P + ".title.outlines[" + i + "]", "must be {color, width}");
			return false;
		}
		v.color(o, "color", P + ".title.outlines[" + i + "]", "#000000");
		v.num(o, "width", P + ".title.outlines[" + i + "]", 0, 0.4, 0.06);
		only(o, ["color", "width"], P + ".title.outlines[" + i + "]");
		return true;
	});
	const X = v.obj(T, "extrude", P + ".title", d.title.extrude);
	v.num(X, "depth", P + ".title.extrude", 0, 0.5, 0.12);
	v.num(X, "angle", P + ".title.extrude", 0, 360, 90);
	v.color(X, "color", P + ".title.extrude", d.title.extrude.color);
	only(X, ["depth", "angle", "color"], P + ".title.extrude");
	v.num(T, "bevel", P + ".title", 0, 1, 0.5);
	v.color(T, "highlight", P + ".title", "#ffffff");
	v.color(T, "glow", P + ".title", null, true);
	v.num(T, "arc", P + ".title", -1, 1, 0);
	v.num(T, "tilt", P + ".title", -25, 25, 0);
	v.num(T, "size", P + ".title", 0.4, 1.8, 1);
	v.bool(T, "stack", P + ".title", false);
	v.bool(T, "shine", P + ".title", true);
	only(T, Object.keys(d.title), P + ".title");
	const Q = v.obj(L, "plaque", P, d.plaque);
	v.en(Q, "shape", P + ".plaque", ENUMS.plaque, "pill");
	v.num(Q, "size", P + ".plaque", 0.3, 1, 0.6);
	hexList(Q, "fill", P + ".plaque", 1, 4, d.plaque.fill);
	v.color(Q, "outline", P + ".plaque", d.plaque.outline);
	v.num(Q, "outlineWidth", P + ".plaque", 0, 0.3, 0.06);
	v.color(Q, "highlight", P + ".plaque", "#ffffff");
	const QA = v.obj(Q, "amount", P + ".plaque", d.plaque.amount);
	hexList(QA, "fill", P + ".plaque.amount", 1, 4, d.plaque.amount.fill);
	v.color(QA, "outline", P + ".plaque.amount", d.plaque.amount.outline);
	if (QA.font === undefined) QA.font = null;
	if (QA.font !== null)
		v.en(QA, "font", P + ".plaque.amount", ENUMS.font, null);
	only(QA, ["fill", "outline", "font"], P + ".plaque.amount");
	only(Q, Object.keys(d.plaque), P + ".plaque");
	const B = v.obj(L, "backdrop", P, d.backdrop);
	v.en(B, "style", P + ".backdrop", ENUMS.backdrop, "burst");
	hexList(B, "colors", P + ".backdrop", 1, 3, d.backdrop.colors);
	v.num(B, "rays", P + ".backdrop", 0, 40, 16, true);
	v.color(B, "rayColor", P + ".backdrop", d.backdrop.rayColor);
	v.num(B, "dim", P + ".backdrop", 0, 0.95, 0.35);
	v.num(B, "tint", P + ".backdrop", 0, 1, 0.5);
	v.num(B, "blur", P + ".backdrop", 0, 20, 0);
	v.num(B, "spin", P + ".backdrop", -2, 2, 0.3);
	only(B, Object.keys(d.backdrop), P + ".backdrop");
	const Co = v.obj(L, "coins", P, d.coins);
	v.en(Co, "style", P + ".coins", ENUMS.coinStyle, "metallic");
	hexList(Co, "colors", P + ".coins", 1, 3, d.coins.colors);
	v.en(Co, "emblem", P + ".coins", ENUMS.coinEmblem, "currency");
	v.str(Co, "letter", P + ".coins", "", 2, false);
	v.color(Co, "outline", P + ".coins", d.coins.outline);
	only(Co, Object.keys(d.coins), P + ".coins");
	const Y = v.obj(L, "layout", P, d.layout),
		YP = v.obj(Y, "portrait", P + ".layout", d.layout.portrait),
		YL = v.obj(Y, "landscape", P + ".layout", d.layout.landscape);
	v.num(YP, "reels", P + ".layout.portrait", 0.5, 1.2, 0.96);
	v.num(YP, "top", P + ".layout.portrait", 0, 0.6, 0.22);
	v.num(YP, "x", P + ".layout.portrait", -0.3, 0.3, 0);
	v.bool(YP, "header", P + ".layout.portrait", true);
	v.num(YP, "title", P + ".layout.portrait", 0.05, 0.9, 0.3);
	v.num(YP, "amount", P + ".layout.portrait", 0.05, 0.95, 0.42);
	only(YP, Object.keys(d.layout.portrait), P + ".layout.portrait");
	v.num(YL, "reels", P + ".layout.landscape", 0.4, 1, 0.8);
	v.num(YL, "x", P + ".layout.landscape", -0.3, 0.3, 0);
	v.num(YL, "y", P + ".layout.landscape", -0.3, 0.3, 0);
	v.en(YL, "logo", P + ".layout.landscape", ENUMS.logoLand, "top");
	v.num(YL, "title", P + ".layout.landscape", 0.05, 0.9, 0.3);
	v.num(YL, "amount", P + ".layout.landscape", 0.05, 0.95, 0.55);
	only(YL, Object.keys(d.layout.landscape), P + ".layout.landscape");
	if (Y.headerCharacters === undefined) Y.headerCharacters = [];
	if (!Array.isArray(Y.headerCharacters) || Y.headerCharacters.length > 6) {
		v.err(
			P + ".layout.headerCharacters",
			"must be a list of up to 6 character ids",
		);
		Y.headerCharacters = [];
	}
	const still = ctx.stills || null;
	Y.headerCharacters = Y.headerCharacters.filter((id) => {
		if (typeof id !== "string" || (still && !still.includes(id))) {
			v.err(
				P + ".layout.headerCharacters",
				"unknown character still " +
					JSON.stringify(id) +
					(still ? ". Use one of: " + listHint(still) : ""),
			);
			return false;
		}
		return true;
	});
	only(Y, ["portrait", "landscape", "headerCharacters"], P + ".layout");
	const Pa = v.obj(L, "pacing", P, d.pacing);
	v.num(Pa, "title", P + ".pacing", 0.1, 2, 0.45);
	v.num(Pa, "plaque", P + ".pacing", 0, 3, 0.3);
	v.num(Pa, "coins", P + ".pacing", 0, 3, 0.15);
	only(Pa, Object.keys(d.pacing), P + ".pacing");
	only(L, Object.keys(d), P);
}

/** Validates a look on its own (learn-look, look-check): { ok, errors, look }. */
export function checkLook(look, ctx = {}) {
	const v = new V(),
		L = isObj(look) ? clone(look) : baseLook();
	validateLook(v, L, ctx);
	return { ok: v.errors.length === 0, errors: v.errors, look: L };
}

export function validateSpec(input, ctx = {}) {
	const v = new V();
	const d = baseSpec();
	if (ctx.look) d.look = clone(ctx.look);
	if (!isObj(input))
		return { ok: false, errors: ["spec: must be a JSON object"], spec: d };
	const s = clone(migrateV3(migrateSpec(input), ctx));
	const symIds = ctx.symbols || null,
		charIds = ctx.characters || null,
		bgIds = ctx.backgrounds || null,
		logoIds = ctx.logos || null,
		elIds = ctx.elements || null;
	const symOk = (id) => !symIds || symIds.includes(id);

	if (s.version !== undefined && s.version !== SPEC_VERSION)
		v.err("version", "must be " + SPEC_VERSION);
	s.version = SPEC_VERSION;
	v.num(s, "seed", "spec", 1, 999999, 1, true);

	const g = v.obj(s, "grid", "spec", d.grid);
	const cols = v.num(g, "cols", "grid", 1, 8, 5, true),
		rows = v.num(g, "rows", "grid", 1, 8, 3, true);
	const checkReelRows = (rr, path) => {
		if (rr === null || rr === undefined) return null;
		if (
			!Array.isArray(rr) ||
			rr.length !== cols ||
			rr.some(
				(x) => typeof x !== "number" || x < 1 || x > 8 || Math.round(x) !== x,
			)
		) {
			v.err(
				path,
				"must be null or " + cols + " whole numbers 1–8 (rows per reel)",
			);
			return null;
		}
		return rr;
	};
	g.reelRows = checkReelRows(g.reelRows, "grid.reelRows");
	if (g.activeRows === undefined) g.activeRows = null;
	if (g.activeRows !== null)
		v.num(g, "activeRows", "grid", 1, rows, rows, true);
	v.en(g, "align", "grid", ENUMS.align, "stretch");
	if (g.topReel === undefined) g.topReel = null;
	if (g.topReel !== null) {
		if (!isObj(g.topReel)) {
			v.err("grid.topReel", "must be null or {from, count}");
			g.topReel = null;
		} else {
			v.num(g.topReel, "from", "grid.topReel", 0, cols - 1, 1, true);
			v.num(
				g.topReel,
				"count",
				"grid.topReel",
				1,
				cols,
				Math.max(1, cols - 2),
				true,
			);
			v.en(g.topReel, "place", "grid.topReel", ["top", "bottom"], "top");
			if (g.topReel.from + g.topReel.count > cols) {
				v.err(
					"grid.topReel",
					"from + count is more than the " + cols + " reels",
				);
				g.topReel.count = cols - g.topReel.from;
			}
			for (const k of Object.keys(g.topReel))
				if (!["from", "count", "place"].includes(k)) delete g.topReel[k];
		}
	}

	const r = v.obj(s, "reels", "spec", d.reels);
	v.en(r, "mode", "reels", ENUMS.mode, "spin");
	v.num(r, "spinTime", "reels", 0.3, 6, 1.5);
	v.num(r, "stagger", "reels", 0, 0.6, 0.14);
	v.num(r, "bounce", "reels", 0, 1, 0.5);
	v.bool(r, "markers", "reels", false);

	// hold-and-win round settings
	if (s.respin === undefined) s.respin = null;
	if (s.respin !== null) {
		const R = isObj(s.respin)
			? s.respin
			: (v.err("respin", "must be null or an object"), (s.respin = {}));
		v.num(R, "lives", "respin", 1, 6, 3, true);
		v.bool(R, "counter", "respin", true);
		v.bool(R, "collect", "respin", true);
		v.bool(R, "plates", "respin", true);
		v.color(R, "board", "respin", "#12081e");
		v.str(R, "counterText", "respin", "RESPINS", 16, false);
		v.str(R, "totalText", "respin", "TOTAL WIN", 16, false);
		if (R.jackpots === undefined) R.jackpots = [];
		if (!Array.isArray(R.jackpots) || R.jackpots.length > 6) {
			v.err(
				"respin.jackpots",
				"must be a list of up to 6 {label, value, color}",
			);
			R.jackpots = [];
		}
		R.jackpots = R.jackpots.filter((j, i) => {
			if (!isObj(j) || typeof j.label !== "string" || !j.label.trim()) {
				v.err("respin.jackpots[" + i + "]", "must be {label, value, color}");
				return false;
			}
			j.label = j.label.slice(0, 12).toUpperCase();
			v.num(j, "value", "respin.jackpots[" + i + "]", 0, 1e9, 100);
			v.color(j, "color", "respin.jackpots[" + i + "]", "#c03030");
			for (const k of Object.keys(j))
				if (!["label", "value", "color"].includes(k)) delete j[k];
			return true;
		});
		if (R.blank === undefined) R.blank = null;
		if (R.blank !== null && !symOk(R.blank)) {
			v.err("respin.blank", "must be null or a symbol id (the empty-cell art)");
			R.blank = null;
		}
		for (const k of Object.keys(R))
			if (
				![
					"lives",
					"counter",
					"collect",
					"plates",
					"board",
					"counterText",
					"totalText",
					"jackpots",
					"blank",
				].includes(k)
			) {
				v.err("respin." + k, "unknown field");
				delete R[k];
			}
	}

	const t = v.obj(s, "timing", "spec", d.timing);
	v.num(t, "intro", "timing", 0, 5, 0.4);
	v.num(t, "hold", "timing", 0.2, 8, 1.4);
	v.num(t, "outro", "timing", 0, 5, 0.6);

	const b = v.obj(s, "background", "spec", d.background);
	if (b.file === undefined) b.file = null;
	if (
		b.file !== null &&
		(typeof b.file !== "string" || (bgIds && !bgIds.includes(b.file)))
	) {
		v.err(
			"background.file",
			"must be null or one of: " +
				(bgIds ? listHint(bgIds) : "the game backgrounds"),
		);
		b.file = null;
	}
	v.color(b, "color", "background", d.background.color);
	v.bool(b, "animate", "background", true);
	v.en(b, "ambient", "background", ENUMS.ambient, "none");
	v.num(b, "dim", "background", 0, 0.9, 0.15);
	v.num(b, "blur", "background", 0, 30, 0);

	const f = v.obj(s, "frame", "spec", d.frame);
	v.en(f, "kind", "frame", ENUMS.frameKind, "panel");
	if (f.kind === "asset" && ctx.hasFrame === false) {
		v.err("frame.kind", 'this game has no frame asset: use "panel" or "none"');
		f.kind = "panel";
	}
	v.num(f, "scale", "frame", 0.4, 1.8, 1);
	v.num(f, "y", "frame", -500, 500, 0);
	v.num(f, "tilt", "frame", 0, 1, 0);
	const p = v.obj(f, "panel", "frame", d.frame.panel);
	v.en(p, "style", "frame.panel", ENUMS.panelStyle, "metal");
	v.color(p, "fill", "frame.panel", d.frame.panel.fill);
	v.num(p, "fillAlpha", "frame.panel", 0, 1, 0.8);
	v.color(p, "edge", "frame.panel", d.frame.panel.edge);
	v.color(p, "edge2", "frame.panel", d.frame.panel.edge2);
	v.num(p, "radius", "frame.panel", 0, 0.2, 0.035);
	v.bool(p, "dividers", "frame.panel", true);

	const sy = v.obj(s, "symbols", "spec", d.symbols);
	if (!Array.isArray(sy.pool) || !sy.pool.length) {
		v.err("symbols.pool", "must list at least one {id, weight}");
		sy.pool = (symIds || []).slice(0, 8).map((id) => ({ id, weight: 1 }));
	}
	sy.pool = sy.pool.filter((e, i) => {
		if (typeof e === "string") e = sy.pool[i] = { id: e, weight: 1 };
		if (!isObj(e) || !symOk(e.id)) {
			v.err(
				"symbols.pool[" + i + "]",
				"unknown element " +
					JSON.stringify(e && e.id) +
					". Use one of: " +
					listHint(symIds || []),
			);
			return false;
		}
		v.num(e, "weight", "symbols.pool[" + i + "]", 0, 100, 1);
		return true;
	});
	// Bedlam (2026-10-25): a pool of only unknown ids is refilled like a missing one.
	if (!sy.pool.length) {
		v.err(
			"symbols.pool",
			"no known symbol is left: list at least one {id, weight} of this game",
		);
		sy.pool = (symIds || []).slice(0, 8).map((id) => ({ id, weight: 1 }));
	}
	v.num(sy, "fill", "symbols", 0.4, 1.2, 0.86);
	// Megaways tiles squash to their cell's shape, as the games draw them (5 Lions Megaways, 2026-11-24)
	v.bool(sy, "stretch", "symbols", false);
	const sa = v.obj(sy, "animated", "symbols", d.symbols.animated);
	v.bool(sa, "win", "symbols.animated", true);
	v.en(sa, "land", "symbols.animated", ENUMS.landAnim, "specials");
	v.bool(sa, "idle", "symbols.animated", false);
	v.str(sa, "winState", "symbols.animated", "win", 24, false);
	for (const k of Object.keys(sa))
		if (!["win", "land", "idle", "winState"].includes(k)) delete sa[k];

	// spins ------------------------------------------------------------------
	if (!Array.isArray(s.spins) || !s.spins.length) {
		v.err("spins", "must list at least one spin");
		s.spins = [{ land: [], win: "none" }];
	}
	if (s.spins.length > 12) {
		v.err("spins", "at most 12 spins");
		s.spins = s.spins.slice(0, 12);
	}
	s.spins.forEach((sp, i) => {
		const P = "spins[" + i + "]";
		if (!isObj(sp)) {
			v.err(P, "must be an object");
			s.spins[i] = sp = { land: [], win: "none" };
		}
		sp.reelRows = checkReelRows(sp.reelRows, P + ".reelRows");
		if (sp.activeRows === undefined) sp.activeRows = null;
		if (sp.activeRows !== null) v.num(sp, "activeRows", P, 1, rows, rows, true);
		const rowsOf = (c) => reelRowsFor(s, sp, c),
			open = (c) => firstOpenRow(s, sp, c);
		const cellOk = (c, rr) =>
			Number.isInteger(c) &&
			Number.isInteger(rr) &&
			c >= 0 &&
			c < cols &&
			rr >= open(c) &&
			rr < rowsOf(c);
		if (sp.grid === undefined) sp.grid = null;
		if (sp.grid !== null) {
			if (!Array.isArray(sp.grid) || sp.grid.length !== cols) {
				v.err(
					P + ".grid",
					"must be null or " +
						cols +
						" reels, each a list of element ids (top to bottom; null = random)",
				);
				sp.grid = null;
			} else
				sp.grid.forEach((col, c) => {
					if (!Array.isArray(col)) {
						v.err(P + ".grid[" + c + "]", "must be a list");
						sp.grid[c] = [];
						return;
					}
					col.forEach((id, rr) => {
						if (id !== null && !symOk(id)) {
							v.err(
								P + ".grid[" + c + "][" + rr + "]",
								"unknown element " + JSON.stringify(id),
							);
							col[rr] = null;
						}
					});
				});
		}
		if (sp.land === undefined) sp.land = [];
		if (!Array.isArray(sp.land)) {
			v.err(P + ".land", "must be a list of rules");
			sp.land = [];
		}
		sp.land = sp.land.filter((ru, k) => {
			const Q = P + ".land[" + k + "]";
			if (!isObj(ru)) {
				v.err(Q, "must be an object");
				return false;
			}
			if (!ENUMS.rule.includes(ru.type)) {
				v.err(Q + ".type", "must be one of " + ENUMS.rule.join(", "));
				return false;
			}
			if (ru.win === undefined) ru.win = true;
			if (typeof ru.win !== "boolean") {
				v.err(Q + ".win", "must be true or false");
				ru.win = true;
			}
			const sym = (key) => {
				if (!symOk(ru[key])) {
					v.err(
						Q + "." + key,
						"unknown element " +
							JSON.stringify(ru[key]) +
							". Use one of: " +
							listHint(symIds || []),
					);
					return false;
				}
				return true;
			};
			if (ru.type === "coins") {
				if (
					!Array.isArray(ru.symbols) ||
					!ru.symbols.length ||
					ru.symbols.some((id) => !symOk(id))
				) {
					v.err(
						Q + ".symbols",
						"must list coin symbol ids. Use some of: " + listHint(symIds || []),
					);
					return false;
				}
				v.num(ru, "count", Q, 0, 40, 6, true);
				if (ru.values === undefined) ru.values = [1, 2, 5, 10];
				if (
					!Array.isArray(ru.values) ||
					!ru.values.length ||
					ru.values.some(
						(x) =>
							!(typeof x === "number" && x >= 0) &&
							!(typeof x === "string" && x.length <= 12),
					)
				) {
					v.err(
						Q + ".values",
						'must list cash values (numbers) or jackpot labels ("MINI"…)',
					);
					ru.values = [1, 2, 5];
				}
				if (ru.cells === undefined) ru.cells = null;
				if (ru.cells !== null) {
					if (!Array.isArray(ru.cells)) {
						v.err(Q + ".cells", "must be null or [reel, row] pairs");
						ru.cells = null;
					} else
						ru.cells = ru.cells.filter((cr) => {
							if (!Array.isArray(cr) || !cellOk(cr[0], cr[1])) {
								v.err(Q + ".cells", JSON.stringify(cr) + " is not a cell");
								return false;
							}
							return true;
						});
				}
				return true;
			}
			if (ru.type !== "collect" && !sym("symbol")) return false;
			if (ru.type === "row") {
				v.num(ru, "row", Q, 0, 7, Math.floor(rows / 2), true);
				v.num(ru, "from", Q, 0, cols - 1, 0, true);
				v.num(ru, "count", Q, 1, cols, cols - ru.from, true);
				if (ru.from + ru.count > cols) {
					v.err(Q, "from + count is more than the " + cols + " reels");
					ru.count = cols - ru.from;
				}
				for (let c = ru.from; c < ru.from + ru.count; c++)
					if (!cellOk(c, ru.row)) {
						v.err(
							Q + ".row",
							"row " + ru.row + " does not exist (or is locked) on reel " + c,
						);
						return false;
					}
			} else if (ru.type === "line") {
				if (
					!Array.isArray(ru.rows) ||
					ru.rows.length < 1 ||
					ru.rows.length > cols
				) {
					v.err(Q + ".rows", "must list one row per reel from the left");
					return false;
				}
				for (let c = 0; c < ru.rows.length; c++)
					if (!cellOk(c, ru.rows[c])) {
						v.err(Q + ".rows[" + c + "]", "row does not exist on reel " + c);
						return false;
					}
			} else if (ru.type === "cells") {
				if (!Array.isArray(ru.cells) || !ru.cells.length) {
					v.err(Q + ".cells", "must list [reel, row] pairs");
					return false;
				}
				for (const cr of ru.cells)
					if (!Array.isArray(cr) || !cellOk(cr[0], cr[1])) {
						v.err(
							Q + ".cells",
							JSON.stringify(cr) +
								" is not a cell of the grid ([reel 0–" +
								(cols - 1) +
								", row])",
						);
						return false;
					}
			} else if (ru.type === "reel") {
				v.num(ru, "reel", Q, 0, cols - 1, 0, true);
				v.bool(ru, "expand", Q, true);
			} else if (ru.type === "scatter" || ru.type === "cluster") {
				v.num(ru, "count", Q, 1, 40, ru.type === "cluster" ? 6 : 8, true);
			} else if (ru.type === "ways") {
				v.num(ru, "reels", Q, 1, cols, Math.min(3, cols), true);
			} else if (ru.type === "collect") {
				if (!sym("wild") || !sym("money")) return false;
				v.num(ru, "count", Q, 1, 12, 5, true);
				if (ru.reel === undefined) ru.reel = null;
				if (ru.reel !== null) v.num(ru, "reel", Q, 0, cols - 1, cols - 1, true);
				if (ru.values === undefined) ru.values = [2, 5, 10, 15, 20, 25, 50];
				if (
					!Array.isArray(ru.values) ||
					!ru.values.length ||
					ru.values.some((x) => typeof x !== "number" || x < 0)
				) {
					v.err(Q + ".values", "must list cash values (numbers)");
					ru.values = [5, 10, 20];
				}
			}
			return true;
		});
		if (sp.win === undefined)
			sp.win = sp.land.some((ru) => ru.win) ? "auto" : "none";
		if (Array.isArray(sp.win)) {
			for (const cr of sp.win)
				if (!Array.isArray(cr) || !cellOk(cr[0], cr[1])) {
					v.err(P + ".win", JSON.stringify(cr) + " is not a cell");
					sp.win = "auto";
					break;
				}
		} else if (sp.win !== "auto" && sp.win !== "none") {
			v.err(P + ".win", 'must be "auto", "none" or a list of [reel, row]');
			sp.win = "auto";
		}
		if (sp.amount === undefined) sp.amount = null;
		if (sp.amount !== null) v.num(sp, "amount", P, 0, 1e9, 0);
		for (const k of ["hold", "spinTime"]) {
			if (sp[k] === undefined) sp[k] = null;
			if (sp[k] !== null) v.num(sp, k, P, k === "hold" ? 0.2 : 0.3, 8, 1.4);
		}
		if (sp.burst === undefined) sp.burst = null;
		if (sp.burst !== null && typeof sp.burst !== "boolean") {
			v.err(P + ".burst", "must be null, true or false");
			sp.burst = null;
		}
		v.bool(sp, "respin", P, false);
		v.bool(sp, "cascade", P, false);
		v.bool(sp, "multiply", P, false);
		if (sp.respin && !s.respin) {
			v.err(
				P + ".respin",
				'needs the top-level "respin" settings (hold-and-win round)',
			);
			sp.respin = false;
		}
		if (
			sp.cascade &&
			(i === 0 || !["tumble", "cluster", "megaways"].includes(r.mode))
		) {
			v.err(
				P + ".cascade",
				"only after an earlier spin, in tumble/cluster/megaways mode",
			);
			sp.cascade = false;
		}
		if (sp.top === undefined) sp.top = null;
		if (sp.top !== null) {
			const tr = s.grid.topReel;
			if (
				!tr ||
				!Array.isArray(sp.top) ||
				sp.top.length !== tr.count ||
				sp.top.some((id) => id !== null && !symOk(id))
			) {
				v.err(
					P + ".top",
					"must be null or " +
						(tr ? tr.count : 0) +
						" symbol ids (top reel, left to right; needs grid.topReel)",
				);
				sp.top = null;
			}
		}
	});

	const h = v.obj(s, "highlight", "spec", d.highlight);
	v.en(h, "style", "highlight", ENUMS.highlight, "glow");
	v.color(h, "color", "highlight", d.highlight.color);
	v.color(h, "color2", "highlight", d.highlight.color2);
	v.num(h, "dimOthers", "highlight", 0, 0.9, 0.45);
	v.bool(h, "payline", "highlight", false);
	v.color(h, "lineColor", "highlight", d.highlight.lineColor);
	v.bool(h, "popOut", "highlight", false);

	const M = v.obj(s, "money", "spec", d.money);
	v.str(M, "text", "money", "$", 8, false);
	v.en(M, "position", "money", ENUMS.moneyPosition, "before");
	v.bool(M, "space", "money", false);
	v.num(M, "decimals", "money", 0, 2, 2, true);
	v.en(M, "thousands", "money", ENUMS.thousands, ",");
	v.en(M, "decimal", "money", ENUMS.decimal, ".");
	if (M.thousands === M.decimal)
		v.err("money", "thousands and decimal separators must differ");

	const w = v.obj(s, "win", "spec", d.win);
	v.bool(w, "show", "win", true);
	v.num(w, "afterSpin", "win", -1, s.spins.length - 1, -1, true);
	v.str(w, "title", "win", null, 28);
	if (w.amount === undefined) w.amount = null;
	if (w.amount !== null) v.num(w, "amount", "win", 0, 1e9, 0);
	v.num(w, "countUp", "win", 0, 10, 2.4);
	v.num(w, "duration", "win", 0.5, 12, 3.6);
	v.en(w, "emblem", "win", ENUMS.emblem, "none");
	const arts = ctx.winArts || null;
	for (const k of ["titleArt", "plateArt"]) {
		if (w[k] === undefined) w[k] = null;
		if (
			w[k] !== null &&
			(typeof w[k] !== "string" || (arts && !arts.includes(w[k])))
		) {
			v.err(
				"win." + k,
				"must be null or one of the game's win-screen images: " +
					(arts && arts.length ? arts.join(", ") : "(none in this game)"),
			);
			w[k] = null;
		}
	}
	for (const k of [
		"currency",
		"currencyPosition",
		"decimals",
		"effect",
		"lettering",
		"colors",
		"glow",
		"dim",
	])
		if (k in w) {
			v.err(
				"win." + k,
				'is not a v3 field (money formatting lives in "money", effects in "effects", the lettering, plaque, backdrop and colours in "look")',
			);
			delete w[k];
		}
	for (const k of Object.keys(w))
		if (
			![
				"show",
				"afterSpin",
				"title",
				"amount",
				"countUp",
				"duration",
				"emblem",
				"titleArt",
				"plateArt",
			].includes(k)
		) {
			v.err("win." + k, "unknown field");
			delete w[k];
		}

	const lk = v.obj(s, "look", "spec", d.look);
	validateLook(v, lk, ctx);

	// effects ----------------------------------------------------------------
	if (s.effects === undefined) s.effects = clone(d.effects);
	if (!Array.isArray(s.effects)) {
		v.err("effects", "must be a list");
		s.effects = [];
	}
	if (s.effects.length > 16) {
		v.err("effects", "at most 16 effects");
		s.effects = s.effects.slice(0, 16);
	}
	s.effects = s.effects.filter((e, i) => {
		const Q = "effects[" + i + "]";
		if (!isObj(e)) {
			v.err(Q, "must be an object");
			return false;
		}
		if (!ENUMS.effect.includes(e.type)) {
			v.err(
				Q + ".type",
				"must be one of " +
					ENUMS.effect.join(", ") +
					" (got " +
					JSON.stringify(e.type) +
					")",
			);
			return false;
		}
		const base = effectPreset(e.type);
		for (const k of Object.keys(base))
			if (e[k] === undefined) e[k] = clone(base[k]);
		for (const k of Object.keys(e))
			if (!(k in base)) {
				v.err(
					Q + "." + k,
					"unknown field (fields: " + Object.keys(base).join(", ") + ")",
				);
				delete e[k];
			}
		if (
			e.element !== null &&
			(typeof e.element !== "string" ||
				!(
					ENUMS.builtin.includes(e.element) ||
					!elIds ||
					elIds.includes(e.element)
				))
		) {
			v.err(
				Q + ".element",
				"must be null, a built-in (" +
					ENUMS.builtin.join(", ") +
					") or one of the game's element ids (got " +
					JSON.stringify(e.element) +
					")",
			);
			e.element = base.element;
		}
		v.num(e, "count", Q, 0, 400, base.count, true);
		if (
			!Array.isArray(e.size) ||
			e.size.length !== 2 ||
			e.size.some(
				(x) => typeof x !== "number" || !isFinite(x) || x < 0 || x > 2400,
			) ||
			e.size[0] > e.size[1]
		) {
			v.err(
				Q + ".size",
				"must be [min, max] px on the 1920 master, 0–2400, min <= max",
			);
			e.size = base.size;
		}
		v.num(e, "speed", Q, 0.05, 5, 1);
		v.num(e, "gravity", Q, -3, 5, base.gravity);
		v.num(e, "spin", Q, 0, 5, base.spin);
		v.anchor(e, "start", Q, "show", false);
		v.anchor(e, "end", Q, null, true);
		v.en(e, "origin", Q, ENUMS.origin, base.origin);
		v.en(e, "layer", Q, ENUMS.layer, base.layer);
		v.en(e, "blend", Q, ENUMS.blend, base.blend);
		v.color(e, "tint", Q, null, true);
		v.num(e, "opacity", Q, 0, 1, 1);
		v.num(e, "depth", Q, 0, 1, 0.6);
		checkPlace(v, e, Q);
		return true;
	});

	if (!Array.isArray(s.characters)) {
		if (s.characters !== undefined) v.err("characters", "must be a list");
		s.characters = [];
	}
	s.characters = s.characters.filter((ch, i) => {
		const Q = "characters[" + i + "]";
		if (!isObj(ch) || (charIds && !charIds.includes(ch.id))) {
			v.err(
				Q + ".id",
				"unknown character " +
					JSON.stringify(ch && ch.id) +
					". Use one of: " +
					(charIds && charIds.length
						? charIds.join(", ")
						: "(this game has no character art)"),
			);
			return false;
		}
		if (ch.at === undefined) ch.at = "win";
		if (
			!(typeof ch.at === "number" && ch.at >= 0) &&
			!(typeof ch.at === "string" && /^(start|win|spin:\d)$/.test(ch.at))
		) {
			v.err(Q + ".at", 'must be "start", "win", "spin:N" or seconds');
			ch.at = "win";
		}
		v.en(ch, "side", Q, ENUMS.side, "left");
		v.num(ch, "height", Q, 0.1, 1.6, 0.62);
		v.en(ch, "enter", Q, ENUMS.enter, "slide");
		for (const k of ["x", "y"]) {
			if (ch[k] === undefined) ch[k] = null;
			if (ch[k] !== null)
				v.num(ch, k, Q, CHAR_FMT_RANGE[k][0], CHAR_FMT_RANGE[k][1], 0.5);
		}
		v.en(ch, "anchor", Q, ENUMS.charAnchor, "bottom");
		v.en(ch, "layer", Q, ENUMS.charLayer, "over-reels");
		v.bool(ch, "flip", Q, false);
		v.en(ch, "exit", Q, ENUMS.exit, "none");
		v.anchor(ch, "until", Q, null, true);
		checkFormats(v, ch, Q, CHAR_FMT_RANGE);
		for (const k of Object.keys(ch))
			if (!CHAR_FIELDS.includes(k)) {
				v.err(
					Q + "." + k,
					"unknown field (fields: " + CHAR_FIELDS.join(", ") + ")",
				);
				delete ch[k];
			}
		return true;
	});

	const ca = v.obj(s, "camera", "spec", d.camera);
	v.num(ca, "zoom", "camera", 0, 0.4, 0.04);
	v.num(ca, "punch", "camera", 0, 0.3, 0.05);
	v.num(ca, "shake", "camera", 0, 1, 0.2);
	v.bool(ca, "focusWin", "camera", false);
	const po = v.obj(s, "post", "spec", d.post);
	v.num(po, "bloom", "post", 0, 2, 0.6);
	const cl = v.obj(s, "colors", "spec", d.colors);
	v.color(cl, "accent", "colors", d.colors.accent);
	v.color(cl, "glow", "colors", d.colors.glow);
	const lg = v.obj(s, "logo", "spec", d.logo);
	v.bool(lg, "show", "logo", false);
	if (lg.file === undefined) lg.file = null;
	if (
		lg.file !== null &&
		(typeof lg.file !== "string" || (logoIds && !logoIds.includes(lg.file)))
	) {
		v.err(
			"logo.file",
			"must be null or one of: " +
				(logoIds ? listHint(logoIds) : "the game logos"),
		);
		lg.file = null;
	}
	const pl = v.obj(s, "place", "spec", d.place);
	for (const k of PLACE_KEYS) {
		const o = v.obj(pl, k, "place", d.place[k]);
		checkPlace(v, o, "place." + k);
		for (const q of Object.keys(o))
			if (!["dx", "dy", "scale", "formats"].includes(q)) {
				v.err(
					"place." + k + "." + q,
					"unknown field (fields: dx, dy, scale, formats)",
				);
				delete o[q];
			}
	}
	for (const k of Object.keys(pl))
		if (!PLACE_KEYS.includes(k)) {
			v.err(
				"place." + k,
				"unknown element (place has: " +
					PLACE_KEYS.join(", ") +
					"; characters are placed in characters[], effects in effects[])",
			);
			delete pl[k];
		}

	// the game's own UI around the reels (Bedlam, 2026-10-25); a spec without one takes the game's
	s.hud = normHud(s.hud, ctx, v.errors);

	// drop unknown top-level keys (reported, so the LLM learns the spec has no such thing)
	const known = Object.keys(d),
		out = {};
	for (const k of Object.keys(s))
		if (!known.includes(k)) v.err(k, "is not a field of the spec");
	for (const k of known) out[k] = s[k];
	return { ok: v.errors.length === 0, errors: v.errors, spec: out };
}

/** Context for validation from a catalog entry. */
export function ctxFromCatalog(e) {
	const animated = (e.animated || []).map((a) => a.id);
	const chars = [
		...e.characters.map((c) => c.id),
		...(e.animated || [])
			.filter((a) => a.kind === "character")
			.map((a) => a.id),
	];
	return {
		symbols: e.symbols.map((s) => s.id),
		characters: chars,
		stills: e.characters.map((c) => c.id),
		backgrounds: e.backgrounds.map((b) => b.id),
		logos: e.logos ? e.logos.map((l) => l.id) : null,
		hasFrame: !!e.frame,
		animated,
		look: e.look || null,
		winArts: (e.winScreens || []).map((x) => x.id),
		hud: e.hud || [],
		elements: [
			...e.symbols.map((s) => s.id),
			...chars,
			...(e.effects || []).map((x) => (typeof x === "string" ? x : x.id)),
			...(e.winScreens || []).map((x) => x.id),
			...animated.filter((id) => !chars.includes(id)),
		],
	};
}

/** Total length and phase list (what the timeline shows). */
export function timeline(spec) {
	const out = [],
		t0 = spec.timing.intro;
	let t = t0;
	if (t0 > 0) out.push({ kind: "intro", name: "Intro", t0: 0, t1: t0 });
	const after =
		spec.win.afterSpin < 0 ? spec.spins.length - 1 : spec.win.afterSpin;
	spec.spins.forEach((sp, i) => {
		const st = sp.spinTime != null ? sp.spinTime : spec.reels.spinTime,
			ho = sp.hold != null ? sp.hold : spec.timing.hold;
		out.push({
			kind: "spin",
			i,
			name:
				(sp.respin
					? "Respin "
					: sp.cascade
						? "Tumble "
						: spec.reels.mode === "tumble" || spec.reels.mode === "cluster"
							? "Drop "
							: "Spin ") +
				(i + 1),
			t0: t,
			t1: t + st,
		});
		t += st;
		out.push({
			kind: "hold",
			i,
			name: sp.win === "none" ? "Land" : "Win " + (i + 1),
			t0: t,
			t1: t + ho,
		});
		t += ho;
		if (spec.win.show && i === after) {
			out.push({
				kind: "show",
				i,
				name:
					spec.win.title ||
					(spec.win.amount != null ? "Win amount" : "Win effect"),
				t0: t,
				t1: t + spec.win.duration,
			});
			t += spec.win.duration;
		}
	});
	if (spec.timing.outro > 0) {
		out.push({
			kind: "outro",
			name: "Outro",
			t0: t,
			t1: t + spec.timing.outro,
		});
		t += spec.timing.outro;
	}
	return { phases: out, dur: t };
}

/** Seconds for an effect anchor ("show+0.3", "land:1", 2.5…) given the plan's times. */
export function resolveAnchor(a, T) {
	if (a === null || a === undefined) return null;
	if (typeof a === "number") return a;
	const m = ANCHOR.exec(a);
	if (!m) return 0;
	const off = m[2] ? parseFloat(m[2]) : 0,
		base = m[1];
	let x;
	if (base === "start") x = 0;
	else if (base === "end") x = T.dur;
	else if (base === "win") x = T.win;
	else if (base === "show") x = T.show;
	else if (base === "showEnd") x = T.showEnd;
	else {
		const [k, n] = base.split(":"),
			sp = T.spins[+n] || T.spins[T.spins.length - 1];
		x = k === "spin" ? sp.t0 : sp.tLand;
	}
	return Math.max(0, Math.min(T.dur, x + off));
}

/** The schema as the LLM reads it. */
export const SCHEMA_DOC = `
SCENE SPEC (version 3). Every field is required in your output; keep fields you are not asked to change exactly as they are in the current spec.
Cells are addressed [reel, row]: reel 0 is the leftmost reel, row 0 is the TOP row. On a 3-row grid the middle row is row 1, the bottom row is row 2.
Element ids come from the game's ELEMENTS list (e.g. "wild.png", "slot/effects/money-fish-1-swim.gif"). Never invent ids.
Positions and sizes are pixels on a 1920x1920 master (the slot sits in the middle; 9:16 shows x 420–1500), except the PLACEMENT fields below, which are fractions of the visible frame of a format.
PLACEMENT (every element can be moved and resized, per format): the formats are "9:16", "4:5", "1:1", "16:9". A "formats" object holds per-format values ({"9:16": {...}, "16:9": {...}}); a format without an entry uses the fields outside "formats".
  - characters[]: "x", "y" = where the character's anchor point is (x 0 = left edge … 1 = right edge, y 0 = top … 1 = bottom of the visible frame; null = the automatic spot from "side"); "anchor" says which point ("bottom" = feet, "center" = middle); "height" = size. Per format: formats {"9:16": {"x", "y", "height"}}.
  - place.logo / place.slot / place.title / place.plaque / place.counter / place.header and effects[]: "dx", "dy" = offset from the automatic spot (fraction of the frame width / height; + = right / down, - = left / UP), "scale" = size factor (1 = automatic size). Per format: formats {"9:16": {"dx", "dy", "scale"}}.

{
  "version": 3,
  "seed": int 1..999999            // same seed = same video; change it only for "another variation"
  "grid": { "cols": 1..8, "rows": 1..8,
            "reelRows": null | [rows per reel]   // Megaways: e.g. [4,6,3,7,5,2]; null = every reel has "rows"
            "activeRows": null | int,            // Highrise-style unlocked rows: the BOTTOM activeRows rows are open, rows above are locked (drawn as boarded floors)
            "align": "stretch" (Megaways: each reel's cells stretch to the full height) | "center" (a shaped window such as 3-4-4-4-3: same-size cells, shorter reels centred) | "bottom" (shorter reels sit on the bottom, a staircase),
            "topReel": null | { "from": first reel, "count": reels, "place": "top"|"bottom" }   // Megaways horizontal extra reel over those reels (e.g. {from:1,count:4} on 6 reels), above or below the window; it scrolls sideways when the reels spin },
  "reels": { "mode": "spin"|"tumble"|"cluster"|"ways"|"megaways",   // spin/ways/megaways = spinning reels; tumble/cluster = symbols drop in
             "spinTime": 0.3..6 s (reel motion per spin), "stagger": 0..0.6 s (delay between reels stopping), "bounce": 0..1,
             "markers": bool (Sugar Rush spot multipliers: a cell where a winning symbol exploded is marked; exploding there again turns the mark into x2, x4, x8…) },
  "respin": null | {   // the HOLD-AND-WIN round (Fire Link, Hold & Spin, Money Charge, Fire Blaze…). Spins with "respin": true are its respins.
             "lives": 1..6 (respins counter start, usually 3; it resets to lives whenever new coins land), "counter": bool (show "RESPINS n" above the reels),
             "counterText": "RESPINS" (its label), "board": "#rrggbb" (colour of the empty cells during the round),
             "plates": bool (jackpot plates above the reels during the round), "jackpots": [ { "label": "MINI"|"MINOR"|"MAJOR"|"GRAND"…, "value": number, "color": "#rrggbb" } ],
             "collect": bool (after the last respin every coin's value flies into a total plate under the reels, which counts up), "totalText": "TOTAL WIN",
             "blank": null | symbol id (the game's empty-cell art shown in the cells without a coin, e.g. a dark blank tile) },
  "timing": { "intro": 0..5 s (still grid before the first spin), "hold": 0.2..8 s (time a landed spin is shown, wins highlighted), "outro": 0..5 s },
  "background": { "file": null | background id, "color": "#rrggbb", "animate": bool (slow drift + ambient particles),
                  "ambient": ${ENUMS.ambient.map((x) => '"' + x + '"').join("|")},
                  "dim": 0..0.9, "blur": 0..30 },
  "frame": { "kind": "asset" (the game's frame.png; only if the game has one) | "panel" (drawn panel) | "none",
             "scale": 0.4..1.8 (slot size), "y": -500..500 (px offset), "tilt": 0..1 (curved/perspective reels),
             "panel": { "style": ${ENUMS.panelStyle.map((x) => '"' + x + '"').join("|")}, "fill": "#rrggbb", "fillAlpha": 0..1,
                        "edge": "#rrggbb", "edge2": "#rrggbb", "radius": 0..0.2, "dividers": bool } },
  "symbols": { "pool": [ { "id": symbol id, "weight": 0..100 } ],   // what random cells are filled with
               "fill": 0.4..1.2 (symbol size in its cell),
               "stretch": bool (Megaways: framed tile symbols squash to their cell's shape, as these games draw tall tiles in short cells; letters and other cut-outs keep theirs; false keeps every symbol's own shape),
               "animated": { "win": bool (winning symbols play their provider win animation when one exists),
                             "land": "specials"|"all"|"none" (play land animations when a reel stops: specials = scatters/bonus/wilds/specials),
                             "idle": bool (idle loops on every symbol that has one),
                             "winState": "win" (which animation state wins use; any state the game has, e.g. "freegame"; falls back to the plain loop) } },
  "spins": [ up to 8 spins, played in order. Each:
     { "grid": null | [ per reel: [ symbol id or null per row, top to bottom ] ],   // exact landing; null cells are random
       "land": [ rules placing symbols on the landing grid (applied after "grid") ],
       "win": "auto" (the cells placed by rules with win:true) | "none" | [[reel,row],...],
       "amount": null | number   // small win amount shown under the reels during this spin's hold (null = none), formatted with "money"
       "hold": null | seconds, "spinTime": null | seconds,
       "burst": null | bool,     // tumble/cluster: winning symbols pop at the end of the hold (null = yes for tumble/cluster)
       "cascade": bool,          // tumble/cluster: this spin is the TUMBLE after the previous spin's winners popped: the survivors fall into the gaps and only the gaps refill from the top (no new drop of the whole grid). Rules then fill only the refilled cells (scatter/cluster also count survivors of that symbol)
       "multiply": bool,         // Olympus style: at the end of this spin's hold every multiplier symbol on the grid (value read from its id, e.g. multiplier-10x.png) flies into the spin's amount, which is multiplied by their sum (needs "amount")
       "respin": bool,           // a hold-and-win respin (needs top-level "respin"): coins landed in the round (and on the spin before the first respin, the trigger) stay locked; empty cells are blank and spin on their own; land new coins with a "coins" rule
       "top": null | [symbol per top-reel cell]   // landing of the Megaways top reel (null = random)
       "reelRows": null | [rows per reel], "activeRows": null | int }
  ],
  RULES (each has "win": true|false, default true):
     { "type": "row", "row": r, "symbol": id, "from": first reel (0), "count": reels }      // e.g. 5 trucks on the middle row
     { "type": "line", "rows": [row on reel 0, row on reel 1, ...], "symbol": id }           // a pay-line shape, e.g. V = [0,1,2,1,0]
     { "type": "cells", "cells": [[reel,row],...], "symbol": id }
     { "type": "reel", "reel": c, "symbol": id, "expand": bool }   // whole reel; expand = lands once then grows over the reel
     { "type": "scatter", "symbol": id, "count": n }               // n anywhere (pay-anywhere games: 8+)
     { "type": "cluster", "symbol": id, "count": n }               // n touching cells (cluster pays: 5+)
     { "type": "ways", "symbol": id, "reels": n }                  // on 1–2 rows of each of the first n reels
     { "type": "collect", "wild": id, "money": id, "count": n, "values": [cash values], "reel": null | c }   // Big Bass / Gold Blitz style: money symbols land with values, the collector (on "reel", default the last) pulls them in
     { "type": "coins", "symbols": [coin ids], "count": n, "values": [numbers or jackpot labels like "MINI"], "cells": null | [[reel,row],...] }   // hold-and-win coins with their value written on them: on the trigger spin (6+ coins) and on respins (0–3 new coins; count 0 = a blank respin that burns a life)
  "highlight": { "style": ${ENUMS.highlight.map((x) => '"' + x + '"').join("|")},
                 "color": "#rrggbb", "color2": "#rrggbb", "dimOthers": 0..0.9 (darken non-winning cells),
                 "payline": bool (line through the winning cells), "lineColor": "#rrggbb", "popOut": bool (winners swell out over the frame) },
  "money": { "text": currency text, up to 8 chars, exactly as it should read: "$", "€", "£", "KR", "kr.", "DKK", "SEK", "" (none),
             "position": "before"|"after", "space": bool (a space between number and text),
             "decimals": 0..2, "thousands": ","|"."|" "|"'"|"" , "decimal": "."|"," },   // used by every amount: the win counter, spin amounts, collect values
  "win": { "show": bool,              // the big win presentation after a spin
           "afterSpin": -1 | index    // which spin it follows (-1 = the last)
           "title": null | any text up to 28 characters, e.g. "EPIC WIN", "JACKPOT!", "MEGA WIN"   // drawn in the game's lettering; null = no title
           "amount": null | number    // counted-up amount; null = NO amount at all
           "countUp": 0..10 s, "duration": 0.5..12 s (length of the presentation),
           "emblem": "logo"|"none" (game logo above the title),
           "titleArt": null | a win-screen image id of the game (the provider's own title art, e.g. "slot/win-screens/big-win.png", drawn instead of the lettering; null = drawn title),
           "plateArt": null | a win-screen image id (the provider's counter plate, drawn instead of look.plaque) },
  "look": {   // HOW the win presentation looks. Each game's default was learned from its real big-win clips: keep it unless asked.
     "title": {   // the win title lettering (3D extruded, drawn from the game's own style)
        "font": ${ENUMS.font
					.filter(
						(f) => !["rounded", "serif", "heavy", "comic", "brand"].includes(f),
					)
					.map((x) => '"' + x + '"')
					.join("|")},
             // lilita = rounded heavy sans; luckiest = chunky bouncy cartoon caps; titan = very heavy rounded; bangers = comic condensed italic; cinzel = classical roman serif;
             // anton = tall condensed; bebas = slim condensed caps; bowlby = wide heavy grotesque; creepster = horror drip; chewy = soft candy; russo = techno/arcade; rye = western; sigmar = heavy poster; orbitron = futuristic wide squared sci-fi; audiowide = futuristic rounded racing
        "fill": [1–5 "#rrggbb" top→bottom gradient],
        "outlines": [ up to 4 { "color": "#rrggbb", "width": 0..0.4 (of the letter height) } ]   // inner first, outer last ("thick white outline" = add/raise one, e.g. {"color":"#ffffff","width":0.12})
        "extrude": { "depth": 0..0.5 (3D depth, of the letter height; 0 = flat), "angle": 0..360 (direction in degrees, 90 = straight down), "color": "#rrggbb" (the side faces) },
        "bevel": 0..1 (inner bevel highlight), "highlight": "#rrggbb" (bevel/shine colour), "glow": null | "#rrggbb" (soft glow around the letters),
        "arc": -1..1 (text on an arc: + arches up like a rainbow, - sags; 0 = straight), "tilt": -25..25 degrees, "size": 0.4..1.8 (letter height; 1 = 15% of the frame's short side; long titles shrink to fit the width), "stack": bool (two lines: "MEGA / BIG WIN"), "shine": bool (a shine sweeps across the title) },
     "plaque": {  // what the win amount sits on
        "shape": ${ENUMS.plaque.map((x) => '"' + x + '"').join("|")},   // bone = cartoon dog bone; pill = rounded capsule; ribbon = banner with folded tails; gem = faceted jewel plate; scroll = parchment with rolled ends; frame = ornate framed rectangle; panel = plain rounded panel; cloud = puffy cloud; none = bare amount
        "size": 0.3..1 (plaque width, share of the frame's short side), "fill": [1–4 "#rrggbb" top→bottom], "outline": "#rrggbb", "outlineWidth": 0..0.3, "highlight": "#rrggbb",
        "amount": { "fill": [1–4 "#rrggbb"], "outline": "#rrggbb", "font": null (the title's font) | a font name } },   // the counter's own lettering
     "backdrop": {  // behind the title, over the game (the game stays visible)
        "style": "burst" (coloured radial burst with soft rays) | "starburst" (hard alternating rays) | "glow" (soft coloured light only) | "dim" (plain darkening) | "none" (nothing behind the title),
        "colors": [centre "#rrggbb", edge "#rrggbb"], "rays": 0..40 (number of rays; 0 = none), "rayColor": "#rrggbb", "dim": 0..0.95 (darken the game behind), "tint": 0..1 (how strongly the colours cover the game), "blur": 0..20 (blur the game behind), "spin": -2..2 (ray rotation speed) },
     "coins": {  // how the built-in "coin" element looks wherever an effect uses it
        "style": "flat" (flat cartoon coin with an outline) | "metallic" (shaded minted metal) | "art" (the game's own coin art, if it has one),
        "colors": [face, rim, dark] "#rrggbb", "emblem": ${ENUMS.coinEmblem.map((x) => '"' + x + '"').join("|")} (currency = the money text), "letter": up to 2 characters (emblem "letter"), "outline": "#rrggbb" },
     "layout": {   // per format. Shares are of the visible frame.
        "portrait": { "reels": 0.5..1.2 (reel window width share in 9:16/4:5; 1:1 uses 86% of it), "top": 0..0.6 (reel window top), "x": -0.3..0.3 (slot offset, 0 = centred), "header": bool (logo and header art above the reels), "title": 0.05..0.9 (title centre, of the height), "amount": 0.05..0.95 (plaque centre) },
        "landscape": { "reels": 0.4..1 (slot height share in 16:9), "x": -0.3..0.3 (slot offset), "y": -0.3..0.3 (vertical slot offset, share of the height; + = down), "logo": "top"|"left"|"right"|"none", "title": 0.05..0.9, "amount": 0.05..0.95 },
        "headerCharacters": [ character still ids shown behind the logo above the reels in portrait ] },
     "pacing": { "title": 0.1..2 s (title pop-in), "plaque": 0..3 s (plaque and counter start after the title), "coins": 0..3 s (coins start) } },
  "effects": [ up to 16 particle/light effects, drawn in order. Each:
     { "type": ${ENUMS.effect.map((x) => '"' + x + '"').join("|")},
       "element": null | a built-in (${ENUMS.builtin.map((x) => '"' + x + '"').join(", ")}) | ANY element id of the game (symbols, characters, effects, animated GIFs: animated ones play while they fly),
       "count": 0..400 (particles; lightSweep: number of sweeps), "size": [min, max] px,
       "speed": 0.05..5 (1 = natural), "gravity": -3..5 (1 = natural fall; negative rises), "spin": 0..5 (tumble/turn rate; coins flip in 3D),
       "start": anchor, "end": null (until the video ends) | anchor,
          // anchors: seconds, or "start" | "spin:N" (spin N starts) | "land:N" (spin N lands) | "win" (the big-win spin lands) | "show" (big win presentation starts) | "showEnd" | "end", optionally with an offset: "show+0.4"
       "origin": ${ENUMS.origin.map((x) => '"' + x + '"').join("|")},   // where it comes from / what it covers
       "dx": -1..1, "dy": -1..1 (move the origin: fraction of the frame width / height, + = right / down), "scale": 0.2..3 (size factor for particles, rays, rings and the origin area),
       "formats": { "9:16"|"4:5"|"1:1"|"16:9": { "dx", "dy", "scale" } }   // per-format origin offset and size
       "layer": "back" (behind the slot) | "over" (over the slot, under the win title) | "top" (over everything, incl. the title),
       "blend": "normal"|"add"|"screen", "tint": null | "#rrggbb" (coins: the metal colour), "opacity": 0..1,
       "depth": 0..1 (how much size, blur, brightness and speed vary with depth; 0 = flat) } ],
     EFFECT TYPES:
${Object.entries(EFFECT_TYPES)
	.map(([k, T]) => "       " + k + ": " + T.what)
	.join("\n")}
     BUILT-IN ELEMENTS: ${Object.entries(BUILTIN_DOCS)
				.map(([k, x]) => k + " = " + x)
				.join("; ")}
  "characters": [ { "id": character file (a .png, or an animated character .gif/.frames, which then plays), "at": "start"|"win"|"spin:N"|seconds (when it enters),
       "side": "left"|"right"|"center" (the automatic spot, used when x/y are null; also the direction it slides in from),
       "x": null | -0.25..1.25, "y": null | -0.25..1.25 (anchor point, fractions of the visible frame; null = from "side"; explicit x/y win over side),
       "anchor": "bottom" (x/y is where the feet are) | "center" (x/y is the middle of the character),
       "height": 0.1..1.6 (of the slot height),
       "layer": "behind-reels" (behind the slot, over the background) | "over-reels" (over the slot, under the win title and plaque) | "over-win" (over everything incl. the win title and plaque),
       "flip": bool (mirror horizontally), "enter": "slide"|"rise"|"pop", "exit": "none"|"slide"|"fade" (how it leaves), "until": null (stays to the end) | anchor (when it has left; the exit plays in the 0.5 s before; with exit "none" it just disappears),
       "formats": { "9:16"|"4:5"|"1:1"|"16:9": { "x", "y", "height" } }   // per-format placement (any subset), over x/y/height
     } ],
  "camera": { "zoom": 0..0.4 (slow push-in), "punch": 0..0.3 (kick when a winning spin lands and when the big win starts), "shake": 0..1, "focusWin": bool },
  "post": { "bloom": 0..2 (glow on the bright parts of effects and the win title; 0 = off) },
  "colors": { "accent": "#rrggbb", "glow": "#rrggbb" },
  "logo": { "show": bool, "file": null | logo id },  // show: game logo above the slot for the whole video; file: which of the game's logos (null = the default)
  "place": {   // the owner's moves and resizes, on top of the automatic layout (look.layout). Each: { "dx": -1..1, "dy": -1..1, "scale": 0.2..3, "formats": { "9:16"|"4:5"|"1:1"|"16:9": { "dx", "dy", "scale" } } }
${PLACE_KEYS.map((k) => '     "' + k + '": ' + PLACE_DOCS[k]).join(",\n")} }
}
WHAT THE ENGINE CANNOT DO (anything like this goes to notSupported): sound or music; voice-over; text anywhere other than the win title (free text), the amounts and the currency text (no captions, no calls to action, no second title); buttons, balance/bet bars or any UI; changing a symbol's artwork (recolouring, redrawing, morphing); new art that is not in the element list (plaques, lettering and coins are drawn from look, never from new images; a plaque shape not in the list, e.g. a fish-shaped plaque, is not possible); per-letter colours or animating single letters; win-tier sequences (BIG WIN turning into MEGA WIN: one title per video); free-spin counters, progress bars, live jackpot meters (only the hold-and-win respins counter, its jackpot plates and the total plate exist); transitions between scenes; more than 12 spins; 3D camera moves; video footage.
`;

// ---------------------------------------------------------------------------
// The "Effects & options" gallery, generated from the enums and the effect
// table above. Each item: label, what it does, prompts to copy, and patch(spec, ctx) -> spec
// that applies it to the current game temporarily.
const sp0 = (s) => JSON.parse(JSON.stringify(s));
const withFx = (s, fx, replaceTypes) => {
	const o = sp0(s);
	o.effects = [
		...o.effects.filter((e) => !replaceTypes || !replaceTypes.includes(e.type)),
		fx,
	];
	return o;
};
const firstOfTier = (ctx, re) =>
	(ctx.symbolsInfo || []).find((x) => re.test(x.tier)) || null;
const coinIds = (ctx) => {
	const l = ctx.symbolsInfo || [];
	const c = l.filter(
		(x) =>
			/coin|cash|money|fireball|orb|bonus|moon|pearl|bag|egg/.test(x.id) &&
			/special|bonus/.test(x.tier),
	);
	return (c.length ? c : l.filter((x) => /special|bonus|scatter/.test(x.tier)))
		.slice(0, 2)
		.map((x) => x.id);
};
const sp1 = (o) => ({
	grid: null,
	land: [],
	win: "none",
	amount: null,
	hold: null,
	spinTime: null,
	burst: null,
	reelRows: null,
	activeRows: null,
	respin: false,
	cascade: false,
	multiply: false,
	top: null,
});
/** A hold-and-win round on the current spec: a trigger spin and four respins ending on the total. */
export function holdWinPatch(s, ctx) {
	const o = sp0(s),
		ids = coinIds(ctx);
	if (!ids.length) return o;
	o.respin = o.respin || {
		lives: 3,
		counter: true,
		counterText: "RESPINS",
		board: "#12081e",
		plates: true,
		jackpots: [
			{ label: "MINI", value: 20, color: "#2fa84a" },
			{ label: "MINOR", value: 50, color: "#2a6ad8" },
			{ label: "MAJOR", value: 250, color: "#8a2ad8" },
			{ label: "GRAND", value: 1000, color: "#d8302a" },
		],
		collect: true,
		totalText: "TOTAL WIN",
	};
	const vals = [1, 2, 3, 5, 8, 10, 15, 25],
		lead = o.spins.filter((x) => !x.respin).slice(0, 1);
	const n = [2, 0, 1, 0, 0];
	o.spins = [
		...lead.map((x) => ({ ...x, respin: false })),
		{
			...sp1(),
			land: [
				{
					type: "coins",
					symbols: ids,
					count: 6,
					values: vals,
					cells: null,
					win: false,
				},
			],
			win: "none",
			hold: 1.0,
		},
		...n.map((k, i) => ({
			...sp1(),
			respin: true,
			land: k
				? [
						{
							type: "coins",
							symbols: ids,
							count: k,
							values: i === 2 ? ["MAJOR"] : vals,
							cells: null,
							win: false,
						},
					]
				: [],
			spinTime: 0.9,
			hold: i === n.length - 1 ? 3.2 : 0.45,
		})),
	].slice(-12);
	o.win.afterSpin = -1;
	return o;
}
export function cascadePatch(s, ctx) {
	const o = sp0(s);
	if (!["tumble", "cluster"].includes(o.reels.mode)) o.reels.mode = "tumble";
	const l = (ctx.symbolsInfo || [])
		.filter((x) => /low|high/.test(x.tier))
		.map((x) => x.id);
	if (l.length < 3) return o;
	const rule = (id, n) =>
		o.reels.mode === "cluster"
			? { type: "cluster", symbol: id, count: n, win: true }
			: { type: "scatter", symbol: id, count: n, win: true };
	const last = o.spins[o.spins.length - 1];
	o.spins = [
		{ ...sp1(), land: [rule(l[l.length - 1], 8)], win: "auto", amount: 2.4 },
		{
			...sp1(),
			cascade: true,
			land: [rule(l[l.length - 2], 6)],
			win: "auto",
			amount: 4.6,
			spinTime: 0.7,
		},
		{ ...last, cascade: true, spinTime: 0.7 },
	];
	return o;
}
export function multPatch(s, ctx) {
	const o = sp0(s),
		m = (ctx.symbolsInfo || [])
			.filter((x) => x.tier === "multiplier")
			.map((x) => x.id);
	if (!m.length) return o;
	const sp = o.spins[o.spins.length - 1];
	sp.land = [
		...sp.land,
		{ type: "scatter", symbol: m[0], count: 1, win: false },
		...(m[1] ? [{ type: "scatter", symbol: m[1], count: 1, win: false }] : []),
	];
	sp.multiply = true;
	if (sp.amount == null) sp.amount = 12.5;
	sp.hold = Math.max(sp.hold || 0, 2.6);
	return o;
}
export function collectPatch(s, ctx) {
	const o = sp0(s),
		l = ctx.symbolsInfo || [],
		w = l.find((x) => /collect/.test(x.id)) || l.find((x) => x.tier === "wild"),
		m = l.find((x) => /cash|money|coin/.test(x.id) && x.id !== (w && w.id));
	if (!w || !m) return o;
	const sp = o.spins[o.spins.length - 1];
	sp.land = [
		{
			type: "collect",
			wild: w.id,
			money: m.id,
			count: 5,
			values: [2, 5, 10, 15, 20, 25, 50],
			reel: Math.floor(o.grid.cols / 2),
			win: true,
		},
	];
	sp.hold = Math.max(sp.hold || 0, 2.6);
	return o;
}
export function galleryGroups(ctx = {}) {
	const G = [];
	const add = (group, items) => G.push({ group, items });
	add("Background", [
		...ENUMS.ambient.map((a) => ({
			label: "Ambient: " + a,
			what:
				a === "none"
					? "no ambient particles"
					: "ambient particles over the background (" + a + ")",
			prompts: [
				a === "none"
					? "Remove the floating particles in the background"
					: "Use a " + a + " ambience in the background",
			],
			patch: (s) => {
				const o = sp0(s);
				o.background.ambient = a;
				o.background.animate = true;
				return o;
			},
		})),
		{
			label: "Dim and blur",
			what: "background.dim 0–0.9, background.blur 0–30",
			prompts: ["Blur the background a little and make it darker"],
			patch: (s) => {
				const o = sp0(s);
				o.background.dim = 0.45;
				o.background.blur = 8;
				return o;
			},
		},
		...(ctx.backgrounds || []).slice(0, 4).map((b) => ({
			label: "Background: " + b,
			what: "one of the game's backgrounds",
			prompts: [
				"Use the " +
					b.replace(/\.\w+$/, "").replace(/-/g, " ") +
					" as the background",
			],
			patch: (s) => {
				const o = sp0(s);
				o.background.file = b;
				return o;
			},
		})),
	]);
	add("Reels and spins", [
		...ENUMS.mode.map((m) => ({
			label: "Mode: " + m,
			what:
				m === "tumble" || m === "cluster"
					? "symbols drop in and pop when they win"
					: "spinning reels",
			prompts: [
				m === "tumble"
					? "Make the symbols tumble in instead of spinning"
					: "Spin the reels the classic way",
			],
			patch: (s) => {
				const o = sp0(s);
				o.reels.mode = m;
				return o;
			},
		})),
		{
			label: "Slow, dramatic stop",
			what: "reels.spinTime and reels.stagger",
			prompts: ["Make the reels spin longer and stop one by one slowly"],
			patch: (s) => {
				const o = sp0(s);
				o.reels.spinTime = 2.6;
				o.reels.stagger = 0.35;
				return o;
			},
		},
		{
			label: "Tilted reels",
			what: "frame.tilt: curved perspective reels",
			prompts: ["Give the reels a slight curved perspective"],
			patch: (s) => {
				const o = sp0(s);
				o.frame.tilt = 0.6;
				return o;
			},
		},
		{
			label: "Hold-and-win round",
			what: "respin settings plus a trigger spin with 6 coins and respins where coins lock, values on them, the counter resets and the round ends on a total",
			prompts: [
				"Play the hold-and-win round: six coins trigger it, coins lock over three respins and the total counts up",
			],
			patch: (s) => holdWinPatch(s, ctx),
		},
		{
			label: "Tumble cascade",
			what: 'spins with "cascade": winners pop, survivors fall and only the gaps refill',
			prompts: [
				"After the first win the symbols tumble down twice before the big win",
			],
			patch: (s) => cascadePatch(s, ctx),
		},
		{
			label: "Spot multipliers",
			what: "reels.markers: exploded cells are marked, then x2, x4…",
			prompts: ["Show multiplier spots where symbols exploded"],
			patch: (s) => {
				const o = sp0(s);
				o.reels.markers = true;
				return o;
			},
		},
		{
			label: "Multiplier collect",
			what: 'spin "multiply": multiplier symbols fly into the win amount and multiply it',
			prompts: ["Multiplier orbs land and multiply the win at the end"],
			patch: (s) => multPatch(s, ctx),
		},
		{
			label: "Megaways top reel",
			what: "grid.topReel: a horizontal reel above the middle reels",
			prompts: ["Add the horizontal top reel above reels 2 to 5"],
			patch: (s) => {
				const o = sp0(s);
				o.grid.topReel = {
					from: Math.min(1, o.grid.cols - 1),
					count: Math.max(1, o.grid.cols - 2),
				};
				return o;
			},
		},
		{
			label: "Collector anywhere",
			what: 'a "collect" rule with "reel": the collector lands on that reel and pulls in the cash values',
			prompts: [
				"The collect symbol lands in the middle and pulls in all the cash",
			],
			patch: (s) => collectPatch(s, ctx),
		},
		{
			label: "Expanding reel",
			what: 'a "reel" rule with expand: the symbol lands once and grows over the reel',
			prompts: ["On the last spin the wild expands over the middle reel"],
			patch: (s) => {
				const o = sp0(s),
					w = firstOfTier(ctx, /wild|special/) || (ctx.symbolsInfo || [])[0];
				if (!w) return o;
				const sp = o.spins[o.spins.length - 1];
				sp.land = [
					...sp.land,
					{
						type: "reel",
						reel: Math.floor(o.grid.cols / 2),
						symbol: w.id,
						expand: true,
						win: true,
					},
				];
				return o;
			},
		},
	]);
	add(
		"Highlight",
		ENUMS.highlight
			.map((h) => ({
				label: "Highlight: " + h,
				what:
					h === "none"
						? "winning cells are not marked"
						: "how winning cells are marked: " + h,
				prompts: [
					h === "none"
						? "Don't highlight the winning symbols"
						: "Highlight the winning symbols with " + h,
				],
				patch: (s) => {
					const o = sp0(s);
					o.highlight.style = h;
					return o;
				},
			}))
			.concat([
				{
					label: "Pay line",
					what: "highlight.payline: a line through the winning cells",
					prompts: ["Draw a pay line through the winning symbols"],
					patch: (s) => {
						const o = sp0(s);
						o.highlight.payline = true;
						return o;
					},
				},
				{
					label: "Pop out",
					what: "highlight.popOut: winners swell out over the frame",
					prompts: ["Make the winning symbols pop out of the reels"],
					patch: (s) => {
						const o = sp0(s);
						o.highlight.popOut = true;
						return o;
					},
				},
			]),
	);
	add("Win title and amount", [
		{
			label: "Title text",
			what: "win.title (any text up to 28 chars) or null",
			prompts: ['Call the win "MEGA WIN"', 'Don\'t show the phrase "Epic Win"'],
			patch: (s) => {
				const o = sp0(s);
				o.win.title = "MEGA WIN";
				return o;
			},
		},
		{
			label: "No amount",
			what: "win.amount null: the presentation without a number",
			prompts: ["Don't show any winning amount"],
			patch: (s) => {
				const o = sp0(s);
				o.win.amount = null;
				o.spins.forEach((x) => {
					x.amount = null;
				});
				return o;
			},
		},
		{
			label: "Currency after: 97 KR",
			what: "money.text/position/space",
			prompts: ["The jackpot win is 97 KR"],
			patch: (s) => {
				const o = sp0(s);
				o.money = {
					text: "KR",
					position: "after",
					space: true,
					decimals: 0,
					thousands: ".",
					decimal: ",",
				};
				o.win.amount = 97;
				return o;
			},
		},
		{
			label: "Danish kroner: 1.250,50 kr.",
			what: 'Danish formatting: "kr." after, dot thousands, comma decimals',
			prompts: ["The win is 1250.50 danish krona"],
			patch: (s) => {
				const o = sp0(s);
				o.money = {
					text: "kr.",
					position: "after",
					space: true,
					decimals: 2,
					thousands: ".",
					decimal: ",",
				};
				o.win.amount = 1250.5;
				return o;
			},
		},
		{
			label: "Euro: €2,480",
			what: 'money.text "€" before, no decimals',
			prompts: ["Show a win of €2480"],
			patch: (s) => {
				const o = sp0(s);
				o.money = {
					text: "€",
					position: "before",
					space: false,
					decimals: 0,
					thousands: ",",
					decimal: ".",
				};
				o.win.amount = 2480;
				return o;
			},
		},

		{
			label: "Logo above the title",
			what: 'win.emblem "logo"',
			prompts: ["Put the game logo above the win title"],
			patch: (s) => {
				const o = sp0(s);
				o.win.emblem = "logo";
				return o;
			},
		},
		{
			label: "Count-up speed",
			what: "win.countUp seconds",
			prompts: ["Count the amount up slowly over 4 seconds"],
			patch: (s) => {
				const o = sp0(s);
				o.win.countUp = 4;
				o.win.duration = Math.max(o.win.duration, 5);
				return o;
			},
		},
	]);
	const FONT_NAMES = {
		lilita: "rounded heavy",
		luckiest: "chunky cartoon",
		titan: "very heavy rounded",
		bangers: "comic italic",
		cinzel: "classical serif",
		anton: "tall condensed",
		bebas: "slim condensed",
		bowlby: "wide heavy",
		creepster: "horror drip",
		chewy: "candy",
		russo: "arcade",
		rye: "western",
		sigmar: "poster",
		orbitron: "futuristic",
		audiowide: "futuristic rounded",
	};
	const PLAQUE_NAMES = {
		bone: "a cartoon dog bone",
		pill: "a rounded capsule",
		ribbon: "a ribbon banner",
		gem: "a jewelled plate",
		scroll: "a parchment scroll",
		frame: "an ornate frame",
		panel: "a plain panel",
		cloud: "a puffy cloud",
		none: "nothing (bare amount)",
	};
	add("Win look", [
		...Object.keys(PLAQUE_NAMES).map((sh) => ({
			label: "Plaque: " + sh,
			what: "look.plaque.shape: the amount sits on " + PLAQUE_NAMES[sh],
			prompts: [
				sh === "none"
					? "Show the amount without a plate behind it"
					: "Put the amount on " + PLAQUE_NAMES[sh],
			],
			patch: (s) => {
				const o = sp0(s);
				o.look.plaque.shape = sh;
				return o;
			},
		})),
		...ENUMS.backdrop.map((b) => ({
			label: "Backdrop: " + b,
			what:
				"look.backdrop.style: " +
				{
					burst: "coloured radial burst with soft rays, the game stays visible",
					starburst: "hard alternating rays",
					glow: "soft coloured light only",
					dim: "plain darkening",
					none: "nothing behind the title",
				}[b],
			prompts: [
				b === "none"
					? "No burst behind the title"
					: b === "dim"
						? "Just darken the game behind the win"
						: "Put a " + b + " behind the win title",
			],
			patch: (s) => {
				const o = sp0(s);
				o.look.backdrop.style = b;
				return o;
			},
		})),
		{
			label: "Red burst",
			what: "look.backdrop.colors",
			prompts: ["Make the burst behind the title red"],
			patch: (s) => {
				const o = sp0(s);
				o.look.backdrop.colors = ["#ff3a10", "#4a0400"];
				o.look.backdrop.style =
					o.look.backdrop.style === "none" || o.look.backdrop.style === "dim"
						? "burst"
						: o.look.backdrop.style;
				return o;
			},
		},
		...Object.keys(FONT_NAMES).map((fn) => ({
			label: "Title font: " + fn,
			what: "look.title.font (" + FONT_NAMES[fn] + ")",
			prompts: ["Use a " + FONT_NAMES[fn] + " font for the win title"],
			patch: (s) => {
				const o = sp0(s);
				o.look.title.font = fn;
				return o;
			},
		})),
		{
			label: "Blue title, thick white outline",
			what: "look.title.fill and outlines",
			prompts: ["Make the title blue with a thick white outline"],
			patch: (s) => {
				const o = sp0(s);
				o.look.title.fill = ["#e8f6ff", "#5ab8ff", "#1a5ad8"];
				o.look.title.outlines = [
					{ color: "#0a2a6a", width: 0.05 },
					{ color: "#ffffff", width: 0.13 },
				];
				o.look.title.extrude.color = "#0a1a4a";
				return o;
			},
		},
		{
			label: "Flat title",
			what: "look.title.extrude.depth 0, bevel 0",
			prompts: ["Make the win title flat, no 3D"],
			patch: (s) => {
				const o = sp0(s);
				o.look.title.extrude.depth = 0;
				o.look.title.bevel = 0;
				return o;
			},
		},
		{
			label: "Deep 3D title",
			what: "look.title.extrude.depth",
			prompts: ["Make the title chunkier and more 3D"],
			patch: (s) => {
				const o = sp0(s);
				o.look.title.extrude.depth = 0.3;
				o.look.title.bevel = 0.8;
				return o;
			},
		},
		{
			label: "Arched title",
			what: "look.title.arc",
			prompts: ["Curve the win title in an arch"],
			patch: (s) => {
				const o = sp0(s);
				o.look.title.arc = 0.45;
				return o;
			},
		},
		...ENUMS.coinStyle.map((cs) => ({
			label: "Coins: " + cs,
			what:
				"look.coins.style: " +
				{
					flat: "flat cartoon coins with an outline",
					metallic: "shaded metal coins",
					art: "the game's own coin art (if it has one)",
				}[cs],
			prompts: [
				cs === "flat"
					? "Use flat cartoon coins"
					: cs === "metallic"
						? "Use shiny metallic gold coins"
						: "Use the game's own coin art",
			],
			patch: (s) => {
				const o = sp0(s);
				o.look.coins.style = cs;
				return o;
			},
		})),
		...ENUMS.coinEmblem.map((em) => ({
			label: "Coin emblem: " + em,
			what: "look.coins.emblem",
			prompts: [
				"Put a " + (em === "currency" ? "currency sign" : em) + " on the coins",
			],
			patch: (s) => {
				const o = sp0(s);
				o.look.coins.emblem = em;
				return o;
			},
		})),
		{
			label: "Coins fly at the camera",
			what: 'a "toward" effect with the coin',
			prompts: ["Coins in the game's style flying at the camera"],
			patch: (s) =>
				withFx(
					s,
					effectPreset("toward", {
						start: (s.win.show ? "show" : "win") + "+0.15",
					}),
					["shower", "rain", "fountain", "toward"],
				),
		},
	]);
	add(
		"Effects",
		Object.entries(EFFECT_TYPES)
			.filter(([, T]) => !T.alias)
			.map(([k, T]) => ({
				label: T.label,
				what: T.what,
				prompts: T.prompts,
				patch: (s) =>
					withFx(
						s,
						effectPreset(k, {
							start: (s.win.show ? "show" : "win") + "+0.1",
							...(k === "godrays" ? { tint: s.look.backdrop.rayColor } : {}),
							...(k === "shockwave"
								? { end: (s.win.show ? "show" : "win") + "+0.9" }
								: {}),
							...(k === "flash"
								? { end: (s.win.show ? "show" : "win") + "+0.5", opacity: 0.7 }
								: {}),
						}),
						k === "shower" || k === "fountain" || k === "toward"
							? ["shower", "rain", "fountain", "toward"]
							: [k],
					),
			}))
			.concat([
				{
					label: "Game element as particles",
					what: 'any element id works as "element", animated GIFs play while they fly',
					prompts: [
						"Remove the coins and shower the money fish from the game instead",
					],
					patch: (s) => {
						const o = sp0(s),
							fish =
								(ctx.elementsInfo || []).find(
									(x) =>
										/fish|coin|gem|heart|candy|star/.test(x.id) &&
										!/scatter|wild/.test(x.id),
								) || (ctx.symbolsInfo || [])[0];
						o.effects = o.effects.filter(
							(e) => !["shower", "rain", "fountain"].includes(e.type),
						);
						o.effects.push(
							effectPreset("shower", {
								element: fish ? fish.id : "gem",
								start: (s.win.show ? "show" : "win") + "+0.1",
								count: 50,
								size: [110, 190],
								spin: 0.4,
							}),
						);
						return o;
					},
				},
				{
					label: "No effects",
					what: "effects: [] (no coins, rays or sparkles)",
					prompts: ["Remove all the coins and light effects"],
					patch: (s) => {
						const o = sp0(s);
						o.effects = [];
						return o;
					},
				},
				{
					label: "Bloom",
					what: "post.bloom 0–2: glow on bright parts of the effects and title",
					prompts: ["Make the win glow more"],
					patch: (s) => {
						const o = sp0(s);
						o.post.bloom = 1.4;
						return o;
					},
				},
			]),
	);
	add("Characters", [
		...(ctx.characters || []).slice(0, 8).map((c) => ({
			label: "Character: " + c,
			what: /\.(gif|frames)$/.test(c)
				? "animated character (plays its loop)"
				: "character art",
			prompts: [
				"Show the " +
					c.replace(/\.\w+$/, "").replace(/-/g, " ") +
					" on the right when the win appears",
			],
			patch: (s) => {
				const o = sp0(s);
				o.characters = [
					{ id: c, at: "win", side: "right", height: 0.9, enter: "slide" },
				];
				return o;
			},
		})),
		...ENUMS.enter.map((en) => ({
			label: "Enter: " + en,
			what: "how a character comes in",
			prompts: [
				"Let the character " +
					(en === "pop"
						? "pop in"
						: en === "rise"
							? "rise up from below"
							: "slide in from the side"),
			],
			patch: (s) => {
				const o = sp0(s);
				o.characters = o.characters.map((c) => ({ ...c, enter: en }));
				return o;
			},
		})),
		{
			label: "Character higher",
			what: "characters[].y (anchor point, fraction of the frame; smaller = higher), per format in formats",
			prompts: ["Move the character at the end a lot higher"],
			patch: (s) => {
				const o = sp0(s);
				o.characters = o.characters.map((c) => ({
					...c,
					anchor: "bottom",
					y: 0.62,
				}));
				return o;
			},
		},
		{
			label: "Character top middle",
			what: "characters[].x 0.5 and y: centred above the win title",
			prompts: [
				"Put the character in the middle at the top, above the win title",
			],
			patch: (s) => {
				const o = sp0(s);
				o.characters = o.characters.map((c) => ({
					...c,
					side: "center",
					anchor: "bottom",
					x: 0.5,
					y: 0.42,
					height: Math.min(c.height, 0.7),
				}));
				return o;
			},
		},
		{
			label: "Different spot per format",
			what: "characters[].formats: its own x, y and height in 9:16, 4:5, 1:1 and 16:9",
			prompts: [
				"In 16:9 put the character left of the reels, in 9:16 under them",
			],
			patch: (s) => {
				const o = sp0(s);
				o.characters = o.characters.map((c) => ({
					...c,
					formats: {
						"16:9": { x: 0.14, y: 1, height: 1.0 },
						"9:16": { x: 0.72, y: 1, height: 0.8 },
					},
				}));
				return o;
			},
		},
		...ENUMS.charLayer.map((l) => ({
			label: "Layer: " + l,
			what:
				"characters[].layer: " +
				{
					"behind-reels": "behind the slot, over the background",
					"over-reels": "over the slot, under the win title and plaque",
					"over-win": "over the win title and plaque too",
				}[l],
			prompts: [
				{
					"behind-reels": "Put the character behind the reels",
					"over-reels":
						"The character stands in front of the reels but behind the win title",
					"over-win":
						"The character is in front of everything, even the win title",
				}[l],
			],
			patch: (s) => {
				const o = sp0(s);
				o.characters = o.characters.map((c) => ({ ...c, layer: l }));
				return o;
			},
		})),
		{
			label: "Mirror the character",
			what: "characters[].flip",
			prompts: ["Mirror the character so he faces the reels"],
			patch: (s) => {
				const o = sp0(s);
				o.characters = o.characters.map((c) => ({ ...c, flip: !c.flip }));
				return o;
			},
		},
		...ENUMS.exit
			.filter((x) => x !== "none")
			.map((x) => ({
				label: "Exit: " + x,
				what: "characters[].exit and until: the character leaves (" + x + ")",
				prompts: [
					"The character " +
						(x === "slide" ? "slides out" : "fades out") +
						" just before the end",
				],
				patch: (s) => {
					const o = sp0(s);
					o.characters = o.characters.map((c) => ({
						...c,
						exit: x,
						until: "end-0.2",
					}));
					return o;
				},
			})),
	]);
	add("Positions and sizes", [
		{
			label: "Logo bigger",
			what: "place.logo.scale (size factor), place.logo.dx/dy (offset)",
			prompts: ["Make the logo 30% bigger"],
			patch: (s) => {
				const o = sp0(s);
				o.place.logo.scale = 1.3;
				return o;
			},
		},
		{
			label: "Logo lower",
			what: "place.logo.dy (+ = down, fraction of the frame height)",
			prompts: ["Move the logo down a little"],
			patch: (s) => {
				const o = sp0(s);
				o.place.logo.dy = 0.04;
				return o;
			},
		},
		{
			label: "Reels higher, a bit smaller",
			what: "place.slot.dy and scale (whole slot)",
			prompts: ["Move the reels up and make them a bit smaller"],
			patch: (s) => {
				const o = sp0(s);
				o.place.slot.dy = -0.05;
				o.place.slot.scale = 0.9;
				return o;
			},
		},
		{
			label: "Reels bigger in 9:16 only",
			what: 'place.slot.formats["9:16"].scale',
			prompts: ["In 9:16 make the reels bigger"],
			patch: (s) => {
				const o = sp0(s);
				o.place.slot.formats["9:16"] = {
					...(o.place.slot.formats["9:16"] || {}),
					scale: 1.12,
				};
				return o;
			},
		},
		{
			label: "Title higher and bigger",
			what: "place.title.dy and scale",
			prompts: ["Move the win title higher and make it bigger"],
			patch: (s) => {
				const o = sp0(s);
				o.place.title.dy = -0.08;
				o.place.title.scale = 1.2;
				return o;
			},
		},
		{
			label: "Plaque lower, smaller",
			what: "place.plaque.dy and scale (plaque and amount)",
			prompts: ["Move the amount plaque down and make it smaller"],
			patch: (s) => {
				const o = sp0(s);
				o.place.plaque.dy = 0.06;
				o.place.plaque.scale = 0.85;
				return o;
			},
		},
		{
			label: "Counter bigger",
			what: "place.counter.scale and dy (respins counter, jackpot plates, total plate, small WIN amount)",
			prompts: ["Make the respins counter bigger and move it down"],
			patch: (s) => {
				const o = sp0(s);
				o.place.counter.scale = 1.3;
				o.place.counter.dy = 0.03;
				return o;
			},
		},
		{
			label: "Header characters bigger",
			what: "place.header.scale and dy",
			prompts: ["Make the characters above the reels bigger"],
			patch: (s) => {
				const o = sp0(s);
				o.place.header.scale = 1.25;
				return o;
			},
		},
		{
			label: "Effect origin moved",
			what: "effects[].dx/dy/scale: move where an effect comes from and size it",
			prompts: ["Let the coins fly out from a bit higher and make them bigger"],
			patch: (s) => {
				const o = sp0(s);
				const e =
					o.effects.find((x) =>
						["shower", "fountain", "toward", "burst"].includes(x.type),
					) || o.effects[0];
				if (e) {
					e.dy = -0.08;
					e.scale = 1.3;
				}
				return o;
			},
		},
	]);
	add("Camera", [
		{
			label: "Slow push-in",
			what: "camera.zoom",
			prompts: ["Slowly zoom in during the whole video"],
			patch: (s) => {
				const o = sp0(s);
				o.camera.zoom = 0.15;
				return o;
			},
		},
		{
			label: "Punch and shake",
			what: "camera.punch + camera.shake on winning lands and the big win",
			prompts: ["Shake the camera hard when the big win hits"],
			patch: (s) => {
				const o = sp0(s);
				o.camera.punch = 0.14;
				o.camera.shake = 0.8;
				return o;
			},
		},
		{
			label: "Focus the win",
			what: "camera.focusWin: the camera moves towards the winning cells",
			prompts: ["Zoom in on the winning symbols"],
			patch: (s) => {
				const o = sp0(s);
				o.camera.focusWin = true;
				return o;
			},
		},
	]);
	add("Animated elements", [
		{
			label: "Win animations",
			what:
				"symbols.animated.win: winners play the provider's win animation (" +
				((ctx.animatedInfo || []).filter((a) => a.kind === "symbol").length ||
					"none") +
				" symbol animations in this game)",
			prompts: ["Let the winning symbols play their animation"],
			patch: (s) => {
				const o = sp0(s);
				o.symbols.animated.win = true;
				return o;
			},
		},
		{
			label: "Land animations on every symbol",
			what: 'symbols.animated.land "all"',
			prompts: ["Every symbol plays its landing animation when the reel stops"],
			patch: (s) => {
				const o = sp0(s);
				o.symbols.animated.land = "all";
				return o;
			},
		},
		{
			label: "Idle loops",
			what: "symbols.animated.idle",
			prompts: ["Let the symbols idle-animate all the time"],
			patch: (s) => {
				const o = sp0(s);
				o.symbols.animated.idle = true;
				return o;
			},
		},
		{
			label: "Static symbols only",
			what: "no provider animations",
			prompts: ["Don't animate the symbols"],
			patch: (s) => {
				const o = sp0(s);
				o.symbols.animated = {
					win: false,
					land: "none",
					idle: false,
					winState: "win",
				};
				return o;
			},
		},
		...(ctx.animatedInfo || [])
			.filter((a) => a.kind === "effect")
			.slice(0, 6)
			.map((a) => ({
				label: "Effect: " + a.id.split("/").pop(),
				what: "the game's animated effect as particles",
				prompts: [
					"Float a few " +
						a.id
							.split("/")
							.pop()
							.replace(/\.\w+$/, "")
							.replace(/[-.]/g, " ") +
						" over the win",
				],
				patch: (s) =>
					withFx(
						s,
						effectPreset("float", {
							element: a.id,
							count: 6,
							size: [220, 340],
							layer: "over",
							blend: "normal",
							start: s.win.show ? "show" : "win",
							speed: 0.6,
						}),
					),
			})),
	]);
	return G;
}
