// @ts-nocheck -- ported as is from the Slot Lab prototype (slot-studio-pixi/,
// reviewed against the real games in screenshots/v4). Typed at its edges:
// ../schema.ts (the spec) and ../index.ts (what the app calls).
// Textures the Studio draws itself on 2D canvases once at load: glow
// sprites, rays, the generated reel frames, text and the spinning coin sheet.
import { Rectangle, Texture } from "./pixi";

export function mkCanvas(w, h) {
	const c = document.createElement("canvas");
	c.width = Math.max(1, Math.round(w));
	c.height = Math.max(1, Math.round(h));
	return c;
}
const tex = (c) => Texture.from(c);

/** White radial falloff, tint it for coloured glows. */
export function radialTexture(size = 256, hard = 0) {
	const c = mkCanvas(size, size),
		x = c.getContext("2d"),
		r = size / 2;
	const g = x.createRadialGradient(r, r, 0, r, r, r);
	g.addColorStop(0, "rgba(255,255,255,1)");
	if (hard) g.addColorStop(hard, "rgba(255,255,255,0.85)");
	g.addColorStop(1, "rgba(255,255,255,0)");
	x.fillStyle = g;
	x.fillRect(0, 0, size, size);
	return tex(c);
}

/** 14 soft rays from the centre (the jackpot sunburst). */
export function raysTexture(size = 1024, n = 14) {
	const c = mkCanvas(size, size),
		x = c.getContext("2d"),
		r = size / 2;
	x.translate(r, r);
	for (let i = 0; i < n; i++) {
		x.rotate((Math.PI * 2) / n);
		const g = x.createLinearGradient(0, 0, r, 0);
		g.addColorStop(0, "rgba(255,255,255,0.9)");
		g.addColorStop(1, "rgba(255,255,255,0)");
		x.fillStyle = g;
		x.beginPath();
		x.moveTo(0, 0);
		x.lineTo(r, -r * 0.075);
		x.lineTo(r, r * 0.075);
		x.closePath();
		x.fill();
	}
	return tex(c);
}

/** Four-point glint (sparkles). */
export function glintTexture(size = 128) {
	const c = mkCanvas(size, size),
		x = c.getContext("2d"),
		r = size / 2;
	x.translate(r, r);
	const g = x.createRadialGradient(0, 0, 0, 0, 0, r * 0.35);
	g.addColorStop(0, "rgba(255,255,255,1)");
	g.addColorStop(1, "rgba(255,255,255,0)");
	x.fillStyle = g;
	x.fillRect(-r, -r, size, size);
	for (const rot of [0, Math.PI / 2]) {
		x.save();
		x.rotate(rot);
		const lg = x.createLinearGradient(-r, 0, r, 0);
		lg.addColorStop(0, "rgba(255,255,255,0)");
		lg.addColorStop(0.5, "rgba(255,255,255,1)");
		lg.addColorStop(1, "rgba(255,255,255,0)");
		x.fillStyle = lg;
		x.beginPath();
		x.moveTo(-r, 0);
		x.lineTo(0, -r * 0.06);
		x.lineTo(r, 0);
		x.lineTo(0, r * 0.06);
		x.closePath();
		x.fill();
		x.restore();
	}
	return tex(c);
}

/** A bubble: thin bright rim, faint body, a highlight. */
export function bubbleTexture(size = 96) {
	const c = mkCanvas(size, size),
		x = c.getContext("2d"),
		r = size / 2;
	const g = x.createRadialGradient(r, r, r * 0.55, r, r, r * 0.98);
	g.addColorStop(0, "rgba(255,255,255,0.08)");
	g.addColorStop(0.85, "rgba(255,255,255,0.55)");
	g.addColorStop(1, "rgba(255,255,255,0)");
	x.fillStyle = g;
	x.beginPath();
	x.arc(r, r, r * 0.98, 0, Math.PI * 2);
	x.fill();
	x.fillStyle = "rgba(255,255,255,0.85)";
	x.beginPath();
	x.ellipse(r * 0.68, r * 0.62, r * 0.16, r * 0.1, -0.6, 0, Math.PI * 2);
	x.fill();
	return tex(c);
}

/** Vertical light band (expanding-wild sweep, light shafts). */
export function bandTexture(w = 64, h = 256) {
	const c = mkCanvas(w, h),
		x = c.getContext("2d");
	const g = x.createLinearGradient(0, 0, 0, h);
	g.addColorStop(0, "rgba(255,255,255,0)");
	g.addColorStop(0.7, "rgba(255,255,255,1)");
	g.addColorStop(1, "rgba(255,255,255,0)");
	x.fillStyle = g;
	x.fillRect(0, 0, w, h);
	const s = x.getImageData(0, 0, w, h); // soften the sides
	for (let i = 0; i < w; i++) {
		const k = Math.sin((Math.PI * (i + 0.5)) / w);
		for (let j = 0; j < h; j++) s.data[(j * w + i) * 4 + 3] *= k;
	}
	x.putImageData(s, 0, 0);
	return tex(c);
}

/** cos⁴ vignette (as CC Vignette) for a w×h frame. */
export function vignetteCanvas(w, h, amount, aovDeg) {
	const c = mkCanvas(w, h),
		x = c.getContext("2d");
	const A = amount / 100,
		aov = (aovDeg * Math.PI) / 180;
	x.translate(w / 2, h / 2);
	x.scale((w / 2) * Math.SQRT2, (h / 2) * Math.SQRT2);
	const g = x.createRadialGradient(0, 0, 0, 0, 0, 1.6);
	for (let i = 0; i <= 16; i++) {
		const r = (i / 16) * 1.6,
			th = Math.min(Math.PI / 2, r * aov),
			d = Math.max(0, Math.min(1, (1 - Math.cos(th) ** 4) * A));
		g.addColorStop(i / 16, "rgba(0,0,0," + d.toFixed(3) + ")");
	}
	x.fillStyle = g;
	x.fillRect(-3, -3, 6, 6);
	return c;
}

