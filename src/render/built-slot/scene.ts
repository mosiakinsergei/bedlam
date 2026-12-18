/**
 * One built slot on a canvas: the game's art loaded as textures, a spec and
 * its plan, a format, and `draw(t)`, which renders the instant t (seconds)
 * and nothing else. The editor's live preview and the Remotion composition
 * both drive this, so what a person edits is what renders. Browser only
 * (WebGL, canvas, FontFace).
 */

import { loadAnims, loadGame, neededAnims, unloadGame } from "./engine/assets";
import { Engine, S } from "./engine/engine";
import { measureScene } from "./engine/measure";
import { buildPlan } from "./engine/plan";
import { loadSlotFonts } from "./fonts";
import { SLOT_FORMATS, type SlotFormat, type SlotPlaceFormat } from "./formats";
import { checkSpec, type SlotCatalog } from "./index";
import type { BuiltLayer } from "./layers";
import type { SceneSpec } from "./schema";

/** What the server hands over for a game (GameSlot.built). */
export interface BuiltGame {
	catalog: SlotCatalog;
	/** Catalog path → URL. */
	files: Record<string, string>;
	/** `${base}/${sheet}` → URL. */
	atlases: Record<string, string>;
}

/** An element's box on the master, in master pixels: the on-canvas handles use it. */
export type Box = { x0: number; y0: number; x1: number; y1: number };

/** The ported engine's surface this class uses (engine/engine.ts is untyped). */
interface EngineHandle {
	init(host: HTMLElement, opts?: { transparent?: boolean }): Promise<void>;
	slotTarget: Box | null;
	layer?: string | null;
	plan?: { show?: { t0: number } | null };
	showTimes(): { plaque: number; count: number; countEnd: number };
	setGame(game: unknown): void;
	setSpec(spec: SceneSpec, plan: unknown): void;
	setCrop(crop: readonly number[], format: string): void;
	renderFrame(t: number): void;
	app: {
		renderer: { resize(w: number, h: number): void };
		canvas: HTMLCanvasElement;
		destroy(view: object, options: object): void;
	};
	view: { scale: number; x: number; y: number };
	boxes?: Record<string, Box>;
	screenBoxes(): Record<string, Box>;
	masterPerScreen(): { x: number; y: number };
	V: { w: number; h: number };
	slotRect(): { x: number; y: number; w: number; h: number } | null;
	slotShape(): number[] | null;
	cameraAt(t: number): SlotCamera;
	charPlace?: ({ x: number; y: number; height: number } | undefined)[];
}

/** The camera at one instant: zoom, pivot and position in master pixels. */
export interface SlotCamera {
	z: number;
	px: number;
	py: number;
	qx: number;
	qy: number;
}

/** Where the slot is and how the camera moves it (`SlotScene.slotMotion`). */
export interface SlotMotion {
	/** The slot box, master pixels. */
	slot: { x: number; y: number; w: number; h: number };
	/** Its inner proportions: equal shapes are the same slot scaled. */
	shape: number[];
	/** Master to canvas pixels: canvas = scale × camera(master) + (x, y). */
	view: { scale: number; x: number; y: number };
	/** The camera at each of the asked times. */
	cameras: SlotCamera[];
}

export class SlotScene {
	private engine = new Engine() as unknown as EngineHandle;
	private game: unknown = null;
	private plan: { dur: number } | null = null;
	spec: SceneSpec | null = null;
	format: SlotFormat = "9:16";
	/** Whose placements are read and written (Stories keeps its own). */
	place: SlotPlaceFormat = "9:16";
	/** Canvas size of the current format. */
	size: readonly [number, number] = SLOT_FORMATS["9:16"].size;
	/** Files the catalog names that couldn't be loaded. */
	missing: string[] = [];

	private constructor(private host: HTMLElement) {}

	/** Sets up WebGL in `host` and loads the game's art and fonts. */
	static async create(
		host: HTMLElement,
		built: BuiltGame,
		opts: {
			/** A layer over an ad: no background art, colour or dim. */
			transparent?: boolean;
		} = {},
	): Promise<SlotScene> {
		const scene = new SlotScene(host);
		await Promise.all([
			scene.engine.init(host, { transparent: opts.transparent }),
			loadSlotFonts(),
		]);
		const missing = new Set<string>();
		const game = await loadGame(
			{
				catalog: built.catalog,
				resolve: (src: string) => {
					const url = built.files[src];
					if (!url) missing.add(src);
					return url ?? "";
				},
				resolveAnim: (base: string, sheet: string) =>
					built.atlases[`${base}/${sheet}`] ?? "",
			},
			undefined,
		);
		// The canvas fills its host; its pixel size is the format's (setFormat).
		Object.assign(scene.canvas.style, {
			width: "100%",
			height: "100%",
			display: "block",
		});
		scene.game = game;
		scene.missing = [
			...missing,
			...((game as unknown as { missing?: string[] }).missing ?? []),
		];
		scene.engine.setGame(game);
		return scene;
	}

