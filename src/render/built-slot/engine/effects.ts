// @ts-nocheck -- ported as is from the Slot Lab prototype (slot-studio-pixi/,
// reviewed against the real games in screenshots/v4). Typed at its edges:
// ../schema.ts (the spec) and ../index.ts (what the app calls).
// Slot Lab effects: the spec's effects[] list drawn as a pure function of t.
// Every particle's motion is closed-form from its seeds in the plan (no
// simulation state), so preview, scrubbing and the frame-stepped export are
// identical. Depth: each particle has z in 0..1; far ones are smaller, slower,
// darker and blurred, near ones are bigger with motion-blur ghosts.

import {
	coinFace2,
	coinSheet2,
	confettiTexture,
	emberTexture,
	gemTexture,
	metalFrom,
	ringTexture,
	softRaysTexture,
	sweepTexture,
} from "./gen";
import { flatCoinFace, flatCoinSheet } from "./lookgen";
import { BlurFilter, Container, Graphics, Sprite, Texture } from "./pixi";
import { clamp, hash } from "./plan";
import { placeFor } from "./spec";

const S = 1920,
	TAU = Math.PI * 2;
const easeOut = (u) => 1 - (1 - clamp(u, 0, 1)) ** 3;
const hexN = (c) => parseInt(c.slice(1), 16);
const shadeN = (n, k) => {
	const r = ((n >> 16) & 255) * k,
		g = ((n >> 8) & 255) * k,
		b = (n & 255) * k;
	return (Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(b);
};
const FESTIVE = [
	0xff4f6a, 0xffd23a, 0x3ad8ff, 0x7dff6a, 0xff7ad9, 0xffffff, 0xff9a2a,
];
const BLEND = { normal: "normal", add: "add", screen: "screen" };

class Pool {
	constructor(parent) {
		this.parent = parent;
		this.items = [];
		this.i = 0;
	}
	begin() {
		this.i = 0;
	}
	take(blend) {
		let o = this.items[this.i];
		if (!o) {
			o = new Sprite(Texture.WHITE);
			this.parent.addChild(o);
			this.items.push(o);
		}
		this.i++;
		o.visible = true;
		o.alpha = 1;
		o.rotation = 0;
		o.scale.set(1);
		o.anchor.set(0.5);
		o.tint = 0xffffff;
		o.blendMode = blend || "normal";
		return o;
	}
	end() {
		for (let j = this.i; j < this.items.length; j++)
			this.items[j].visible = false;
	}
}

export class Effects {
	constructor(engine, layers) {
		this.E = engine;
		this.layers = layers;
		this.slots = [];
		this.coins = new Map();
		this.T = {
			rays1: softRaysTexture(3, 22),
			rays2: softRaysTexture(17, 9),
			ring: ringTexture(),
			sweep: sweepTexture(),
			gem: gemTexture(),
			confetti: confettiTexture(),
			ember: emberTexture(),
		};
	}
	reset() {
		for (const f of this.coins.values()) f[0].source.destroy();
		this.coins.clear();
	}

	slot(i) {
		let s = this.slots[i];
		if (s) return s;
		const root = new Container(),
			mk = (blur) => {
				const c = new Container();
				root.addChild(c);
				const f = blur ? new BlurFilter({ strength: 0, quality: 2 }) : null;
				if (f) c.filters = [f];
				return { c, f, P: new Pool(c) };
			};
		s = {
			root,
			far: mk(true),
			mid: mk(false),
			near: mk(true),
			g: new Graphics(),
			sweepC: new Container(),
			maskSpr: new Sprite(Texture.EMPTY),
			maskG: new Graphics(),
		};
		root.addChild(s.g);
		root.addChild(s.sweepC);
		root.addChild(s.maskSpr);
		root.addChild(s.maskG);
		s.sweepP = new Pool(s.sweepC);
		s.maskSpr.anchor.set(0.5);
		s.maskSpr.renderable = true;
		this.slots[i] = s;
		return s;
	}

	/** Which texture an effect draws with: built-in, a game element, or an animation. */
	source(e) {
		const g = this.E.game,
			T0 = this.E.T0,
			id = e.element,
			sp = this.E.spec;
		if (
			id === "coin" ||
			(id === null &&
				["shower", "fountain", "burst", "toward"].includes(e.type))
		) {
			// the game's coin: look.coins (flat cartoon / metallic / the game's coin art); an effect tint overrides the face colour
			const LC = sp.look.coins,
				art = g.cat.coin && g.fx[g.cat.coin] ? g.fx[g.cat.coin] : null,
				useArt = LC.style === "art" && art;
			const C = { ...LC, colors: e.tint ? [e.tint] : LC.colors };
			const glyph =
				LC.emblem === "currency"
					? (sp.money.text || "$").slice(0, 2)
					: LC.emblem === "letter"
						? LC.letter
						: null;
			const key = JSON.stringify([C, useArt ? "art" : "", glyph]);
			let fr = this.coins.get(key);
			if (!fr) {
				if (C.style === "flat" && !useArt)
					fr = flatCoinSheet(flatCoinFace(C, glyph), C);
				else {
					const m = metalFrom(C.colors[0]);
					fr = coinSheet2(
						coinFace2(
							m,
							LC.emblem === "currency" || LC.emblem === "letter" ? glyph : null,
							useArt ? art.canvas : null,
						),
						m,
					);
				}
				this.coins.set(key, fr);
			}
			return { kind: "coin", frames: fr, long: 2 * fr.R };
		}
		const B = {
			sparkle: T0.glint,
			bubble: T0.bubble,
			confetti: this.T.confetti,
			ember: this.T.ember,
			gem: this.T.gem,
			star: T0.star,
			glow: T0.radial,
		};
		if (B[id])
			return {
				kind: "tex",
				tex: B[id],
				long:
					id === "glow" || id === "ember"
						? B[id].width * 0.5
						: Math.max(B[id].width, B[id].height),
				builtin: id,
			};
		if (g.anims[id])
			return {
				kind: "anim",
				anim: g.anims[id],
				long: Math.max(g.anims[id].w, g.anims[id].h),
			};
		const st = g.sym[id]
			? g.sym[id].tex
			: g.tex.chars[id] || (g.fx[id] && g.fx[id].tex);
		if (st)
			return { kind: "tex", tex: st, long: Math.max(st.width, st.height) };
		// an animation that is not loaded (yet): its symbol's still, else a glow
		const a = (g.cat.animated || []).find((x) => x.id === id);
		if (a && a.symbol && g.sym[a.symbol])
			return {
				kind: "tex",
				tex: g.sym[a.symbol].tex,
				long: Math.max(g.sym[a.symbol].w, g.sym[a.symbol].h),
			};
		if (a && a.still && g.tex.chars[a.still]) {
			const t = g.tex.chars[a.still];
			return { kind: "tex", tex: t, long: Math.max(t.width, t.height) };
		}
		return { kind: "tex", tex: T0.radial, long: 128 };
	}

	setSpec(spec, plan) {
		for (const L of Object.values(this.layers)) L.removeChildren();
		this.list = plan.effects.map((pe) => {
			const s = this.slot(pe.i);
			this.layers[pe.e.layer].addChild(s.root);
			return { pe, s, src: this.source(pe.e) };
		});
	}

	/** Boxes the origins refer to, in master px: {x, y, w, h} (x, y = centre). */
	box(origin) {
		const E = this.E,
			G = E.G,
			tb = E.titleBox,
			ab = E.amountBox,
			V = E.V;
		switch (origin) {
			case "top":
				return { x: V.cx, y: V.y0 - 90, w: V.w * 0.85, h: 0 };
			case "bottom":
				return { x: V.cx, y: V.y1 + 70, w: V.w * 0.85, h: 0 };
			case "left":
				return { x: V.x0 - 80, y: V.cy, w: 0, h: V.h * 0.75 };
			case "right":
				return { x: V.x1 + 80, y: V.cy, w: 0, h: V.h * 0.75 };
			case "center":
				return { x: V.cx, y: V.cy, w: 200, h: 200 };
			case "screen":
				return { x: V.cx, y: V.cy, w: V.w, h: V.h };
			case "slot":
				return {
					x: G.SLOT_X + G.SLOT_W / 2,
					y: G.SLOT_Y + G.SLOT_H / 2,
					w: G.SLOT_W,
					h: G.SLOT_H,
				};
			case "slotBottom":
				return {
					x: G.SLOT_X + G.SLOT_W / 2,
					y: G.SLOT_Y + G.SLOT_H * 0.92,
					w: G.SLOT_W * 0.6,
					h: 0,
				};
			case "title":
				return tb
					? { x: tb.x, y: tb.y, w: tb.w, h: tb.h }
					: ab
						? { ...ab }
						: { x: 960, y: G.WIN_Y + G.WIN_H / 2, w: 700, h: 160 };
			case "amount":
				return ab
					? { ...ab }
					: tb
						? { x: tb.x, y: tb.y, w: tb.w, h: tb.h }
						: { x: 960, y: G.WIN_Y + G.WIN_H / 2 + 120, w: 600, h: 130 };
			case "winCells":
				return (
					E.winBox() || {
						x: G.WIN_X + G.WIN_W / 2,
						y: G.WIN_Y + G.WIN_H / 2,
						w: G.WIN_W,
						h: G.WIN_H,
					}
				);
			default:
				return { x: 960, y: 960, w: 200, h: 200 };
		}
	}

	render(t) {
		const vs = this.E.view.scale;
		this.shock = null;
		for (const { pe, s, src } of this.list || []) {
			const e = pe.e,
				pools = [s.far.P, s.mid.P, s.near.P, s.sweepP];
			pools.forEach((p) => p.begin());
			s.g.clear();
			s.maskG.clear();
			s.sweepC.mask = null;
			s.maskSpr.visible = false;
			s.far.f.strength = (e.type === "toward" ? 2 : 4.5) * e.depth * vs;
			s.near.f.strength = (e.type === "toward" ? 7 : 1.1) * e.depth * vs;
			s.far.f.enabled = e.depth > 0.05;
			s.near.f.enabled = e.depth > 0.05;
			if (t >= pe.t0 - 0.001 && e.opacity > 0) this.draw(pe, s, src, t);
			pools.forEach((p) => p.end());
		}
	}

	draw(pe, s, src, t) {
		const e = pe.e,
			type = e.type === "rain" ? "shower" : e.type,
			win = pe.t1 - pe.t0,
			box = { ...this.box(e.origin) };
		// the effect's own move / size (dx, dy, scale, per format)
		const PL = placeFor(e, this.E.fmtKey),
			kS = PL.scale,
			V = this.E.V;
		box.x += PL.dx * V.w;
		box.y += PL.dy * V.h;
		box.w *= kS;
		box.h *= kS;
		const blend = BLEND[e.blend] || "normal",
			tint = e.tint ? hexN(e.tint) : null,
			op = e.opacity;
		const lt = t - pe.t0;
		// ---- one-shot light effects
		if (type === "flash") {
			const p = lt / Math.max(0.05, win);
			if (p > 1) return;
			const a = op * (p < 0.08 ? p / 0.08 : (1 - (p - 0.08) / 0.92) ** 2);
			s.g
				.rect(-300, -300, S + 600, S + 600)
				.fill({ color: tint ?? 0xffffff, alpha: a });
			s.g.blendMode = blend === "normal" ? "normal" : "add";
			return;
		}
		if (type === "godrays") {
			const fin = easeOut(lt / 0.5),
				fout = clamp((pe.t1 - t) / 0.45, 0, 1),
				a = op * fin * fout;
			if (a <= 0.002) return;
			const reach = Math.max(200, e.size[1]) * kS,
				c0 = tint ?? hexN(this.E.spec.look.backdrop.rayColor),
				sp = e.speed,
				P = s.mid.P;
			const col =
				(((((c0 >> 16) & 255) * 0.7 + 76) << 16) |
					((((c0 >> 8) & 255) * 0.7 + 76) << 8) |
					((c0 & 255) * 0.7 + 76)) >>>
				0; // light is paler than its colour
			const breathe = 1 + 0.04 * Math.sin(lt * 1.3);
			const r1 = P.take("add");
			r1.texture = this.T.rays1;
			r1.position.set(box.x, box.y);
			r1.scale.set(((reach * 2) / 1024) * breathe * (0.85 + 0.15 * fin));
			r1.rotation = 0.3 + lt * 0.07 * sp;
			r1.tint = col;
			r1.alpha = 0.95 * a;
			const r2 = P.take("add");
			r2.texture = this.T.rays2;
			r2.position.set(box.x, box.y);
			r2.scale.set(((reach * 1.6) / 1024) * (0.9 + 0.1 * fin));
			r2.rotation = -lt * 0.045 * sp;
			r2.tint = col;
			r2.alpha = (0.7 + 0.1 * Math.sin(lt * 2.1)) * a;
			const r3 = P.take("add");
			r3.texture = this.T.rays1;
			r3.position.set(box.x, box.y);
			r3.scale.set((reach * 1.15) / 1024);
			r3.rotation = 1.7 - lt * 0.11 * sp;
			r3.tint = 0xffffff;
			r3.alpha = 0.3 * a;
			const core = P.take("add");
			core.texture = this.E.T0.radial;
			core.position.set(box.x, box.y);
			core.scale.set((reach * 0.7) / 256);
			core.tint = col;
			core.alpha = 0.16 * a;
			return;
		}
		if (type === "shockwave") {
			const p = lt / Math.max(0.1, win);
			if (p > 1) return;
			const r0 = e.size[0] * kS,
				r1 = Math.max(r0 + 10, e.size[1] * kS),
				col = tint ?? 0xffffff,
				P = s.mid.P;
			for (const [d, w, al] of [
				[0, 1, 1],
				[0.14, 0.72, 0.3],
			]) {
				const q = (p - d) / (1 - d);
				if (q < 0) continue;
				const r = r0 + (r1 - r0) * easeOut(q),
					ring = P.take("add");
				ring.texture = this.T.ring;
				ring.position.set(box.x, box.y);
				ring.scale.set(((r * 2) / 512) * w, ((r * 2) / 512) * w * 0.82);
				ring.tint = col;
				ring.alpha = op * al * (1 - q) ** 1.4;
			}
			this.shock = { x: box.x, y: box.y, p, lt, r1, op };
			return;
		}
		if (type === "lightSweep") {
			const per = 1.7 / e.speed,
				dur = 0.65 / e.speed,
				n = pe.parts.length;
			const k = Math.floor(lt / per);
			if (k >= n) return;
			const p = (lt - k * per) / dur;
			if (p < 0 || p > 1) return;
			const tb = this.E.titleBox,
				useTitle = e.origin === "title" && tb && tb.tex;
			if (useTitle) {
				const m = s.maskSpr;
				m.visible = true;
				m.texture = tb.tex;
				m.position.set(tb.x, tb.y);
				m.scale.set(tb.scale);
				s.sweepC.mask = m;
			} else if (e.origin !== "screen") {
				s.maskG
					.rect(box.x - box.w / 2, box.y - box.h / 2, box.w, box.h)
					.fill(0xffffff);
				s.sweepC.mask = s.maskG;
			}
			const bw = Math.max(40, e.size[0] * kS),
				x = box.x - box.w * 0.7 + p * box.w * 1.4,
				b = s.sweepP.take("add");
			b.texture = this.T.sweep;
			b.position.set(x, box.y);
			b.scale.set((bw / 256) * 2.2, (box.h * 2.4 + 60) / 64);
			b.rotation = 0.38;
			b.tint = tint ?? 0xffffff;
			b.alpha = op * Math.sin(Math.PI * p);
			return;
		}
		// ---- particles
		const dd = e.depth,
			P = [s.far.P, s.mid.P, s.near.P];
		for (let i = 0; i < pe.parts.length; i++) {
			const q = pe.parts[i],
				r = q.r,
				z = q.z,
				kz = 1 - dd * 0.55 * (1 - z),
				vz = 1 - dd * 0.38 * (1 - z),
				bz = 1 - dd * 0.3 * (1 - z);
			const pool =
				dd > 0.05 ? (z < 0.33 ? P[0] : z > 0.86 ? P[2] : P[1]) : P[1];
			const size = (e.size[0] + (e.size[1] - e.size[0]) * r[7]) * kz * kS,
				spd = e.speed * vz;
			const st = this.particle(type, e, pe, i, q, t, spd, box, win);
			if (!st) continue;
			const pl =
				type === "toward" && dd > 0.05
					? st.scale < 0.7
						? P[0]
						: st.scale > 2.6
							? P[2]
							: P[1]
					: pool;
			const drawAt = (x, y, alpha, ghost) => {
				const o = pl.take(src.kind === "coin" ? "normal" : blend);
				const k = (size / src.long) * (st.scale ?? 1);
				if (src.kind === "coin") {
					const fr = src.frames,
						th = ((st.flip % TAU) + TAU) % TAU;
					o.texture = fr[Math.floor((th / TAU) * fr.length) % fr.length];
					o.scale.set(k, k * st.squash);
				} else if (src.kind === "anim") {
					o.texture = this.E.animFrame(src.anim, t - pe.t0 + r[5] * 3, true);
					o.scale.set(k * (st.sx ?? 1), k);
				} else {
					o.texture = src.tex;
					o.scale.set(k * (st.sx ?? 1), k);
				}
				o.position.set(x, y);
				o.rotation = st.rot || 0;
				const baseTint =
					src.builtin === "confetti" && !tint
						? FESTIVE[Math.floor(r[6] * FESTIVE.length)]
						: src.kind === "coin"
							? 0xffffff
							: (tint ?? 0xffffff);
				o.tint = bz < 0.995 ? shadeN(baseTint, bz) : baseTint;
				o.alpha = alpha;
				return o;
			};
			const a = st.alpha * op;
			if (a <= 0.004) continue;
			// motion blur: ghosts along the path for fast near particles
			if (st.prev && dd > 0.05 && z > 0.5) {
				const v = Math.hypot(st.x - st.prev.x, st.y - st.prev.y) * 45;
				if (v > 800) {
					const g1 = Math.min(0.22, v / 9000);
					for (const k of [0.25, 0.5, 0.75, 1])
						drawAt(
							st.x + (st.prev.x - st.x) * k,
							st.y + (st.prev.y - st.y) * k,
							a * g1 * (1.25 - k),
							true,
						);
				}
			}
			drawAt(st.x, st.y, a);
			// coins: a specular glint when the face turns to the light
			if (src.kind === "coin" && z > 0.4) {
				const th = ((st.flip % TAU) + TAU) % TAU,
					c = Math.cos(th - 0.45);
				if (c > 0.93) {
					const gl = s.mid.P.take("add");
					gl.texture = this.E.T0.glint;
					gl.position.set(st.x - size * 0.18, st.y - size * 0.2);
					gl.scale.set((((size * 0.75) / 128) * (c - 0.93)) / 0.07);
					gl.alpha = a * 0.9;
					gl.rotation = r[3];
				}
			}
		}
		// the trail's head
		if (type === "trail" && lt >= 0 && t < pe.t1) {
			const lap = 1.8 / e.speed,
				th = (TAU * lt) / lap,
				rx = box.w * 0.55 + 60,
				ry = box.h * 0.75 + 40,
				h = s.mid.P.take("add");
			h.texture = this.E.T0.radial;
			h.position.set(box.x + Math.cos(th) * rx, box.y + Math.sin(th) * ry);
			h.scale.set((e.size[1] * kS * 2.4) / 256);
			h.tint = tint ?? 0xfff2c4;
			h.alpha = op * clamp(lt / 0.2, 0, 1) * clamp((pe.t1 - t) / 0.3, 0, 1);
		}
	}

	/** Closed-form state of particle i at time t: {x, y, rot, alpha, scale, flip, squash, sx, prev}. */
	particle(type, e, pe, i, q, t, spd, box, win) {
		const r = q.r,
			t0 = pe.t0,
			grav = e.gravity,
			spin = e.spin,
			n = pe.parts.length;
		const winFade = e.end != null ? clamp((pe.t1 + 0.6 - t) / 0.6, 0, 1) : 1;
		const flipOf = (u) =>
			r[1] * TAU + (5 + 7 * r[2]) * spin * (r[3] < 0.5 ? -1 : 1) * u;
		const coinish = (u, x, y, prevXY) => ({
			x,
			y,
			rot: r[4] * TAU + (r[5] - 0.5) * 3 * spin * u,
			alpha: 1,
			flip: flipOf(u),
			squash: 0.55 + 0.45 * Math.abs(Math.cos(r[6] * TAU + (1 + 3 * r[2]) * u)),
			prev: prevXY,
		});
		if (type === "shower" || type === "confetti") {
			const span =
					e.end == null ? Math.min(3.0, win) : Math.max(0.1, win - 0.9),
				tb = t0 + span * r[2] ** 1.15,
				u = t - tb;
			if (u < 0) return null;
			const conf = type === "confetti";
			const x0 = box.x + (r[0] - 0.5) * Math.max(box.w, 300),
				y0 = box.y - 40 - r[1] * 160;
			const v0 = (conf ? 120 + 160 * r[3] : 260 + 420 * r[3]) * spd,
				g = (conf ? 520 : 1700) * grav * spd * spd;
			const at = (uu) => {
				const sway = conf
					? 70 * Math.sin(uu * (1.4 + r[4]) + r[5] * 6)
					: 22 * Math.sin(uu * 2.1 + r[5] * 6);
				return [
					x0 + (r[4] - 0.5) * 220 * spd * uu + sway,
					y0 + v0 * uu + 0.5 * g * uu * uu,
				];
			};
			const [x, y] = at(u);
			if (y > S + 260 || u > 9) return null;
			const prev = at(Math.max(0, u - 1 / 45));
			if (conf)
				return {
					x,
					y,
					rot: r[5] * TAU + u * 1.6 * spin * (r[6] - 0.5) * 2,
					alpha: winFade * clamp(u / 0.15, 0, 1),
					sx: Math.cos(u * (5 + 6 * r[6]) * spin + r[1] * 6),
					prev: { x: prev[0], y: prev[1] },
				};
			const st = coinish(u, x, y, { x: prev[0], y: prev[1] });
			st.alpha = winFade * clamp(u / 0.1, 0, 1);
			return st;
		}
		if (type === "fountain") {
			const span =
					e.end == null ? Math.min(1.8, win * 0.6) : Math.max(0.1, win - 1.2),
				tb = t0 + span * r[2],
				u = t - tb;
			if (u < 0) return null;
			const x0 = box.x + (r[0] - 0.5) * Math.max(box.w, 120),
				y0 = box.y,
				vy = -(1350 + 900 * r[3]) * spd,
				vx = (r[4] - 0.5) * 1700 * spd,
				g = Math.max(0, 2900 * grav) * spd * spd;
			const at = (uu) => [x0 + vx * uu, y0 + vy * uu + 0.5 * g * uu * uu];
			const [x, y] = at(u);
			if (y > S + 260 || u > 5) return null;
			const prev = at(Math.max(0, u - 1 / 45)),
				st = coinish(u, x, y, { x: prev[0], y: prev[1] });
			st.alpha =
				winFade * clamp(u / 0.08, 0, 1) * (g > 0 ? 1 : clamp(1 - u / 2, 0, 1));
			return st;
		}
		if (type === "toward") {
			// out of the win at the camera: world (X, Y, Z) projected with f / Z; Z goes from 1 (the title plane) towards 0.
			// A few particles get very close (huge, out of focus); the rest fly past at the sides.
			// emitted through the whole window (the real games keep throwing coins while the counter runs), denser at the start
			const span = Math.max(
					0.4,
					(e.end == null
						? Math.min(win, this.E.plan.show ? this.E.plan.show.t1 - t0 : win)
						: win) - 1.0,
				),
				tb = t0 + span * r[2] ** 1.35,
				u = t - tb;
			if (u < 0) return null;
			const life = (1.1 + 1.0 * r[3]) / Math.max(0.2, e.speed);
			if (u > life) return null;
			const close = r[6] > 0.86,
				zEnd = close ? 0.1 + 0.08 * r[5] : 0.35 + 0.4 * r[5];
			const ang = r[0] * TAU,
				spread = 0.18 + 0.5 * r[1];
			const at = (uu) => {
				const f = clamp(uu / life, 0, 1),
					Z = 1 - (1 - zEnd) * (1 - (1 - f) ** 1.6),
					ex = 0.45 + 0.55 * easeOut(f * 1.6); // born on a ring around the origin, so the counter stays readable
				const X =
						Math.cos(ang) * spread * box.w * 0.9 * ex +
						(r[4] - 0.5) * box.w * 0.25,
					Y =
						Math.sin(ang) * spread * box.w * 0.6 * ex +
						0.5 * 900 * grav * uu * uu * Z;
				return [box.x + X / Z, box.y + Y / Z, 1 / Z];
			};
			const [x, y, k] = at(u),
				prev = at(Math.max(0, u - 1 / 45));
			const st = coinish(u, x, y, { x: prev[0], y: prev[1] });
			st.scale = k * 0.45;
			st.alpha =
				winFade * clamp(u / 0.08, 0, 1) * clamp((life - u) / 0.15, 0, 1);
			return st;
		}
		if (type === "burst") {
			const tb = t0 + 0.06 * r[2],
				u = t - tb,
				life = (0.9 + 0.8 * r[4]) / Math.max(0.3, e.speed);
			if (u < 0 || u > life) return null;
			const a = r[0] * TAU,
				v = (600 + 1500 * r[3]) * spd,
				k = 2.4;
			const at = (uu) => {
				const d = (v * (1 - Math.exp(-k * uu))) / k;
				return [
					box.x + Math.cos(a) * d,
					box.y + Math.sin(a) * d * 0.85 + 0.5 * 420 * grav * uu * uu,
				];
			};
			const [x, y] = at(u),
				prev = at(Math.max(0, u - 1 / 45)),
				f = u / life;
			const st = coinish(u, x, y, { x: prev[0], y: prev[1] });
			st.alpha = (1 - f) ** 1.2 * clamp(u / 0.04, 0, 1);
			st.scale = 1 - 0.4 * f;
			st.rot = a + u * 2 * spin;
			return st;
		}
		if (type === "swirl") {
			const tb = t0 + Math.min(1.2, win) * r[2],
				u = t - tb,
				life = (1.6 + 0.9 * r[3]) / Math.max(0.3, e.speed);
			if (u < 0 || u > life) return null;
			const f = u / life,
				ang =
					r[0] * TAU + (2.5 + 1.5 * r[4]) * e.speed * u * (r[5] < 0.5 ? -1 : 1),
				rad = 40 + (Math.max(box.w, 200) * 0.55 + 140) * easeOut(f);
			return {
				x: box.x + Math.cos(ang) * rad,
				y: box.y + Math.sin(ang) * rad * 0.5,
				rot: ang * spin,
				alpha: Math.sin(Math.PI * f) * winFade,
				scale: 1 - 0.3 * f,
			};
		}
		if (type === "trail") {
			const lap = 1.8 / e.speed,
				life = 0.55,
				tt = t - t0 - (i / n) * lap;
			if (tt < 0) return null;
			const k = Math.floor(tt / lap),
				u = tt - k * lap;
			if (u > life) return null;
			const tb = t - u;
			if (tb > pe.t1) return null;
			const th = (TAU * (tb - t0)) / lap,
				rx = box.w * 0.55 + 60,
				ry = box.h * 0.75 + 40,
				out = 1 + 0.25 * u;
			return {
				x: box.x + Math.cos(th) * rx * out + (hash(i, k, 3) - 0.5) * 30,
				y:
					box.y + Math.sin(th) * ry * out + (hash(i, k, 4) - 0.5) * 30 + 40 * u,
				rot: r[1] * TAU,
				alpha: 1 - u / life,
				scale: 1 - (0.6 * u) / life,
			};
		}
		// continuous, cycling particles: float, bubbles, embers, sparkles
		const L =
			(type === "sparkles"
				? 0.5 + 0.6 * r[3]
				: type === "float"
					? 2.5 + 2.5 * r[3]
					: 2.2 + 1.8 * r[3]) / Math.max(0.1, e.speed);
		const tt = t - t0 - r[2] * L;
		if (tt < 0) return null;
		const k = Math.floor(tt / L),
			u = tt - k * L,
			f = u / L;
		if (t - u > pe.t1) return null;
		const hx = hash(i, k, 1),
			hy = hash(i, k, 2),
			endFade = clamp((pe.t1 - t) / 0.4, 0, 1);
		if (type === "sparkles") {
			const w = Math.max(box.w, 160) * 1.15,
				h = Math.max(box.h, 120) * 1.6;
			return {
				x: box.x + (hx - 0.5) * w,
				y: box.y + (hy - 0.5) * h,
				rot: r[5] * Math.PI + u * spin,
				alpha: endFade,
				scale: Math.sin(Math.PI * f) ** 1.5,
			};
		}
		if (type === "float") {
			const w = Math.max(box.w, 300),
				h = Math.max(box.h, 300);
			return {
				x: box.x + (hx - 0.5) * w + 30 * Math.sin(u * 0.9 + r[5] * 6),
				y: box.y + (hy - 0.5) * h + grav * 400 * u,
				rot: r[5] * TAU + u * 0.6 * spin,
				alpha: Math.sin(Math.PI * f) * endFade,
			};
		}
		// bubbles and embers rise from the bottom of the box
		const w = Math.max(box.w, 300),
			y0 = box.h > 0 ? box.y + box.h / 2 : box.y,
			rise =
				(900 + 700 * r[4]) *
				Math.max(0.2, -grav * 2) *
				(type === "embers" ? 0.8 : 1);
		const x =
				box.x +
				(hx - 0.5) * w +
				(type === "embers"
					? 50 * Math.sin(u * 2.3 + r[5] * 6) + 30 * u * (r[6] - 0.5)
					: 24 * Math.sin(u * 4.2 + r[5] * 6)),
			y = y0 - f * rise;
		const fl =
			type === "embers" ? 0.55 + 0.45 * hash(Math.floor(t * 18), i, 7) : 1;
		return {
			x,
			y,
			rot: type === "embers" ? 0 : r[5],
			alpha: Math.min(1, f * 8) * (1 - f ** 3) * fl * endFade,
			scale: type === "embers" ? 1 - 0.6 * f : 1,
		};
	}
}