/** A small heart (Hearts of Venus particles). */
export function heartTexture(size = 64) {
	const c = mkCanvas(size, size),
		x = c.getContext("2d"),
		s = size / 64;
	x.scale(s, s);
	x.fillStyle = "#fff";
	x.beginPath();
	x.moveTo(32, 56);
	x.bezierCurveTo(4, 36, 4, 10, 20, 10);
	x.bezierCurveTo(28, 10, 32, 18, 32, 22);
	x.bezierCurveTo(32, 18, 36, 10, 44, 10);
	x.bezierCurveTo(60, 10, 60, 36, 32, 56);
	x.fill();
	return tex(c);
}

/** A banknote (Capital Gains ambient). */
export function noteTexture() {
	const c = mkCanvas(120, 56),
		x = c.getContext("2d");
	x.fillStyle = "#7bc47f";
	x.fillRect(0, 0, 120, 56);
	x.strokeStyle = "#2f6b33";
	x.lineWidth = 4;
	x.strokeRect(4, 4, 112, 48);
	x.fillStyle = "#2f6b33";
	x.beginPath();
	x.arc(60, 28, 14, 0, Math.PI * 2);
	x.fill();
	x.fillStyle = "#cfe9c9";
	x.font = "700 20px Georgia";
	x.textAlign = "center";
	x.textBaseline = "middle";
	x.fillText("$", 60, 29);
	return tex(c);
}

// ----------------------------------------------------------------- coins ---
const METALS = {
	gold: {
		hi: "#fff4b8",
		mid: "#f2c24c",
		lo: "#9a6512",
		edgeA: "#f2c75a",
		edgeB: "#a8741c",
		ink: "#7a4a08",
	},
	silver: {
		hi: "#ffffff",
		mid: "#c8cdd6",
		lo: "#5d6470",
		edgeA: "#d8dde6",
		edgeB: "#7a818c",
		ink: "#3a404a",
	},
	amber: {
		hi: "#ffe0a8",
		mid: "#f08a28",
		lo: "#7a3608",
		edgeA: "#f4a24a",
		edgeB: "#8a4210",
		ink: "#5a2204",
	},
};
/** The coin face: metal disc, rims, and the game's emblem embossed. */
export function coinFace(face, img) {
	const S = 256,
		c = mkCanvas(S, S),
		x = c.getContext("2d"),
		m = METALS[face.metal] || METALS.gold,
		r = S / 2;
	const g = x.createRadialGradient(r * 0.7, r * 0.6, 10, r, r, r);
	g.addColorStop(0, m.hi);
	g.addColorStop(0.55, m.mid);
	g.addColorStop(1, m.lo);
	x.fillStyle = g;
	x.beginPath();
	x.arc(r, r, r - 1, 0, Math.PI * 2);
	x.fill();
	x.lineWidth = 10;
	x.strokeStyle = m.lo;
	x.beginPath();
	x.arc(r, r, r - 14, 0, Math.PI * 2);
	x.stroke();
	x.lineWidth = 3;
	x.strokeStyle = m.hi;
	x.beginPath();
	x.arc(r, r, r - 20, 0, Math.PI * 2);
	x.stroke();
	if (img) {
		const k = Math.min((S * 0.56) / img.width, (S * 0.56) / img.height),
			w = img.width * k,
			h = img.height * k;
		x.save();
		x.beginPath();
		x.arc(r, r, r - 24, 0, Math.PI * 2);
		x.clip();
		x.globalAlpha = 0.95;
		x.drawImage(img, r - w / 2, r - h / 2, w, h);
		x.restore();
	} else if (face.glyph) {
		x.font = "900 150px Georgia, serif";
		x.textAlign = "center";
		x.textBaseline = "middle";
		x.fillStyle = "rgba(0,0,0,0.35)";
		x.fillText(face.glyph, r + 4, r + 8);
		x.fillStyle = m.hi;
		x.fillText(face.glyph, r - 2, r + 2);
		x.fillStyle = m.ink;
		x.globalAlpha = 0.55;
		x.fillText(face.glyph, r, r + 5);
		x.globalAlpha = 1;
	}
	return c;
}

/**
 * A pre-rendered spinning coin: N frames of the face turning about its
 * vertical axis, with a ribbed edge and angle-dependent shading. Fake 3D,
 * but deterministic and drawn in the same WebGL pass as everything else.
 */
