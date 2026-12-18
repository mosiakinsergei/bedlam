// @ts-nocheck -- Slot Lab's measurement (slot-studio-pixi/src/main.js, measure and
// momentOf), ported as is: each part is rendered alone and its visible pixels
// boxed, in fractions of the visible frame. In a transparent layer the pixels
// are found by alpha instead of the clear colour.
import { PLACE_KEYS, placeFor } from "./spec";

const r3 = (v) => Math.round(v * 1000) / 1000;

/**
 * f: { key: '916' | '45' | '11' | '169' | '', label, crop }; restore() puts the
 * renderer back as the caller had it.
 */
export function measureScene(engine, plan, spec, f, restore) {
	const momentOf = (key) => {
		const show = plan.show,
			sp0 = plan.spins[0];
		if (key === "title" || key === "plaque")
			return show
				? Math.min(show.t1 - 0.05, show.t0 + engine.showTimes().countEnd + 0.3)
				: 0.05;
		if (key === "counter") {
			const s =
				plan.spins.find((x) => x.respin) ||
				plan.spins.find((x) => x.amount != null && x.win.size);
			return s ? Math.min(s.tHoldEnd - 0.05, s.tLand + 0.6) : 0.05;
		}
		if (key.startsWith("char:")) {
			const ch = spec.characters[+key.slice(5)];
			if (!ch) return 0.05;
			const a = engine.charTime(ch),
				b = engine.charEnd(ch);
			return Math.max(0, Math.min(b - 0.6, a + 0.8, plan.dur - 0.05));
		}
		return sp0 ? Math.max(0.05, sp0.t0 - 0.05) : 0.05;
	};

	const crop = f.crop,
		cw = crop[2] - crop[0],
		ch = crop[3] - crop[1];
	const w = 320,
		h = Math.round((w * ch) / cw),
		r = engine.app.renderer,
		E = engine;
	r.resize(w, h);
	engine.view = {
		scale: w / cw,
		x: (-crop[0] * w) / cw,
		y: (-crop[1] * w) / cw,
	};
	const c2 = document.createElement("canvas");
	c2.width = w;
	c2.height = h;
	const x2 = c2.getContext("2d", { willReadFrequently: true });
	const box = () => {
		x2.clearRect(0, 0, w, h);
		x2.drawImage(E.app.canvas, 0, 0);
		const d = x2.getImageData(0, 0, w, h).data;
		let X0 = w,
			Y0 = h,
			X1 = -1,
			Y1 = -1;
		for (let y = 0; y < h; y++)
			for (let x = 0; x < w; x++) {
				const i = (y * w + x) * 4;
				if (
					engine.transparent
						? d[i + 3] > 24
						: Math.abs(d[i] - 11) +
								Math.abs(d[i + 1] - 11) +
								Math.abs(d[i + 2] - 16) >
							24
				) {
					if (x < X0) X0 = x;
					if (x > X1) X1 = x;
					if (y < Y0) Y0 = y;
					if (y > Y1) Y1 = y;
				}
			}
		if (X1 < 0) return null;
		const b = { x0: X0 / w, y0: Y0 / h, x1: (X1 + 1) / w, y1: (Y1 + 1) / h };
		b.cx = (b.x0 + b.x1) / 2;
		b.cy = (b.y0 + b.y1) / 2;
		for (const k in b) b[k] = Math.round(b[k] * 1000) / 1000;
		return b;
	};
	// render only `keep` (and its ancestors); `only` filters keep's own children
	const solo = (keep, only) => {
		const saved = [],
			hide = (o) => {
				saved.push([o, o.visible]);
				o.visible = false;
			};
		let node = keep;
		while (node && node.parent) {
			for (const sib of node.parent.children) if (sib !== node) hide(sib);
			node = node.parent;
		}
		if (only) for (const c of keep.children) if (!only(c)) hide(c);
		const filt = E.scene.filters;
		E.scene.filters = null;
		E.app.render();
		const b = box();
		for (const [o, v] of saved) o.visible = v;
		E.scene.filters = filt;
		return b;
	};
	const out = {
		format: f.label,
		layoutFields:
			f.key === "169"
				? "look.layout.landscape"
				: f.key === "916" || f.key === "45"
					? "look.layout.portrait"
					: "look.layout.portrait (1:1 uses 86% of portrait.reels)",
	};
	try {
		const tSlot = plan.spins[0]
			? Math.max(0.05, plan.spins[0].t0 - 0.05)
			: 0.05;
		engine.renderFrame(tSlot);
		out.slot = solo(E.slot);
		if (E.logoTop.visible) out.logo = solo(E.logoTop);
		if (plan.show) {
			engine.renderFrame(
				Math.min(
					plan.show.t1 - 0.1,
					plan.show.t0 + engine.showTimes().countEnd + 0.4,
				),
			);
			out.title = E.lookTex.title
				? solo(E.showC, (c) => c.visible && c.texture === E.lookTex.title)
				: null;
			out.plaque = E.lookTex.plaque
				? solo(E.showC, (c) => c.visible && c.texture === E.lookTex.plaque)
				: null;
			out.amount = solo(
				E.showC,
				(c) =>
					c.visible &&
					c.texture !== E.lookTex.plaque &&
					c.texture !== E.lookTex.title &&
					c !== E.shineSpr &&
					c !== E.shineMask,
			);
			out.characters = spec.characters.length ? solo(E.charC) : null;
		}
		if (
			E.boxes.counter ||
			plan.spins.some((x) => x.respin || x.amount != null)
		) {
			engine.renderFrame(momentOf("counter"));
			const c = E.boxes.counter;
			if (c)
				out.counter = {
					x0: r3((c.x0 - crop[0]) / cw),
					y0: r3((c.y0 - crop[1]) / ch),
					x1: r3((c.x1 - crop[0]) / cw),
					y1: r3((c.y1 - crop[1]) / ch),
					cx: r3(((c.x0 + c.x1) / 2 - crop[0]) / cw),
					cy: r3(((c.y0 + c.y1) / 2 - crop[1]) / ch),
				};
		}
		// each character on its own, at its own moment, with the placement that put it there
		out.characterList = spec.characters.map((ch, i) => {
			const tc = momentOf("char:" + i);
			engine.renderFrame(tc);
			const sp = E.charSprites[i],
				cp = E.charPlace[i];
			const b = sp && sp.visible ? solo(sp.parent, (c) => c === sp) : null;
			return {
				i,
				id: ch.id,
				at: +tc.toFixed(2),
				box: b,
				x: cp ? r3(cp.x) : null,
				y: cp ? r3(cp.y) : null,
				height: cp ? r3(cp.height) : ch.height,
				fromSide: !!(cp && cp.auto),
				anchor: ch.anchor,
				layer: ch.layer,
				side: ch.side,
			};
		});
		out.place = Object.fromEntries(
			PLACE_KEYS.map((k) => [k, placeFor(spec.place[k], engine.fmtKey)]),
		);
		out.formatKey = engine.fmtKey || null;
	} finally {
		restore();
	}
	return out;
}
