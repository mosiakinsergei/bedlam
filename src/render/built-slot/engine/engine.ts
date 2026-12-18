// @ts-nocheck -- ported as is from the Slot Lab prototype (slot-studio-pixi/,
// reviewed against the real games in screenshots/v4). Typed at its edges:
// ../schema.ts (the spec) and ../index.ts (what the app calls).
// Slot Lab engine. Everything on screen is a pure function of (spec, plan, t):
// renderFrame(t) positions persistent display objects for that instant and
// renders once. Preview, scrubbing and frame-stepped export use the same call.

import { Effects } from "./effects";
import {
	bandTexture,
	bubbleTexture,
	glintTexture,
	heartTexture,
	noteTexture,
	panelCanvases,
	radialTexture,
	raysTexture,
	starTexture,
} from "./gen";
import { drawHud, drawHudFrame } from "./hud-draw";
import {
	amountCanvas,
	amountGlyphs,
	PLAQUE_ASPECT,
	PLAQUE_INNER,
	plaqueCanvas,
	rayFan,
	titleCanvas,
} from "./lookgen";
import {
	Application,
	BlurFilter,
	Container,
	Graphics,
	PerspectiveMesh,
	RenderTexture,
	Sprite,
	Texture,
} from "./pixi";
import { clamp, coinValue, hash, paylineRows } from "./plan";
import { charFor, formatMoney, placeFor, resolveAnchor } from "./spec";

export const S = 1920;
const easeOutBack = (u, c1 = 1.7) => {
	const c3 = c1 + 1;
	return 1 + c3 * (u - 1) ** 3 + c1 * (u - 1) ** 2;
};
const easeOut = (u) => 1 - (1 - clamp(u, 0, 1)) ** 3;
const soft = (u) => 0.5 - 0.5 * Math.cos(Math.PI * clamp(u, 0, 1));
const pulse = (t, s, hz = 2.2) =>
	0.5 + 0.5 * Math.sin((t - s) * Math.PI * 2 * hz - Math.PI / 2);
const hex = (c) => parseInt(c.slice(1), 16);
const K = (c, r) => c * 16 + r;
/** The flattest a stretched tile is drawn (width over height). */
const SQUASH_MAX = 4 / 3;

class Pool {
	constructor(parent, make) {
		this.parent = parent;
		this.make = make;
		this.items = [];
		this.i = 0;
	}
	begin() {
		this.i = 0;
	}
	take() {
		let o = this.items[this.i];
		if (!o) {
			o = this.make();
			this.parent.addChild(o);
			this.items.push(o);
		}
		this.i++;
		o.visible = true;
		o.alpha = 1;
		o.rotation = 0;
		o.scale.set(1);
		if (o.anchor) o.anchor.set(0.5);
		if (o.tint !== undefined) o.tint = 0xffffff;
		if (o.blend0) o.blendMode = o.blend0;
		return o;
	}
	end() {
		for (let j = this.i; j < this.items.length; j++)
			this.items[j].visible = false;
	}
}
const spr = (blend) => () => {
	const s = new Sprite(Texture.WHITE);
	s.anchor.set(0.5);
	if (blend) {
		s.blendMode = blend;
		s.blend0 = blend;
	}
	return s;
};
const blurred = (c, strength) => {
	const f = new BlurFilter({ strength, quality: 3 });
	f.blendMode = "add";
	c.filters = [f];
	return f;
};
const C = (parent) => {
	const c = new Container();
	if (parent) parent.addChild(c);
	return c;
};

export class Engine {
	// Bedlam (2026-10-25): in a campaign ad the slot draws as a transparent
	// layer over the ad's own background, its reels fitted to the ad's slot
	// box. opts.transparent leaves out the background art, colour and dim;
	// slotTarget ({x0, y0, x1, y1} in master px, or null) fits the reels into
	// it, and nothing moves them from there (owner, 2026-10-26: the slot's
	// place and size are the video editor's). Neither is set in Slot Lab.
	async init(host, opts = {}) {
		this.transparent = Boolean(opts.transparent);
		this.slotTarget = null;
		const app = (this.app = new Application());
		await app.init({
			width: 1080,
			height: 1080,
			antialias: true,
			background: "#0b0b10",
			backgroundAlpha: this.transparent ? 0 : 1,
			preference: "webgl",
			autoStart: false,
			preserveDrawingBuffer: true,
			resolution: 1,
		});
		app.ticker.stop();
		host.appendChild(app.canvas);
		// pixi-filters (bloom, shockwave ripple) through the import map; the engine works without them
		try {
			this.FX = await import("./filters");
		} catch (e) {
			console.warn(
				"pixi-filters not available, bloom and ripple off:",
				e.message,
			);
			this.FX = null;
		}
		this.T0 = {
			radial: radialTexture(),
			dot: radialTexture(64, 0.3),
			rays: raysTexture(),
			glint: glintTexture(),
			bubble: bubbleTexture(),
			band: bandTexture(),
			heart: heartTexture(),
			note: noteTexture(),
			star: starTexture(),
		};
		const W = (this.world = C(app.stage));
		this.bgFill = new Graphics();
		W.addChild(this.bgFill);
		const cam = (this.cam = C(W));
		// the game scene (everything the win backdrop may blur)
		const sc = (this.scene = C(cam));
		this.sceneBlur = new BlurFilter({ strength: 0, quality: 3 });
		this.bg = new Sprite(Texture.EMPTY);
		this.bg.anchor.set(0.5);
		sc.addChild(this.bg);
		this.bgBlur = new BlurFilter({ strength: 0, quality: 3 });
		this.bgDim = new Graphics();
		sc.addChild(this.bgDim);
		this.ambient = C(sc);
		this.ambientP = new Pool(this.ambient, spr("add"));
		this.fxBack = C(sc);
		this.headerC = C(sc);
		this.headerP = new Pool(this.headerC, () => {
			const s = new Sprite(Texture.EMPTY);
			s.anchor.set(0.5, 1);
			return s;
		});
		// characters with layer "behind-reels": over the background and header, behind the slot
		this.charBackC = C(sc);
		this.charBackP = new Pool(this.charBackC, () => {
			const s = new Sprite(Texture.EMPTY);
			s.anchor.set(0.5, 1);
			return s;
		});
		this.slot = C(sc);
		this.logoTop = new Sprite(Texture.EMPTY);
		this.logoTop.anchor.set(0.5);
		sc.addChild(this.logoTop);
		this.panelBack = new Sprite(Texture.EMPTY);
		this.slot.addChild(this.panelBack);
		this.backSpr = new Sprite(Texture.EMPTY);
		this.slot.addChild(this.backSpr);
		this.reelsFlat = C(this.slot);
		this.reelsInner = C(this.reelsFlat);
		const R = this.reelsInner;
		this.lockG = new Graphics();
		R.addChild(this.lockG);
		this.boardG = new Graphics();
		R.addChild(this.boardG);
		this.underC = C(R);
		this.underP = new Pool(this.underC, spr("add"));
		this.symC = C(R);
		this.symP = new Pool(this.symC, spr());
		this.shadeG = new Graphics();
		R.addChild(this.shadeG);
		this.haloC = C(R);
		this.haloP = new Pool(this.haloC, spr("add"));
		this.haloBlur = blurred(this.haloC, 10);
		this.symAddC = C(R);
		this.symAddP = new Pool(this.symAddC, spr("add"));
		this.flashG = new Graphics();
		this.flashG.blendMode = "add";
		R.addChild(this.flashG);
		this.neonGlowG = new Graphics();
		this.neonGlowG.blendMode = "add";
		R.addChild(this.neonGlowG);
		this.neonBlur = blurred(this.neonGlowG, 12);
		this.neonG = new Graphics();
		R.addChild(this.neonG);
		this.sparkC = C(R);
		this.sparkP = new Pool(this.sparkC, spr("add"));
		this.labelC = C(R);
		this.labelP = new Pool(this.labelC, spr());
		this.maskG = new Graphics();
		this.slot.addChild(this.maskG);
		this.perspC = C(this.slot);
		this.meshes = [];
		this.reelRT = [];
		// Detached root used only to render the flat reels into textures (tilted reels).
		// Rendering reelsFlat itself as a root would turn it into a render group, which then
		// ignores the slot/world transform once it is back on stage (the v1 bug).
		this.rtRoot = new Container();
		this.frontSpr = new Sprite(Texture.EMPTY);
		this.slot.addChild(this.frontSpr);
		this.panelFront = new Sprite(Texture.EMPTY);
		this.slot.addChild(this.panelFront);
		// Megaways extra horizontal reel (above or below the reels), with its own mask
		this.topG = new Graphics();
		this.slot.addChild(this.topG);
		this.topC = C(this.slot);
		this.topP = new Pool(this.topC, spr());
		this.topMask = new Graphics();
		this.slot.addChild(this.topMask);
		this.topC.mask = this.topMask;
		// the game's own UI around the reels (Bedlam, 2026-10-25: ./hud-draw)
		this.hudC = C(sc);
		this.hudG = new Graphics();
		this.hudC.addChild(this.hudG);
		this.hudP = new Pool(this.hudC, spr());
		// over the frame
		this.over = C(sc);
		this.overGlowG = new Graphics();
		this.overGlowG.blendMode = "add";
		this.over.addChild(this.overGlowG);
		this.overBlur = blurred(this.overGlowG, 10);
		this.overG = new Graphics();
		this.over.addChild(this.overG);
		this.popHaloC = C(this.over);
		this.popHaloP = new Pool(this.popHaloC, spr("add"));
		this.popHaloBlur = blurred(this.popHaloC, 14);
		this.popC = C(this.over);
		this.popP = new Pool(this.popC, spr());
		this.flyC = C(this.over);
		this.flyP = new Pool(this.flyC, spr());
		this.flyAddC = C(this.over);
		this.flyAddP = new Pool(this.flyAddC, spr("add"));
		// win presentation: the backdrop (dim, colour burst, rays) over the game
		this.backdropC = C(cam);
		this.dimG = new Graphics();
		this.backdropC.addChild(this.dimG);
		this.backdropP = new Pool(this.backdropC, spr());
		// bloom A: effects over the slot + the soft glow behind the title
		this.bloomA = C(cam);
		this.fxOver = C(this.bloomA);
		this.showAdd = C(this.bloomA);
		this.showAddP = new Pool(this.showAdd, spr("add"));
		this.charC = C(cam);
		this.charP = new Pool(this.charC, () => {
			const s = new Sprite(Texture.EMPTY);
			s.anchor.set(0.5, 1);
			return s;
		});
		// the title and amount stay crisp (no bloom); bloom B: effects on top of them
		// the game's win-screen frame, behind the title (./hud-draw)
		this.hudWinC = C(cam);
		this.hudWinP = new Pool(this.hudWinC, spr());
		this.showC = C(cam);
		this.showP = new Pool(this.showC, spr());
		// characters with layer "over-win": over the win title and plaque
		this.charTopC = C(cam);
		this.charTopP = new Pool(this.charTopC, () => {
			const s = new Sprite(Texture.EMPTY);
			s.anchor.set(0.5, 1);
			return s;
		});
		this.bloomB = C(cam);
		this.fxTop = C(this.bloomB);
		this.fx = new Effects(this, {
			back: this.fxBack,
			over: this.fxOver,
			top: this.fxTop,
		});
		if (this.FX) {
			const mk = () =>
				new this.FX.AdvancedBloomFilter({
					threshold: 0.45,
					bloomScale: 0.6,
					brightness: 1,
					blur: 6,
					quality: 6,
				});
			this.bloomFA = mk();
			this.bloomFB = mk();
			this.bloomA.filters = [this.bloomFA];
			this.bloomB.filters = [this.bloomFB];
			this.shockF = new this.FX.ShockwaveFilter({
				center: { x: 540, y: 540 },
				amplitude: 0,
				wavelength: 180,
				speed: 900,
				brightness: 1.06,
				radius: -1,
				time: 0,
			});
			this.shockF.enabled = false;
			this.world.filters = [this.shockF];
		}
		this.textCache = new Map();
		this.lookTex = {};
		this.view = { scale: 1080 / S, x: 0, y: 0 };
		if (!this.V) this.setCrop(null);
	}

	// ------------------------------------------------------------ setup ---
	/** The visible part of the 1920 master for the active format ([x0, y0, x1, y1]; null = all of it). The layout follows it. */
	setCrop(crop, fmt) {
		this.fmtKey = fmt || ""; // the format label ('9:16'…) whose per-format placements apply ('' = the master, base fields only)
		const [x0, y0, x1, y1] = crop || [0, 0, S, S];
		this.V = {
			x0,
			y0,
			x1,
			y1,
			w: x1 - x0,
			h: y1 - y0,
			cx: (x0 + x1) / 2,
			cy: (y0 + y1) / 2,
		};
		if (this.spec && this.plan) this.setSpec(this.spec, this.plan);
	}
	setGame(game) {
		this.game = game;
		this.spec = null;
		this.plan = null;
		for (const t of this.textCache.values()) t.destroy(true);
		this.textCache.clear();
		this.glyphs = null;
		this.letterKey = "";
		this.panelKey = "";
		this.titleKey = "";
		this.plaqueKey = "";
		this.fx.reset();
		this.symAnims = {}; // symbol id -> { state: anim id }
		for (const a of game.cat.animated || [])
			if (a.kind === "symbol" && a.symbol)
				(this.symAnims[a.symbol] = this.symAnims[a.symbol] || {})[a.state] =
					a.id;
		const R = (() => {
				let a = game.slug.length * 7919 + 13;
				return () => {
					a = (a * 16807) % 2147483647;
					return a / 2147483647;
				};
			})(),
			r = (x, y) => x + R() * (y - x);
		this.parts = [...Array(70)].map(() => ({
			x: r(0, S),
			y: r(0, S),
			P: r(2.2, 6),
			ph: r(0, 6.28),
			s: r(0.4, 1),
			sp: r(1.2, 3.2),
			dx: r(-40, 40),
		}));
	}

	setSpec(spec, plan) {
		const g = this.game;
		this.spec = spec;
		this.plan = plan;
		const fr = g.cat.frame,
			useAsset = spec.frame.kind === "asset" && fr;
		// a "backing" frame has its reels painted in (no transparent window): it goes behind the symbols
		const backing = useAsset && fr.type === "backing";
		this.frontSpr.texture = useAsset && !backing ? g.tex.frame : Texture.EMPTY;
		this.frontSpr.visible = !!(useAsset && !backing);
		const backTex = backing ? g.tex.frame : useAsset && g.tex.reelsBg;
		this.backSpr.texture = backTex || Texture.EMPTY;
		this.backSpr.visible = !!backTex;
		// background: the portrait variant in tall formats when the game has one
		let bgId = spec.background.file;
		if (bgId && this.V.w / this.V.h < 0.95 && /landscape/.test(bgId)) {
			const alt = bgId.replace("landscape", "portrait");
			if (g.tex.bg[alt]) bgId = alt;
		}
		this.bg.texture = (bgId && g.tex.bg[bgId]) || Texture.EMPTY;
		this.logoTop.texture = this.logoTex() || Texture.EMPTY;
		// lettering: counter glyphs and small amounts in the plaque's amount style, the title in 3D
		const LK = spec.look,
			ast = this.amountStyle(),
			lk = JSON.stringify([ast, spec.money.text]);
		if (lk !== this.letterKey) {
			this.letterKey = lk;
			for (const t of this.textCache.values()) t.destroy(true);
			this.textCache.clear();
			if (this.glyphTex)
				for (const k in this.glyphTex) this.glyphTex[k].destroy(true);
			this.glyphs = amountGlyphs(ast, 150, spec.money.text);
			this.glyphTex = {};
			for (const ch in this.glyphs)
				if (this.glyphs[ch] && this.glyphs[ch].canvas)
					this.glyphTex[ch] = Texture.from(this.glyphs[ch].canvas);
		}
		const tk = JSON.stringify([LK.title, spec.win.title, spec.win.titleArt]);
		if (tk !== this.titleKey) {
			this.titleKey = tk;
			if (this.lookTex.title && !this.lookTex.titleArt)
				this.lookTex.title.destroy(true);
			this.lookTex.title = null;
			this.lookTex.titleArt = false;
			this.lookTex.titleH = 190;
			const art = spec.win.titleArt && this.game.fx[spec.win.titleArt];
			if (art) {
				this.lookTex.title = art.tex;
				this.lookTex.titleArt = true;
				this.lookTex.titleW = art.tex.width;
				this.lookTex.titleH = art.tex.height / 1.05;
				this.lookTex.titleLines = 1;
				this.lookTex.titleAnchor = [0.5, 0.5];
			} else if (spec.win.title) {
				const c = titleCanvas(spec.win.title, LK.title, 190);
				this.lookTex.title = Texture.from(c);
				this.lookTex.titleW = c.textW;
				this.lookTex.titleLines = c.lines || 1;
				this.lookTex.titleAnchor = [c.ax, c.ay];
			}
		}
		const rk = JSON.stringify([LK.backdrop.rays, LK.backdrop.style]);
		if (rk !== this.raysKey) {
			this.raysKey = rk;
			if (this.lookTex.rays) this.lookTex.rays.destroy(true);
			this.lookTex.rays =
				LK.backdrop.rays > 0
					? rayFan(LK.backdrop.rays, LK.backdrop.style === "starburst")
					: null;
		}
		// tilted reels: render each reel into a texture warped by a mesh
		this.persp = spec.frame.tilt > 0.001;
		if (this.persp) {
			this.reelsFlat.mask = null;
			if (this.reelsFlat.parent !== this.rtRoot)
				this.rtRoot.addChild(this.reelsFlat);
			while (this.meshes.length < spec.grid.cols) {
				const m = new PerspectiveMesh({
					texture: Texture.WHITE,
					verticesX: 4,
					verticesY: 12,
				});
				this.perspC.addChild(m);
				this.meshes.push(m);
			}
			this.meshes.forEach((m, i) => {
				m.visible = i < spec.grid.cols;
			});
		} else {
			if (this.reelsFlat.isRenderGroup) this.reelsFlat.disableRenderGroup();
			if (this.reelsFlat.parent !== this.slot)
				this.slot.addChildAt(
					this.reelsFlat,
					this.slot.getChildIndex(this.maskG),
				);
			this.reelsFlat.mask = this.maskG;
			this.reelsInner.position.set(0, 0);
			this.meshes.forEach((m) => {
				m.visible = false;
			});
		}
		this.layout();
		// drawn panel (no frame asset, or the backing behind divider frames)
		const G = this.G,
			needPanel =
				spec.frame.kind === "panel" ||
				(useAsset &&
					fr.type !== "backing" &&
					(fr.type === "dividers" || !g.tex.reelsBg));
		const pk = needPanel
			? JSON.stringify([
					spec.frame.panel,
					Math.round(G.SLOT_W),
					Math.round(G.SLOT_H),
					Math.round(G.WIN_X),
					Math.round(G.WIN_W),
					spec.frame.kind,
					G.reels.map((r) => Math.round(r[0])),
				])
			: "";
		const m0 = useAsset && fr.type !== "dividers" ? 0 : 14,
			box = useAsset
				? {
						x: G.WIN_X - m0,
						y: G.WIN_Y - m0,
						w: G.WIN_W + 2 * m0,
						h: G.WIN_H + 2 * m0,
					}
				: { x: G.SLOT_X, y: G.SLOT_Y, w: G.SLOT_W, h: G.SLOT_H };
		if (pk !== this.panelKey) {
			this.panelKey = pk;
			[this.panelBack, this.panelFront].forEach((s) => {
				if (s.texture !== Texture.EMPTY) s.texture.destroy(true);
				s.texture = Texture.EMPTY;
			});
			if (needPanel) {
				const P = useAsset
					? { ...spec.frame.panel, dividers: false }
					: spec.frame.panel;
				const pc = panelCanvases(
					P,
					box.w,
					box.h,
					{ x: G.WIN_X - box.x, y: G.WIN_Y - box.y, w: G.WIN_W, h: G.WIN_H },
					G.reels.map(([a, b]) => [a - box.x, b - box.x]),
				);
				this.panelBack.texture = Texture.from(pc.back);
				this.panelBack.position.set(box.x, box.y);
				if (!useAsset) {
					this.panelFront.texture = Texture.from(pc.front);
					this.panelFront.position.set(box.x, box.y);
				}
				this.panelBox = box;
			}
		}
		// The key leaves out the vertical place (the texture doesn't change with
		// it), so the panel moves here every time: a slot box moved up or down
		// in the ad moved the reels and left the drawn frame behind (owner,
		// 2026-10-26).
		if (needPanel) {
			this.panelBack.position.set(box.x, box.y);
			if (!useAsset) this.panelFront.position.set(box.x, box.y);
			this.panelBox = box;
		}
		this.panelBack.visible = needPanel;
		this.panelFront.visible = needPanel && !useAsset;
		this.layoutShow();
		this.fx.setSpec(spec, plan);
	}