export function coinSheet(faceCanvas, metal = "gold", N = 32, F = 128) {
	const m = METALS[metal] || METALS.gold,
		c = mkCanvas(F * 8, F * Math.ceil(N / 8)),
		x = c.getContext("2d");
	const R = F * 0.46,
		th = R * 0.17;
	for (let i = 0; i < N; i++) {
		const a = (i / N) * Math.PI * 2,
			co = Math.cos(a),
			si = Math.sin(a);
		const cx = (i % 8) * F + F / 2,
			cy = Math.floor(i / 8) * F + F / 2,
			rx = Math.max(0.5, Math.abs(co) * R);
		// edge: stacked ellipses from the back face to the front face
		const steps = 10;
		for (let k = 0; k <= steps; k++) {
			const o = (k / steps - 0.5) * th * si;
			x.fillStyle = k % 2 ? m.edgeA : m.edgeB;
			x.beginPath();
			x.ellipse(cx + o, cy, rx + 0.5, R, 0, 0, Math.PI * 2);
			x.fill();
		}
		// front (or back, mirrored) face
		const fx = cx + 0.5 * th * si;
		x.save();
		x.beginPath();
		x.ellipse(fx, cy, rx, R, 0, 0, Math.PI * 2);
		x.clip();
		x.translate(fx, cy);
		x.scale(co, 1);
		x.drawImage(faceCanvas, -R, -R, 2 * R, 2 * R);
		x.restore();
		// shading: dark when edge-on, a specular sweep as it turns
		x.save();
		x.beginPath();
		x.ellipse(fx, cy, rx, R, 0, 0, Math.PI * 2);
		x.clip();
		x.fillStyle =
			"rgba(30,15,0," + (0.45 * (1 - Math.abs(co))).toFixed(3) + ")";
		x.fillRect(cx - F / 2, cy - F / 2, F, F);
		const sx = fx + si * rx * 0.8,
			sg = x.createLinearGradient(sx - R * 0.5, cy - R, sx + R * 0.5, cy + R);
		sg.addColorStop(0, "rgba(255,255,255,0)");
		sg.addColorStop(
			0.5,
			"rgba(255,255,240," + (0.55 * Math.abs(co)).toFixed(3) + ")",
		);
		sg.addColorStop(1, "rgba(255,255,255,0)");
		x.fillStyle = sg;
		x.fillRect(cx - F / 2, cy - F / 2, F, F);
		x.restore();
	}
	const base = Texture.from(c);
	return [...Array(N)].map(
		(_, i) =>
			new Texture({
				source: base.source,
				frame: new Rectangle((i % 8) * F, Math.floor(i / 8) * F, F, F),
			}),
	);
}

// ------------------------------------------------------------- lettering ---
export const FONTS = {
	lilita: {
		family: '"Lilita One", "Arial Rounded MT Bold", sans-serif',
		weight: "400",
	},
	luckiest: {
		family: '"Luckiest Guy", "Lilita One", sans-serif',
		weight: "400",
	},
	titan: { family: '"Titan One", "Lilita One", sans-serif', weight: "400" },
	bangers: { family: '"Bangers", Impact, sans-serif', weight: "400" },
	cinzel: {
		family: '"Cinzel Decorative", "Cinzel", Georgia, serif',
		weight: "900",
	},
	anton: { family: '"Anton", Impact, sans-serif', weight: "400" },
	bebas: { family: '"Bebas Neue", Impact, sans-serif', weight: "400" },
	bowlby: { family: '"Bowlby One", "Anton", sans-serif', weight: "400" },
	creepster: {
		family: '"Creepster", "Luckiest Guy", sans-serif',
		weight: "400",
	},
	chewy: { family: '"Chewy", "Lilita One", sans-serif', weight: "400" },
	russo: { family: '"Russo One", "Anton", sans-serif', weight: "400" },
	rye: { family: '"Rye", Georgia, serif', weight: "400" },
	sigmar: { family: '"Sigmar One", "Titan One", sans-serif', weight: "400" },
	orbitron: { family: '"Orbitron", "Russo One", sans-serif', weight: "900" },
	audiowide: { family: '"Audiowide", "Russo One", sans-serif', weight: "400" },
};
// v1/v2 names
FONTS.rounded = FONTS.lilita;
FONTS.serif = { family: '"Cinzel", Georgia, serif', weight: "900" };
FONTS.heavy = FONTS.anton;
FONTS.comic = FONTS.luckiest;
FONTS.brand = FONTS.bebas;
/** CSS font strings to preload (document.fonts.load) before any lettering is drawn. */
export const FONT_LOADS = Object.values(FONTS).map(
	(f) => f.weight + " 60px " + f.family.split(",")[0],
);
const fontOf = (L, size) => {
	const f = FONTS[L.font] || FONTS.rounded;
	return f.weight + " " + Math.round(size) + "px " + f.family;
};

/** Text in the game's lettering: vertical gradient fill, outer stroke, coloured glow. */
export function letterCanvas(text, L, size) {
	const m = mkCanvas(10, 10).getContext("2d");
	m.font = fontOf(L, size);
	const tw = m.measureText(text).width,
		pad = size * 0.55,
		sk = L.italic ? 0.18 : 0;
	const w = Math.ceil(tw + pad * 2 + size * sk),
		h = Math.ceil(size * 1.75);
	const c = mkCanvas(w, h),
		x = c.getContext("2d");
	x.font = fontOf(L, size);
	x.textAlign = "center";
	x.textBaseline = "middle";
	const cx = w / 2,
		cy = h / 2 + size * 0.05;
	if (sk) {
		x.translate(cx, cy);
		x.transform(1, 0, -sk, 1, 0, 0);
		x.translate(-cx, -cy);
	}
	const g = x.createLinearGradient(0, cy - size * 0.45, 0, cy + size * 0.42);
	L.fill.forEach((col, i) =>
		g.addColorStop(L.fill.length === 1 ? 0 : i / (L.fill.length - 1), col),
	);
	x.lineJoin = "round";
	// glow, dark outer stroke, light inner rim, fill
	x.shadowColor = L.glow;
	x.shadowBlur = size * 0.4;
	x.lineWidth = size * 0.2;
	x.strokeStyle = L.stroke;
	x.strokeText(text, cx, cy);
	x.shadowBlur = 0;
	x.lineWidth = size * 0.13;
	x.strokeText(text, cx, cy);
	x.lineWidth = size * 0.05;
	x.strokeStyle = "rgba(255,255,255,0.55)";
	x.strokeText(text, cx, cy - size * 0.01);
	x.fillStyle = g;
	x.fillText(text, cx, cy);
	// top shine
	x.save();
	x.globalCompositeOperation = "source-atop";
	const sh = x.createLinearGradient(0, cy - size * 0.5, 0, cy);
	sh.addColorStop(0, "rgba(255,255,255,0.45)");
	sh.addColorStop(1, "rgba(255,255,255,0)");
	x.fillStyle = sh;
	x.fillRect(0, 0, w, cy - size * 0.05);
	x.restore();
	return c;
}

