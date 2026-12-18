// @ts-nocheck -- ported as is from the Slot Lab prototype (slot-studio-pixi/,
// reviewed against the real games in screenshots/v4). Typed at its edges:
// ../schema.ts (the spec) and ../index.ts (what the app calls).
// The win look drawn procedurally on 2D canvases (once per look, cached as
// textures by the engine): 3D extruded title lettering on an arc, the counter
// lettering, the plaques behind the amount, flat cartoon coins and ray fans.
// Everything is deterministic: same look -> same pixels.

import { FONTS, mkCanvas } from "./gen";
import { Rectangle, Texture } from "./pixi";

const fontCss = (font, size) => {
	const f = FONTS[font] || FONTS.lilita;
	return f.weight + " " + Math.round(size) + "px " + f.family;
};
const rgb = (h) => {
	const n = parseInt(h.slice(1), 16);
	return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const css = (c, a = 1) => "rgba(" + c.map(Math.round).join(",") + "," + a + ")";
const mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
const shade = (h, k) =>
	css(k >= 0 ? mix(rgb(h), [255, 255, 255], k) : mix(rgb(h), [0, 0, 0], -k));
const grad = (x, y0, y1, stops) => {
	const g = x.createLinearGradient(0, y0, 0, y1);
	stops.forEach((c, i) =>
		g.addColorStop(stops.length === 1 ? 0 : i / (stops.length - 1), c),
	);
	return g;
};

// ---------------------------------------------------------------- title ---
/** The visible content box of a canvas (alpha > 32): the title is centred and fitted by what is actually drawn
 *  (an extrusion angle, a tilt or a glow make the drawn letters asymmetric around the text origin). */
function contentBox(c) {
	const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data,
		W = c.width,
		H = c.height;
	let x0 = W,
		y0 = H,
		x1 = -1,
		y1 = -1;
	for (let y = 0; y < H; y += 2)
		for (let x = 0; x < W; x += 2)
			if (d[(y * W + x) * 4 + 3] > 32) {
				if (x < x0) x0 = x;
				if (x > x1) x1 = x;
				if (y < y0) y0 = y;
				if (y > y1) y1 = y;
			}
	if (x1 < 0) return { ax: 0.5, ay: 0.5, w: W, h: H };
	return {
		ax: (x0 + x1 + 1) / 2 / W,
		ay: (y0 + y1 + 1) / 2 / H,
		w: x1 - x0 + 2,
		h: y1 - y0 + 2,
	};
}
const fitInfo = (c) => {
	const b = contentBox(c);
	c.ax = b.ax;
	c.ay = b.ay;
	c.textW = b.w;
	c.contentH = b.h;
	return c;
};
/**
 * Glyph placement of a text on an arc: [{ch, x, y, rot, w}] around (0, 0).
 * arc > 0 arches up like a rainbow (the ends lower), arc < 0 sags.
 */
function arcLayout(x, text, size, arc, spacing = 0) {
	const chars = [...text],
		ws = chars.map((ch) => x.measureText(ch).width + spacing * size);
	const W = ws.reduce((a, b) => a + b, 0) - spacing * size;
	const th = Math.abs(arc) * 1.5,
		sign = arc >= 0 ? 1 : -1,
		R = th > 0.01 ? W / th : 0;
	let acc = 0;
	return {
		W,
		glyphs: chars.map((ch, i) => {
			const cxl = acc + ws[i] / 2 - (spacing * size) / 2 - W / 2;
			acc += ws[i];
			if (!R) return { ch, x: cxl, y: 0, rot: 0, w: ws[i] };
			const phi = cxl / R;
			return {
				ch,
				x: R * Math.sin(phi),
				y: sign * R * (1 - Math.cos(phi)),
				rot: sign * phi,
				w: ws[i],
			};
		}),
		sag: R ? R * (1 - Math.cos(th / 2)) : 0,
	};
}

/**
 * The win title as 3D lettering: a soft glow, an extruded side (stacked
 * offset layers getting darker with depth), outline rings (outer first), the
 * gradient face, an inner bevel (light top edge, dark bottom edge), a gloss
 * on the upper half and specular dots. Text on an arc, tilted.
 * T = look.title. Returns the canvas (centre of the canvas = centre of the text).
 */
export function titleCanvas(text, T, size = 180) {
	// stacked: two lines split at the word boundary that balances them best ("MEGA / BIG WIN")
	const words = text.trim().split(/\s+/);
	if (T.stack && words.length > 1) {
		let best = 1,
			bd = 1e9;
		for (let i = 1; i < words.length; i++) {
			const d = Math.abs(
				words.slice(0, i).join(" ").length - words.slice(i).join(" ").length,
			);
			if (d < bd) {
				bd = d;
				best = i;
			}
		}
		const lines = [
			words.slice(0, best).join(" "),
			words.slice(best).join(" "),
		].map((l) => titleCanvas(l, { ...T, stack: false }, size));
		const W = Math.max(...lines.map((c) => c.width)),
			gap = size * 0.92,
			H = Math.ceil(Math.max(lines[0].height, lines[1].height) + gap);
		const c = mkCanvas(W, H),
			x = c.getContext("2d");
		x.drawImage(
			lines[1],
			(W - lines[1].width) / 2,
			H / 2 + gap / 2 - lines[1].height / 2,
		);
		x.drawImage(
			lines[0],
			(W - lines[0].width) / 2,
			H / 2 - gap / 2 - lines[0].height / 2,
		);
		c.textH = size * 1.9;
		c.lines = 2;
		return fitInfo(c);
	}
	const m = mkCanvas(10, 10).getContext("2d");
	m.font = fontCss(T.font, size);
	const lay = arcLayout(m, text, size, T.arc, 0.01);
	const ow = T.outlines.reduce((a, o) => a + o.width, 0) * size,
		depth = T.extrude.depth * size;
	const pad = ow + depth + size * 0.5 + (T.glow ? size * 0.25 : 0);
	const tilt = (T.tilt * Math.PI) / 180,
		bw = lay.W + 2 * pad,
		bh = size * 1.2 + lay.sag + 2 * pad;
	const W = Math.ceil(
			Math.abs(bw * Math.cos(tilt)) + Math.abs(bh * Math.sin(tilt)),
		),
		H = Math.ceil(
			Math.abs(bw * Math.sin(tilt)) + Math.abs(bh * Math.cos(tilt)),
		);
	const c = mkCanvas(W, H),
		x = c.getContext("2d");
	const cy0 = -lay.sag / 2; // the arc's middle on the canvas centre
	const each = (ctx, fn, dx = 0, dy = 0) => {
		for (const g of lay.glyphs) {
			ctx.save();
			ctx.translate(W / 2, H / 2);
			ctx.rotate(tilt);
			ctx.translate(g.x + dx, g.y + cy0 + dy);
			ctx.rotate(g.rot);
			fn(ctx, g);
			ctx.restore();
		}
	};
	const setup = (ctx) => {
		ctx.font = fontCss(T.font, size);
		ctx.textAlign = "center";
		ctx.textBaseline = "middle";
		ctx.lineJoin = "round";
		ctx.miterLimit = 2;
	};
	setup(x);
	const yb = size * 0.04; // optical centre of caps
	const outer = T.outlines.length
		? T.outlines[T.outlines.length - 1].color
		: T.extrude.color;
	const ang = (T.extrude.angle * Math.PI) / 180,
		ex = Math.cos(ang),
		ey = Math.sin(ang);
	// glow
	if (T.glow) {
		x.save();
		x.shadowColor = T.glow;
		x.shadowBlur = size * 0.35;
		each(x, (ctx, g) => {
			ctx.lineWidth = 2 * ow + size * 0.04;
			ctx.strokeStyle = outer;
			ctx.strokeText(g.ch, 0, yb);
			ctx.fillStyle = outer;
			ctx.fillText(g.ch, 0, yb);
		});
		x.restore();
	}
	// extrusion: back to front, darker further back
	if (depth > 0.5) {
		const n = Math.max(2, Math.ceil(depth / 1.5));
		for (let k = n; k >= 1; k--) {
			const f = k / n,
				col = shade(T.extrude.color, -0.35 * f);
			each(
				x,
				(ctx, g) => {
					ctx.lineWidth = 2 * ow + 1;
					ctx.strokeStyle = col;
					ctx.strokeText(g.ch, 0, yb);
					ctx.fillStyle = col;
					ctx.fillText(g.ch, 0, yb);
				},
				ex * depth * f,
				ey * depth * f,
			);
		}
		// a light rim where the side meets the front
		each(
			x,
			(ctx, g) => {
				ctx.lineWidth = 2 * ow + 1;
				ctx.strokeStyle = shade(T.extrude.color, 0.25);
				ctx.strokeText(g.ch, 0, yb);
			},
			ex * Math.min(2, depth),
			ey * Math.min(2, depth),
		);
	}
	// outline rings, outer first
	let rest = ow;
	for (let i = T.outlines.length - 1; i >= 0; i--) {
		const o = T.outlines[i];
		if (rest > 0.3)
			each(x, (ctx, g) => {
				ctx.lineWidth = 2 * rest;
				ctx.strokeStyle = o.color;
				ctx.strokeText(g.ch, 0, yb);
			});
		// a soft inner shade on each ring makes it read as a rounded bevelled band
		if (rest > 2)
			each(x, (ctx, g) => {
				ctx.lineWidth = 2 * rest;
				ctx.strokeStyle = grad(ctx, -size * 0.55, size * 0.55, [
					"rgba(255,255,255,0.28)",
					"rgba(255,255,255,0)",
					"rgba(0,0,0,0.25)",
				]);
				ctx.strokeText(g.ch, 0, yb);
			});
		rest -= o.width * size;
	}
	// face
	each(x, (ctx, g) => {
		ctx.fillStyle = grad(ctx, -size * 0.42, size * 0.42, T.fill);
		ctx.fillText(g.ch, 0, yb);
	});
	// inner bevel: the face minus itself shifted gives the edge bands
	if (T.bevel > 0.01) {
		const L = mkCanvas(W, H),
			lx = L.getContext("2d");
		setup(lx);
		const band = (dy, color, alpha) => {
			lx.clearRect(0, 0, W, H);
			lx.globalCompositeOperation = "source-over";
			each(lx, (ctx, g) => {
				ctx.fillStyle = "#fff";
				ctx.fillText(g.ch, 0, yb);
			});
			lx.globalCompositeOperation = "destination-out";
			each(lx, (ctx, g) => {
				ctx.fillStyle = "#fff";
				ctx.fillText(g.ch, 0, yb + dy);
			});
			lx.globalCompositeOperation = "source-in";
			lx.fillStyle = color;
			lx.fillRect(0, 0, W, H);
			x.globalAlpha = alpha;
			x.drawImage(L, 0, 0);
			x.globalAlpha = 1;
		};
		band(size * 0.035, T.highlight, 0.9 * T.bevel);
		band(-size * 0.04, shade(T.fill[T.fill.length - 1], -0.45), 0.6 * T.bevel);
		// gloss on the upper half
		each(x, (ctx, g) => {
			ctx.fillStyle = grad(ctx, -size * 0.45, size * 0.02, [
				"rgba(255,255,255," + (0.5 * T.bevel).toFixed(3) + ")",
				"rgba(255,255,255,0)",
			]);
			ctx.fillText(g.ch, 0, yb);
		});
		// specular dots, clipped to the letters
		lx.globalCompositeOperation = "source-over";
		lx.clearRect(0, 0, W, H);
		each(lx, (ctx, g) => {
			ctx.fillStyle = "#fff";
			ctx.fillText(g.ch, 0, yb);
		});
		lx.globalCompositeOperation = "source-in";
		each(lx, (ctx, g) => {
			ctx.fillStyle = T.highlight;
			ctx.beginPath();
			ctx.ellipse(
				-g.w * 0.18,
				-size * 0.25,
				size * 0.045,
				size * 0.03,
				-0.5,
				0,
				Math.PI * 2,
			);
			ctx.fill();
		});
		x.globalAlpha = Math.min(1, T.bevel * 1.2);
		x.drawImage(L, 0, 0);
		x.globalAlpha = 1;
	}
	c.textH = size;
	return fitInfo(c);
}

/** Counter / small amounts: gradient fill, one outline, a shallow 3D drop. */
export function amountCanvas(text, st, size) {
	const m = mkCanvas(10, 10).getContext("2d");
	m.font = fontCss(st.font, size);
	const tw = m.measureText(text).width,
		ow = size * (st.outlineWidth ?? 0.11),
		dp = size * (st.depth ?? 0.07),
		pad = ow + dp + size * 0.2;
	const W = Math.ceil(tw + 2 * pad),
		H = Math.ceil(size * 1.25 + 2 * pad),
		c = mkCanvas(W, H),
		x = c.getContext("2d");
	x.font = fontCss(st.font, size);
	x.textAlign = "center";
	x.textBaseline = "middle";
	x.lineJoin = "round";
	const cx = W / 2,
		cy = H / 2 + size * 0.04;
	if (dp > 0.5)
		for (let k = Math.ceil(dp); k >= 1; k--) {
			x.lineWidth = 2 * ow;
			x.strokeStyle = shade(st.outline, -0.4);
			x.strokeText(text, cx, cy + k);
			x.fillStyle = shade(st.outline, -0.4);
			x.fillText(text, cx, cy + k);
		}
	x.lineWidth = 2 * ow;
	x.strokeStyle = st.outline;
	x.strokeText(text, cx, cy);
	x.fillStyle = grad(x, cy - size * 0.42, cy + size * 0.42, st.fill);
	x.fillText(text, cx, cy);
	x.save();
	x.globalCompositeOperation = "source-atop";
	x.fillStyle = grad(x, cy - size * 0.5, cy, [
		"rgba(255,255,255,0.4)",
		"rgba(255,255,255,0)",
	]);
	x.fillRect(0, 0, W, cy);
	x.restore();
	return c;
}
/** Steady counter glyphs in the amount style (equal digit advance). */
export function amountGlyphs(st, size, extra = "") {
	const chars = [...new Set([..."0123456789.,$€£ xX+'", ...extra])].join(""),
		m = mkCanvas(10, 10).getContext("2d");
	m.font = fontCss(st.font, size);
	const digitW = Math.max(
			..."0123456789".split("").map((d) => m.measureText(d).width),
		),
		set = {};
	for (const ch of chars)
		set[ch] = {
			canvas: ch === " " ? null : amountCanvas(ch, st, size),
			adv: /[0-9]/.test(ch)
				? digitW
				: ch === " "
					? size * 0.28
					: m.measureText(ch).width,
		};
	set.size = size;
	return set;
}

// --------------------------------------------------------------- plaques ---
/** The plaque body as a Path2D in a w×h box (union of sub-shapes; fill 'nonzero'). */
function plaquePath(shape, w, h) {
	const p = new Path2D(),
		cy = h / 2;
	const rr = (x, y, ww, hh, r) => p.roundRect(x, y, ww, hh, r);
	const circ = (cx, cy2, r) => {
		p.moveTo(cx + r, cy2);
		p.arc(cx, cy2, r, 0, Math.PI * 2);
	};
	if (shape === "bone") {
		const r = h * 0.27,
			kx = h * 0.4;
		rr(kx * 0.9, cy - h * 0.27, w - kx * 1.8, h * 0.54, h * 0.1);
		for (const x0 of [kx, w - kx]) {
			circ(x0, cy - h * 0.22, r);
			circ(x0, cy + h * 0.22, r);
		}
	} else if (shape === "pill") rr(0, 0, w, h, h / 2);
	else if (shape === "panel") rr(0, 0, w, h, h * 0.22);
	else if (shape === "frame") rr(0, 0, w, h, h * 0.08);
	else if (shape === "ribbon") {
		const t = h * 0.42; // the tails sit lower, behind; the body is the middle band
		p.moveTo(t * 0.4, h * 0.08);
		p.lineTo(w - t * 0.4, h * 0.08);
		p.quadraticCurveTo(w - t * 0.2, cy, w - t * 0.4, h * 0.92);
		p.lineTo(t * 0.4, h * 0.92);
		p.quadraticCurveTo(t * 0.2, cy, t * 0.4, h * 0.08);
		p.closePath();
	} else if (shape === "gem") {
		const c = h * 0.3;
		p.moveTo(c, 0);
		p.lineTo(w - c, 0);
		p.lineTo(w, cy);
		p.lineTo(w - c, h);
		p.lineTo(c, h);
		p.lineTo(0, cy);
		p.closePath();
	} else if (shape === "scroll") {
		rr(h * 0.25, h * 0.06, w - h * 0.5, h * 0.88, h * 0.04);
		for (const x0 of [h * 0.25, w - h * 0.25]) {
			p.moveTo(x0 + h * 0.2, cy);
			p.ellipse(x0, cy, h * 0.2, h * 0.5, 0, 0, Math.PI * 2);
		}
	} else if (shape === "cloud") {
		rr(h * 0.3, h * 0.12, w - h * 0.6, h * 0.76, h * 0.38);
		const n = Math.max(3, Math.round((w / h) * 1.6));
		for (let i = 0; i <= n; i++) {
			const xx = h * 0.35 + ((w - h * 0.7) * i) / n;
			circ(xx, h * 0.28, h * (0.2 + 0.06 * ((i * 7) % 3)));
			circ(xx + h * 0.15, h * 0.74, h * (0.18 + 0.05 * ((i * 5) % 3)));
		}
		circ(h * 0.32, cy, h * 0.32);
		circ(w - h * 0.32, cy, h * 0.32);
	} else rr(0, 0, w, h, h * 0.2);
	return p;
}

/**
 * A plaque behind the amount: drop shadow, outline (stroked under the
 * filled body, so internal seams of the union vanish), gradient body, inner
 * shade at the bottom, a gloss highlight on top, and per-shape details
 * (ribbon tails, scroll rolls, gem facets, frame corners).
 * Q = look.plaque; w, h = the body box in px. Returns { canvas, ox, oy } (body origin on the canvas).
 */
export function plaqueCanvas(Q, w, h) {
	if (Q.shape === "none") return null;
	const ow = Math.max(2, Q.outlineWidth * h),
		m = ow + h * 0.25,
		tails = Q.shape === "ribbon" ? h * 0.55 : 0;
	const W = Math.ceil(w + 2 * m + 2 * tails),
		H = Math.ceil(h + 2 * m + h * 0.1),
		c = mkCanvas(W, H),
		x = c.getContext("2d");
	const ox = m + tails,
		oy = m;
	x.translate(ox, oy);
	const body = plaquePath(Q.shape, w, h),
		fill0 = Q.fill[0],
		fillN = Q.fill[Q.fill.length - 1];
	// ribbon tails: behind the body, lower, darker, with a V notch and a fold
	if (Q.shape === "ribbon") {
		for (const s of [-1, 1]) {
			const xe = s < 0 ? -tails : w + tails,
				xi = s < 0 ? h * 0.35 : w - h * 0.35,
				t = new Path2D();
			t.moveTo(xi, h * 0.28);
			t.lineTo(xe, h * 0.28);
			t.lineTo(xe + s * -h * 0.28, h * 0.66);
			t.lineTo(xe, h * 1.04);
			t.lineTo(xi, h * 1.04);
			t.closePath();
			x.lineJoin = "round";
			x.lineWidth = 2 * ow;
			x.strokeStyle = Q.outline;
			x.stroke(t);
			x.fillStyle = grad(x, h * 0.28, h * 1.04, [
				shade(fillN, -0.2),
				shade(fillN, -0.5),
			]);
			x.fill(t);
			const fold = new Path2D();
			fold.moveTo(xi, h * 0.92);
			fold.lineTo(xi + s * h * 0.2, h * 1.04);
			fold.lineTo(xi, h * 1.04);
			fold.closePath();
			x.fillStyle = shade(fillN, -0.7);
			x.fill(fold);
		}
	}
	// drop shadow
	x.save();
	x.shadowColor = "rgba(0,0,0,0.5)";
	x.shadowBlur = h * 0.12;
	x.shadowOffsetY = h * 0.07;
	x.fillStyle = "rgba(0,0,0,0.6)";
	x.fill(body);
	x.restore();
	// outline: a rounded band in the outline colour, lit on top
	x.lineJoin = "round";
	x.lineWidth = 2 * ow;
	x.strokeStyle = Q.outline;
	x.stroke(body);
	x.lineWidth = 2 * ow;
	x.strokeStyle = grad(x, -ow, h + ow, [
		"rgba(255,255,255,0.45)",
		"rgba(255,255,255,0)",
		"rgba(0,0,0,0.35)",
	]);
	x.stroke(body);
	x.lineWidth = Math.max(1.5, ow * 0.25);
	x.strokeStyle = shade(Q.outline, -0.55);
	x.save();
	x.translate(0, 0);
	x.stroke(body);
	x.restore();
	// body
	x.fillStyle = grad(
		x,
		0,
		h,
		Q.fill.length > 1
			? Q.fill
			: [shade(fill0, 0.2), fill0, shade(fill0, -0.25)],
	);
	x.fill(body);
	x.save();
	x.clip(body);
	// inner shade along the bottom edge: the body minus itself shifted up, blurred, kept inside the body
	{
		const I = mkCanvas(W, H),
			ix = I.getContext("2d");
		ix.translate(ox, oy);
		ix.fillStyle = shade(fillN, -0.45);
		ix.fill(body);
		ix.globalCompositeOperation = "destination-out";
		ix.translate(0, -h * 0.1);
		ix.fill(body);
		x.save();
		x.setTransform(1, 0, 0, 1, 0, 0);
		x.filter = "blur(" + Math.max(1, Math.round(h * 0.04)) + "px)";
		x.globalAlpha = 0.85;
		x.drawImage(I, 0, 0);
		x.restore();
	}
	// gloss: a soft band on the upper part
	const gl = x.createLinearGradient(0, 0, 0, h * 0.55);
	gl.addColorStop(0, css(rgb(Q.highlight), 0.75));
	gl.addColorStop(1, css(rgb(Q.highlight), 0));
	x.fillStyle = gl;
	x.beginPath();
	x.ellipse(w / 2, h * 0.18, w * 0.46, h * 0.3, 0, 0, Math.PI * 2);
	x.fill();
	// details
	if (Q.shape === "bone") {
		for (const x0 of [h * 0.4, w - h * 0.4]) {
			x.fillStyle = css(rgb(Q.highlight), 0.7);
			x.beginPath();
			x.ellipse(
				x0 - h * 0.06,
				h * 0.12,
				h * 0.1,
				h * 0.05,
				-0.4,
				0,
				Math.PI * 2,
			);
			x.fill();
		}
	} else if (Q.shape === "gem") {
		const c2 = h * 0.3;
		x.strokeStyle = css(rgb(Q.highlight), 0.35);
		x.lineWidth = Math.max(1, h * 0.02);
		x.beginPath();
		x.moveTo(c2 * 1.5, h * 0.18);
		x.lineTo(w - c2 * 1.5, h * 0.18);
		x.lineTo(w - c2 * 0.6, h / 2);
		x.lineTo(w - c2 * 1.5, h * 0.82);
		x.lineTo(c2 * 1.5, h * 0.82);
		x.lineTo(c2 * 0.6, h / 2);
		x.closePath();
		x.stroke();
	} else if (Q.shape === "scroll") {
		for (const x0 of [h * 0.25, w - h * 0.25]) {
			const g = x.createLinearGradient(x0 - h * 0.2, 0, x0 + h * 0.2, 0);
			g.addColorStop(0, shade(fillN, -0.5));
			g.addColorStop(0.5, shade(fill0, 0.25));
			g.addColorStop(1, shade(fillN, -0.5));
			x.fillStyle = g;
			x.beginPath();
			x.ellipse(x0, h / 2, h * 0.2, h * 0.5, 0, 0, Math.PI * 2);
			x.fill();
		}
	} else if (Q.shape === "frame") {
		x.lineWidth = Math.max(2, h * 0.035);
		x.strokeStyle = css(rgb(Q.outline), 0.9);
		x.beginPath();
		x.roundRect(h * 0.1, h * 0.1, w - h * 0.2, h * 0.8, h * 0.05);
		x.stroke();
	}
	x.restore();
	if (Q.shape === "frame" || Q.shape === "gem") {
		// jewels at the ends / corners
		const jewel = (jx, jy, r) => {
			const g = x.createRadialGradient(
				jx - r * 0.3,
				jy - r * 0.3,
				1,
				jx,
				jy,
				r,
			);
			g.addColorStop(0, "#ffffff");
			g.addColorStop(
				0.35,
				Q.highlight === "#ffffff" ? shade(Q.outline, 0.2) : Q.highlight,
			);
			g.addColorStop(1, shade(Q.outline, -0.6));
			x.fillStyle = g;
			x.beginPath();
			x.arc(jx, jy, r, 0, Math.PI * 2);
			x.fill();
			x.lineWidth = Math.max(1, r * 0.25);
			x.strokeStyle = Q.outline;
			x.stroke();
		};
		if (Q.shape === "gem") {
			jewel(0, h / 2, h * 0.13);
			jewel(w, h / 2, h * 0.13);
			jewel(w / 2, 0, h * 0.16);
		} else
			for (const [jx, jy] of [
				[0, 0],
				[w, 0],
				[0, h],
				[w, h],
			])
				jewel(jx, jy, h * 0.1);
	}
	return { canvas: c, ox, oy, w, h };
}

/** Where the amount fits on a plaque body (inner width share). */
export const PLAQUE_INNER = {
	bone: 0.66,
	pill: 0.84,
	ribbon: 0.8,
	gem: 0.72,
	scroll: 0.7,
	frame: 0.82,
	panel: 0.84,
	cloud: 0.7,
	none: 1,
};
/** Plaque body aspect (w / h). */
export const PLAQUE_ASPECT = {
	bone: 3.3,
	pill: 4.2,
	ribbon: 4.4,
	gem: 4.6,
	scroll: 4.2,
	frame: 4.2,
	panel: 4.0,
	cloud: 3.4,
	none: 4,
};

// ----------------------------------------------------------------- coins ---
/** A flat cartoon coin face (256 px): outline, rim, face, emblem, a highlight crescent. */
export function flatCoinFace(C, glyph) {
	const S = 256,
		c = mkCanvas(S, S),
		x = c.getContext("2d"),
		r = S / 2;
	const [face, rim, dark] = [
		C.colors[0],
		C.colors[1] || shade(C.colors[0], -0.2),
		C.colors[2] || shade(C.colors[0], -0.45),
	];
	x.fillStyle = C.outline;
	x.beginPath();
	x.arc(r, r, r - 1, 0, Math.PI * 2);
	x.fill();
	x.fillStyle = rim;
	x.beginPath();
	x.arc(r, r, r - 9, 0, Math.PI * 2);
	x.fill();
	x.fillStyle = face;
	x.beginPath();
	x.arc(r, r, r - 26, 0, Math.PI * 2);
	x.fill();
	// inner ring (embossed edge of the field)
	x.lineWidth = 6;
	x.strokeStyle = dark;
	x.globalAlpha = 0.55;
	x.beginPath();
	x.arc(r, r, r - 28, Math.PI * 0.15, Math.PI * 1.05);
	x.stroke();
	x.globalAlpha = 1;
	emblem(x, C.emblem, r, r, 62, dark, glyph || C.letter, C.font);
	// highlight crescent (upper left) and a soft shade (lower right)
	x.save();
	x.beginPath();
	x.arc(r, r, r - 9, 0, Math.PI * 2);
	x.clip();
	x.fillStyle = "rgba(255,255,255,0.35)";
	x.beginPath();
	x.arc(r, r, r - 12, Math.PI * 0.95, Math.PI * 1.6);
	x.arc(r + 14, r + 14, r - 12, Math.PI * 1.6, Math.PI * 0.95, true);
	x.fill();
	x.fillStyle = "rgba(0,0,0,0.12)";
	x.beginPath();
	x.arc(r, r, r - 9, -Math.PI * 0.1, Math.PI * 0.6);
	x.arc(r - 12, r - 12, r - 9, Math.PI * 0.6, -Math.PI * 0.1, true);
	x.fill();
	x.restore();
	return c;
}
function emblem(x, kind, cx, cy, R, color, glyph, font) {
	x.fillStyle = color;
	x.strokeStyle = color;
	if (kind === "star") {
		x.beginPath();
		for (let i = 0; i < 10; i++) {
			const a = (i * Math.PI) / 5 - Math.PI / 2,
				rr = i % 2 ? R * 0.42 : R;
			x.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
		}
		x.closePath();
		x.lineJoin = "round";
		x.lineWidth = 10;
		x.globalAlpha = 0.25;
		x.stroke();
		x.globalAlpha = 1;
		x.lineWidth = 7;
		x.stroke();
		x.globalAlpha = 0.3;
		x.fill();
		x.globalAlpha = 1;
	} else if (kind === "crown") {
		x.beginPath();
		x.moveTo(cx - R * 0.8, cy + R * 0.45);
		x.lineTo(cx - R * 0.85, cy - R * 0.45);
		x.lineTo(cx - R * 0.4, cy);
		x.lineTo(cx, cy - R * 0.65);
		x.lineTo(cx + R * 0.4, cy);
		x.lineTo(cx + R * 0.85, cy - R * 0.45);
		x.lineTo(cx + R * 0.8, cy + R * 0.45);
		x.closePath();
		x.lineJoin = "round";
		x.lineWidth = 8;
		x.stroke();
		x.globalAlpha = 0.3;
		x.fill();
		x.globalAlpha = 1;
	} else if (kind === "heart") {
		x.save();
		x.translate(cx, cy + R * 0.1);
		x.scale(R / 32, R / 32);
		x.beginPath();
		x.moveTo(0, 24);
		x.bezierCurveTo(-28, 4, -28, -22, -12, -22);
		x.bezierCurveTo(-4, -22, 0, -14, 0, -10);
		x.bezierCurveTo(0, -14, 4, -22, 12, -22);
		x.bezierCurveTo(28, -22, 28, 4, 0, 24);
		x.restore();
		x.lineWidth = 7;
		x.stroke();
		x.globalAlpha = 0.3;
		x.fill();
		x.globalAlpha = 1;
	} else if ((kind === "currency" || kind === "letter") && glyph) {
		x.font =
			"400 " +
			Math.round(R * 2) +
			"px " +
			(FONTS[font] || FONTS.luckiest).family;
		x.textAlign = "center";
		x.textBaseline = "middle";
		x.lineWidth = 7;
		x.strokeText(glyph, cx, cy + R * 0.1);
		x.globalAlpha = 0.3;
		x.fillText(glyph, cx, cy + R * 0.1);
		x.globalAlpha = 1;
	}
}

/** A spinning flat coin, N frames (F px): the face foreshortened, a flat edge band in the dark colour, no metal shading. */
export function flatCoinSheet(face, C, N = 32, F = 160) {
	const per = 8,
		c = mkCanvas(F * per, F * Math.ceil(N / per)),
		x = c.getContext("2d");
	const R = F * 0.45,
		th = R * 0.16,
		dark = C.colors[2] || shade(C.colors[0], -0.45);
	for (let i = 0; i < N; i++) {
		const a = (i / N) * Math.PI * 2,
			co = Math.cos(a),
			si = Math.sin(a),
			cx = (i % per) * F + F / 2,
			cy = Math.floor(i / per) * F + F / 2,
			rx = Math.max(0.8, Math.abs(co) * R);
		// edge: stacked ellipses back to front, an outline around them, flat dark colour
		const steps = 10;
		for (let k = 0; k <= steps; k++) {
			const o = (k / steps - 0.5) * th * si;
			x.fillStyle = C.outline;
			x.beginPath();
			x.ellipse(cx + o, cy, rx + 2.5, R + 2.5, 0, 0, Math.PI * 2);
			x.fill();
		}
		for (let k = 0; k <= steps; k++) {
			const o = (k / steps - 0.5) * th * si;
			x.fillStyle = dark;
			x.beginPath();
			x.ellipse(cx + o, cy, rx, R, 0, 0, Math.PI * 2);
			x.fill();
		}
		const fx = cx + 0.5 * th * si;
		x.save();
		x.beginPath();
		x.ellipse(fx, cy, rx, R, 0, 0, Math.PI * 2);
		x.clip();
		x.translate(fx, cy);
		x.scale(co, 1);
		x.drawImage(face, -R, -R, 2 * R, 2 * R);
		x.restore();
		if (Math.abs(co) < 0.999) {
			x.fillStyle =
				"rgba(0,0,0," + (0.25 * (1 - Math.abs(co))).toFixed(3) + ")";
			x.beginPath();
			x.ellipse(fx, cy, rx, R, 0, 0, Math.PI * 2);
			x.fill();
		}
	}
	const base = Texture.from(c);
	const frames = [...Array(N)].map(
		(_, i) =>
			new Texture({
				source: base.source,
				frame: new Rectangle((i % per) * F, Math.floor(i / per) * F, F, F),
			}),
	);
	frames.F = F;
	frames.R = R;
	return frames;
}

// ------------------------------------------------------------------ rays ---
/** n rays from the centre, soft (burst) or hard-edged alternating wedges (starburst), white; tint it. */
export function rayFan(n, hard, size = 1024) {
	const c = mkCanvas(size, size),
		x = c.getContext("2d"),
		r = size / 2;
	x.translate(r, r);
	for (let i = 0; i < n; i++) {
		const a0 = (i / n) * Math.PI * 2,
			w = (Math.PI / n) * (hard ? 1 : 0.55);
		const g = x.createRadialGradient(0, 0, 0, 0, 0, r);
		if (hard) {
			g.addColorStop(0, "rgba(255,255,255,0.9)");
			g.addColorStop(0.7, "rgba(255,255,255,0.55)");
			g.addColorStop(1, "rgba(255,255,255,0)");
		} else {
			g.addColorStop(0, "rgba(255,255,255,1)");
			g.addColorStop(0.5, "rgba(255,255,255,0.4)");
			g.addColorStop(1, "rgba(255,255,255,0)");
		}
		x.fillStyle = g;
		x.beginPath();
		x.moveTo(0, 0);
		x.arc(0, 0, r, a0 - w / 2, a0 + w / 2);
		x.closePath();
		x.fill();
	}
	if (!hard) {
		x.setTransform(1, 0, 0, 1, 0, 0);
		const t = mkCanvas(size, size),
			tx = t.getContext("2d");
		tx.filter = "blur(" + Math.round(size / 90) + "px)";
		tx.drawImage(c, 0, 0);
		x.clearRect(0, 0, size, size);
		x.drawImage(t, 0, 0);
	}
	return Texture.from(c);
}
