// @ts-nocheck -- ported as is from the Slot Lab prototype (slot-studio-pixi/,
// reviewed against the real games in screenshots/v4). Typed at its edges:
// ../schema.ts (the spec) and ../index.ts (what the app calls).
// Loads one game's elements: every symbol trimmed to its alpha bounds, the
// frame, backgrounds, characters and the logo, as Pixi textures. Where each
// file is fetched from is the caller's: info.resolve(src) for a catalog path
// (<provider>/<slug>/<package path>) and info.resolveAnim(base, sheet) for an
// animation atlas; without them, Slot Lab's local server paths.

import { mkCanvas } from "./gen";
import { Rectangle, Texture } from "./pixi";

const localUrl = (src) =>
	"/game-assets/" + src.split("/").map(encodeURIComponent).join("/");
function loadImg(src, resolve = localUrl) {
	return new Promise((res, rej) => {
		const img = new Image();
		img.onload = () => res(img);
		img.onerror = () => rej(new Error("Cannot load " + src));
		const url = resolve(src);
		// The render container serves inputs from another local origin (with
		// CORS); without this the images would taint the WebGL canvas.
		if (crossOrigin(url)) img.crossOrigin = "anonymous";
		img.src = url;
	});
}
const crossOrigin = (url) =>
	/^https?:\/\//.test(url) &&
	typeof location !== "undefined" &&
	new URL(url).origin !== location.origin;
const SYM_MAX = 400;

/** Symbol: cropped to its alpha bounds (normalises the scale of every symbol), long side SYM_MAX. */
function symbolCanvas(img, bbox) {
	const [x0, y0, x1, y1] = bbox,
		w = x1 - x0,
		h = y1 - y0,
		k = Math.min(1, SYM_MAX / Math.max(w, h));
	const c = mkCanvas(w * k, h * k);
	c.getContext("2d").drawImage(img, x0, y0, w, h, 0, 0, c.width, c.height);
	return c;
}
/** The image cropped to its visible (alpha) bounds, long side at most 2000. */
function alphaTrim(img) {
	const w = img.naturalWidth || img.width,
		h = img.naturalHeight || img.height;
	if (!w || !h) return null;
	const src = mkCanvas(w, h),
		cx = src.getContext("2d");
	cx.drawImage(img, 0, 0);
	const px = cx.getImageData(0, 0, w, h).data;
	let x0 = w,
		y0 = h,
		x1 = -1,
		y1 = -1;
	for (let y = 0; y < h; y++)
		for (let x = 0; x < w; x++)
			if (px[(y * w + x) * 4 + 3] > 8) {
				if (x < x0) x0 = x;
				if (x > x1) x1 = x;
				if (y < y0) y0 = y;
				if (y > y1) y1 = y;
			}
	if (x1 < 0) return null;
	const bw = x1 - x0 + 1,
		bh = y1 - y0 + 1,
		k = Math.min(1, 2000 / Math.max(bw, bh)),
		c = mkCanvas(bw * k, bh * k);
	c.getContext("2d").drawImage(src, x0, y0, bw, bh, 0, 0, c.width, c.height);
	return c;
}
const hex = (c) => parseInt(c.slice(1), 16);
const bright = (c) => {
	const n = hex(c),
		r = (n >> 16) & 255,
		g = (n >> 8) & 255,
		b = n & 255,
		m = Math.max(r, g, b, 1),
		k = 255 / m;
	return (
		(Math.round(r * k) << 16) | (Math.round(g * k) << 8) | Math.round(b * k)
	);
};