/** Glyphs for a steady counter: every digit gets the same advance, so the amount never jitters. */
export function glyphSet(L, size, extra = "") {
	const chars = [...new Set([..."0123456789.,$€£ xX+'", ...extra])].join(""),
		m = mkCanvas(10, 10).getContext("2d");
	m.font = fontOf(L, size);
	const digitW = Math.max(
		..."0123456789".split("").map((d) => m.measureText(d).width),
	);
	const set = {};
	for (const ch of chars) {
		const adv = /[0-9]/.test(ch)
			? digitW
			: ch === " "
				? size * 0.28
				: m.measureText(ch).width;
		set[ch] = { canvas: ch === " " ? null : letterCanvas(ch, L, size), adv };
	}
	set.size = size;
	set.pad = size * 0.55;
	return set;
}

// ----------------------------------------------------------------- panel ---
const shade = (hex, k) => {
	const n = parseInt(hex.slice(1), 16);
	const r = (n >> 16) & 255,
		g = (n >> 8) & 255,
		b = n & 255;
	const f = (v) =>
		Math.max(
			0,
			Math.min(255, Math.round(k > 0 ? v + (255 - v) * k : v * (1 + k))),
		);
	return "rgb(" + f(r) + "," + f(g) + "," + f(b) + ")";
};
const rgba = (hex, a) => {
	const n = parseInt(hex.slice(1), 16);
	return (
		"rgba(" +
		((n >> 16) & 255) +
		"," +
		((n >> 8) & 255) +
		"," +
		(n & 255) +
		"," +
		a +
		")"
	);
};

/**
 * A drawn reel panel for games without a frame. Canvas size W×H (master px);
 * the window rect (wx, wy, ww, wh) stays see-through on the front canvas.
 * reels: x-ranges of the reels inside the window (for dividers).
 */