	// ------------------------------------------------------------ layout ---
	/**
	 * Per-format composition (look.layout): in tall formats (9:16, 4:5) the reel
	 * window spans most of the width under a header (logo, header characters);
	 * in 16:9 the slot is sized by height, the landscape arrangement; 1:1 sits
	 * between. Everything is in master px inside the visible rect V.
	 */
	layout() {
		const sp = this.spec,
			g = this.game,
			fr = g.cat.frame,
			cols = sp.grid.cols,
			k = sp.frame.scale,
			V = this.V,
			LY = sp.look.layout;
		const asp = V.w / V.h,
			tall = asp < 0.95,
			wide = asp > 1.25;
		const G = (this.G = {
			cols,
			tall,
			wide,
			align: sp.grid.align || "stretch",
		});
		const useAsset = sp.frame.kind === "asset" && fr;
		const rows = Math.max(
			sp.grid.rows,
			...(sp.grid.reelRows || []),
			...sp.spins.map((s) => (s.reelRows ? Math.max(...s.reelRows) : 0)),
		);
		// the frame's real geometry: reel columns (dividers completed), the reel window from them, and the
		// visible extent (frame art plus reels) that gets centred. Centring the detected window instead put
		// Big Bass Vegas off-centre: analyze.py found 5 of its 6 bubble dividers (the 6th is cut by the canvas).
		const FG = useAsset ? this.frameGeom(fr, cols) : null;
		let winAspect;
		if (useAsset) {
			const [w0, y0, w1, y1] = FG.win;
			winAspect = (w1 - w0) / (y1 - y0);
		} else winAspect = cols / rows;
		const P = LY.portrait,
			L = LY.landscape;
		// the reel window (tall / square) or the whole slot (wide)
		let winW, winH, winX, winY;
		if (!wide) {
			const maxW = P.reels * V.w * k * (tall ? 1 : 0.86),
				maxH = (asp < 0.7 ? 0.52 : tall ? 0.6 : 0.62) * V.h * k;
			winW = Math.min(maxW, maxH * winAspect);
			winH = winW / winAspect;
			let top = P.header
				? V.y0 + P.top * V.h * (tall ? 1 : 0.8)
				: V.cy - winH / 2 - 0.04 * V.h;
			top = Math.min(top, V.y1 - winH - 0.07 * V.h);
			winX = V.cx + P.x * V.w - winW / 2;
			winY = top + sp.frame.y;
		}
		if (useAsset) {
			const [bx0, by0, bx1, by1] = fr.bbox,
				bh = by1 - by0,
				[w0, y0, w1, y1] = FG.win,
				[ex0, ex1] = FG.ext,
				eC = (ex0 + ex1) / 2;
			let KK, frX, frY;
			if (!wide) {
				KK = winW / (w1 - w0);
				frX = V.cx + P.x * V.w - eC * KK;
				frY = winY - y0 * KK;
			} else {
				KK = Math.min((L.reels * V.h * k) / bh, (0.94 * V.w * k) / (ex1 - ex0));
				const cx = V.cx + L.x * V.w,
					cy =
						V.cy +
						(L.logo === "top" ? 0.045 * V.h : 0) +
						(L.y || 0) * V.h +
						sp.frame.y;
				frX = cx - eC * KK;
				frY = cy - (by0 + bh / 2) * KK;
			}
			G.K = KK;
			G.FR = { x: frX, y: frY, w: fr.w * KK, h: fr.h * KK };
			G.SLOT_X = frX + ex0 * KK;
			G.SLOT_Y = frY + by0 * KK;
			G.SLOT_W = (ex1 - ex0) * KK;
			G.SLOT_H = bh * KK;
			G.WIN_X = frX + w0 * KK;
			G.WIN_Y = frY + y0 * KK;
			G.WIN_W = (w1 - w0) * KK;
			G.WIN_H = (y1 - y0) * KK;
			const xs = FG.reels
				? FG.reels.map(([a, b]) => [frX + a * KK, frX + b * KK])
				: null;
			if (fr.type === "dividers") {
				const pad = G.WIN_H * 0.02;
				G.WIN_Y += pad;
				G.WIN_H -= 2 * pad;
			}
			G.reels =
				xs ||
				[...Array(cols)].map((_, c) => [
					G.WIN_X + (c * G.WIN_W) / cols,
					G.WIN_X + ((c + 1) * G.WIN_W) / cols,
				]);
			if (xs && fr.type === "dividers")
				G.reels = G.reels.map(([a, b]) => {
					const m = (b - a) * 0.04;
					return [a + m, b - m];
				});
		} else {
			let cell;
			if (!wide) cell = winW / cols;
			else
				cell = Math.min(
					(L.reels * V.h * k) / (rows + 0.5),
					(0.9 * V.w * k) / (cols + 0.5),
				);
			const rim = clamp(cell * 0.24, 18, 46);
			G.WIN_W = cell * cols;
			G.WIN_H = cell * rows;
			if (!wide) {
				G.WIN_X = winX;
				G.WIN_Y = winY;
			} else {
				G.WIN_X = V.cx + L.x * V.w - G.WIN_W / 2;
				G.WIN_Y =
					V.cy +
					(L.logo === "top" ? 0.045 * V.h : 0) +
					(L.y || 0) * V.h -
					G.WIN_H / 2 +
					sp.frame.y;
			}
			// Megaways cells are wider than tall (6 reels of up to 7 rows in a ~3:2 window): widen (wide formats) or flatten (tall ones)
			if (sp.reels.mode === "megaways" && rows > cols * 0.75) {
				const f = (1.45 * rows) / cols;
				if (wide) {
					const nw = Math.min(G.WIN_W * f, 0.9 * V.w * k);
					G.WIN_X -= (nw - G.WIN_W) / 2;
					G.WIN_W = nw;
				} else {
					const nh = G.WIN_H / f;
					G.WIN_H = nh;
				}
			}
			G.SLOT_W = G.WIN_W + 2 * rim;
			G.SLOT_H = G.WIN_H + 2 * rim;
			G.SLOT_X = G.WIN_X - rim;
			G.SLOT_Y = G.WIN_Y - rim;
			G.reels = [...Array(cols)].map((_, c) => [
				G.WIN_X + (c * G.WIN_W) / cols,
				G.WIN_X + ((c + 1) * G.WIN_W) / cols,
			]);
		}
		G.maxRows = rows;
		G.shaped = G.align !== "stretch" && !!sp.grid.reelRows;
		// Megaways extra reel: a horizontal row of cells over reels from..from+count-1, above (or below) the window
		const TR = sp.grid.topReel;
		if (TR) {
			const x0 = G.reels[TR.from][0],
				x1 = G.reels[TR.from + TR.count - 1][1],
				h = Math.min(((x1 - x0) / TR.count) * 0.9, G.WIN_H / 5.5),
				gap = h * 0.12;
			const below = TR.place === "bottom";
			G.TOP = {
				x0,
				x1,
				h,
				below,
				y: below ? G.WIN_Y + G.WIN_H + gap : G.WIN_Y - gap - h,
				n: TR.count,
			};
			if (below) G.SLOT_H += h + gap;
			else {
				G.SLOT_Y -= h + gap;
				G.SLOT_H += h + gap;
			}
		} else G.TOP = null;
		// the whole slot's move / resize, around the slot's centre. In an ad the reels fit the ad's
		// slot box alone: the slot's place and size belong to the video editor, the builder only
		// sets up how the slot looks and plays (owner, 2026-10-26), so spec.place.slot is ignored.
		const PS = this.slotTarget
			? this.fitSlot(G, this.slotTarget)
			: this.placeOf("slot");
		const moveSlot = (s, dx, dy) => {
			if (!dx && !dy && s === 1) return;
			const cx = G.SLOT_X + G.SLOT_W / 2,
				cy = G.SLOT_Y + G.SLOT_H / 2,
				X = (x) => cx + (x - cx) * s + dx,
				Y = (y) => cy + (y - cy) * s + dy;
			G.SLOT_X = X(G.SLOT_X);
			G.SLOT_Y = Y(G.SLOT_Y);
			G.SLOT_W *= s;
			G.SLOT_H *= s;
			G.WIN_X = X(G.WIN_X);
			G.WIN_Y = Y(G.WIN_Y);
			G.WIN_W *= s;
			G.WIN_H *= s;
			if (G.FR) {
				G.FR = { x: X(G.FR.x), y: Y(G.FR.y), w: G.FR.w * s, h: G.FR.h * s };
				G.K *= s;
			}
			G.reels = G.reels.map(([a, b]) => [X(a), X(b)]);
			if (G.TOP)
				G.TOP = {
					...G.TOP,
					x0: X(G.TOP.x0),
					x1: X(G.TOP.x1),
					y: Y(G.TOP.y),
					h: G.TOP.h * s,
				};
		};
		moveSlot(PS.scale, PS.dx, PS.dy);
		// On its own (the builder, the slot's own export) the reels always fit the
		// picture: a frame whose reels came out wider than a tall format had its
		// outer reels cut off at both edges (Big Bass Splash, Huff N' Xtra Puff).
		// In an ad the video's slot box decides, so nothing is done there.
		if (!this.slotTarget && !wide) {
			const x0 = Math.min(G.WIN_X, ...G.reels.map((r) => r[0])),
				x1 = Math.max(G.WIN_X + G.WIN_W, ...G.reels.map((r) => r[1])),
				room = V.w * 0.97;
			const fit = Math.min(1, room / (x1 - x0));
			if (fit < 1) moveSlot(fit, 0, 0);
			const a0 = Math.min(G.WIN_X, ...G.reels.map((r) => r[0])),
				a1 = Math.max(G.WIN_X + G.WIN_W, ...G.reels.map((r) => r[1])),
				edge = (V.w - room) / 2;
			// still over an edge (an off-centre frame): slide it back in
			if (a0 < V.x0 + edge) moveSlot(1, V.x0 + edge - a0, 0);
			else if (a1 > V.x1 - edge) moveSlot(1, V.x1 - edge - a1, 0);
		}
		// header (tall formats): logo over the top of the frame, characters behind it
		G.header = !wide && P.header;
		return G;
	}

	/**
	 * Bedlam (2026-10-25): the After Effects export renders the scene as layer
	 * groups, each alone, bottom to top as the scene stacks them (LAYER_GROUPS).
	 * Everything outside the group is hidden after the frame is laid out.
	 */
	/**
	 * Hides everything but one layer group for this frame; returns the nodes it
	 * hid, so renderFrame shows them again after drawing (the draw functions
	 * don't set every node's visibility each frame, and the next layer needs them).
	 */
	applyLayer(name) {
		const hidden = [];
		const hide = (node) => {
			if (!node || !node.visible) return;
			node.visible = false;
			hidden.push(node);
		};
		const R = [this.lockG, this.boardG, this.symC, this.shadeG, this.labelC];
		const H = [
			this.underC,
			this.haloC,
			this.symAddC,
			this.flashG,
			this.neonGlowG,
			this.neonG,
			this.sparkC,
		];
		const slotArt = [
			this.panelBack,
			this.backSpr,
			this.frontSpr,
			this.panelFront,
			this.topG,
			this.topC,
		];
		const top = {
			"bg-ambient": [this.ambient],
			"fx-back": [this.fxBack],
			"char-header": [this.headerC],
			"char-back": [this.charBackC],
			"slot-reels": [this.slot],
			"slot-highlight": [this.slot, this.over],
			"slot-ui": [this.hudC, this.hudWinC],
			logo: [this.logoTop],
			"win-backdrop": [this.backdropC],
			"fx-over": [this.bloomA],
			"char-over": [this.charC],
			"win-title": [this.showC],
			"win-plaque": [this.showC],
			"win-amount": [this.showC],
			"char-top": [this.charTopC],
			"fx-top": [this.bloomB],
			// The background alone (only drawn when the scene isn't transparent).
			"bg-art": [],
		};
		const keep = new Set(top[name] || []);
		for (const node of new Set(Object.values(top).flat()))
			if (!keep.has(node)) hide(node);
		if (name !== "bg-art")
			for (const node of [this.bgFill, this.bg, this.bgDim]) hide(node);
		if (name === "slot-reels") for (const n of H) hide(n);
		if (name === "slot-highlight") for (const n of [...R, ...slotArt]) hide(n);
		if (name.startsWith("win-")) {
			const T = this.lookTex;
			const isTitle = (c) =>
				c.texture === T.title || c === this.shineSpr || c === this.shineMask;
			const isPlaque = (c) => c.texture === T.plaque;
			for (const c of this.showC.children) {
				if (!c.visible) continue;
				const group = isTitle(c)
					? "win-title"
					: isPlaque(c)
						? "win-plaque"
						: "win-amount";
				if (name !== "win-backdrop" && group !== name) hide(c);
			}
		}
		return hidden;
	}

	/** The {dx, dy, scale} that fits the automatic slot box into target (master px), centred. */
	fitSlot(G, T) {
		const tw = T.x1 - T.x0,
			th = T.y1 - T.y0;
		const scale = Math.max(0.05, Math.min(tw / G.SLOT_W, th / G.SLOT_H));
		return {
			dx: (T.x0 + T.x1) / 2 - (G.SLOT_X + G.SLOT_W / 2),
			dy: (T.y0 + T.y1) / 2 - (G.SLOT_Y + G.SLOT_H / 2),
			scale,
		};
	}

	/** Effective placement {dx, dy, scale} of spec.place[key] in the active format (dx/dy in master px). */
	placeOf(key) {
		const p = placeFor(this.spec.place && this.spec.place[key], this.fmtKey);
		return { dx: p.dx * this.V.w, dy: p.dy * this.V.h, scale: p.scale };
	}

	/** Frame geometry in frame px: { reels: [[x0, x1]] | null, win: [x0, y0, x1, y1], ext: [x0, x1] (frame art plus reels) }. */
	frameGeom(fr, cols) {
		let reels = null;
		const [, y0, , y1] = fr.window;
		if (
			(fr.type === "window" || fr.type === "backing") &&
			fr.holes &&
			fr.holes.length === cols
		)
			reels = fr.holes.map((h) => h.slice());
		else if (fr.type === "dividers" && fr.dividers) {
			const d = fr.dividers.slice();
			// one divider missing (usually cut by the canvas edge): complete the even spacing on the roomier side
			if (d.length === cols && d.length > 1) {
				const sp2 = (d[d.length - 1] - d[0]) / (d.length - 1);
				if (fr.w - d[d.length - 1] > d[0]) d.push(d[d.length - 1] + sp2);
				else d.unshift(d[0] - sp2);
			}
			if (d.length === cols + 1)
				reels = d.slice(0, cols).map((x, i) => [x, d[i + 1]]);
		}
		const win = reels
			? [reels[0][0], y0, reels[cols - 1][1], y1]
			: fr.window.slice();
		return {
			reels,
			win,
			ext: [Math.min(fr.bbox[0], win[0]), Math.max(fr.bbox[2], win[2])],
		};
	}

