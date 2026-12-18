/**
 * The built slot's scene spec as zod: the shape every normalised spec has
 * (what `validateSpec` in ./engine/spec returns and the engine draws). The
 * validator stays the lenient normaliser the prompt model learns from (it
 * clamps, fills defaults and lists what it changed); this schema is the
 * typed contract on top: a spec that is stored, rendered or exported must
 * pass it. Shared by the browser, the server and the renderer.
 */
import { z } from "zod";
import { ENUMS, FORMAT_KEYS, PLACE_KEYS } from "./engine/spec";
import { hudList } from "./hud";

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const num = (min: number, max: number) => z.number().min(min).max(max);
const int = (min: number, max: number) => z.number().int().min(min).max(max);
const en = (list: readonly string[]) =>
	z.enum(list as unknown as [string, ...string[]]);
const hexes = (min: number, max: number) => z.array(hex).min(min).max(max);
/** Seconds, or "start" | "spin:N" | "land:N" | "win" | "show" | "showEnd" | "end" with an offset. */
const anchor = z.union([
	num(0, 60),
	z
		.string()
		.regex(/^(start|end|win|show|showEnd|spin:\d|land:\d)([+-]\d+(\.\d+)?)?$/),
]);
const cell = z.tuple([z.number().int(), z.number().int()]);
const reelRows = z.array(int(1, 8)).nullable();

const formatsOf = <T extends z.ZodRawShape>(shape: T) =>
	z.partialRecord(
		z.enum(FORMAT_KEYS as unknown as [string, ...string[]]),
		z.object(shape).partial(),
	);

const placeShape = {
	dx: num(-1, 1),
	dy: num(-1, 1),
	scale: num(0.2, 3),
};
export const placement = z.object({
	...placeShape,
	formats: formatsOf(placeShape),
});

const charShape = {
	x: num(-0.25, 1.25),
	y: num(-0.25, 1.25),
	height: num(0.1, 1.6),
};

export const sceneLook = z.object({
	title: z.object({
		font: en(ENUMS.font),
		fill: hexes(1, 5),
		outlines: z.array(z.object({ color: hex, width: num(0, 0.4) })).max(4),
		extrude: z.object({ depth: num(0, 0.5), angle: num(0, 360), color: hex }),
		bevel: num(0, 1),
		highlight: hex,
		glow: hex.nullable(),
		arc: num(-1, 1),
		tilt: num(-25, 25),
		size: num(0.4, 1.8),
		stack: z.boolean(),
		shine: z.boolean(),
	}),
	plaque: z.object({
		shape: en(ENUMS.plaque),
		size: num(0.3, 1),
		fill: hexes(1, 4),
		outline: hex,
		outlineWidth: num(0, 0.3),
		highlight: hex,
		amount: z.object({
			fill: hexes(1, 4),
			outline: hex,
			font: en(ENUMS.font).nullable(),
		}),
	}),
	backdrop: z.object({
		style: en(ENUMS.backdrop),
		colors: hexes(1, 3),
		rays: int(0, 40),
		rayColor: hex,
		dim: num(0, 0.95),
		tint: num(0, 1),
		blur: num(0, 20),
		spin: num(-2, 2),
	}),
	coins: z.object({
		style: en(ENUMS.coinStyle),
		colors: hexes(1, 3),
		emblem: en(ENUMS.coinEmblem),
		letter: z.string().max(2),
		outline: hex,
	}),
	layout: z.object({
		portrait: z.object({
			reels: num(0.5, 1.2),
			top: num(0, 0.6),
			x: num(-0.3, 0.3),
			header: z.boolean(),
			title: num(0.05, 0.9),
			amount: num(0.05, 0.95),
		}),
		landscape: z.object({
			reels: num(0.4, 1),
			x: num(-0.3, 0.3),
			y: num(-0.3, 0.3),
			logo: en(ENUMS.logoLand),
			title: num(0.05, 0.9),
			amount: num(0.05, 0.95),
		}),
		headerCharacters: z.array(z.string()).max(6),
	}),
	pacing: z.object({
		title: num(0.1, 2),
		plaque: num(0, 3),
		coins: num(0, 3),
	}),
});

/** One landing rule of a spin; its fields depend on the type. */
const landRule = z.object({
	type: en(ENUMS.rule),
	win: z.boolean(),
	symbol: z.string().optional(),
	symbols: z.array(z.string()).optional(),
	count: z.number().int().min(0).max(40).optional(),
	values: z.array(z.union([z.number().min(0), z.string().max(12)])).optional(),
	cells: z.array(cell).nullable().optional(),
	row: int(0, 7).optional(),
	rows: z.array(z.number().int()).optional(),
	from: z.number().int().min(0).optional(),
	reel: z.number().int().min(0).nullable().optional(),
	reels: z.number().int().min(1).optional(),
	expand: z.boolean().optional(),
	wild: z.string().optional(),
	money: z.string().optional(),
});

const spin = z.object({
	grid: z.array(z.array(z.string().nullable())).nullable(),
	reelRows,
	activeRows: int(1, 8).nullable(),
	land: z.array(landRule),
	win: z.union([z.enum(["auto", "none"]), z.array(cell)]),
	amount: num(0, 1e9).nullable(),
	hold: num(0.2, 8).nullable(),
	spinTime: num(0.3, 8).nullable(),
	burst: z.boolean().nullable(),
	respin: z.boolean(),
	cascade: z.boolean(),
	multiply: z.boolean(),
	top: z.array(z.string().nullable()).nullable(),
});