export function panelCanvases(P, W, H, win, reels) {
	const back = mkCanvas(W, H),
		front = mkCanvas(W, H),
		b = back.getContext("2d"),
		f = front.getContext("2d");
	const { x: wx, y: wy, w: ww, h: wh } = win,
		rad = Math.max(6, P.radius * Math.min(W, H));
	const rim = Math.max(10, (wx + W - (wx + ww)) / 2); // margin around the window
	const rr = (x, X, Y, w, h, r) => {
		x.beginPath();
		x.roundRect(X, Y, w, h, r);
	};
	// back: the panel body behind the symbols
	rr(b, 2, 2, W - 4, H - 4, rad + rim * 0.5);
	b.fillStyle = rgba(P.fill, Math.min(1, P.fillAlpha * 0.9 + 0.1));
	b.fill();
	const inner = b.createLinearGradient(0, wy, 0, wy + wh);
	inner.addColorStop(0, rgba(P.fill, P.fillAlpha));
	inner.addColorStop(0.5, rgba(P.fill, P.fillAlpha * 0.85));
	inner.addColorStop(1, rgba(P.fill, P.fillAlpha));
	b.fillStyle = inner;
	b.fillRect(wx, wy, ww, wh);
	if (P.style !== "glass") {
		const v = b.createRadialGradient(
			wx + ww / 2,
			wy + wh / 2,
			ww * 0.1,
			wx + ww / 2,
			wy + wh / 2,
			ww * 0.75,
		);
		v.addColorStop(0, "rgba(255,255,255,0.06)");
		v.addColorStop(1, "rgba(0,0,0,0.35)");
		b.fillStyle = v;
		b.fillRect(wx, wy, ww, wh);
	}
	// front: the rim, with the window cut out
	const ring = () => {
		f.beginPath();
		f.roundRect(2, 2, W - 4, H - 4, rad + rim * 0.5);
		f.roundRect(wx, wy, ww, wh, rad * 0.5);
	};
	const E = P.edge,
		E2 = P.edge2;
	f.save();
	if (P.style === "neon") {
		for (const [lw, col, a, blur] of [
			[rim * 0.5, E, 0.5, rim],
			[rim * 0.25, E, 0.95, rim * 0.5],
			[rim * 0.08, E2, 1, 0],
		]) {
			f.shadowColor = rgba(E, 0.9);
			f.shadowBlur = blur;
			f.lineWidth = lw;
			f.strokeStyle = rgba(col, a);
			rr(
				f,
				wx - rim * 0.35,
				wy - rim * 0.35,
				ww + rim * 0.7,
				wh + rim * 0.7,
				rad,
			);
			f.stroke();
		}
	} else if (P.style === "glass") {
		ring();
		f.fillStyle = rgba(E, 0.22);
		f.fill("evenodd");
		rr(f, 3, 3, W - 6, H - 6, rad + rim * 0.5);
		f.lineWidth = 3;
		f.strokeStyle = rgba(E2, 0.8);
		f.stroke();
		rr(f, wx - 2, wy - 2, ww + 4, wh + 4, rad * 0.5);
		f.lineWidth = 2;
		f.strokeStyle = rgba(E2, 0.6);
		f.stroke();
		const sh = f.createLinearGradient(0, 0, 0, H * 0.4);
		sh.addColorStop(0, "rgba(255,255,255,0.35)");
		sh.addColorStop(1, "rgba(255,255,255,0)");
		ring();
		f.fillStyle = sh;
		f.fill("evenodd");
	} else if (P.style === "candy") {
		ring();
		f.clip("evenodd");
		f.fillStyle = E;
		f.fillRect(0, 0, W, H);
		f.strokeStyle = E2;
		f.lineWidth = rim * 0.55;
		for (let k = -H; k < W + H; k += rim * 1.3) {
			f.beginPath();
			f.moveTo(k, 0);
			f.lineTo(k + H, H);
			f.stroke();
		}
		const sh = f.createLinearGradient(0, 0, 0, H);
		sh.addColorStop(0, "rgba(255,255,255,0.35)");
		sh.addColorStop(0.5, "rgba(255,255,255,0)");
		sh.addColorStop(1, "rgba(0,0,0,0.25)");
		f.fillStyle = sh;
		f.fillRect(0, 0, W, H);
		f.restore();
		f.save();
		rr(f, 3, 3, W - 6, H - 6, rad + rim * 0.5);
		f.lineWidth = 4;
		f.strokeStyle = "rgba(255,255,255,0.9)";
		f.stroke();
	} else if (P.style === "wood") {
		ring();
		f.clip("evenodd");
		const g = f.createLinearGradient(0, 0, 0, H);
		g.addColorStop(0, shade(E, 0.15));
		g.addColorStop(0.5, E);
		g.addColorStop(1, shade(E, -0.35));
		f.fillStyle = g;
		f.fillRect(0, 0, W, H);
		f.strokeStyle = rgba("#000000", 0.18);
		f.lineWidth = 2;
		for (let y = 6; y < H; y += 9) {
			f.beginPath();
			f.moveTo(0, y);
			for (let x = 0; x <= W; x += 40)
				f.lineTo(x, y + Math.sin(x * 0.02 + y) * 2.5);
			f.stroke();
		}
		f.restore();
		f.save();
		rr(f, wx - 4, wy - 4, ww + 8, wh + 8, rad * 0.5);
		f.lineWidth = 6;
		f.strokeStyle = E2;
		f.stroke();
		for (const [x, y] of [
			[rim * 0.5, rim * 0.5],
			[W - rim * 0.5, rim * 0.5],
			[rim * 0.5, H - rim * 0.5],
			[W - rim * 0.5, H - rim * 0.5],
		]) {
			const rg = f.createRadialGradient(x - 3, y - 3, 1, x, y, rim * 0.22);
			rg.addColorStop(0, "#fff");
			rg.addColorStop(0.4, E2);
			rg.addColorStop(1, shade(E2, -0.6));
			f.fillStyle = rg;
			f.beginPath();
			f.arc(x, y, rim * 0.2, 0, Math.PI * 2);
			f.fill();
		}
	} else if (P.style === "stone") {
		ring();
		f.clip("evenodd");
		f.fillStyle = E;
		f.fillRect(0, 0, W, H);
		for (let i = 0; i < 1400; i++) {
			const x = (i * 97.3) % W,
				y = (i * 53.7 * 1.3) % H,
				s = 2 + (i % 5);
			f.fillStyle = i % 2 ? "rgba(255,255,255,0.06)" : "rgba(0,0,0,0.1)";
			f.fillRect(x, y, s, s);
		}
		const sh = f.createLinearGradient(0, 0, 0, H);
		sh.addColorStop(0, "rgba(255,255,255,0.2)");
		sh.addColorStop(1, "rgba(0,0,0,0.35)");
		f.fillStyle = sh;
		f.fillRect(0, 0, W, H);
		f.restore();
		f.save();
		rr(f, wx - 3, wy - 3, ww + 6, wh + 6, rad * 0.5);
		f.lineWidth = 5;
		f.strokeStyle = E2;
		f.stroke();
	} else {
		// metal / gold / jade: bevelled ring
		ring();
		const g = f.createLinearGradient(0, 0, 0, H);
		if (P.style === "gold") {
			g.addColorStop(0, "#fff3b0");
			g.addColorStop(0.22, E);
			g.addColorStop(0.5, shade(E, -0.45));
			g.addColorStop(0.78, E2);
			g.addColorStop(1, shade(E, -0.55));
		} else if (P.style === "jade") {
			g.addColorStop(0, shade(E, 0.35));
			g.addColorStop(0.5, E);
			g.addColorStop(1, shade(E, -0.5));
		} else {
			g.addColorStop(0, shade(E, 0.45));
			g.addColorStop(0.3, E);
			g.addColorStop(0.55, shade(E, -0.4));
			g.addColorStop(0.8, shade(E, 0.2));
			g.addColorStop(1, shade(E, -0.5));
		}
		f.fillStyle = g;
		f.fill("evenodd");
		rr(f, 3, 3, W - 6, H - 6, rad + rim * 0.5);
		f.lineWidth = 4;
		f.strokeStyle = shade(E, -0.6);
		f.stroke();
		rr(
			f,
			rim * 0.28,
			rim * 0.28,
			W - rim * 0.56,
			H - rim * 0.56,
			rad + rim * 0.3,
		);
		f.lineWidth = 2;
		f.strokeStyle = rgba(E2, 0.7);
		f.stroke();
		rr(f, wx - 3, wy - 3, ww + 6, wh + 6, rad * 0.5);
		f.lineWidth = 4;
		f.strokeStyle = E2;
		f.stroke();
		rr(f, wx, wy, ww, wh, rad * 0.5);
		f.lineWidth = 2;
		f.strokeStyle = shade(E, -0.6);
		f.stroke();
		if (P.style === "gold" || P.style === "jade") {
			const jewel = (x, y, r, col) => {
				const jg = f.createRadialGradient(x - r * 0.3, y - r * 0.3, 1, x, y, r);
				jg.addColorStop(0, "#fff");
				jg.addColorStop(0.3, col);
				jg.addColorStop(1, shade(col, -0.7));
				f.fillStyle = jg;
				f.beginPath();
				f.arc(x, y, r, 0, Math.PI * 2);
				f.fill();
				f.lineWidth = 2;
				f.strokeStyle = E2;
				f.stroke();
			};
			const r0 = rim * 0.3;
			[
				[rim * 0.5, rim * 0.5],
				[W - rim * 0.5, rim * 0.5],
				[rim * 0.5, H - rim * 0.5],
				[W - rim * 0.5, H - rim * 0.5],
			].forEach(([x, y]) =>
				jewel(x, y, r0, P.fill === "#000000" ? "#e0102a" : shade(P.fill, 0.35)),
			);
		}
	}
	f.restore();
	// reel dividers
	if (P.dividers && reels && reels.length > 1) {
		for (let i = 1; i < reels.length; i++) {
			const x = (reels[i - 1][1] + reels[i][0]) / 2,
				g = f.createLinearGradient(x - 3, 0, x + 3, 0);
			g.addColorStop(0, rgba(E, 0));
			g.addColorStop(0.5, rgba(E2, 0.7));
			g.addColorStop(1, rgba(E, 0));
			f.fillStyle = g;
			f.fillRect(x - 3, wy + 4, 6, wh - 8);
		}
	}
	return { back, front };
}