	/** Title, plaque and amount boxes of the win presentation for this format, and the plaque texture. */
	layoutShow() {
		const sp = this.spec,
			LK = sp.look,
			V = this.V,
			asp = V.w / V.h,
			LY = LK.layout;
		const wide = asp > 1.25,
			k = wide ? 1 : asp < 0.95 ? 0 : clamp((asp - 0.95) / 0.3, 0, 1);
		const pick = (key) => LY.portrait[key] * (1 - k) + LY.landscape[key] * k;
		// the title: letter height from look.title.size, shrunk to fit the width; the plaque: look.plaque.size of the short side
		const short = Math.min(V.w, 0.9 * V.h),
			titleW = 0.88 * V.w,
			letterH = LK.title.size * 0.15 * short;
		// the owner's moves / resizes (spec.place.title, spec.place.plaque) on top of look.layout
		const PT = this.placeOf("title"),
			PQ = this.placeOf("plaque");
		const k0 =
			(!this.lookTex.title
				? 1
				: this.lookTex.titleArt
					? Math.min(
							(titleW * 0.92) / this.lookTex.titleW,
							(this.lookTex.titleW / this.lookTex.titleH > 2.6
								? 2.3 * letterH
								: 0.42 * V.h) / this.lookTex.titleH,
						)
					: Math.min(titleW / this.lookTex.titleW, letterH / 190)) * PT.scale;
		const shape = LK.plaque.shape,
			pw = LK.plaque.size * short * PQ.scale,
			ph = pw / PLAQUE_ASPECT[shape];
		// titleY: the title centre; amountY: the plaque's automatic centre (pushed under the title in drawShow), ady: the owner's offset after that
		this.SH = {
			titleY: V.y0 + pick("title") * V.h + PT.dy,
			amountY: V.y0 + pick("amount") * V.h,
			ady: PQ.dy,
			titleW: this.lookTex.title ? this.lookTex.titleW * k0 : titleW,
			k0,
			pw,
			ph,
			cx: V.cx,
			tx: V.cx + PT.dx,
			ax: V.cx + PQ.dx,
		};
		const part = sp.win.plateArt && this.game.fx[sp.win.plateArt];
		if (part) {
			this.SH.ph = (pw * part.tex.height) / part.tex.width;
		}
		const pk = JSON.stringify([
			LK.plaque,
			Math.round(pw),
			Math.round(ph),
			sp.win.plateArt,
		]);
		if (pk !== this.plaqueKey) {
			this.plaqueKey = pk;
			if (this.lookTex.plaque && !this.lookTex.plateArt)
				this.lookTex.plaque.destroy(true);
			this.lookTex.plaque = null;
			this.lookTex.plateArt = false;
			this.lookTex.plaqueScale = 1;
			if (part) {
				this.lookTex.plaque = part.tex;
				this.lookTex.plateArt = true;
				this.lookTex.plaqueAnchor = [0.5, 0.5];
				this.lookTex.plaqueScale = pw / part.tex.width;
			} else {
				const pc = plaqueCanvas(LK.plaque, pw, ph);
				if (pc) {
					this.lookTex.plaque = Texture.from(pc.canvas);
					this.lookTex.plaqueAnchor = [
						(pc.ox + pw / 2) / pc.canvas.width,
						(pc.oy + ph / 2) / pc.canvas.height,
					];
				}
			}
		}
	}
	/** The counter's lettering: the plaque's amount colours in the title's font. */
	amountStyle() {
		const L = this.spec.look;
		return {
			font: L.plaque.amount.font || L.title.font,
			fill: L.plaque.amount.fill,
			outline: L.plaque.amount.outline,
			outlineWidth: 0.1,
			depth: 0.06,
		};
	}
	colX(c) {
		const r = this.G.reels[c];
		return (r[0] + r[1]) / 2;
	}
	cellW(c) {
		const r = this.G.reels[c];
		return r[1] - r[0];
	}
	/** Shaped windows (grid.align center/bottom, e.g. 3-4-4-4-3): one cell height, shorter reels centred or sitting on the bottom. */
	cellH(rows) {
		return this.G.WIN_H / (this.G.shaped ? this.G.maxRows : rows);
	}
	colTop(c, rows) {
		const G = this.G;
		if (!G.shaped) return G.WIN_Y;
		const d = G.maxRows - rows;
		return G.WIN_Y + ((G.align === "center" ? d / 2 : d) * G.WIN_H) / G.maxRows;
	}
	rowY(r, rows, c = 0) {
		return this.colTop(c, rows) + (r + 0.5) * this.cellH(rows);
	}
	symSize(id, c, rows) {
		const s = this.game.sym[id];
		if (!s) return null;
		const w = this.cellW(c) * this.spec.symbols.fill,
			h = this.cellH(rows) * this.spec.symbols.fill;
		// stretch: a framed tile fills its cell, the width fitted and ry scaling the height
		// (Megaways tiles squash); cut-out glyphs (letters) keep their own shape. A tile is
		// never drawn flatter than 4:3: in the short cells of 6- and 7-row reels it keeps
		// the cell's height and is centred narrower (squished there, owner 2026-11-25)
		if (this.spec.symbols.stretch && s.tile) {
			const k = Math.min(w, h * SQUASH_MAX) / s.w;
			return { s, k, ry: h / s.h / k };
		}
		return { s, k: Math.min(w / s.w, h / s.h), ry: 1 };
	}

	// --------------------------------------------------------- the frame ---
	renderFrame(t) {
		if (!this.spec || !this.plan) return;
		const vs = this.view.scale;
		this.world.scale.set(vs);
		this.world.position.set(this.view.x, this.view.y);
		const k = this.persp ? 1 : vs;
		this.haloBlur.strength = 10 * k;
		this.neonBlur.strength = 12 * k;
		this.popHaloBlur.strength = 14 * vs;
		this.overBlur.strength = 10 * vs;
		this.bgBlur.strength = this.spec.background.blur * vs;
		this.state = this.stateAt(t);
		this.boxes = {}; // what is on screen now and where (cam-local master px {x0, y0, x1, y1}): the on-canvas handles use it
		this.drawCamera(t);
		this.drawBack(t);
		this.drawSlot(t);
		{
			const G = this.G;
			this.boxes.slot = {
				x0: G.SLOT_X,
				y0: G.SLOT_Y,
				x1: G.SLOT_X + G.SLOT_W,
				y1: G.SLOT_Y + G.SLOT_H,
			};
		}
		drawHud(this, t);
		this.drawOver(t);
		this.drawShow(t);
		drawHudFrame(this);
		this.drawCharacters(t);
		this.fx.render(t);
		this.drawPost(t);
		const hidden = this.layer ? this.applyLayer(this.layer) : [];
		this.app.render();
		for (const node of hidden) node.visible = true;
	}

	/** Which spin is on screen and what it is doing. */
	stateAt(t) {
		const P = this.plan;
		let i = -1;
		for (let k = 0; k < P.spins.length; k++) if (t >= P.spins[k].t0) i = k;
		if (i < 0)
			return {
				kind: "idle",
				grid: P.initial,
				rows: P.initial.map((c) => c.length),
			};
		const s = P.spins[i],
			next = P.spins[i + 1];
		if (t < s.tLand) return { kind: "move", s, i };
		const end = next ? next.t0 : Infinity,
			fade = next ? 1 - clamp((t - (end - 0.2)) / 0.2, 0, 1) : 1;
		return {
			kind: "land",
			s,
			i,
			a: clamp((t - s.tLand) / 0.12, 0, 1) * fade,
			lt: t - s.tLand,
		};
	}

	drawCamera(t) {
		const sp = this.spec,
			P = this.plan,
			cam = sp.camera;
		let z = 1 + (cam.zoom * t) / Math.max(1, P.dur),
			sx = 0,
			sy = 0,
			fx = 0,
			fy = 0;
		const kick = (t0, amt) => {
			const u = t - t0;
			return u >= 0
				? amt *
						Math.exp(-u * 5) *
						Math.sin((Math.min(1, u / 0.08) * Math.PI) / 2)
				: 0;
		};
		for (const s of P.spins)
			if (s.win.size) {
				z += kick(s.tLand, cam.punch);
				const u = t - s.tLand;
				if (u >= 0 && u < 0.5) {
					const a = cam.shake * 10 * (1 - u / 0.5);
					sx += (hash(Math.floor(t * 30), 1, 2) - 0.5) * 2 * a;
					sy += (hash(Math.floor(t * 30), 3, 4) - 0.5) * 2 * a;
				}
			}
		if (P.show) {
			z += kick(P.show.t0, cam.punch * 0.8);
			const u = t - P.show.t0;
			if (u >= 0 && u < 0.8) {
				const a = cam.shake * 22 * (1 - u / 0.8);
				sx += (hash(Math.floor(t * 30), 5, 6) - 0.5) * 2 * a;
				sy += (hash(Math.floor(t * 30), 7, 8) - 0.5) * 2 * a;
			}
		}
		const st = this.state;
		if (cam.focusWin && st.kind === "land" && st.s.win.size) {
			const G = this.layout();
			let cx = 0,
				cy = 0,
				n = 0;
			for (const kk of st.s.win) {
				const c = kk >> 4,
					r = kk & 15;
				cx += this.colX(c);
				cy += this.rowY(r, st.s.rows[c], c);
				n++;
			}
			const u =
				soft(st.lt / 0.5) *
				st.a *
				(P.show && t >= P.show.t0 ? 1 - clamp((t - P.show.t0) / 0.4, 0, 1) : 1);
			fx = (cx / n - 960) * 0.3 * u;
			fy = (cy / n - 960) * 0.3 * u;
			z += 0.08 * u;
		}
		this.cam.pivot.set(960 + fx, 960 + fy);
		this.cam.position.set(960 + sx, 960 + sy);
		this.cam.scale.set(z);
	}

	drawBack(t) {
		const sp = this.spec,
			B = sp.background,
			tex = this.bg.texture;
		this.bgFill.clear();
		if (!this.transparent) this.bgFill.rect(0, 0, S, S).fill(hex(B.color));
		this.bg.visible = !this.transparent && tex !== Texture.EMPTY;
		if (this.bg.visible) {
			const V = this.V,
				k =
					Math.max(V.w / tex.width, V.h / tex.height) *
					1.08 *
					(B.animate ? 1 + (0.04 * t) / Math.max(1, this.plan.dur) : 1);
			this.bg.scale.set(k);
			this.bg.position.set(
				V.cx + (B.animate ? 12 * Math.sin(t * 0.3) : 0),
				V.cy,
			);
			this.bg.filters = B.blur > 0 ? [this.bgBlur] : null;
		}
		this.bgDim.clear();
		if (B.dim > 0 && !this.transparent)
			this.bgDim
				.rect(-200, -200, S + 400, S + 400)
				.fill({ color: 0x000000, alpha: B.dim });
		const A = this.ambientP;
		A.begin();
		if (B.animate && B.ambient !== "none") this.drawAmbient(t, A, B.ambient);
		A.end();
		this.drawHeader(t);
	}

	/** The logo the spec picks (logo.file), else the catalog's. */
	logoTex() {
		const g = this.game,
			id = this.spec && this.spec.logo && this.spec.logo.file;
		return (id && g.tex.logos && g.tex.logos[id]) || g.tex.logo;
	}

	/** The game logo and header art: over the frame top in tall formats, beside or above the slot in wide ones. */
	drawHeader(t) {
		const sp = this.spec,
			G = this.layout(),
			V = this.V,
			LY = sp.look.layout,
			L = this.logoTop,
			HP = this.headerP;
		HP.begin();
		const has = L.texture !== Texture.EMPTY,
			lt = L.texture;
		L.visible = false;
		if (G.header) {
			const roof = Math.max(0, G.WIN_Y - G.SLOT_Y),
				room = G.WIN_Y - V.y0;
			if (has) {
				const kk = Math.min(
						(0.8 * V.w) / lt.width,
						Math.max(0.3 * room, 0.42 * room - 0.2 * roof) / lt.height,
					),
					lh = lt.height * kk;
				// The logo may sit over a frame's own top bar, as in many games, but
				// never over the reel window (it hid the top symbols where the bar is
				// thin), and a drawn panel has no bar for it: there it stands clear.
				const over =
					sp.frame.kind === "asset"
						? Math.min(lh * 0.22, Math.max(0, roof * 0.9))
						: -lh * 0.06;
				L.visible = true;
				L.scale.set(kk);
				L.position.set(V.cx, G.WIN_Y - roof + over - lh * 0.5);
				this.logoBox = { y: L.position.y, h: lh };
			} else this.logoBox = { y: G.WIN_Y - roof - room * 0.25, h: room * 0.3 };
			// header characters stand behind the logo and the frame top
			const ids = LY.headerCharacters.filter((id) => this.game.tex.chars[id]),
				n = ids.length;
			const bottom = this.logoBox.y + this.logoBox.h * 0.25,
				hh = Math.max(40, (bottom - V.y0) * 0.95),
				PH = this.placeOf("header");
			let hb = null;
			ids.forEach((id, i) => {
				const tex = this.game.tex.chars[id],
					s = HP.take();
				s.texture = tex;
				s.anchor.set(0.5, 1);
				const kk =
						Math.min(hh / tex.height, ((V.w / n) * 1.25) / tex.width) *
						PH.scale,
					x =
						(n === 1 ? V.x0 + 0.8 * V.w : V.x0 + (V.w * (i + 0.5)) / n) + PH.dx,
					y = bottom + PH.dy;
				s.scale.set(kk);
				s.position.set(x, y + 4 * Math.sin(t * 1.6 + i * 1.3));
				hb = this.unionBox(hb, {
					x0: x - (tex.width * kk) / 2,
					y0: y - tex.height * kk,
					x1: x + (tex.width * kk) / 2,
					y1: y,
				});
			});
			if (hb) this.boxes.header = hb;
		} else if (
			(has && (G.wide ? LY.landscape.logo !== "none" : false)) ||
			(has && sp.logo.show)
		) {
			const where = G.wide ? LY.landscape.logo : "top";
			if (where === "top" || where === "none") {
				const room = G.SLOT_Y - V.y0,
					kk = Math.min(
						(0.42 * V.w) / lt.width,
						Math.max(0.13 * V.h, room * 0.8) / lt.height,
					);
				L.visible = true;
				L.scale.set(kk);
				L.position.set(
					G.SLOT_X + G.SLOT_W / 2,
					Math.max(
						V.y0 + lt.height * kk * 0.55,
						G.SLOT_Y - lt.height * kk * 0.3,
					),
				);
			} else {
				const side =
						where === "left" ? [V.x0, G.SLOT_X] : [G.SLOT_X + G.SLOT_W, V.x1],
					w = side[1] - side[0];
				const kk = Math.min(
					(0.85 * Math.max(w, 0.16 * V.w)) / lt.width,
					(0.3 * V.h) / lt.height,
				);
				L.visible = true;
				L.scale.set(kk);
				L.position.set((side[0] + side[1]) / 2, V.y0 + 0.24 * V.h);
			}
		}
		// the owner's move / resize of the logo (spec.place.logo), around its centre
		if (L.visible) {
			const PL = this.placeOf("logo"),
				kk = L.scale.x * PL.scale,
				x = L.position.x + PL.dx,
				y = L.position.y + PL.dy;
			L.scale.set(kk);
			L.position.set(x, y);
			this.boxes.logo = {
				x0: x - (lt.width * kk) / 2,
				y0: y - (lt.height * kk) / 2,
				x1: x + (lt.width * kk) / 2,
				y1: y + (lt.height * kk) / 2,
			};
		}
		HP.end();
	}
	unionBox(a, b) {
		return !a
			? b
			: {
					x0: Math.min(a.x0, b.x0),
					y0: Math.min(a.y0, b.y0),
					x1: Math.max(a.x1, b.x1),
					y1: Math.max(a.y1, b.y1),
				};
	}