	/** Checks the spec for this game, plans it and loads the animations it shows. */
	async setSpec(input: unknown) {
		const checked = checkSpec(input, (this.game as { cat: SlotCatalog }).cat);
		const plan = buildPlan(checked.spec);
		await loadAnims(this.game, neededAnims(this.game, checked.spec, plan));
		this.spec = checked.spec;
		this.plan = plan;
		this.engine.setSpec(checked.spec, plan);
		return checked;
	}

	/** Length of the spec's timeline in seconds. */
	get duration() {
		return this.plan?.dur ?? 0;
	}

	/**
	 * Composes a format: the canvas takes its size (or `size`, for a smaller
	 * preview) and the engine lays the scene out for its crop of the master.
	 */
	setFormat(
		format: SlotFormat,
		size?: readonly [number, number],
		place: SlotPlaceFormat = this.format === format ? this.place : format,
	) {
		const f = SLOT_FORMATS[format];
		const [W, H] = size ?? f.size;
		this.size = [W, H];
		const [x0, y0, x1, y1] = f.crop;
		this.format = format;
		this.place = place;
		this.engine.app.renderer.resize(W, H);
		this.engine.view = {
			scale: W / (x1 - x0),
			x: (-x0 * W) / (x1 - x0),
			y: (-y0 * H) / (y1 - y0),
		};
		this.engine.setCrop([x0, y0, x1, y1], place);
	}

	/**
	 * Fits the reels into the ad's slot box, given in the canvas pixels of the
	 * current format ([x, y, width, height]); null goes back to the spec's own
	 * placement. Call after setFormat.
	 */
	setSlotBox(rect: readonly [number, number, number, number] | null) {
		if (!rect) this.engine.slotTarget = null;
		else {
			const [W, H] = this.size;
			const [x0, y0, x1, y1] = SLOT_FORMATS[this.format].crop;
			const kx = (x1 - x0) / W,
				ky = (y1 - y0) / H;
			this.engine.slotTarget = {
				x0: x0 + rect[0] * kx,
				y0: y0 + rect[1] * ky,
				x1: x0 + (rect[0] + rect[2]) * kx,
				y1: y0 + (rect[1] + rect[3]) * ky,
			};
		}
		if (this.spec && this.plan) this.engine.setSpec(this.spec, this.plan);
	}

	/**
	 * Draws one layer group alone (the After Effects export's sequences), or
	 * the whole scene again with null.
	 */
	setLayer(layer: BuiltLayer | null) {
		this.engine.layer = layer;
	}

	/**
	 * When the win screen's amount counts (seconds on the slot's timeline):
	 * the After Effects export's live amount follows it. Null without a win screen.
	 */
	winTiming(): { show: number; count: number; countEnd: number } | null {
		const show = this.engine.plan?.show;
		if (!show) return null;
		const t = this.engine.showTimes();
		return {
			show: show.t0,
			count: show.t0 + t.count,
			countEnd: show.t0 + t.countEnd,
		};
	}