/** Sparkle star (bursts). */
export function starTexture(size = 128) {
	const c = mkCanvas(size, size),
		x = c.getContext("2d"),
		r = size / 2;
	x.translate(r, r);
	x.fillStyle = "#fff";
	x.beginPath();
	for (let i = 0; i < 10; i++) {
		const a = (i * Math.PI) / 5 - Math.PI / 2,
			rr = i % 2 ? r * 0.38 : r * 0.95;
		x.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
	}
	x.closePath();
	x.fill();
	return tex(c);
}

// ------------------------------------------------------------ v2 effects ---
const hexRgb = (h) => {
	const n = parseInt(h.slice(1), 16);
	return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const mix = (a, b, k) => a.map((v, i) => Math.round(v + (b[i] - v) * k));
const css = (c, a = 1) =>
	"rgba(" + c[0] + "," + c[1] + "," + c[2] + "," + a + ")";
/** A metal palette from one colour (null = gold). */
export function metalFrom(tint) {
	if (!tint)
		return {
			hi: [255, 247, 196],
			mid: [242, 192, 72],
			lo: [138, 88, 14],
			deep: [74, 44, 4],
		};
	const c = hexRgb(tint);
	return {
		hi: mix(c, [255, 255, 255], 0.75),
		mid: c,
		lo: mix(c, [0, 0, 0], 0.45),
		deep: mix(c, [0, 0, 0], 0.72),
	};
}

/**
 * The coin face (256 px): a minted disc with a raised rim, a bead ring, a
 * recessed field and an embossed emblem (the game's coin art replaces all of
 * it when it exists).
 */
export function coinFace2(m, glyph, art) {
	const S = 256,
		c = mkCanvas(S, S),
		x = c.getContext("2d"),
		r = S / 2;
	if (art) {
		const k = Math.min(S / art.width, S / art.height),
			w = art.width * k,
			h = art.height * k;
		x.save();
		x.beginPath();
		x.arc(r, r, r - 1, 0, Math.PI * 2);
		x.clip();
		x.drawImage(art, r - w / 2, r - h / 2, w, h);
		x.restore();
		return c;
	}
	const disc = (rad, stops, cx = r * 0.72, cy = r * 0.62) => {
		const g = x.createRadialGradient(cx, cy, rad * 0.05, r, r, rad);
		stops.forEach(([o, col]) => g.addColorStop(o, col));
		x.fillStyle = g;
		x.beginPath();
		x.arc(r, r, rad, 0, Math.PI * 2);
		x.fill();
	};
	disc(r - 1, [
		[0, css(m.hi)],
		[0.45, css(m.mid)],
		[0.85, css(m.lo)],
		[1, css(m.deep)],
	]);
	// rim bevel: light top-left, dark bottom-right
	const bev = x.createLinearGradient(0, 0, S, S);
	bev.addColorStop(0, css(m.hi, 0.95));
	bev.addColorStop(0.5, css(m.mid, 0.2));
	bev.addColorStop(1, css(m.deep, 0.9));
	x.lineWidth = 12;
	x.strokeStyle = bev;
	x.beginPath();
	x.arc(r, r, r - 8, 0, Math.PI * 2);
	x.stroke();
	// recessed field
	disc(
		r - 22,
		[
			[0, css(mix(m.mid, m.hi, 0.35))],
			[0.7, css(m.mid)],
			[1, css(m.lo)],
		],
		r * 1.15,
		r * 1.2,
	);
	const inner = x.createLinearGradient(0, 0, S, S);
	inner.addColorStop(0, css(m.deep, 0.75));
	inner.addColorStop(1, css(m.hi, 0.8));
	x.lineWidth = 3;
	x.strokeStyle = inner;
	x.beginPath();
	x.arc(r, r, r - 22, 0, Math.PI * 2);
	x.stroke();
	// bead ring
	for (let i = 0; i < 36; i++) {
		const a = (i / 36) * Math.PI * 2,
			bx = r + Math.cos(a) * (r - 32),
			by = r + Math.sin(a) * (r - 32),
			g = x.createRadialGradient(bx - 1.5, by - 1.5, 0.5, bx, by, 4.2);
		g.addColorStop(0, css(m.hi));
		g.addColorStop(1, css(m.lo));
		x.fillStyle = g;
		x.beginPath();
		x.arc(bx, by, 3.6, 0, Math.PI * 2);
		x.fill();
	}
	// embossed emblem: shadow (bottom-right), highlight (top-left), body
	const drawEmblem = (dx, dy, fill) => {
		x.fillStyle = fill;
		if (glyph) {
			x.font = '900 128px Georgia, "Times New Roman", serif';
			x.textAlign = "center";
			x.textBaseline = "middle";
			x.fillText(glyph, r + dx, r + 6 + dy);
		} else {
			x.beginPath();
			for (let i = 0; i < 10; i++) {
				const a = (i * Math.PI) / 5 - Math.PI / 2,
					rr = i % 2 ? 30 : 72;
				x.lineTo(r + dx + Math.cos(a) * rr, r + dy + Math.sin(a) * rr);
			}
			x.closePath();
			x.fill();
		}
	};
	drawEmblem(3, 4, css(m.deep, 0.7));
	drawEmblem(-2, -2, css(m.hi, 0.95));
	const eg = x.createLinearGradient(0, r - 70, 0, r + 70);
	eg.addColorStop(0, css(mix(m.mid, m.hi, 0.5)));
	eg.addColorStop(1, css(m.lo));
	drawEmblem(0, 0, eg);
	return c;
}

/**
 * A spinning coin, N frames (F px): reeded edge lit by its angle, the face
 * foreshortened, dark when edge-on, a specular band crossing the face as it
 * turns. Frame 0 faces the camera.
 */
export function coinSheet2(face, m, N = 40, F = 160) {
	const per = 8,
		c = mkCanvas(F * per, F * Math.ceil(N / per)),
		x = c.getContext("2d");
	const R = F * 0.44,
		th = R * 0.2,
		L = [-0.55, -0.75]; // light from the upper left
	for (let i = 0; i < N; i++) {
		const a = (i / N) * Math.PI * 2,
			co = Math.cos(a),
			si = Math.sin(a);
		const cx = (i % per) * F + F / 2,
			cy = Math.floor(i / per) * F + F / 2,
			rx = Math.max(0.6, Math.abs(co) * R);
		// edge: back to front, reeded stripes, brighter where the edge faces the light
		const steps = 16,
			lit = 0.5 + 0.5 * Math.max(-1, Math.min(1, -si * 1.2));
		for (let k = 0; k <= steps; k++) {
			const o = (k / steps - 0.5) * th * si,
				band = k % 2 ? 1 : 0.78;
			const col = mix(m.lo, m.hi, Math.min(1, lit * 0.8 * band + 0.1));
			const g = x.createLinearGradient(cx + o, cy - R, cx + o, cy + R);
			g.addColorStop(0, css(mix(col, m.hi, 0.35)));
			g.addColorStop(0.5, css(col));
			g.addColorStop(1, css(mix(col, m.deep, 0.6)));
			x.fillStyle = g;
			x.beginPath();
			x.ellipse(cx + o, cy, rx + 0.6, R, 0, 0, Math.PI * 2);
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
		x.setTransform(1, 0, 0, 1, 0, 0);
		// lighting: the face darkens as it turns away and when edge-on
		const facing = Math.abs(co),
			toLight = 0.5 + 0.5 * Math.cos(a - 0.5);
		x.fillStyle =
			"rgba(20,10,0," +
			(0.55 * (1 - facing) + 0.18 * (1 - toLight)).toFixed(3) +
			")";
		x.fillRect(cx - F / 2, cy - F / 2, F, F);
		// specular band sweeping across the face with the angle
		const sx = fx - si * rx * 1.1,
			sg = x.createLinearGradient(sx - R * 0.55, cy - R, sx + R * 0.55, cy + R);
		const spec = toLight ** 3 * facing;
		sg.addColorStop(0, "rgba(255,255,255,0)");
		sg.addColorStop(0.48, "rgba(255,252,230," + (0.75 * spec).toFixed(3) + ")");
		sg.addColorStop(0.52, "rgba(255,255,255," + (0.9 * spec).toFixed(3) + ")");
		sg.addColorStop(1, "rgba(255,255,255,0)");
		x.fillStyle = sg;
		x.fillRect(cx - F / 2, cy - F / 2, F, F);
		x.restore();
		// crisp rim line
		x.lineWidth = 1.2;
		x.strokeStyle = css(m.hi, 0.45 * Math.abs(co));
		x.beginPath();
		x.ellipse(
			fx,
			cy,
			Math.max(0.5, rx - 0.8),
			R - 0.8,
			0,
			Math.PI * 0.9,
			Math.PI * 1.6,
		);
		x.stroke();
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

/** Soft volumetric rays (2048 px): many feathered shafts of varying width and strength, faded with distance. */
export function softRaysTexture(seed = 1, n = 28, size = 1024) {
	const c = mkCanvas(size, size),
		x = c.getContext("2d"),
		r = size / 2;
	let s = seed * 9301 + 49297;
	const rnd = () => {
		s = (s * 9301 + 49297) % 233280;
		return s / 233280;
	};
	const tmp = mkCanvas(size, size),
		t = tmp.getContext("2d");
	t.translate(r, r);
	for (let i = 0; i < n; i++) {
		const a = ((i + rnd() * 0.7) / n) * Math.PI * 2,
			w = 0.008 + rnd() * 0.034,
			al = 0.3 + rnd() * 0.7,
			len = r * (0.75 + rnd() * 0.25);
		t.save();
		t.rotate(a);
		const g = t.createLinearGradient(0, 0, len, 0);
		g.addColorStop(0, "rgba(255,255,255," + al + ")");
		g.addColorStop(0.6, "rgba(255,255,255," + al * 0.45 + ")");
		g.addColorStop(1, "rgba(255,255,255,0)");
		t.fillStyle = g;
		t.beginPath();
		t.moveTo(0, 0);
		t.lineTo(len, -len * w);
		t.lineTo(len, len * w);
		t.closePath();
		t.fill();
		t.restore();
	}
	x.filter = "blur(" + Math.round(size / 110) + "px)";
	x.drawImage(tmp, 0, 0);
	x.filter = "none";
	// radial falloff + a hot core
	x.globalCompositeOperation = "destination-in";
	const fall = x.createRadialGradient(r, r, 0, r, r, r);
	fall.addColorStop(0, "rgba(0,0,0,0.55)");
	fall.addColorStop(0.12, "rgba(0,0,0,0.9)");
	fall.addColorStop(0.5, "rgba(0,0,0,0.6)");
	fall.addColorStop(1, "rgba(0,0,0,0)");
	x.fillStyle = fall;
	x.fillRect(0, 0, size, size);
	x.globalCompositeOperation = "source-over";
	return tex(c);
}

/** A soft ring (shockwaves). */
export function ringTexture(size = 512, width = 0.06) {
	const c = mkCanvas(size, size),
		x = c.getContext("2d"),
		r = size / 2;
	const g = x.createRadialGradient(r, r, r * (1 - width * 3), r, r, r);
	g.addColorStop(0, "rgba(255,255,255,0)");
	g.addColorStop(0.5, "rgba(255,255,255,0.12)");
	g.addColorStop(0.82, "rgba(255,255,255,0.9)");
	g.addColorStop(0.9, "rgba(255,255,255,0.35)");
	g.addColorStop(1, "rgba(255,255,255,0)");
	x.fillStyle = g;
	x.fillRect(0, 0, size, size);
	return tex(c);
}

/** A diagonal light band for sweeps (white core, soft sides). */
export function sweepTexture(w = 256, h = 64) {
	const c = mkCanvas(w, h),
		x = c.getContext("2d");
	const g = x.createLinearGradient(0, 0, w, 0);
	g.addColorStop(0, "rgba(255,255,255,0)");
	g.addColorStop(0.35, "rgba(255,255,255,0.25)");
	g.addColorStop(0.5, "rgba(255,255,255,1)");
	g.addColorStop(0.65, "rgba(255,255,255,0.25)");
	g.addColorStop(1, "rgba(255,255,255,0)");
	x.fillStyle = g;
	x.fillRect(0, 0, w, h);
	return tex(c);
}

/** A cut gem (built-in "gem"). */
export function gemTexture(size = 128) {
	const c = mkCanvas(size, size),
		x = c.getContext("2d"),
		r = size / 2;
	const pts = [...Array(8)].map((_, i) => [
		r + Math.cos((i * Math.PI) / 4 + Math.PI / 8) * r * 0.9,
		r + Math.sin((i * Math.PI) / 4 + Math.PI / 8) * r * 0.9,
	]);
	const tbl = [...Array(8)].map((_, i) => [
		r + Math.cos((i * Math.PI) / 4 + Math.PI / 8) * r * 0.45,
		r + Math.sin((i * Math.PI) / 4 + Math.PI / 8) * r * 0.45,
	]);
	for (let i = 0; i < 8; i++) {
		const j = (i + 1) % 8,
			l = 0.45 + 0.55 * (0.5 + 0.5 * Math.cos((i * Math.PI) / 4 - 2.4));
		x.fillStyle =
			"rgba(" +
			Math.round(255 * l) +
			"," +
			Math.round(255 * l) +
			"," +
			Math.round(255 * l) +
			",1)";
		x.beginPath();
		x.moveTo(...pts[i]);
		x.lineTo(...pts[j]);
		x.lineTo(...tbl[j]);
		x.lineTo(...tbl[i]);
		x.closePath();
		x.fill();
	}
	const g = x.createLinearGradient(0, r * 0.5, 0, r * 1.5);
	g.addColorStop(0, "#ffffff");
	g.addColorStop(1, "#c8c8c8");
	x.fillStyle = g;
	x.beginPath();
	tbl.forEach((p, i) => (i ? x.lineTo(...p) : x.moveTo(...p)));
	x.closePath();
	x.fill();
	x.fillStyle = "rgba(255,255,255,0.95)";
	x.beginPath();
	x.ellipse(r * 0.8, r * 0.72, r * 0.12, r * 0.06, -0.6, 0, Math.PI * 2);
	x.fill();
	return tex(c);
}

/** A paper confetti strip (tinted per particle; shaded so the flutter reads). */
export function confettiTexture() {
	const c = mkCanvas(32, 48),
		x = c.getContext("2d"),
		g = x.createLinearGradient(0, 0, 32, 0);
	g.addColorStop(0, "#d8d8d8");
	g.addColorStop(0.5, "#ffffff");
	g.addColorStop(1, "#bdbdbd");
	x.fillStyle = g;
	x.fillRect(2, 2, 28, 44);
	return tex(c);
}

/** A hot ember: white core, warm falloff (tint it). */
export function emberTexture(size = 64) {
	const c = mkCanvas(size, size),
		x = c.getContext("2d"),
		r = size / 2,
		g = x.createRadialGradient(r, r, 0, r, r, r);
	g.addColorStop(0, "rgba(255,255,255,1)");
	g.addColorStop(0.18, "rgba(255,255,255,0.95)");
	g.addColorStop(0.45, "rgba(255,255,255,0.35)");
	g.addColorStop(1, "rgba(255,255,255,0)");
	x.fillStyle = g;
	x.fillRect(0, 0, size, size);
	return tex(c);
}