	drawAmbient(t, A, kind) {
		const T0 = this.T0,
			parts = this.parts,
			glow = hex(this.spec.colors.glow);
		const dot = (tex, x, y, size, tint, a, rot = 0) => {
			if (a <= 0.01) return;
			const s = A.take();
			s.texture = tex;
			s.position.set(x, y);
			s.scale.set(size / tex.width);
			s.tint = tint;
			s.alpha = a;
			s.rotation = rot;
		};
		if (kind === "storm") {
			for (const [x, y, r, col, per, ph] of [
				[480, 520, 620, 0x3ce6dc, 4.2, 0],
				[1450, 420, 560, 0x8c64ff, 5.3, 1.7],
				[960, 700, 700, 0x46b4ff, 6.1, 3.1],
			])
				dot(
					T0.radial,
					x,
					y,
					2 * r,
					col,
					0.07 + 0.09 * (0.5 + 0.5 * Math.sin((t * 2 * Math.PI) / per + ph)),
				);
			parts
				.slice(0, 45)
				.forEach((p) =>
					dot(
						T0.dot,
						p.x,
						p.y * 0.55,
						6 + 10 * p.s,
						0xdcfaff,
						Math.max(0, Math.sin(p.ph + t * p.sp)) ** 3 * 0.85,
					),
				);
		} else if (kind === "embers") {
			parts.slice(0, 55).forEach((p) => {
				const u = ((t + p.ph) % p.P) / p.P;
				dot(
					T0.dot,
					p.x + p.dx * u + 18 * Math.sin(u * 9 + p.ph),
					S + 40 - u * (900 + 500 * p.s),
					8 + 14 * p.s,
					u < 0.5 ? 0xffb040 : 0xff5a1e,
					Math.sin(Math.PI * u) * 0.9,
				);
			});
			dot(
				T0.radial,
				960,
				S + 100,
				2400,
				0xff3c00,
				0.18 + 0.05 * Math.sin(t * 3.1),
			);
		} else if (kind === "glitter") {
			parts.forEach((p) =>
				dot(
					T0.glint,
					p.x,
					p.y,
					30 + 60 * p.s,
					0xffe39a,
					Math.max(0, Math.sin(p.ph + t * p.sp)) ** 6 * 0.95,
					p.ph,
				),
			);
			dot(T0.radial, 960, 760, 1900, glow, 0.1 + 0.05 * Math.sin(t * 1.7));
		} else if (kind === "bubbles") {
			for (let i = 0; i < 3; i++) {
				const s = A.take();
				s.texture = T0.band;
				s.position.set(400 + i * 560 + 60 * Math.sin(t * 0.6 + i), 500);
				s.scale.set(260 / 64, 1900 / 256);
				s.rotation = 0.28 + 0.04 * Math.sin(t * 0.5 + i);
				s.alpha = 0.1 + 0.04 * Math.sin(t * 1.3 + i);
				s.tint = 0xcff6ff;
			}
			parts.slice(0, 40).forEach((p) => {
				const u = ((t * 0.6 + p.ph) % p.P) / p.P;
				dot(
					T0.bubble,
					p.x + 22 * Math.sin(u * 14 + p.ph),
					S + 50 - u * (S + 120),
					14 + 40 * p.s,
					0xffffff,
					0.75 * Math.min(1, u * 6) * (1 - u * 0.4),
				);
			});
		} else if (kind === "candy") {
			parts.forEach((p) =>
				dot(
					T0.glint,
					p.x,
					p.y,
					24 + 40 * p.s,
					p.s > 0.6 ? 0xffd6f2 : 0xffffff,
					Math.max(0, Math.sin(p.ph + t * p.sp)) ** 5 * 0.9,
					p.ph,
				),
			);
			for (const [x, y, r, col, per] of [
				[400, 600, 700, 0xff7ad9, 5],
				[1500, 500, 640, 0x8ad4ff, 6.3],
			])
				dot(
					T0.radial,
					x,
					y,
					2 * r,
					col,
					0.08 + 0.06 * Math.sin((t * 2 * Math.PI) / per),
				);
		} else if (kind === "torches") {
			for (const x of [260, 1660])
				dot(
					T0.radial,
					x,
					900,
					900,
					0xff9a2a,
					0.22 + 0.08 * Math.sin(t * 9.1 + x) + 0.05 * Math.sin(t * 13.7),
				);
			parts.slice(0, 35).forEach((p) => {
				const u = ((t * 0.25 + p.ph) % p.P) / p.P;
				dot(
					T0.dot,
					p.x,
					p.y - u * 200,
					4 + 6 * p.s,
					0xffd9a0,
					Math.sin(Math.PI * u) * 0.5,
				);
			});
		} else if (kind === "cash") {
			parts.slice(0, 26).forEach((p) => {
				const u = ((t * 0.5 + p.ph) % p.P) / p.P,
					s = A.take();
				s.texture = T0.note;
				s.position.set(p.x + 60 * Math.sin(u * 6 + p.ph), -80 + u * (S + 160));
				s.scale.set(
					0.6 + 0.8 * p.s,
					(0.6 + 0.8 * p.s) * Math.abs(Math.cos(t * p.sp + p.ph)),
				);
				s.rotation = p.ph + t * 0.8;
				s.alpha = 0.55;
				s.blendMode = "normal";
			});
		} else if (kind === "stars") {
			parts.forEach((p) =>
				dot(
					T0.dot,
					p.x,
					p.y,
					4 + 8 * p.s,
					0xe8dcff,
					Math.max(0, Math.sin(p.ph + t * p.sp)) ** 3 * 0.9,
				),
			);
			for (const [x, y, r, col, per] of [
				[1500, 300, 800, 0xb46aff, 7],
				[300, 1500, 700, 0xff6ad0, 6],
			])
				dot(
					T0.radial,
					x,
					y,
					2 * r,
					col,
					0.08 + 0.05 * Math.sin((t * 2 * Math.PI) / per),
				);
		} else if (kind === "hearts") {
			parts.slice(0, 40).forEach((p) => {
				const u = ((t * 0.4 + p.ph) % p.P) / p.P;
				dot(
					T0.heart,
					p.x + 30 * Math.sin(u * 7 + p.ph),
					S + 40 - u * (S + 100),
					16 + 22 * p.s,
					0xffa8d8,
					Math.sin(Math.PI * u) * 0.55,
					0.3 * Math.sin(u * 5),
				);
			});
		} else if (kind === "murk") {
			for (let i = 0; i < 4; i++) {
				const s = A.take();
				s.texture = T0.band;
				s.position.set(250 + i * 480 + 50 * Math.sin(t * 0.4 + i), 420);
				s.scale.set(220 / 64, 1700 / 256);
				s.rotation = -0.3 + 0.05 * Math.sin(t * 0.45 + i);
				s.alpha = 0.07 + 0.04 * Math.sin(t * 2.3 + i * 1.7);
				s.tint = 0xb8ff6a;
			}
			parts.slice(0, 40).forEach((p) => {
				const u = ((t * 0.35 + p.ph) % p.P) / p.P;
				dot(
					T0.dot,
					p.x + p.dx * u,
					p.y - u * 260,
					5 + 9 * p.s,
					0xc8ff7a,
					Math.sin(Math.PI * u) * 0.7,
				);
			});
		} else if (kind === "lanterns") {
			parts.slice(0, 22).forEach((p) => {
				const u = ((t * 0.18 + p.ph) % p.P) / p.P,
					x = p.x + 30 * Math.sin(u * 4 + p.ph),
					y = S + 80 - u * (S + 200),
					a = Math.sin(Math.PI * u);
				dot(T0.radial, x, y, 70 + 70 * p.s, 0xff5a1e, 0.35 * a);
				dot(T0.dot, x, y, 22 + 18 * p.s, 0xffd27a, 0.8 * a);
			});
			dot(T0.radial, 960, 600, 2000, 0xff2a10, 0.08 + 0.04 * Math.sin(t * 1.3));
		}
	}

	// --------------------------------------------------------- the slot ---
	drawSlot(t) {
		const G = this.layout(),
			fr = this.game.cat.frame,
			sp = this.spec;
		if (this.frontSpr.visible) {
			this.frontSpr.position.set(G.FR.x, G.FR.y);
			this.frontSpr.width = G.FR.w;
			this.frontSpr.height = G.FR.h;
		}
		if (this.backSpr.visible) {
			this.backSpr.position.set(G.FR.x, G.FR.y);
			this.backSpr.width = G.FR.w;
			this.backSpr.height = G.FR.h;
		}
		this.maskG.clear();
		if (G.shaped)
			for (let c = 0; c < G.cols; c++) {
				const n = this.spec.grid.reelRows[c];
				this.maskG.rect(
					G.reels[c][0],
					this.colTop(c, n),
					this.cellW(c),
					n * this.cellH(n),
				);
			}
		else this.maskG.rect(G.WIN_X, G.WIN_Y, G.WIN_W, G.WIN_H);
		this.maskG.fill(0xffffff);
		this.maskG.visible = !this.persp;
		this.drawReels(t);
		this.drawTopReel(t);
		if (this.persp) this.warpReels();
	}

	/** Winning cells for this instant: { cells:Set, a, start, s } or null. */
	winInfo(t) {
		const st = this.state;
		if (st.kind !== "land" || !st.s.win.size || st.a <= 0) return null;
		return { cells: st.s.win, a: st.a, start: st.s.tLand, s: st.s };
	}

	// reel motion ----------------------------------------------------------
	spinCol(oldG, newG, strip, c, T0, stop, t, out, rows, open = 0) {
		const G = this.G,
			CH = this.cellH(rows),
			oldN = oldG[c].length,
			dur = Math.max(0.05, stop - T0);
		const M = Math.max(3, Math.round(16 * dur) - rows),
			Dtot = rows + M;
		let D = 0,
			blur = false,
			extra = 0;
		if (t > T0 && t < stop) {
			const u = (t - T0) / dur;
			D = Dtot * (u < 0.1 ? (u * u) / 0.2 : 0.05 + ((u - 0.1) * 0.95) / 0.9);
			blur = u > 0.06 && u < 0.96;
		} else if (t >= stop) {
			D = Dtot;
			const v = (t - stop) / 0.2;
			if (v < 1)
				extra = 0.18 * this.spec.reels.bounce * Math.sin(Math.PI * v) * (1 - v);
		}
		const off = D + extra - Dtot;
		const k0 = Math.max(0, Math.floor(-off) - 1),
			k1 = Math.min(rows + M + oldN - 1, Math.ceil(rows - off) + 1);
		for (let k = k0; k <= k1; k++) {
			const id =
				k < rows
					? newG[c][k]
					: k < rows + M
						? strip[(k - rows) % strip.length]
						: oldG[c][Math.round(((k - rows - M) * oldN) / rows)];
			if (!id) continue;
			const top = this.colTop(c, rows),
				y = top + (k + 0.5 + off) * CH;
			if (y < top + (open - 0.5) * CH) continue;
			out.push({
				id,
				c,
				r: k,
				rows,
				x: this.colX(c),
				y,
				blur,
				tStop: k < rows && t >= stop ? stop : null,
			});
		}
	}
	dropCol(oldG, newG, c, T0, len, t, out, rows, gone) {
		const G = this.G,
			cols = this.spec.grid.cols,
			CH = this.cellH(rows),
			oldN = oldG[c].length,
			OH = this.cellH(oldN);
		const colDelay = Math.min(
				this.spec.reels.stagger * 0.6,
				(len * 0.35) / Math.max(1, cols - 1),
			),
			base = len - colDelay * (cols - 1);
		const OUT = base * 0.3,
			GAP = base * 0.12,
			ROWD = Math.min(0.04, (base * 0.25) / Math.max(1, rows)),
			IN = Math.max(0.08, base - OUT - GAP - ROWD * (rows - 1));
		const outStart = T0 + c * colDelay;
		for (let r = 0; r < oldN; r++) {
			if (!oldG[c][r] || (gone && gone.has(K(c, r)))) continue;
			const y = this.colTop(c, oldN) + (r + 0.5) * OH;
			if (t < outStart)
				out.push({ id: oldG[c][r], c, r, rows: oldN, x: this.colX(c), y });
			else {
				const u = (t - outStart) / OUT;
				if (u < 1)
					out.push({
						id: oldG[c][r],
						c,
						r,
						rows: oldN,
						x: this.colX(c),
						y: y + (G.WIN_H + CH) * u * u,
					});
			}
		}
		for (let r = 0; r < rows; r++) {
			if (!newG[c][r]) continue;
			const inStart = outStart + OUT + GAP + (rows - 1 - r) * ROWD,
				y1 = this.colTop(c, rows) + (r + 0.5) * CH;
			if (t < inStart) continue;
			const u = (t - inStart) / IN;
			let y;
			if (u < 1) {
				const y0 = y1 - G.WIN_H - CH * 0.6;
				y = y0 + (y1 - y0) * u * u;
			} else {
				const v = (t - inStart - IN) / 0.12;
				y =
					v < 1
						? y1 -
							CH *
								0.07 *
								this.spec.reels.bounce *
								Math.sin(Math.PI * v) *
								(1 - v)
						: y1;
			}
			out.push({
				id: newG[c][r],
				c,
				r,
				rows,
				x: this.colX(c),
				y,
				tStop: u >= 1 ? inStart + IN : null,
			});
		}
	}
	sprites(t, f) {
		const st = this.state,
			P = this.plan,
			G = this.G,
			cols = this.spec.grid.cols,
			out = [];
		const still = (g, win) => {
			for (let c = 0; c < cols; c++)
				for (let r = 0; r < g[c].length; r++) {
					const id = g[c][r];
					if (id)
						out.push({
							id,
							c,
							r,
							rows: g[c].length,
							x: this.colX(c),
							y: this.rowY(r, g[c].length, c),
							win: !!(win && win.has(K(c, r))),
						});
				}
		};
		if (st.kind === "idle") {
			still(P.initial);
			return out;
		}
		const s = st.s,
			prev = st.i > 0 ? P.spins[st.i - 1] : null,
			mode = this.spec.reels.mode;
		if (st.kind === "move" && s.respin) {
			this.respinCells(s, t, out);
			return out;
		}
		if (st.kind === "move" && s.fall) {
			this.cascadeCols(s, t, out);
			return out;
		}
		if (st.kind === "move") {
			const from = s.from,
				to = s.pre || s.grid,
				gone = prev && prev.burst ? prev.win : null;
			if (mode === "tumble" || mode === "cluster")
				for (let c = 0; c < cols; c++)
					this.dropCol(
						from,
						to,
						c,
						s.t0,
						s.tLand - s.t0,
						t,
						out,
						to[c].length,
						gone,
					);
			else {
				const stag = this.spec.reels.stagger;
				for (let c = 0; c < cols; c++) {
					const stop = Math.max(s.t0 + 0.25, s.tLand - (cols - 1 - c) * stag);
					this.spinCol(
						gone
							? from.map((col, cc) =>
									col.map((id, r) => (gone.has(K(cc, r)) ? null : id)),
								)
							: from,
						to,
						s.strips[c],
						c,
						s.t0,
						stop,
						t,
						out,
						to[c].length,
						s.open[c],
					);
				}
			}
			return out;
		}
		// landed
		if (s.expand.length) {
			for (let c = 0; c < cols; c++)
				for (let r = 0; r < s.grid[c].length; r++) {
					const e = this.expandState(s, c, r, t),
						id = e.on ? e.symbol : (s.pre || s.grid)[c][r];
					if (id)
						out.push({
							id,
							c,
							r,
							rows: s.grid[c].length,
							x: this.colX(c),
							y: this.rowY(r, s.grid[c].length, c),
							win:
								e.on ||
								(f && f.cells.has(K(c, r)) && !s.expand.some((x) => x.c === c)),
						});
				}
		} else still(s.grid, f && f.cells);
		if (s.respin && this.spec.respin.blank)
			for (let c = 0; c < cols; c++)
				for (let r = 0; r < s.grid[c].length; r++)
					if (!s.grid[c][r])
						out.push({
							id: this.spec.respin.blank,
							c,
							r,
							rows: s.grid[c].length,
							x: this.colX(c),
							y: this.rowY(r, s.grid[c].length, c),
							blank: true,
							tStop: s.t0 - 10,
						});
		for (const o of out)
			if (o.tStop == null)
				o.tStop = s.respin
					? (s.round.coins.get(K(o.c, o.r)) || {}).t === "old"
						? s.t0 - 10
						: this.cellStop(s, o.c, o.r)
					: this.colStop(s, o.c);
		if (s.burst) {
			const tb = s.tHoldEnd - 0.32;
			if (t >= tb)
				for (const o of out)
					if (s.win.has(K(o.c, o.r))) o.boom = clamp((t - tb) / 0.3, 0, 1);
		}
		return out.filter((o) => !(o.boom >= 1));
	}
	/** Hold-and-win respin: every unlocked cell spins on its own and stops in turn, left to right. */
	cellStop(s, c, r) {
		const cols = this.spec.grid.cols,
			rows = s.grid[c].length,
			n = cols * rows,
			idx = c * rows + r,
			span = Math.max(0.1, s.tLand - s.t0 - 0.3);
		return s.t0 + 0.3 + (span * idx) / Math.max(1, n - 1);
	}
	respinCells(s, t, out) {
		const cols = this.spec.grid.cols,
			ids = [...new Set([...s.round.coins.values()].map((v) => v.id))];
		for (let c = 0; c < cols; c++)
			for (let r = 0; r < s.grid[c].length; r++) {
				const rows = s.grid[c].length,
					x = this.colX(c),
					y = this.rowY(r, rows, c),
					info = s.round.coins.get(K(c, r));
				if (info && info.t === "old") {
					out.push({ id: info.id, c, r, rows, x, y, tStop: s.t0 - 10 });
					continue;
				}
				const stop = this.cellStop(s, c, r);
				if (t < stop) {
					if (t > s.t0 + 0.05) {
						const h = hash(Math.floor(t * 16), c * 7 + 1, r * 13 + 3);
						if (h < 0.22 && ids.length)
							out.push({
								id: ids[Math.floor(h * 97) % ids.length],
								c,
								r,
								rows,
								x,
								y,
								blur: true,
								cellBlur: true,
							});
					}
					continue;
				}
				const id = s.grid[c][r] || this.spec.respin.blank;
				if (!id) continue;
				if (!s.grid[c][r]) {
					out.push({ id, c, r, rows, x, y, blank: true });
					continue;
				}
				const u = clamp((t - stop) / 0.14, 0, 1),
					CH = this.cellH(rows);
				out.push({
					id,
					c,
					r,
					rows,
					x,
					y:
						y -
						CH * 0.22 * (1 - u) * (1 - u) +
						(u >= 1
							? CH *
								0.04 *
								Math.sin(Math.PI * clamp((t - stop - 0.14) / 0.12, 0, 1))
							: 0),
					tStop: stop,
				});
			}
	}
	/** Tumble: survivors fall into the gaps, the gaps refill from above. */
	cascadeCols(s, t, out) {
		const dur = Math.max(0.2, s.tLand - s.t0);
		for (const f of s.fall) {
			const rows = s.grid[f.c].length,
				y1 = this.rowY(f.to, rows, f.c),
				CH = this.cellH(rows),
				id = f.fresh ? s.grid[f.c][f.to] : f.id;
			if (!id) continue;
			const y0 = this.colTop(f.c, rows) + (f.from + 0.5) * CH;
			if (f.from === f.to && !f.fresh) {
				out.push({ id, c: f.c, r: f.to, rows, x: this.colX(f.c), y: y1 });
				continue;
			}
			const st =
					s.t0 + f.c * Math.min(0.04, dur * 0.06) + (f.fresh ? dur * 0.18 : 0),
				len = Math.max(0.12, dur * 0.62 - f.c * 0.02);
			if (t < st) {
				if (!f.fresh)
					out.push({ id, c: f.c, r: f.to, rows, x: this.colX(f.c), y: y0 });
				continue;
			}
			const u = clamp((t - st) / len, 0, 1);
			let y = y0 + (y1 - y0) * u * u;
			if (u >= 1) {
				const v = (t - st - len) / 0.12;
				if (v < 1)
					y =
						y1 -
						CH *
							0.06 *
							this.spec.reels.bounce *
							Math.sin(Math.PI * v) *
							(1 - v);
			}
			out.push({
				id,
				c: f.c,
				r: f.to,
				rows,
				x: this.colX(f.c),
				y,
				tStop: u >= 1 ? st + len : null,
			});
		}
	}
	/** When reel c stopped for spin s. */
	colStop(s, c) {
		const m = this.spec.reels.mode;
		if (m === "tumble" || m === "cluster" || s.fall) return s.tLand - 0.05;
		return Math.max(
			s.t0 + 0.25,
			s.tLand - (this.spec.grid.cols - 1 - c) * this.spec.reels.stagger,
		);
	}
	/** Texture, scale and anchor of a symbol now: its provider animation (lined up by the core box) or the still. */
	symLook(o, z, k, t, a, start) {
		const pa = this.pickAnim(o, t, a, start);
		if (pa) {
			const A = pa.an,
				coreL = Math.max(A.core[2], A.core[3]),
				Lst = k * Math.max(z.s.w, z.s.h);
			if (coreL >= 0.6 * Lst)
				return {
					tex: this.animFrame(A, pa.lt, pa.loop),
					kk: Lst / coreL,
					ax: (A.core[0] + A.core[2] / 2) / A.w,
					ay: (A.core[1] + A.core[3] / 2) / A.h,
					anim: true,
				};
		}
		return { tex: z.s.tex, kk: k, ax: 0.5, ay: 0.5, anim: false };
	}
	/** The provider animation a symbol plays now, if any: { an, lt, loop }. */
	pickAnim(o, t, a, start) {
		const SA = this.spec.symbols.animated,
			m = this.symAnims[o.id];
		if (!m || o.blur) return null;
		const get = (st) => {
			const id = m[st];
			return id && this.game.anims[id] ? this.game.anims[id] : null;
		};
		if (o.win && a > 0 && SA.win) {
			const A = get(SA.winState) || get("win") || get("loop");
			if (A) return { an: A, lt: t - start, loop: true };
		}
		if (o.tStop != null && SA.land !== "none") {
			const tier = this.game.sym[o.id] && this.game.sym[o.id].tier;
			if (
				SA.land === "all" ||
				/wild|scatter|bonus|special|multiplier/.test(tier || "")
			) {
				const A = get("land");
				if (A && t - o.tStop < A.duration / 1000)
					return { an: A, lt: t - o.tStop, loop: false };
			}
		}
		if (SA.idle) {
			const A = get("idle");
			if (A) return { an: A, lt: t + hash(o.c, o.r, 5) * 3, loop: true };
		}
		return null;
	}
	expandState(s, c, r, t) {
		const e = s.expand.find((x) => x.c === c);
		if (!e) return { on: false, band: -1 };
		const k = s.expand.indexOf(e),
			te = s.tLand + 0.1 + k * 0.35,
			p = (t - te) / 0.45,
			rows = s.grid[c].length;
		return { on: p * rows > r + 0.35 || e.r0 === r, band: p, symbol: e.symbol };
	}