export async function loadGame(info, onProgress) {
	const cat = info.catalog,
		jobs = [],
		R = info.resolve || localUrl;
	let done = 0;
	const tick = () => onProgress && onProgress(++done / jobs.length);
	const game = {
		slug: cat.slug,
		cat,
		sym: {},
		tex: { bg: {}, chars: {}, logos: {} },
		fx: {},
		anims: {},
		animLoading: {},
		resolveAnim: info.resolveAnim || null,
		textures: [],
	};
	const keep = (t) => {
		game.textures.push(t);
		return t;
	};
	const isTile = (s) => {
		const b = s.bbox;
		if (!b || !s.w || !s.h) return false;
		return ((b[2] - b[0]) * (b[3] - b[1])) / (s.w * s.h) >= 0.9;
	};
	for (const s of cat.symbols)
		jobs.push(
			loadImg(s.src, R)
				.then((img) => {
					const c = symbolCanvas(img, s.bbox);
					game.sym[s.id] = {
						tex: keep(Texture.from(c)),
						canvas: c,
						w: c.width,
						h: c.height,
						glow: bright(s.color || "#ffe6a0"),
						tier: s.tier,
						// a framed tile (its art fills the image) rather than a cut-out glyph
						tile: isTile(s),
					};
				})
				.finally(tick),
		);
	if (cat.frame) {
		jobs.push(
			loadImg(cat.frame.src, R)
				.then((img) => {
					game.tex.frame = keep(Texture.from(img));
				})
				.finally(tick),
		);
		if (cat.frame.reelsBg)
			jobs.push(
				loadImg(cat.frame.reelsBg, R)
					.then((img) => {
						game.tex.reelsBg = keep(Texture.from(img));
					})
					.finally(tick),
			);
	}
	if (cat.logo)
		jobs.push(
			loadImg(cat.logo.src, R)
				.then((img) => {
					const [x0, y0, x1, y1] = cat.logo.bbox,
						c = mkCanvas(x1 - x0, y1 - y0);
					c.getContext("2d").drawImage(
						img,
						x0,
						y0,
						x1 - x0,
						y1 - y0,
						0,
						0,
						c.width,
						c.height,
					);
					game.tex.logo = keep(Texture.from(c));
				})
				.finally(tick),
		);
	// the game's other logos (spec.logo.file picks one), trimmed to their alpha
	for (const lg of cat.logos || [])
		jobs.push(
			loadImg(lg.src, R)
				.then((img) => {
					const c = alphaTrim(img);
					if (c) game.tex.logos[lg.id] = keep(Texture.from(c));
				})
				.catch(() => {})
				.finally(tick),
		);
	for (const ch of cat.characters)
		jobs.push(
			loadImg(ch.src, R)
				.then((img) => {
					const [x0, y0, x1, y1] = ch.bbox,
						k = Math.min(1, 1600 / Math.max(x1 - x0, y1 - y0)),
						c = mkCanvas((x1 - x0) * k, (y1 - y0) * k);
					c.getContext("2d").drawImage(
						img,
						x0,
						y0,
						x1 - x0,
						y1 - y0,
						0,
						0,
						c.width,
						c.height,
					);
					game.tex.chars[ch.id] = keep(Texture.from(c));
				})
				.finally(tick),
		);
	for (const f of cat.effects || [])
		if (typeof f === "object")
			jobs.push(
				loadImg(f.src, R)
					.then((img) => {
						const [x0, y0, x1, y1] = f.bbox,
							k = Math.min(1, 512 / Math.max(x1 - x0, y1 - y0)),
							c = mkCanvas((x1 - x0) * k, (y1 - y0) * k);
						c.getContext("2d").drawImage(
							img,
							x0,
							y0,
							x1 - x0,
							y1 - y0,
							0,
							0,
							c.width,
							c.height,
						);
						game.fx[f.id] = { tex: keep(Texture.from(c)), canvas: c };
					})
					.finally(tick),
			);
	for (const f of cat.winScreens || [])
		jobs.push(
			loadImg(f.src, R)
				.then((img) => {
					const [x0, y0, x1, y1] = f.bbox,
						k = Math.min(1, 1400 / Math.max(x1 - x0, y1 - y0)),
						c = mkCanvas((x1 - x0) * k, (y1 - y0) * k);
					c.getContext("2d").drawImage(
						img,
						x0,
						y0,
						x1 - x0,
						y1 - y0,
						0,
						0,
						c.width,
						c.height,
					);
					game.fx[f.id] = { tex: keep(Texture.from(c)), canvas: c };
				})
				.finally(tick),
		);
	for (const b of cat.backgrounds)
		jobs.push(
			loadImg(b.src, R)
				.then((img) => {
					game.tex.bg[b.id] = keep(Texture.from(img));
				})
				.finally(tick),
		);
	const res = await Promise.allSettled(jobs);
	game.missing = res
		.filter((r) => r.status === "rejected")
		.map((r) => r.reason.message);
	return game;
}

/**
 * Provider animations (pre-decoded WebP atlases from tools/analyze.py), loaded
 * on demand: game.anims[id] = { ...meta, tex: [frame textures] }.
 */
export function loadAnims(game, ids) {
	const want = [...new Set(ids)].filter((id) => !game.anims[id]);
	return Promise.all(
		want.map((id) => {
			if (game.animLoading[id]) return game.animLoading[id];
			const a = (game.cat.animated || []).find((x) => x.id === id);
			if (!a) return null;
			return (game.animLoading[id] = Promise.all(
				a.sheets.map(
					(sh) =>
						new Promise((ok, no) => {
							const img = new Image();
							img.onload = () => ok(img);
							img.onerror = () => no(new Error("Cannot load " + sh));
							const url = game.resolveAnim
								? game.resolveAnim(a.base, sh)
								: "/" + a.base + "/" + encodeURIComponent(sh);
							if (crossOrigin(url)) img.crossOrigin = "anonymous";
							img.src = url;
						}),
				),
			)
				.then((imgs) => {
					const bases = imgs.map((img) => {
						const t = Texture.from(img);
						game.textures.push(t);
						return t;
					});
					game.anims[id] = {
						...a,
						tex: a.frames.map(
							([si, x, y]) =>
								new Texture({
									source: bases[si].source,
									frame: new Rectangle(x, y, a.w, a.h),
								}),
						),
					};
				})
				.catch((e) => {
					console.warn(e.message);
				}));
		}),
	);
}

/** Which animations a spec can show: win/land/idle symbol states, animated characters and effect elements. */
export function neededAnims(game, spec, plan) {
	const cat = game.cat,
		by = {},
		out = [];
	for (const a of cat.animated || [])
		if (a.kind === "symbol" && a.symbol)
			(by[a.symbol] = by[a.symbol] || {})[a.state] = a.id;
	const SA = spec.symbols.animated,
		ids = new Set(spec.symbols.pool.map((p) => p.id));
	for (const s of plan.spins)
		for (const col of s.grid) for (const id of col) if (id) ids.add(id);
	const tier = (id) => (cat.symbols.find((s) => s.id === id) || {}).tier || "";
	for (const id of ids) {
		const m = by[id];
		if (!m) continue;
		if (SA.win && plan.spins.some((s) => s.winSyms.has(id))) {
			const w = m[SA.winState] || m.win || m.loop;
			if (w) out.push(w);
		}
		if (
			m.land &&
			(SA.land === "all" ||
				(SA.land === "specials" &&
					/wild|scatter|bonus|special|multiplier/.test(tier(id))))
		)
			out.push(m.land);
		if (SA.idle && m.idle) out.push(m.idle);
	}
	const animIds = new Set((cat.animated || []).map((a) => a.id));
	for (const c of spec.characters) if (animIds.has(c.id)) out.push(c.id);
	for (const e of spec.effects)
		if (e.element && animIds.has(e.element)) out.push(e.element);
	return out;
}

export function unloadGame(game) {
	if (game) for (const t of game.textures) t.destroy(true);
}