const effect = z.object({
	type: en(ENUMS.effect),
	element: z.string().nullable(),
	count: int(0, 400),
	size: z.tuple([num(0, 2400), num(0, 2400)]),
	speed: num(0.05, 5),
	gravity: num(-3, 5),
	spin: num(0, 5),
	start: anchor,
	end: anchor.nullable(),
	origin: en(ENUMS.origin),
	layer: en(ENUMS.layer),
	blend: en(ENUMS.blend),
	tint: hex.nullable(),
	opacity: num(0, 1),
	depth: num(0, 1),
	...placeShape,
	formats: formatsOf(placeShape),
});

const character = z.object({
	id: z.string(),
	at: z.union([z.number().min(0), z.string().regex(/^(start|win|spin:\d)$/)]),
	side: en(ENUMS.side),
	x: num(-0.25, 1.25).nullable(),
	y: num(-0.25, 1.25).nullable(),
	anchor: en(ENUMS.charAnchor),
	height: num(0.1, 1.6),
	layer: en(ENUMS.charLayer),
	flip: z.boolean(),
	enter: en(ENUMS.enter),
	exit: en(ENUMS.exit),
	until: anchor.nullable(),
	formats: formatsOf(charShape),
});

export const sceneSpec = z.object({
	version: z.literal(3),
	/** The game's own UI around the reels (./hud). */
	hud: hudList,
	seed: int(1, 999999),
	grid: z.object({
		cols: int(1, 8),
		rows: int(1, 8),
		reelRows,
		activeRows: int(1, 8).nullable(),
		align: en(ENUMS.align),
		topReel: z
			.object({
				from: z.number().int().min(0),
				count: z.number().int().min(1),
				place: z.enum(["top", "bottom"]),
			})
			.nullable(),
	}),
	reels: z.object({
		mode: en(ENUMS.mode),
		spinTime: num(0.3, 6),
		stagger: num(0, 0.6),
		bounce: num(0, 1),
		markers: z.boolean(),
	}),
	respin: z
		.object({
			lives: int(1, 6),
			counter: z.boolean(),
			collect: z.boolean(),
			plates: z.boolean(),
			board: hex,
			counterText: z.string().max(16),
			totalText: z.string().max(16),
			jackpots: z
				.array(
					z.object({
						label: z.string().min(1).max(12),
						value: num(0, 1e9),
						color: hex,
					}),
				)
				.max(6),
			blank: z.string().nullable(),
		})
		.nullable(),
	timing: z.object({
		intro: num(0, 5),
		hold: num(0.2, 8),
		outro: num(0, 5),
	}),
	background: z.object({
		file: z.string().nullable(),
		color: hex,
		animate: z.boolean(),
		ambient: en(ENUMS.ambient),
		dim: num(0, 0.9),
		blur: num(0, 30),
	}),
	frame: z.object({
		kind: en(ENUMS.frameKind),
		scale: num(0.4, 1.8),
		y: num(-500, 500),
		tilt: num(0, 1),
		panel: z.object({
			style: en(ENUMS.panelStyle),
			fill: hex,
			fillAlpha: num(0, 1),
			edge: hex,
			edge2: hex,
			radius: num(0, 0.2),
			dividers: z.boolean(),
		}),
	}),
	symbols: z.object({
		pool: z.array(z.object({ id: z.string(), weight: num(0, 100) })).min(1),
		fill: num(0.4, 1.2),
		/** Framed tile symbols fill their cell's shape (Megaways squash); letters keep their own. */
		stretch: z.boolean(),
		animated: z.object({
			win: z.boolean(),
			land: en(ENUMS.landAnim),
			idle: z.boolean(),
			winState: z.string().max(24),
		}),
	}),
	spins: z.array(spin).min(1).max(12),
	highlight: z.object({
		style: en(ENUMS.highlight),
		color: hex,
		color2: hex,
		dimOthers: num(0, 0.9),
		payline: z.boolean(),
		lineColor: hex,
		popOut: z.boolean(),
	}),
	money: z.object({
		text: z.string().max(8),
		position: en(ENUMS.moneyPosition),
		space: z.boolean(),
		decimals: int(0, 2),
		thousands: en(ENUMS.thousands),
		decimal: en(ENUMS.decimal),
	}),
	win: z.object({
		show: z.boolean(),
		afterSpin: z.number().int().min(-1),
		title: z.string().max(28).nullable(),
		amount: num(0, 1e9).nullable(),
		countUp: num(0, 10),
		duration: num(0.5, 12),
		emblem: en(ENUMS.emblem),
		titleArt: z.string().nullable(),
		plateArt: z.string().nullable(),
	}),
	look: sceneLook,
	effects: z.array(effect).max(16),
	characters: z.array(character),
	camera: z.object({
		zoom: num(0, 0.4),
		punch: num(0, 0.3),
		shake: num(0, 1),
		focusWin: z.boolean(),
	}),
	post: z.object({ bloom: num(0, 2) }),
	colors: z.object({ accent: hex, glow: hex }),
	logo: z.object({ show: z.boolean(), file: z.string().nullable() }),
	place: z.object(
		Object.fromEntries(PLACE_KEYS.map((k: string) => [k, placement])) as Record<
			"logo" | "slot" | "title" | "plaque" | "counter" | "header",
			typeof placement
		>,
	),
});
export type SceneSpec = z.infer<typeof sceneSpec>;
export type SceneLook = z.infer<typeof sceneLook>;