	drawReels(t) {
		const G = this.G,
			sp = this.spec,
			H = sp.highlight,
			style = H.style,
			T0 = this.T0,
			f = this.winInfo(t),
			c1 = hex(H.color),
			c2 = hex(H.color2);
		const pools = [
			this.underP,
			this.symP,
			this.haloP,
			this.symAddP,
			this.sparkP,
			this.labelP,
		];
		pools.forEach((p) => p.begin());
		const ng = this.neonG.clear(),
			ngg = this.neonGlowG.clear(),
			fg = this.flashG.clear(),
			sg = this.shadeG.clear(),
			lg = this.lockG.clear();
		this.pops = [];
		const st = this.state,
			rowsOf = (c) =>
				st.kind === "idle"
					? this.plan.initial[c].length
					: (st.s.pre || st.s.grid)[c].length;
		// locked rows (Highrise): boarded-up plates
		const openOf = (c) =>
			st.kind === "idle"
				? this.plan.initial[c].findIndex((x) => x !== null)
				: st.s.open[c];
		for (let c = 0; c < G.cols; c++) {
			const o = Math.max(0, openOf(c)),
				rows = rowsOf(c);
			if (!o) continue;
			const x = G.reels[c][0],
				w = this.cellW(c),
				ch = this.cellH(rows);
			for (let r = 0; r < o; r++) {
				const y = this.colTop(c, rows) + r * ch,
					m = Math.min(w, ch);
				lg.roundRect(x + 4, y + 4, w - 8, ch - 8, 10)
					.fill({ color: 0x2a2f38, alpha: 0.92 })
					.stroke({ width: 3, color: 0x0d0f12, alpha: 0.9 });
				lg.roundRect(x + 8, y + 8, w - 16, ch * 0.22, 6).fill({
					color: 0xffffff,
					alpha: 0.06,
				});
				for (let k = -2; k < 7; k++) {
					const sx = x + 8 + k * m * 0.22;
					lg.poly([
						sx,
						y + ch * 0.62,
						sx + m * 0.11,
						y + ch * 0.62,
						sx + m * 0.11 + ch * 0.16,
						y + ch * 0.78,
						sx + ch * 0.16,
						y + ch * 0.78,
					]).fill({ color: 0xf2b01e, alpha: 0.75 });
				}
				lg.rect(x + 4, y + ch * 0.6, w - 8, 3).fill({
					color: 0x000000,
					alpha: 0.5,
				});
				lg.rect(x + 4, y + ch * 0.79, w - 8, 3).fill({
					color: 0x000000,
					alpha: 0.5,
				});
				for (const bx of [x + 16, x + w - 16])
					for (const by of [y + 16, y + ch - 16])
						lg.circle(bx, by, 5).fill({ color: 0x8a919c, alpha: 0.9 });
			}
		}
		const a = f ? f.a : 0,
			start = f ? f.start : 0;
		// hold-and-win round: the board goes dark (empty cells), fading in on the first respin
		const bg = this.boardG.clear(),
			RS = this.respinState(t);
		if (RS) {
			const col = hex(this.spec.respin.board);
			for (let c = 0; c < G.cols; c++) {
				const rows = rowsOf(c),
					ch = this.cellH(rows),
					w = this.cellW(c);
				for (let r = 0; r < rows; r++) {
					const x = G.reels[c][0],
						y = this.colTop(c, rows) + r * ch,
						m = Math.min(w, ch) * 0.05;
					bg.roundRect(x + m, y + m, w - 2 * m, ch - 2 * m, m * 1.6)
						.fill({ color: col, alpha: 0.9 * RS.a })
						.stroke({
							width: Math.max(2, m * 0.5),
							color: hex(H.color),
							alpha: 0.35 * RS.a,
						});
				}
			}
		}
		// spot multipliers (Sugar Rush): marked cells under the symbols
		const MK = this.marksAt(t);
		if (MK)
			for (const [kk, n] of MK) {
				const c = kk >> 4,
					r = kk & 15;
				if (c >= G.cols || r >= rowsOf(c)) continue;
				const rows = rowsOf(c),
					ch = this.cellH(rows),
					w = this.cellW(c),
					x = G.reels[c][0],
					y = this.colTop(c, rows) + r * ch,
					m = Math.min(w, ch) * 0.04;
				bg.roundRect(x + m, y + m, w - 2 * m, ch - 2 * m, m * 3)
					.fill({ color: hex(H.color), alpha: n >= 2 ? 0.55 : 0.32 })
					.stroke({ width: m * 0.9, color: hex(H.color2), alpha: 0.8 });
			}
		// dim the cells that did not win
		if (f && H.dimOthers > 0) {
			for (let c = 0; c < G.cols; c++) {
				const rows = rowsOf(c),
					ch = this.cellH(rows);
				for (let r = st.s.open[c]; r < rows; r++)
					if (!f.cells.has(K(c, r)) && !st.s.expand.some((e) => e.c === c))
						sg.rect(
							G.reels[c][0],
							this.colTop(c, rows) + r * ch,
							this.cellW(c),
							ch,
						).fill({ color: 0x000000, alpha: H.dimOthers * a });
			}
		}
		// under the symbols: the game's win cell look
		if (f && style !== "none") {
			for (const kk of f.cells) {
				const c = kk >> 4,
					r = kk & 15,
					rows = rowsOf(c),
					ch = this.cellH(rows),
					x = G.reels[c][0],
					y = this.colTop(c, rows) + r * ch,
					w = this.cellW(c),
					cx = x + w / 2,
					cy = y + ch / 2,
					m = Math.min(w, ch);
				if (style === "neon") {
					const pu = pulse(t, start, 1.6),
						sc = 1 + 0.05 * pu,
						ww = (w - m * 0.14) * sc,
						hh = (ch - m * 0.14) * sc;
					ngg.rect(cx - ww / 2, cy - hh / 2, ww, hh).stroke({
						width: m * 0.16,
						color: c1,
						alpha: 0.9 * a * (0.75 + 0.25 * pu),
					});
					ng.rect(cx - ww / 2, cy - hh / 2, ww, hh).stroke({
						width: m * 0.08,
						color: c1,
						alpha: 0.85 * a,
					});
					ng.rect(cx - ww / 2, cy - hh / 2, ww, hh).stroke({
						width: m * 0.025,
						color: c2,
						alpha: 0.8 * a,
					});
				} else if (style === "frame") {
					const fl = Math.max(0, 1 - (t - start) / 0.35),
						p = pulse(t, start),
						ins = m * 0.03;
					if (fl > 0)
						fg.rect(x + ins, y + ins, w - 2 * ins, ch - 2 * ins).fill({
							color: 0xfffae6,
							alpha: 0.6 * fl * a,
						});
					ngg
						.roundRect(x + ins, y + ins, w - 2 * ins, ch - 2 * ins, m * 0.06)
						.stroke({
							width: m * (0.07 + 0.04 * p),
							color: c1,
							alpha: (0.65 + 0.3 * p) * a,
						});
					ng.roundRect(
						x + ins,
						y + ins,
						w - 2 * ins,
						ch - 2 * ins,
						m * 0.06,
					).stroke({ width: m * 0.03, color: c1, alpha: (0.7 + 0.3 * p) * a });
					ng.roundRect(
						x + ins,
						y + ins,
						w - 2 * ins,
						ch - 2 * ins,
						m * 0.06,
					).stroke({ width: Math.max(2, m * 0.01), color: c2, alpha: 0.9 * a });
				} else if (style === "candy") {
					const p = pulse(t, start),
						ins = m * 0.02,
						u = this.underP.take();
					u.texture = T0.radial;
					u.position.set(cx, cy);
					u.scale.set((m * 1.3) / 256);
					u.tint = c2;
					u.alpha = (0.35 + 0.25 * p) * a;
					ng.roundRect(
						x + ins,
						y + ins,
						w - 2 * ins,
						ch - 2 * ins,
						m * 0.08,
					).stroke({ width: m * 0.025, color: c1, alpha: a });
					ngg
						.roundRect(x + ins, y + ins, w - 2 * ins, ch - 2 * ins, m * 0.08)
						.stroke({
							width: m * 0.06,
							color: c1,
							alpha: 0.6 * a * (0.6 + 0.4 * p),
						});
				} else if (style === "sparkle") {
					const s = this.game.sym[this.cellId(c, r)],
						u = this.underP.take();
					u.texture = T0.radial;
					u.position.set(cx, cy);
					u.scale.set((m * 1.3) / 256);
					u.tint = s ? s.glow : c1;
					u.alpha = 0.42 * a;
					for (let i = 0; i < 3; i++) {
						const ph = hash(c, r, i) * 6.28,
							spd = 2.2 + hash(r, c, i) * 1.6,
							kk2 = Math.max(0, Math.sin(t * spd + ph)) ** 6,
							gl = this.sparkP.take();
						gl.texture = T0.glint;
						gl.position.set(
							cx + (hash(c, i, r) - 0.5) * w * 0.55,
							cy + (hash(i, r, c) - 0.5) * ch * 0.55,
						);
						gl.scale.set((m * 0.8 * kk2) / 128);
						gl.alpha = 0.95 * kk2 * a;
						gl.tint = c2;
					}
				} else if (
					style === "hearts" ||
					style === "bubbles" ||
					style === "flames"
				) {
					const u = this.underP.take();
					u.texture = T0.radial;
					u.position.set(cx, cy);
					u.scale.set((m * 1.35) / 256);
					u.tint = c1;
					u.alpha = (0.4 + 0.2 * pulse(t, start)) * a;
					const n = style === "flames" ? 6 : 4;
					for (let i = 0; i < n; i++) {
						const uu =
								((t - start) * (style === "flames" ? 1.4 : 0.85) +
									hash(c, r, i)) %
								1,
							b = this.sparkP.take();
						b.texture =
							style === "hearts"
								? T0.heart
								: style === "bubbles"
									? T0.bubble
									: T0.dot;
						b.position.set(
							cx + (hash(i, c, r) - 0.5) * w * 0.7 + 7 * Math.sin(uu * 11 + i),
							y + ch * (style === "flames" ? 1 - 0.8 * uu : 1 - uu),
						);
						const sz =
							((style === "flames"
								? 18 + 26 * (1 - uu)
								: 14 + 22 * hash(r, i, c)) *
								m) /
							200;
						b.scale.set(
							sz / (style === "hearts" ? 64 : style === "bubbles" ? 96 : 64),
						);
						b.tint =
							style === "bubbles"
								? 0xffffff
								: style === "flames" && uu > 0.5
									? c1
									: c2;
						b.alpha = a * Math.sin(Math.PI * uu) * 0.9;
					}
				} else if (style === "toxic") {
					const fl = 0.55 + 0.45 * hash(Math.floor(t * 14), c, r),
						u = this.underP.take();
					u.texture = T0.radial;
					u.position.set(cx, cy);
					u.scale.set((m * 1.3) / 256);
					u.tint = c1;
					u.alpha = 0.55 * fl * a;
					const ins = m * 0.04;
					ngg
						.roundRect(x + ins, y + ins, w - 2 * ins, ch - 2 * ins, m * 0.07)
						.stroke({ width: m * 0.09, color: c1, alpha: 0.8 * fl * a });
					ng.roundRect(
						x + ins,
						y + ins,
						w - 2 * ins,
						ch - 2 * ins,
						m * 0.07,
					).stroke({ width: m * 0.02, color: c2, alpha: 0.9 * a });
				} else if (style === "lightning" || style === "glow") {
					const u = this.underP.take();
					u.texture = T0.radial;
					u.position.set(cx, cy);
					u.scale.set((m * 1.25) / 256);
					u.tint = c1;
					u.alpha =
						(style === "glow" ? 0.55 : 0.35) *
						a *
						(0.6 + 0.4 * pulse(t, start));
				}
			}
		}
		// symbols
		const popOn = H.popOut && f;
		for (const o of this.sprites(t, f)) {
			const z = this.symSize(o.id, o.c, o.rows);
			if (!z) continue;
			let sc = 1,
				glow = 0,
				tint = 0xffffff;
			if (o.win && a > 0 && style !== "none") {
				const p = pulse(t, start);
				if (style === "neon") sc = 1 + 0.05 * pulse(t, start, 1.6);
				else if (style === "toxic") {
					sc = 1 + 0.06 * p;
					glow = 0.3 * p;
					if (hash(Math.floor(t * 14), o.c, o.r) > 0.7) tint = c2;
				} else {
					sc = 1 + 0.07 * p;
					glow = 0.3 * p;
				}
				if (popOn) {
					const pop = this.popAmount(t, f);
					if (pop > 0.01) {
						this.pops.push({
							...o,
							z,
							sc: sc + 0.35 * pop,
							pop,
							look: this.symLook(o, z, z.k * (sc + 0.35 * pop), t, a, start),
						});
						continue;
					}
				}
			}
			if (o.boom > 0) {
				sc *= 1 + 0.5 * o.boom;
				glow = 0.5;
			}
			const k = z.k * sc;
			if (o.blur) {
				for (const dy of o.cellBlur
					? [-0.07, -0.02, 0.02, 0.07]
					: [-0.18, -0.06, 0.06, 0.18]) {
					const s = this.symP.take();
					s.texture = z.s.tex;
					s.position.set(o.x, o.y + dy * this.cellH(o.rows));
					s.scale.set(k, k * z.ry);
					s.alpha = 0.32;
				}
				continue;
			}
			// provider animation (win / land / idle) in place of the still, lined up by its core box;
			// skipped when it would be upscaled more than ~1.7x (the still is the better picture then)
			const { tex, kk, ax, ay } = this.symLook(o, z, k, t, a, start);
			const s = this.symP.take();
			s.texture = tex;
			s.anchor.set(ax, ay);
			s.position.set(o.x, o.y);
			s.scale.set(kk, kk * z.ry);
			s.tint = tint;
			if (o.boom > 0) s.alpha = 1 - o.boom;
			if (glow > 0) {
				const h = this.haloP.take();
				h.texture = tex;
				h.anchor.set(ax, ay);
				h.position.set(o.x, o.y);
				h.scale.set(kk * 1.08, kk * 1.08 * z.ry);
				h.tint =
					style === "toxic" || style === "neon" || style === "glow"
						? c1
						: z.s.glow;
				h.alpha =
					Math.min(1, glow * 3) *
					(o.boom > 0 ? 1 - o.boom : a) *
					(tex === z.s.tex ? 1 : 0.6);
				const ad = this.symAddP.take();
				ad.texture = tex;
				ad.anchor.set(ax, ay);
				ad.position.set(o.x, o.y);
				ad.scale.set(kk, kk * z.ry);
				ad.alpha = glow * a * (tex === z.s.tex ? 1 : 0.5);
			}
			if (o.boom > 0 && o.boom < 0.9) {
				const g = this.sparkP.take();
				g.texture = T0.glint;
				g.position.set(o.x, o.y);
				g.scale.set((this.cellW(o.c) * 1.4 * Math.sin(Math.PI * o.boom)) / 128);
				g.tint = c2;
			}
		}
		// expanding symbol: the light sweep
		if (st.kind === "land" && st.s.expand.length) {
			for (const e of st.s.expand) {
				const p = this.expandState(st.s, e.c, 0, t).band;
				if (p < -0.1 || p > 1.5) continue;
				const er = st.s.grid[e.c].length,
					y = this.colTop(e.c, er) + p * er * this.cellH(er),
					al = clamp(1.4 - p, 0, 1),
					b = this.sparkP.take();
				b.texture = T0.band;
				b.anchor.set(0.5, 0.7);
				b.position.set(this.colX(e.c), y);
				b.scale.set(
					this.cellW(e.c) / 64,
					(this.cellH(st.s.grid[e.c].length) * 1.6) / 256,
				);
				b.tint = c2;
				b.alpha = 0.95 * al;
			}
		}
		// spot multiplier values (x2, x4…) in the corner of marked cells
		if (MK)
			for (const [kk, n] of MK) {
				if (n < 2) continue;
				const c = kk >> 4,
					r = kk & 15;
				if (c >= G.cols || r >= rowsOf(c)) continue;
				const rows = rowsOf(c),
					ch = this.cellH(rows),
					tx = this.textTex("x" + 2 ** Math.min(9, n - 1), 60),
					l = this.labelP.take();
				l.texture = tx;
				l.anchor.set(0, 0);
				l.position.set(
					G.reels[c][0] + this.cellW(c) * 0.06,
					this.colTop(c, rows) + r * ch + ch * 0.04,
				);
				l.scale.set(Math.min(1, (this.cellW(c) * 0.42) / tx.width));
			}
		// hold-and-win coins: their value (or jackpot label) written on them
		this.drawCoinLabels(t, st, rowsOf);
		// collect: cash values on the money symbols until they are reeled in
		if (st.kind === "land" && st.s.collect) {
			st.s.collect.fish.forEach((fh, i) => {
				if (t >= this.flyTime(st.s, i)) return;
				const tx = this.amountTex(fh.v, 0, 70),
					l = this.labelP.take();
				l.texture = tx;
				l.position.set(
					this.colX(fh.c),
					this.rowY(fh.r, st.s.grid[fh.c].length, fh.c) +
						this.cellH(st.s.grid[fh.c].length) * 0.28,
				);
				l.scale.set(Math.min(1, (this.cellW(fh.c) * 0.8) / tx.width));
			});
		}
		pools.forEach((p) => p.end());
	}
	/** The hold-and-win round on screen now: { s, a } (a = fade of the dark board), or null. */
	respinState(t) {
		const st = this.state;
		if (st.kind === "idle" || !st.s.respin) return null;
		const P = this.plan,
			s = st.s,
			first = P.spins.find((x) => x.respin),
			a = s === first ? clamp((t - s.t0) / 0.3, 0, 1) : 1;
		const fade =
			P.show && t >= P.show.t0 ? 1 - clamp((t - P.show.t0) / 0.4, 0, 1) : 1;
		return { s, a: a * fade };
	}
	marksAt(t) {
		if (!this.spec.reels.markers) return null;
		const st = this.state;
		if (st.kind === "idle") return null;
		const s = st.s;
		return st.kind === "land" && s.burst && t >= s.tHoldEnd - 0.2
			? s.marksAfter
			: s.marks;
	}
	/** Values on the coins of the trigger spin and the respins (collected ones fade). */
	drawCoinLabels(t, st, rowsOf) {
		if (st.kind === "idle" || !st.s.coins) return;
		const s = st.s,
			G = this.G,
			fade =
				this.plan.show && t >= this.plan.show.t0
					? 1 - clamp((t - this.plan.show.t0) / 0.3, 0, 1)
					: 1;
		if (fade <= 0) return;
		for (const [kk, v] of s.coins) {
			const c = kk >> 4,
				r = kk & 15;
			if (c >= G.cols || r >= rowsOf(c)) continue;
			let since;
			if (s.respin) {
				if (v.t === "old") since = 1;
				else {
					const stop = this.cellStop(s, c, r);
					if (t < stop + 0.1) continue;
					since = t - stop - 0.1;
				}
			} else {
				if (st.kind !== "land") continue;
				since = t - this.colStop(s, c) - 0.1;
				if (since < 0) continue;
			}
			const rows = rowsOf(c),
				ch = this.cellH(rows),
				cw = this.cellW(c),
				jack = typeof v.v === "string";
			if (jack && v.id.toLowerCase().includes(String(v.v).toLowerCase()))
				continue; // the coin art carries its jackpot name
			const tx = jack
				? this.textTex(String(v.v), 58)
				: this.amountTex(
						v.v,
						Number.isInteger(v.v) ? 0 : this.spec.money.decimals,
						64,
					);
			const got =
				s.round && s.round.last && s.round.order && this.spec.respin.collect
					? this.collectTime(s, s.round.order.indexOf(kk))
					: Infinity;
			const l = this.labelP.take();
			l.texture = tx;
			l.position.set(this.colX(c), this.rowY(r, rows, c) + ch * 0.02);
			l.scale.set(
				Math.min((cw * 0.78) / tx.width, (ch * 0.34) / tx.height) *
					(1 + 0.25 * Math.max(0, 1 - since / 0.2)),
			);
			l.alpha = fade * clamp(since / 0.12, 0, 1) * (t >= got ? 0.35 : 1);
		}
	}
	/** Collect after the last respin: when coin i's value leaves for the total. */
	collectTime(s, i) {
		const n = s.round.order.length,
			span = Math.max(0.6, (s.show ? s.show.t0 : s.tHoldEnd) - s.tLand - 0.9);
		return s.tLand + 0.45 + i * Math.min(0.24, span / Math.max(1, n));
	}
	cellId(c, r) {
		const st = this.state;
		return st.kind === "idle" ? this.plan.initial[c][r] : st.s.grid[c][r];
	}
	popAmount(t, f) {
		const s = f.s,
			len = (s.show ? s.show.t1 : s.tHoldEnd) - s.tLand,
			lt = t - s.tLand,
			up = Math.min(0.5, len * 0.3);
		if (s.show && t >= s.show.t0) return 1 - soft((t - s.show.t0) / 0.4);
		return soft(lt / up);
	}