	/**
	 * Where each layer group draws over the whole timeline, in canvas pixels
	 * of the current format ([x, y, width, height], padded), or null when it
	 * never draws: the After Effects export renders each clip cropped to its
	 * box. Sampled at low resolution every `step` seconds; leaves the canvas
	 * as it was.
	 */
	layerBoxes(layers: readonly BuiltLayer[], step = 1 / 10, pad = 0.04) {
		const [W, H] = this.size;
		const k = 240 / Math.max(W, H);
		const w = Math.max(1, Math.round(W * k));
		const h = Math.max(1, Math.round(H * k));
		const probe = document.createElement("canvas");
		probe.width = w;
		probe.height = h;
		const ctx = probe.getContext("2d", { willReadFrequently: true });
		const out: Partial<
			Record<BuiltLayer, [number, number, number, number] | null>
		> = {};
		const last = this.lastT;
		this.setFormat(this.format, [w, h]);
		try {
			for (const layer of layers) {
				this.setLayer(layer);
				let x0 = w,
					y0 = h,
					x1 = -1,
					y1 = -1;
				for (let t = 0; t <= this.duration; t += step) {
					this.engine.renderFrame(t);
					if (!ctx) break;
					ctx.clearRect(0, 0, w, h);
					ctx.drawImage(this.canvas, 0, 0);
					const d = ctx.getImageData(0, 0, w, h).data;
					for (let y = 0; y < h; y++)
						for (let x = 0; x < w; x++)
							if (d[(y * w + x) * 4 + 3] > 8) {
								if (x < x0) x0 = x;
								if (x > x1) x1 = x;
								if (y < y0) y0 = y;
								if (y > y1) y1 = y;
							}
				}
				if (x1 < 0) {
					out[layer] = null;
					continue;
				}
				const px = (x1 - x0 + 1) * pad + 2,
					py = (y1 - y0 + 1) * pad + 2;
				const bx = Math.max(0, Math.floor((x0 - px) / k)),
					by = Math.max(0, Math.floor((y0 - py) / k));
				const ex = Math.min(W, Math.ceil((x1 + 1 + px) / k)),
					ey = Math.min(H, Math.ceil((y1 + 1 + py) / k));
				// Even sizes: ProRes wants them.
				out[layer] = [bx, by, (ex - bx) & ~1, (ey - by) & ~1];
			}
		} finally {
			this.setLayer(null);
			this.setFormat(this.format, [W, H]);
			this.draw(last);
		}
		return out;
	}

	/**
	 * The slot's box and shape and the camera at each of `times` (seconds),
	 * for the After Effects export: one render of the slot layers serves
	 * every format whose slot has the same shape. Null before a spec.
	 */
	slotMotion(times: number[]): SlotMotion | null {
		const slot = this.engine.slotRect();
		const shape = this.engine.slotShape();
		if (!slot || !shape) return null;
		const cameras = times.map((t) => this.engine.cameraAt(t));
		this.draw(this.lastT);
		return { slot, shape, view: { ...this.engine.view }, cameras };
	}

	/** Renders the instant t (seconds); the same t always draws the same frame. */
	draw(t: number) {
		this.lastT = t;
		this.engine.renderFrame(t);
	}
	private lastT = 0;

	/**
	 * What a person sees, measured on the render for the scene director: the
	 * format, each element's box (fractions of the visible frame), every
	 * character's placement and the placements now. Leaves the canvas as it was.
	 */
	measure(): unknown {
		if (!this.spec || !this.plan) return null;
		const f = SLOT_FORMATS[this.format];
		const key = { "9:16": "916", "4:5": "45", "1:1": "11", "16:9": "169" }[
			this.format
		];
		return measureScene(
			this.engine,
			this.plan,
			this.spec,
			{ key, label: this.format, crop: f.crop },
			() => {
				this.setFormat(this.format, this.size);
				this.draw(this.lastT);
			},
		);
	}

	/** Where each element is on the master right now (after a draw). */
	get boxes(): Record<string, Box> {
		return this.engine.boxes ?? {};
	}

	/** Where each element is on the canvas now, as fractions (the preview's handles). */
	handles() {
		return {
			boxes: this.engine.screenBoxes(),
			mps: this.engine.masterPerScreen(),
			frame: { w: this.engine.V.w, h: this.engine.V.h },
			charPlace: this.engine.charPlace ?? [],
		};
	}

	/** Shows a spec at once while a handle is dragged (no animation reload). */
	previewSpec(spec: SceneSpec) {
		if (!this.plan) return;
		this.engine.setSpec(spec, this.plan);
		this.draw(this.lastT);
	}

	/** The canvas the scene draws into. */
	get canvas(): HTMLCanvasElement {
		return this.engine.app.canvas;
	}

	/** Master pixels per canvas pixel, for mapping pointer positions to the master. */
	get view() {
		return { ...this.engine.view, master: S };
	}

	/** Moves the canvas into another host: a kept scene reused by a new mount. */
	attach(host: HTMLElement) {
		if (host === this.host) return;
		host.replaceChildren(this.canvas);
		this.host = host;
	}

	destroy() {
		unloadGame(this.game);
		this.engine.app.destroy(
			{ removeView: true },
			{ children: true, texture: true },
		);
		this.host.replaceChildren();
	}
}