	warpReels() {
		const G = this.G,
			r = this.app.renderer,
			tilt = this.spec.frame.tilt,
			cx = G.WIN_X + G.WIN_W / 2;
		const inset = (x) => tilt * 0.1 * G.WIN_H * ((x - cx) / (G.WIN_W / 2)) ** 2;
		for (let c = 0; c < G.cols; c++) {
			const [x0, x1] = G.reels[c],
				w = Math.ceil(x1 - x0),
				h = Math.ceil(G.WIN_H);
			let rt = this.reelRT[c];
			if (!rt || rt.width !== w || rt.height !== h) {
				rt && rt.destroy(true);
				rt = this.reelRT[c] = RenderTexture.create({
					width: w,
					height: h,
					resolution: 1,
				});
				this.meshes[c].texture = rt;
			}
			this.reelsInner.position.set(-x0, -G.WIN_Y);
			r.render({
				container: this.rtRoot,
				target: rt,
				clear: true,
				clearColor: [0, 0, 0, 0],
			});
			const a = inset(x0),
				b = inset(x1),
				sx = (tilt * 0.04 * (x0 + x1 - 2 * cx)) / 2;
			this.meshes[c].setCorners(
				x0 - sx * 0,
				G.WIN_Y + a,
				x1,
				G.WIN_Y + b,
				x1,
				G.WIN_Y + G.WIN_H - b,
				x0,
				G.WIN_Y + G.WIN_H - a,
			);
		}
	}

	// ------------------------------------------------- over the frame ---
	flyTime(s, i) {
		const n = s.collect.fish.length,
			span = Math.max(0.6, (s.show ? s.show.t0 : s.tHoldEnd) - s.tLand);
		const first = Math.min(0.45, span * 0.2),
			gap = Math.max(
				0.08,
				Math.min(0.32, (span * 0.82 - first - 0.35) / Math.max(1, n - 1)),
			);
		return s.tLand + first + i * gap;
	}
	drawOver(t) {
		const G = this.G,
			sp = this.spec,
			H = sp.highlight,
			T0 = this.T0,
			st = this.state,
			f = this.winInfo(t);
		const pools = [this.popHaloP, this.popP, this.flyP, this.flyAddP];
		pools.forEach((p) => p.begin());
		const og = this.overG.clear(),
			ogg = this.overGlowG.clear();
		const bolt = (x0, y0, x1, y1, seed, rough) => {
			const pts = [[x0, y0]],
				n = 12,
				L = Math.hypot(x1 - x0, y1 - y0) || 1,
				nx = -(y1 - y0) / L,
				ny = (x1 - x0) / L;
			for (let i = 1; i < n; i++) {
				const k = i / n,
					off = (hash(seed, i, 3) - 0.5) * rough * Math.sin(Math.PI * k);
				pts.push([
					x0 + (x1 - x0) * k + nx * off,
					y0 + (y1 - y0) * k + ny * off,
				]);
			}
			pts.push([x1, y1]);
			return pts;
		};
		const stroke = (g, pts, style) => {
			g.moveTo(pts[0][0], pts[0][1]);
			for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
			g.stroke({ cap: "round", join: "round", ...style });
		};
		const c1 = hex(H.color),
			c2 = hex(H.color2);
		// lightning: a bolt strikes every winning symbol, one after another
		if (f && H.style === "lightning") {
			[...f.cells].forEach((kk, i) => {
				const c = kk >> 4,
					r = kk & 15,
					lt = t - (f.start + i * 0.07);
				if (lt < 0 || lt > 0.32) return;
				const al = (lt < 0.05 ? lt / 0.05 : 1 - (lt - 0.05) / 0.27) * f.a,
					tx = this.colX(c),
					ty = this.rowY(r, f.s.grid[c].length, c),
					seed = Math.floor(t * 24) + i * 17,
					cw = this.cellW(c);
				const main = bolt(
					tx + (hash(i, c, r) - 0.5) * cw * 1.2,
					G.WIN_Y - cw * 0.35,
					tx,
					ty,
					seed,
					cw * 0.55,
				);
				stroke(ogg, main, { width: 16, color: c1, alpha: 0.8 * al });
				stroke(og, main, { width: 7, color: c1, alpha: 0.6 * al });
				stroke(og, main, { width: 3.2, color: c2, alpha: al });
				const fl = this.flyAddP.take();
				fl.texture = T0.radial;
				fl.position.set(tx, ty);
				fl.scale.set((cw * 1.4) / 256);
				fl.tint = c2;
				fl.alpha = 0.75 * al;
			});
		}
		// winners swell out over the frame
		for (const o of this.pops || []) {
			const L = o.look,
				h = this.popHaloP.take();
			h.texture = L.tex;
			h.anchor.set(L.ax, L.ay);
			h.position.set(o.x, o.y);
			h.scale.set(L.kk * 1.1, L.kk * 1.1 * o.z.ry);
			h.tint = o.z.s.glow;
			h.alpha = (L.anim ? 0.6 : 0.95) * o.pop;
			const s = this.popP.take();
			s.texture = L.tex;
			s.anchor.set(L.ax, L.ay);
			s.position.set(o.x, o.y);
			s.scale.set(L.kk, L.kk * o.z.ry);
		}
		// pay line through the winning cells (one per reel)
		if (f && H.payline) {
			const byCol = paylineRows(f.cells);
			const cs = [...byCol.keys()].sort((a, b) => a - b);
			if (cs.length >= 2) {
				const pts = cs.map((c) => [
					this.colX(c),
					this.rowY(byCol.get(c), f.s.grid[c].length, c),
				]);
				// from edge to edge of the reel window, never out over the frame
				pts.unshift([G.WIN_X, pts[0][1]]);
				pts.push([G.WIN_X + G.WIN_W, pts[pts.length - 1][1]]);
				this.partialLine(
					og,
					ogg,
					pts,
					f.a,
					[
						hex(sp.colors.accent) === hex(H.lineColor) ? 0x5a3206 : 0x1a0e04,
						hex(H.lineColor),
					],
					t - f.start,
					clamp((t - f.start) / 0.35, 0, 1),
				);
			}
		}
		if (st.kind === "land" && st.s.collect) this.drawCollect(t, st.s, og, ogg);
		this.drawRound(t, og);
		// Olympus: multiplier symbols fly into the amount, which is multiplied by their sum
		let multK = 1;
		if (st.kind === "land" && st.s.mults && st.s.amount != null) {
			const PC = this.placeOf("counter"),
				s = st.s,
				yA =
					(G.TOP && G.TOP.below
						? G.SLOT_Y + G.SLOT_H + 50
						: Math.min(G.SLOT_Y + G.SLOT_H + 50, G.WIN_Y + G.WIN_H + 70)) +
					PC.dy,
				fade =
					s.show && t >= s.show.t0 ? 1 - clamp((t - s.show.t0) / 0.3, 0, 1) : 1;
			let arrived = 0;
			s.mults.forEach((m, i) => {
				const t0 = s.tLand + 0.7 + i * 0.28,
					u = (t - t0) / 0.42;
				if (u >= 1) {
					arrived += m.v;
					return;
				}
				if (u < 0) return;
				const rows = s.grid[m.c].length,
					sx = this.colX(m.c),
					sy = this.rowY(m.r, rows, m.c),
					e = soft(u),
					tx = this.textTex("x" + m.v, 70),
					// It lands beside the end of the "WIN $x" line and melts into
					// it there; aimed at the line's middle it sat on top of the
					// amount, two texts read through each other.
					lineW =
						(this.textTex("WIN", 52).width * 0.9 +
							this.amountTex(s.amount, sp.money.decimals, 64).width) *
						PC.scale,
					ax = 960 + PC.dx + lineW / 2 + tx.width * 0.6,
					x = sx + (ax - sx) * e,
					y = sy + (yA - sy) * e - Math.sin(Math.PI * u) * 120,
					out = 1 - clamp((u - 0.7) / 0.3, 0, 1);
				const l = this.flyP.take();
				l.texture = tx;
				l.position.set(x, y);
				l.scale.set(1 + 0.3 * Math.sin(Math.PI * u));
				l.alpha = fade * out;
				const g = this.flyAddP.take();
				g.texture = T0.radial;
				g.position.set(x, y);
				g.scale.set(220 / 256);
				g.tint = c1;
				g.alpha = 0.7 * fade * out;
			});
			if (arrived) {
				const tA = s.tLand + 0.7 + (s.mults.length - 1) * 0.28 + 0.42;
				multK = 1 + (arrived - 1) * easeOut((t - tA) / 0.6);
			}
		}
		// the spin's own small win amount, under the reels
		if (st.kind === "land" && st.s.amount != null && st.s.win.size) {
			const s = st.s,
				u = easeOut((t - s.tLand) / 0.9),
				v = s.amount * u * multK,
				tx = this.amountTex(v, sp.money.decimals, 64);
			const fade =
				st.a *
				(s.show && t >= s.show.t0 ? 1 - clamp((t - s.show.t0) / 0.3, 0, 1) : 1);
			if (fade > 0) {
				const PC = this.placeOf("counter"),
					k = PC.scale,
					cx = 960 + PC.dx;
				const lab = this.textTex("WIN", 52),
					y =
						(G.TOP && G.TOP.below
							? G.SLOT_Y + G.SLOT_H + 50
							: Math.min(G.SLOT_Y + G.SLOT_H + 50, G.WIN_Y + G.WIN_H + 70)) +
						PC.dy,
					w = (lab.width * 0.9 + tx.width) * k;
				const l1 = this.flyP.take();
				l1.texture = lab;
				l1.anchor.set(0, 0.5);
				l1.position.set(cx - w / 2, y);
				l1.scale.set(0.9 * k);
				l1.alpha = fade;
				const l2 = this.flyP.take();
				l2.texture = tx;
				l2.anchor.set(0, 0.5);
				l2.position.set(cx - w / 2 + (lab.width * 0.9 - 10) * k, y);
				l2.scale.set(k);
				l2.alpha = fade;
				const hh = (Math.max(lab.height, tx.height) * k) / 2;
				this.boxes.counter = this.unionBox(this.boxes.counter, {
					x0: cx - w / 2,
					y0: y - hh,
					x1: cx + w / 2,
					y1: y + hh,
				});
			}
		}
		pools.forEach((p) => p.end());
	}

	partialLine(og, ogg, pts, a, col, phaseT, k = 1) {
		let L = 0;
		const seg = [];
		for (let j = 1; j < pts.length; j++) {
			const d = Math.hypot(
				pts[j][0] - pts[j - 1][0],
				pts[j][1] - pts[j - 1][1],
			);
			seg.push(d);
			L += d;
		}
		const upTo = (g, from, to, style) => {
			let acc = 0,
				started = false;
			for (let j = 1; j < pts.length; j++) {
				const s0 = acc,
					s1 = acc + seg[j - 1];
				acc = s1;
				if (s1 < from || s0 > to) continue;
				const q0 = clamp((from - s0) / seg[j - 1], 0, 1),
					q1 = clamp((to - s0) / seg[j - 1], 0, 1);
				const P0 = [
						pts[j - 1][0] + (pts[j][0] - pts[j - 1][0]) * q0,
						pts[j - 1][1] + (pts[j][1] - pts[j - 1][1]) * q0,
					],
					P1 = [
						pts[j - 1][0] + (pts[j][0] - pts[j - 1][0]) * q1,
						pts[j - 1][1] + (pts[j][1] - pts[j - 1][1]) * q1,
					];
				if (!started) {
					g.moveTo(P0[0], P0[1]);
					started = true;
				}
				g.lineTo(P1[0], P1[1]);
			}
			if (started) g.stroke({ cap: "round", join: "round", ...style });
		};
		upTo(og, 0, L * k, { width: 17, color: col[0], alpha: 0.9 * a });
		upTo(og, 0, L * k, { width: 7, color: col[1], alpha: a });
		upTo(ogg, 0, L * k, { width: 16, color: col[1], alpha: 0.5 * a });
		if (k >= 1) {
			const per = 1.9,
				ph = (((phaseT % per) + per) % per) / per;
			if (ph < 0.45) {
				const sl = L * 0.22,
					pos = -sl + (ph / 0.45) * (L + sl);
				upTo(og, pos, pos + sl, { width: 8, color: 0xffffff, alpha: 0.95 * a });
				upTo(ogg, pos, pos + sl, {
					width: 18,
					color: 0xffffff,
					alpha: 0.6 * a,
				});
			}
		}
	}

	/** Hold-and-win round over the frame: jackpot plates, the respins counter, and the collect into the total plate. */
	drawRound(t, og) {
		const RS = this.respinState(t);
		if (!RS) return;
		const R0 = this.spec.respin,
			s = RS.s,
			G = this.G,
			a = RS.a,
			T0 = this.T0,
			st = this.state,
			ro = s.round;
		const plateH0 = clamp(G.WIN_W * 0.075, 34, 90),
			V = this.V,
			PC = this.placeOf("counter"),
			plateH = plateH0 * PC.scale;
		// tall formats: under the reels (jackpot plates, then the counter / total); wide ones: the jackpot ladder on
		// the left of the slot and the counter / total on the right (like most land-based style games); else above
		const below = V.y1 - (G.SLOT_Y + G.SLOT_H) > plateH0 * 4.2;
		const sideW =
				Math.min(G.SLOT_X - V.x0, V.x1 - (G.SLOT_X + G.SLOT_W)) - plateH0 * 0.5,
			side = !below && sideW > plateH0 * 2.4;
		const pw = side ? Math.min(sideW * 0.9 * PC.scale, plateH * 4.4) : 0;
		let cb = null;
		const cbox = (x, y, w, h) => {
			cb = this.unionBox(cb, { x0: x, y0: y, x1: x + w, y1: y + h });
		};
		const collecting =
			R0.collect &&
			st.kind === "land" &&
			ro.last &&
			ro.order &&
			ro.order.length &&
			t >= this.collectTime(s, 0) - 0.2;
		const ctr = side
			? {
					x: G.SLOT_X + G.SLOT_W + plateH * 0.4 + pw / 2,
					y: G.WIN_Y + G.WIN_H / 2,
				}
			: {
					x: G.WIN_X + G.WIN_W / 2,
					y: below
						? G.SLOT_Y +
							G.SLOT_H +
							plateH * 0.35 +
							(R0.plates && R0.jackpots.length ? plateH * 1.3 : 0) +
							plateH / 2
						: G.SLOT_Y - plateH * 0.65,
				};
		ctr.x += PC.dx;
		ctr.y += PC.dy; // the owner's move of the counters (spec.place.counter)
		this.roundBox = { side, below, pw, ctr, plateH };
		if (R0.plates && R0.jackpots.length) {
			const n = R0.jackpots.length,
				gap = plateH * 0.25;
			[...R0.jackpots].reverse().forEach((j, i) => {
				let x, y, w;
				if (side) {
					w = pw;
					x = G.SLOT_X - plateH * 0.4 - w;
					const tot = n * plateH * 1.25 - plateH * 0.25;
					y = G.WIN_Y + G.WIN_H / 2 - tot / 2 + i * plateH * 1.25;
				} else {
					w = Math.min((G.WIN_W * PC.scale - gap * (n - 1)) / n, plateH * 4);
					const tot = w * n + gap * (n - 1);
					x = G.WIN_X + (G.WIN_W - tot) / 2 + i * (w + gap);
					y = below
						? G.SLOT_Y + G.SLOT_H + plateH * 0.35
						: G.SLOT_Y - plateH * (R0.counter ? 2.5 : 1.25);
				}
				x += PC.dx;
				y += PC.dy;
				cbox(x, y, w, plateH);
				og.roundRect(x, y, w, plateH, plateH * 0.3)
					.fill({ color: hex(j.color), alpha: 0.92 * a })
					.stroke({
						width: Math.max(2, plateH * 0.07),
						color: 0xffe6a0,
						alpha: 0.9 * a,
					});
				const tx = this.textTex(j.label, 54),
					l = this.flyP.take();
				l.texture = tx;
				l.position.set(x + w / 2, y + plateH / 2);
				l.scale.set(
					Math.min((w * 0.8) / tx.width, (plateH * 0.62) / tx.height),
				);
				l.alpha = a;
			});
		}
		// RESPINS n
		if (R0.counter && !collecting) {
			const moving = st.kind === "move",
				n = moving ? Math.max(0, ro.before - 1) : ro.after,
				w = side ? pw : plateH * 4.4,
				x = ctr.x - w / 2,
				y = ctr.y - plateH / 2;
			const pop =
				!moving && ro.fresh
					? Math.exp(-(t - s.tLand - 0.3) * 6) * (t > s.tLand + 0.3 ? 1 : 0)
					: 0;
			cbox(x, y, w, plateH);
			og.roundRect(x, y, w, plateH, plateH * 0.5)
				.fill({ color: 0x0a0612, alpha: 0.85 * a })
				.stroke({
					width: Math.max(2, plateH * 0.06),
					color: hex(this.spec.highlight.color),
					alpha: 0.9 * a,
				});
			const lab = this.textTex(R0.counterText + " " + n, 56),
				l = this.flyP.take();
			l.texture = lab;
			l.position.set(ctr.x, ctr.y);
			l.scale.set(
				Math.min((w * 0.86) / lab.width, (plateH * 0.7) / lab.height) *
					(1 + 0.3 * pop),
			);
			l.alpha = a;
		}
		// collect: each coin's value flies into the total under the reels
		if (
			R0.collect &&
			st.kind === "land" &&
			ro.last &&
			ro.order &&
			ro.order.length
		) {
			const fade =
				s.show && t >= s.show.t0 ? 1 - clamp((t - s.show.t0) / 0.3, 0, 1) : 1;
			if (fade <= 0) {
				if (cb) this.boxes.counter = cb;
				return;
			}
			const ph = plateH * 1.9,
				yT = ctr.y,
				w = side ? pw : Math.min(G.WIN_W * 0.8 * PC.scale, plateH * 9),
				x = ctr.x - w / 2;
			if (t < this.collectTime(s, 0) - 0.2) {
				if (cb) this.boxes.counter = cb;
				return;
			}
			cbox(x, yT - ph / 2, w, ph);
			let got = 0;
			ro.order.forEach((kk, i) => {
				const t0 = this.collectTime(s, i),
					u = (t - t0) / 0.38,
					v = coinValue(this.spec, ro.coins.get(kk).v);
				if (u >= 1) {
					got += v;
					return;
				}
				if (u < 0) return;
				const c = kk >> 4,
					r = kk & 15,
					rows = s.grid[c].length,
					sx = this.colX(c),
					sy = this.rowY(r, rows, c),
					e = soft(u),
					px = sx + (ctr.x - sx) * e,
					py = sy + (yT + ph * 0.18 - sy) * e;
				const tx = this.amountTex(v, 0, 60),
					l = this.flyP.take();
				l.texture = tx;
				l.position.set(px, py);
				l.scale.set(Math.min(1, (this.cellW(c) * 0.7) / tx.width));
				l.alpha = fade;
				const g = this.flyAddP.take();
				g.texture = T0.radial;
				g.position.set(px, py);
				g.scale.set(160 / 256);
				g.tint = hex(this.spec.highlight.color);
				g.alpha = 0.8 * fade;
			});
			og.roundRect(x, yT - ph / 2, w, ph, ph * 0.35)
				.fill({ color: 0x0a0612, alpha: 0.88 * fade })
				.stroke({
					width: Math.max(3, ph * 0.06),
					color: hex(this.spec.highlight.color),
					alpha: fade,
				});
			// label on top, the amount under it
			const lab = this.textTex(R0.totalText, 60),
				am = this.amountTex(got, this.spec.money.decimals, 80);
			const l1 = this.flyP.take();
			l1.texture = lab;
			l1.position.set(ctr.x, yT - ph * 0.22);
			l1.scale.set(Math.min((w * 0.7) / lab.width, (ph * 0.3) / lab.height));
			l1.alpha = fade;
			const l2 = this.flyP.take();
			l2.texture = am;
			l2.position.set(ctr.x, yT + ph * 0.16);
			l2.scale.set(Math.min((w * 0.86) / am.width, (ph * 0.5) / am.height));
			l2.alpha = fade;
		}
		if (cb) this.boxes.counter = cb;
	}

	/** Megaways extra reel: a sideways strip over (or under) the middle reels. */
	drawTopReel(t) {
		const G = this.G,
			TR = G.TOP,
			P = this.topP,
			g = this.topG.clear(),
			m = this.topMask.clear();
		P.begin();
		if (!TR) {
			P.end();
			return;
		}
		const sp = this.spec,
			n = TR.n,
			cw = (TR.x1 - TR.x0) / n,
			st = this.state,
			pl = this.plan;
		const pn = sp.frame.panel;
		g.roundRect(TR.x0 - 6, TR.y - 6, TR.x1 - TR.x0 + 12, TR.h + 12, 12)
			.fill({ color: hex(pn.fill), alpha: 0.95 })
			.stroke({ width: 5, color: hex(pn.edge), alpha: 1 });
		for (let i = 1; i < n; i++)
			g.rect(TR.x0 + i * cw - 1.5, TR.y + 4, 3, TR.h - 8).fill({
				color: hex(pn.edge),
				alpha: 0.5,
			});
		m.rect(TR.x0, TR.y, TR.x1 - TR.x0, TR.h).fill(0xffffff);
		const draw = (id, x, alpha = 1, blur = false) => {
			const z = this.game.sym[id];
			if (!z) return;
			const k = Math.min((cw * 0.86) / z.w, (TR.h * 0.86) / z.h);
			if (blur) {
				for (const dx of [-0.16, -0.05, 0.05, 0.16]) {
					const sp2 = P.take();
					sp2.texture = z.tex;
					sp2.position.set(x + dx * cw, TR.y + TR.h / 2);
					sp2.scale.set(k);
					sp2.alpha = 0.3;
				}
				return;
			}
			const sp2 = P.take();
			sp2.texture = z.tex;
			sp2.position.set(x, TR.y + TR.h / 2);
			sp2.scale.set(k);
			sp2.alpha = alpha;
		};
		if (st.kind === "idle") {
			((pl.spins[0] && pl.spins[0].fromTop) || []).forEach((id, i) =>
				draw(id, TR.x0 + (i + 0.5) * cw),
			);
			P.end();
			return;
		}
		const s = st.s,
			stop = s.tLand - 0.08;
		if (st.kind === "move" && t < stop && !s.respin && !s.fall) {
			const u = (t - s.t0) / Math.max(0.1, stop - s.t0),
				M = 12,
				D =
					(n + M) * (u < 0.1 ? (u * u) / 0.2 : 0.05 + ((u - 0.1) * 0.95) / 0.9);
			// strip left to right: the previous tops, random fill, the landing tops; it slides right to left
			for (let j = 0; j < n + M + n; j++) {
				const x = TR.x0 + (j - D + 0.5) * cw;
				if (x < TR.x0 - cw || x > TR.x1 + cw) continue;
				const id =
					j < n
						? (s.fromTop || [])[j]
						: j < n + M
							? sp.symbols.pool[
									Math.floor(hash(j, s.i, 7) * sp.symbols.pool.length)
								].id
							: s.top[j - n - M];
				if (id) draw(id, x, 1, u > 0.06 && u < 0.96);
			}
		} else
			(s.top || s.fromTop || []).forEach((id, i) =>
				draw(id, TR.x0 + (i + 0.5) * cw),
			);
		P.end();
	}

	drawCollect(t, s, og, ogg) {
		const col = s.collect,
			T0 = this.T0,
			H = this.spec.highlight,
			tint = hex(H.color),
			wx = this.colX(col.wild.c),
			rowsW = s.grid[col.wild.c].length,
			wy = this.rowY(col.wild.r, rowsW, col.wild.c),
			CH = this.cellH(rowsW);
		const fade =
			s.show && t >= s.show.t0 ? 1 - clamp((t - s.show.t0) / 0.3, 0, 1) : 1;
		if (fade <= 0) return;
		const water = H.style === "bubbles",
			hearts = H.style === "hearts";
		const glow = this.flyAddP.take();
		glow.texture = T0.radial;
		glow.position.set(wx, wy);
		glow.scale.set((this.cellW(col.wild.c) * 2.4) / 256);
		glow.tint = tint;
		glow.alpha = (0.16 + 0.12 * pulse(t, s.tLand)) * fade;
		let got = 0,
			lastHit = -1;
		col.fish.forEach((fh, i) => {
			const t0 = this.flyTime(s, i),
				FLY = 0.35,
				lt = t - t0;
			if (lt >= FLY) {
				got += fh.v;
				lastHit = Math.max(lastHit, t0 + FLY);
				return;
			}
			if (lt < 0) return;
			const rows = s.grid[fh.c].length,
				sx = this.colX(fh.c),
				sy = this.rowY(fh.r, rows, fh.c) + this.cellH(rows) * 0.28,
				tx = this.amountTex(fh.v, 0, 70);
			for (let k = 3; k >= 0; k--) {
				const u = clamp((lt - k * 0.035) / FLY, 0, 1),
					e = soft(u),
					x = sx + (wx - sx) * e,
					y = sy + (wy - sy) * e - Math.sin(Math.PI * u) * CH * 0.6;
				if (k === 0) {
					const sp = this.flyP.take();
					sp.texture = tx;
					sp.position.set(x, y);
					sp.scale.set(
						Math.min(1, (this.cellW(fh.c) * 0.8) / tx.width) *
							(1 + 0.2 * Math.sin(Math.PI * u)),
					);
				} else {
					const sp = this.flyAddP.take();
					sp.texture = water ? T0.bubble : hearts ? T0.heart : T0.radial;
					sp.position.set(x, y);
					sp.scale.set(
						((water ? 40 : hearts ? 36 : 90) * (1 - k * 0.2)) /
							(water ? 96 : hearts ? 64 : 256),
					);
					sp.tint = tint;
					sp.alpha = 0.8 - k * 0.2;
				}
			}
		});
		if (lastHit > 0 && t - lastHit < 0.4) {
			const u = (t - lastHit) / 0.4,
				sp = this.flyAddP.take();
			sp.texture = water ? T0.bubble : T0.radial;
			sp.position.set(wx, wy);
			sp.scale.set(
				(this.cellW(col.wild.c) * (0.8 + 1.4 * u)) / (water ? 96 : 256),
			);
			sp.tint = tint;
			sp.alpha = 0.9 * (1 - u);
		}
		if (got > 0) {
			const tx = this.amountTex(got, 0, 84),
				sp = this.flyP.take();
			sp.texture = tx;
			sp.position.set(wx, col.wild.r > 0 ? wy - CH * 0.55 : wy + CH * 0.55);
			sp.scale.set(Math.min(1, (this.cellW(col.wild.c) * 1.1) / tx.width));
			sp.alpha = fade;
		}
	}

	// ------------------------------------------------------------- text ---
	fmt(v, dec) {
		return formatMoney(v, this.spec.money, dec);
	}
	textTex(str, size) {
		const key = str + "|" + size;
		let tx = this.textCache.get(key);
		if (!tx) {
			tx = Texture.from(amountCanvas(str, this.amountStyle(), size));
			this.textCache.set(key, tx);
			if (this.textCache.size > 300) {
				const [k0, t0] = this.textCache.entries().next().value;
				t0.destroy(true);
				this.textCache.delete(k0);
			}
		}
		return tx;
	}
	amountTex(v, dec, size) {
		return this.textTex(this.fmt(v, dec), size);
	}

	/** Steady counter: fixed-advance glyph sprites, centred on x. */
	drawCounter(str, x, y, scale, alpha) {
		const gs = this.glyphs;
		let w = 0;
		for (const ch of str) w += (gs[ch] || gs[" "]).adv;
		let cx = x - (w * scale) / 2;
		for (const ch of str) {
			const g = gs[ch] || gs[" "];
			if (this.glyphTex[ch]) {
				const s = this.showP.take();
				s.texture = this.glyphTex[ch];
				s.position.set(cx + (g.adv * scale) / 2, y);
				s.scale.set(scale);
				s.alpha = alpha;
			}
			cx += g.adv * scale;
		}
		return w * scale;
	}

	// ---------------------------------------------------- the big win ---
	/** Show timing (seconds from the show start) from look.pacing. */
	showTimes() {
		const W = this.spec.win,
			Pc = this.spec.look.pacing,
			hasT = !!W.title && !!this.lookTex.title;
		const t0 = 0.05,
			plaque = hasT ? t0 + Pc.plaque : 0.1,
			count = plaque + 0.12;
		return {
			title: t0,
			titleDur: Pc.title,
			plaque,
			count,
			countEnd: count + W.countUp,
		};
	}
	drawShow(t) {
		const sp = this.spec,
			W = sp.win,
			LK = sp.look,
			B = LK.backdrop,
			P = this.plan,
			T0 = this.T0,
			V = this.V,
			SH = this.SH,
			vs = this.view.scale;
		this.showP.begin();
		this.showAddP.begin();
		this.backdropP.begin();
		this.dimG.clear();
		this.titleBox = null;
		this.amountBox = null;
		this.logoTop.alpha = 1;
		if (this.shineSpr) this.shineSpr.visible = false;
		let blur = 0;
		const sh = P.show;
		if (sh && t >= sh.t0) {
			const next = P.spins[P.afterSpin + 1],
				end = next ? next.t0 : Infinity,
				lt = t - sh.t0;
			const fade = next ? 1 - clamp((t - (end - 0.35)) / 0.35, 0, 1) : 1;
			if (fade > 0) {
				const TM = this.showTimes(),
					hasT = !!W.title && !!this.lookTex.title,
					hasA = W.amount != null;
				// the plaque never runs into the title (stacked or large titles push it down)
				const yT = SH.titleY,
					tH = hasT
						? this.lookTex.titleH *
							SH.k0 *
							(this.lookTex.titleLines === 2 ? 2.1 : 1.05)
						: 0;
				const yA =
					(hasT
						? Math.max(SH.amountY, yT + tH * 0.55 + SH.ph * 0.5)
						: (SH.titleY + SH.amountY) / 2) + SH.ady;
				// backdrop: the game stays visible under a dim, a colour cast, a radial burst and rays
				const a = easeOut(lt / 0.3) * fade * (hasT || hasA ? 1 : 0.5),
					bx = hasT && hasA ? (SH.tx + SH.ax) / 2 : hasT ? SH.tx : SH.ax,
					by = hasT && hasA ? (yT + yA) / 2 : yA,
					R = Math.max(V.w, V.h);
				if (B.style !== "none") {
					if (B.dim > 0)
						this.dimG
							.rect(-200, -200, S + 400, S + 400)
							.fill({ color: 0x000000, alpha: B.dim * a });
					if (B.style !== "dim") {
						const c0 = hex(B.colors[0]),
							c1 = hex(B.colors[B.colors.length - 1]);
						if (B.tint > 0)
							this.dimG
								.rect(-200, -200, S + 400, S + 400)
								.fill({ color: c1, alpha: B.tint * 0.4 * a });
						const r1 = this.backdropP.take();
						r1.texture = T0.radial;
						r1.position.set(bx, by);
						r1.scale.set((Math.min(V.w, V.h) * 1.3) / 256);
						r1.tint = c0;
						r1.alpha = Math.min(1, 0.2 + B.tint * 0.8) * a;
						const r2 = this.backdropP.take();
						r2.texture = T0.radial;
						r2.position.set(bx, by);
						r2.scale.set((Math.min(V.w, V.h) * 0.75) / 256);
						r2.tint = c0;
						r2.alpha = 0.45 * a;
						r2.blendMode = "add";
						if (
							this.lookTex.rays &&
							(B.style === "burst" || B.style === "starburst")
						) {
							const ry = this.backdropP.take();
							ry.texture = this.lookTex.rays;
							ry.position.set(bx, by);
							ry.scale.set(
								((R * 1.5) / 1024) * (0.9 + 0.1 * easeOut(lt / 0.6)),
							);
							ry.rotation = 0.2 + lt * B.spin * 0.4;
							ry.tint = hex(B.rayColor);
							ry.alpha = (B.style === "starburst" ? 0.5 : 0.38) * a;
							ry.blendMode = "add";
						}
					}
					blur = B.blur * a;
				}
				if (W.emblem === "logo" && this.logoTex()) {
					const L = this.logoTex(),
						kk = Math.min((0.5 * V.w) / L.width, (0.11 * V.h) / L.height),
						u = easeOutBack(clamp((lt - 0.05) / 0.45, 0, 1)),
						s = this.showP.take();
					s.texture = L;
					s.position.set(
						SH.tx,
						yT - SH.titleW * 0.16 - L.height * kk * 0.6 + 10 * Math.sin(lt * 2),
					);
					s.scale.set(kk * Math.max(0, u));
					s.alpha = fade;
				}
				// title: pop-in with overshoot and squash, a wobble, a slow breath
				if (hasT) {
					const tx = this.lookTex.title,
						k0 = SH.k0,
						u = (lt - TM.title) / TM.titleDur;
					if (u > 0) {
						const uu = clamp(u, 0, 1),
							base = Math.max(0, easeOutBack(uu, 2.4)),
							sq = Math.sin(Math.PI * uu) * (1 - uu);
						const lt2 = lt - TM.title - TM.titleDur,
							wob =
								lt2 > 0 ? 0.06 * Math.sin(lt2 * 19) * Math.exp(-lt2 * 5) : 0,
							br = 1 + 0.015 * Math.sin(lt * 3.1) * clamp(lt2, 0, 1);
						const sx = k0 * base * (1 - 0.22 * sq + wob) * br,
							sy = k0 * base * (1 + 0.3 * sq - wob) * br;
						const s = this.showP.take();
						s.texture = tx;
						s.anchor.set(...this.lookTex.titleAnchor);
						s.position.set(SH.tx, yT);
						s.scale.set(sx, sy);
						s.alpha = fade * clamp(u * 4, 0, 1);
						{
							const [ax, ay] = this.lookTex.titleAnchor,
								w = tx.width * k0,
								h = tx.height * k0;
							this.boxes.title = {
								x0: SH.tx - ax * w,
								y0: yT - ay * h,
								x1: SH.tx + (1 - ax) * w,
								y1: yT + (1 - ay) * h,
							};
						}
						{
							// The win title over the game logo: the logo gives way, so
							// two texts are never read through each other.
							const lb = this.boxes.logo,
								tb = this.boxes.title;
							if (
								lb &&
								tb.x0 < lb.x1 &&
								tb.x1 > lb.x0 &&
								tb.y0 < lb.y1 &&
								tb.y1 > lb.y0
							)
								this.logoTop.alpha = 1 - s.alpha;
						}
						this.titleBox = {
							x: SH.tx,
							y: yT,
							w: this.lookTex.titleW * k0,
							h:
								this.lookTex.titleH *
								k0 *
								(this.lookTex.titleLines === 2 ? 2 : 1.1),
							tex: tx,
							scale: k0,
						};
						// a shine sweeping across the letters
						if (LK.title.shine && lt2 > 0.15 && !this.lookTex.titleArt) {
							const per = 2.4,
								ph = ((lt2 - 0.15) % per) / 0.7;
							if (ph < 1) {
								if (!this.shineSpr) {
									this.shineMask = new Sprite(Texture.EMPTY);
									this.shineMask.anchor.set(0.5);
									this.shineSpr = new Sprite(this.T0.band);
									this.shineSpr.anchor.set(0.5);
									this.shineSpr.blendMode = "add";
									this.shineSpr.mask = this.shineMask;
									this.showC.addChild(this.shineMask);
									this.showC.addChild(this.shineSpr);
								}
								const m = this.shineMask;
								m.texture = tx;
								m.anchor.set(...this.lookTex.titleAnchor);
								m.position.set(SH.tx, yT);
								m.scale.set(sx, sy);
								const bw = SH.titleW * 0.16,
									x = SH.tx - SH.titleW * 0.65 + ph * SH.titleW * 1.3,
									b2 = this.shineSpr;
								b2.visible = true;
								b2.position.set(x, yT);
								b2.rotation = 0.35;
								b2.scale.set(bw / 64, (SH.titleW * 0.5) / 256);
								b2.alpha = 0.75 * Math.sin(Math.PI * ph) * fade;
								b2.tint = hex(LK.title.highlight);
								this.showC.setChildIndex(
									this.shineMask,
									this.showC.children.length - 2,
								);
								this.showC.setChildIndex(
									this.shineSpr,
									this.showC.children.length - 1,
								);
							}
						}
					}
				}
				// plaque and counter
				if (hasA) {
					const pu = (lt - TM.plaque) / 0.35;
					if (pu > 0) {
						const pop = Math.max(0, easeOutBack(clamp(pu, 0, 1), 2)),
							dec = sp.money.decimals;
						const cu = W.countUp > 0 ? easeOut((lt - TM.count) / W.countUp) : 1,
							v =
								Math.round(W.amount * Math.max(0, cu) * 10 ** dec) / 10 ** dec;
						const bump =
							lt > TM.countEnd
								? 1 +
									0.07 *
										Math.exp(-(lt - TM.countEnd) * 7) *
										Math.cos((lt - TM.countEnd) * 14)
								: 1;
						if (this.lookTex.plaque) {
							const q = this.showP.take();
							q.texture = this.lookTex.plaque;
							q.anchor.set(...this.lookTex.plaqueAnchor);
							q.position.set(SH.ax, yA);
							q.scale.set(pop * bump * (this.lookTex.plaqueScale || 1));
							q.alpha = fade;
						}
						const str = this.fmt(v, dec),
							fin = this.fmt(W.amount, dec);
						let wFin = 0;
						for (const ch of fin)
							wFin += (this.glyphs[ch] || this.glyphs[" "]).adv;
						const shape = this.lookTex.plateArt ? "panel" : LK.plaque.shape,
							inner =
								(this.lookTex.plateArt ? 0.62 : PLAQUE_INNER[shape]) * SH.pw;
						const scale =
							(shape === "none"
								? Math.min(Math.min(SH.pw * 1.9, 0.8 * V.w) / wFin, 2.1)
								: Math.min(inner / wFin, (SH.ph * 0.56) / 150)) *
							pop *
							bump;
						const wpx = this.drawCounter(
							str,
							SH.ax,
							yA + SH.ph * 0.02,
							scale,
							clamp(pu * 3, 0, 1) * fade,
						);
						this.amountBox = {
							x: SH.ax,
							y: yA,
							w: Math.max(wpx, SH.pw * 0.8),
							h: Math.max(150 * scale, SH.ph),
						};
						const bw =
								Math.max(
									wpx / Math.max(0.01, pop * bump),
									shape === "none" ? 0 : SH.pw,
								) / 2,
							bh =
								Math.max(
									(150 * scale) / Math.max(0.01, pop * bump),
									shape === "none" ? 0 : SH.ph,
								) / 2;
						this.boxes.plaque = {
							x0: SH.ax - bw,
							y0: yA - bh,
							x1: SH.ax + bw,
							y1: yA + bh,
						};
					}
				}
			}
		}
		if (blur > 0.05) {
			this.sceneBlur.strength = blur * vs * 1.5;
			this.scene.filters = [this.sceneBlur];
		} else this.scene.filters = null;
		this.showP.end();
		this.showAddP.end();
		this.backdropP.end();
	}

	/** When character ch enters (seconds). */
	charTime(ch) {
		const plan = this.plan;
		if (typeof ch.at === "number") return ch.at;
		if (ch.at === "win")
			return plan.show
				? plan.show.t0 + 0.1
				: (plan.spins.filter((s) => s.win.size).pop() || { tLand: 0 }).tLand;
		if (ch.at.startsWith("spin:")) {
			const s = plan.spins[+ch.at.slice(5)];
			return s ? s.tLand : 0;
		}
		return 0;
	}
	/** When character ch has left (seconds; the video's end when it stays). */
	charEnd(ch) {
		return ch.until == null
			? this.plan.dur
			: resolveAnchor(ch.until, this.plan.times);
	}

	/**
	 * Characters: placed by x/y (the anchor point, fractions of the visible frame) or, when those are
	 * null, by "side" (the automatic spots), per format (characters[].formats); drawn behind the slot,
	 * over it or over the win (layer); mirrored (flip); in and out with enter / exit.
	 */
	drawCharacters(t) {
		const pools = {
			"behind-reels": this.charBackP,
			"over-reels": this.charP,
			"over-win": this.charTopP,
		};
		for (const P of Object.values(pools)) P.begin();
		const G = this.G,
			sp = this.spec,
			V = this.V;
		this.charSprites = [];
		this.charPlace = [];
		sp.characters.forEach((ch, i) => {
			const cf = charFor(ch, this.fmtKey);
			let an = this.game.anims[ch.id],
				still = this.game.tex.chars[ch.id] || this.charStill(ch.id);
			// a small animation would be blown up: the still is the better picture then
			if (an && still && an.h < 0.6 * cf.height * G.SLOT_H) an = null;
			if (!an && !still) return;
			const at = this.charTime(ch),
				lt = t - at,
				tEnd = this.charEnd(ch);
			const tex = an ? this.animFrame(an, Math.max(0, lt), true) : still,
				th = an ? an.h : tex.height,
				tw = an ? an.w : tex.width; // anims are trimmed to their union box, bottom-aligned like the stills
			const h = cf.height * G.SLOT_H,
				k = h / th,
				w = tw * k,
				u = easeOut(lt / 0.6),
				centre = ch.anchor === "center";
			// the automatic spot from "side": wide formats beside the slot when there is room; tall ones over its edge
			const bottom = Math.min(V.y1 + h * 0.04, G.SLOT_Y + G.SLOT_H + h * 0.62);
			const xl = G.wide
					? Math.max(V.x0 + w * 0.36, G.SLOT_X - w * 0.25)
					: Math.max(V.x0 + w * 0.3, G.SLOT_X + w * 0.32),
				xr = G.wide
					? Math.min(V.x1 - w * 0.36, G.SLOT_X + G.SLOT_W + w * 0.25)
					: Math.min(V.x1 - w * 0.3, G.SLOT_X + G.SLOT_W - w * 0.32);
			const X =
				cf.x != null
					? V.x0 + cf.x * V.w
					: ch.side === "left"
						? xl
						: ch.side === "right"
							? xr
							: V.cx;
			const Y =
				cf.y != null ? V.y0 + cf.y * V.h : centre ? bottom - h / 2 : bottom;
			this.charPlace[i] = {
				x: (X - V.x0) / V.w,
				y: (Y - V.y0) / V.h,
				height: cf.height,
				auto: cf.x == null || cf.y == null,
			};
			if (lt < 0 || t >= tEnd) return;
			let x = X,
				y = Y + 8 * Math.sin(lt * 2.1),
				sc = k,
				alpha = 1;
			if (ch.enter === "slide") {
				const x0 =
					ch.side === "right" ? V.x1 + w : ch.side === "left" ? V.x0 - w : x;
				x = x0 + (x - x0) * u;
				if (ch.side === "center") y += (1 - u) * h;
			} else if (ch.enter === "rise") y += (1 - u) * h * 0.8;
			else sc = k * Math.max(0, easeOutBack(clamp(lt / 0.45, 0, 1)));
			// exit in the 0.5 s before "until" (or the end of the video)
			if (ch.exit !== "none") {
				const xu = clamp((t - (tEnd - 0.5)) / 0.5, 0, 1),
					e = xu * xu;
				if (ch.exit === "slide")
					x += (X < V.cx ? -1 : 1) * (Math.min(X - V.x0, V.x1 - X) + w) * e;
				else alpha = 1 - e;
			}
			const s = (pools[ch.layer] || this.charP).take();
			s.texture = tex;
			s.anchor.set(0.5, centre ? 0.5 : 1);
			s.alpha = alpha;
			s.position.set(x, y);
			s.scale.set(ch.flip ? -sc : sc, sc);
			this.charSprites[i] = s;
			const bw = tw * sc,
				bh = th * sc;
			this.boxes["char:" + i] = {
				x0: x - bw / 2,
				y0: centre ? y - bh / 2 : y - bh,
				x1: x + bw / 2,
				y1: centre ? y + bh / 2 : y,
			};
		});
		for (const P of Object.values(pools)) P.end();
	}

	/** Frame texture of an animation at local time lt (seconds), looping or holding the last frame. */
	animFrame(an, lt, loop) {
		const D = an.duration / 1000;
		let x = Math.max(0, lt);
		if (loop) x = x % D;
		else if (x >= D) return an.tex[an.tex.length - 1];
		let ms = x * 1000;
		for (let i = 0; i < an.durations.length; i++) {
			ms -= an.durations[i];
			if (ms < 0) return an.tex[i];
		}
		return an.tex[an.tex.length - 1];
	}
	/** The still PNG beside an animated character (shown while its animation loads). */
	charStill(id) {
		const a = (this.game.cat.animated || []).find((x) => x.id === id);
		return a && a.still ? this.game.tex.chars[a.still] : null;
	}
	/** Box around the big-win spin's winning cells (master px), or null. */
	winBox() {
		const P = this.plan,
			s =
				P.spins[P.afterSpin] || [...P.spins].reverse().find((x) => x.win.size);
		if (!s || !s.win.size) return null;
		let x0 = 1e9,
			y0 = 1e9,
			x1 = -1e9,
			y1 = -1e9;
		for (const kk of s.win) {
			const c = kk >> 4,
				r = kk & 15,
				rows = s.grid[c].length,
				x = this.colX(c),
				y = this.rowY(r, rows, c),
				w = this.cellW(c) / 2,
				h = this.cellH(rows) / 2;
			x0 = Math.min(x0, x - w);
			x1 = Math.max(x1, x + w);
			y0 = Math.min(y0, y - h);
			y1 = Math.max(y1, y + h);
		}
		return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, w: x1 - x0, h: y1 - y0 };
	}
	/** Bloom strength and the shockwave ripple for this instant. */
	drawPost(t) {
		const vs = this.view.scale,
			b = this.spec.post.bloom;
		if (this.bloomFA)
			for (const f of [this.bloomFA, this.bloomFB]) {
				f.enabled = b > 0.01;
				f.bloomScale = b;
				f.blur = (6 * vs) / 0.5625;
			}
		if (this.shockF) {
			const sh = this.fx.shock;
			if (sh && sh.p < 1) {
				const gp = this.cam.toGlobal({ x: sh.x, y: sh.y }),
					z = this.cam.scale.x * vs;
				this.shockF.enabled = true;
				this.shockF.center = { x: gp.x, y: gp.y };
				this.shockF.speed =
					(sh.r1 * 1.1 * z) / Math.max(0.3, sh.lt / Math.max(0.01, sh.p));
				this.shockF.time = sh.lt;
				this.shockF.amplitude = 26 * z * sh.op * (1 - sh.p) ** 1.5;
				this.shockF.wavelength = 200 * z;
				this.shockF.radius = sh.r1 * 1.25 * z;
			} else this.shockF.enabled = false;
		}
	}

	/** A cam-local master-px point on the canvas, as fractions of the canvas (0..1). */
	toScreen(x, y) {
		const p = this.cam.toGlobal({ x, y });
		return { x: p.x / this.app.screen.width, y: p.y / this.app.screen.height };
	}
	/** The element boxes of the last rendered frame as canvas fractions: { key: {x0, y0, x1, y1} }. */
	screenBoxes() {
		const out = {};
		for (const [k, b] of Object.entries(this.boxes || {})) {
			const p0 = this.toScreen(b.x0, b.y0),
				p1 = this.toScreen(b.x1, b.y1);
			out[k] = {
				x0: Math.min(p0.x, p1.x),
				y0: Math.min(p0.y, p1.y),
				x1: Math.max(p0.x, p1.x),
				y1: Math.max(p0.y, p1.y),
			};
		}
		return out;
	}
	/** Master px per canvas fraction now (the camera's zoom included). */
	masterPerScreen() {
		const z = this.cam.scale.x * this.view.scale;
		return { x: this.app.screen.width / z, y: this.app.screen.height / z };
	}

	/** Slot box in master pixels (for the UI). */
	slotRect() {
		const G = this.G;
		return G ? { x: G.SLOT_X, y: G.SLOT_Y, w: G.SLOT_W, h: G.SLOT_H } : null;
	}

	/**
	 * Bedlam (2026-10-29): the slot's inner proportions (window and reels
	 * relative to the slot box, in slot widths). Two formats whose shapes
	 * match draw the same slot, only scaled and moved, so the After Effects
	 * export renders its slot layers once and places them in both.
	 */
	slotShape() {
		const G = this.G;
		if (!G) return null;
		const u = G.SLOT_W;
		return [
			G.SLOT_H / u,
			(G.WIN_X - G.SLOT_X) / u,
			(G.WIN_Y - G.SLOT_Y) / u,
			G.WIN_W / u,
			G.WIN_H / u,
			...G.reels.flat().map((x) => (x - G.SLOT_X) / u),
		];
	}

	/**
	 * Bedlam (2026-10-29): the camera at the instant t without drawing
	 * (zoom z, pivot p, position q, master px), for placing a shared slot
	 * clip where this format's camera puts the slot.
	 */
	cameraAt(t) {
		this.state = this.stateAt(t);
		this.drawCamera(t);
		const c = this.cam;
		return {
			z: c.scale.x,
			px: c.pivot.x,
			py: c.pivot.y,
			qx: c.position.x,
			qy: c.position.y,
		};
	}
}
