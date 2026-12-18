// @ts-nocheck -- drawn inside the ported engine (its untyped scene objects);
// the data it draws is typed in ../hud.ts.
//
// The game's own UI around the reels (Bedlam, 2026-10-25): jackpot plates,
// multiplier ladders, ways counters, meters and feature pots, placed around
// the slot by `at` (stepping outwards past the logo and each other, or to
// another side when one has no room), moved and sized by
// their own placement, and drawn in the game's look (its amount font, its
// highlight and accent colours) or with the game's own art where the list
// names it. The win-screen frame draws behind the big-win title.
import { type HudElement, hudPlace, hudValue } from "../hud";
import { timeline } from "./spec";

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const hex = (c) => parseInt(c.slice(1), 16);

/** Every element's box this frame goes into E.boxes as `hud:<index>` (the builder's handles). */
export function drawHud(E, t) {
	const G = E.G,
		spec = E.spec,
		g = E.hudG,
		P = E.hudP;
	g.clear();
	P.begin();
	const list: HudElement[] = spec.hud || [];
	if (!G || !list.length) return P.end();
	const phases = timeline(spec).phases;
	const fade = clamp(t / 0.3, 0, 1);
	const u0 = clamp(G.WIN_W * 0.07, 30, 90);
	// what the game's UI keeps clear of: the slot, the game logo, and itself
	const taken = [
		{
			x0: G.SLOT_X,
			y0: G.SLOT_Y,
			x1: G.SLOT_X + G.SLOT_W,
			y1: G.SLOT_Y + G.SLOT_H,
		},
		...(E.boxes.logo ? [E.boxes.logo] : []),
		...(E.boxes.header ? [E.boxes.header] : []),
	];
	const edge = hex(spec.highlight.color),
		accent = hex(spec.colors.accent);
	const text = (str, x, y, w, h, alpha = 1, size = 56) => {
		if (!str) return;
		const tx = E.textTex(String(str), size),
			l = P.take();
		l.texture = tx;
		l.position.set(x, y);
		l.scale.set(Math.min(w / tx.width, h / tx.height));
		l.alpha = alpha * fade;
	};
	const art = (id) =>
		(id &&
			(E.game.fx[id]?.tex || E.game.sym[id]?.tex || E.game.tex.chars[id])) ||
		null;
	const sprite = (tex, x, y, w, h, alpha = 1) => {
		const s = P.take();
		s.texture = tex;
		s.position.set(x, y);
		s.scale.set(Math.min(w / tex.width, h / tex.height));
		s.alpha = alpha * fade;
	};
	const plate = (x, y, w, h, fill, alpha = 0.88, stroke = edge) => {
		g.roundRect(x, y, w, h, h * 0.3)
			.fill({ color: fill, alpha: alpha * fade })
			.stroke({
				width: Math.max(2, h * 0.07),
				color: stroke,
				alpha: 0.9 * fade,
			});
	};

	// a hold-and-win round draws its own jackpot plates; the game's give way meanwhile
	const roundPlates = !!(
		spec.respin?.plates &&
		spec.respin.jackpots.length &&
		E.respinState(t)
	);
	list.forEach((el, index) => {
		if (!el.on || el.kind === "winFrame") return;
		if (el.kind === "jackpots" && roundPlates) return;
		const pl = hudPlace(el, E.fmtKey),
			v = hudValue(el, spec, phases, t),
			V = E.V;
		// the element's size for a unit u (plate height), across or upright
		const sizeOf = (u, vertical) => {
			if (el.kind === "jackpots") {
				const n = el.items.length,
					pw = u * 4,
					ph = el.items.some((i) => i.value != null) ? u * 1.6 : u * 1.1;
				const stack = el.layout === "stack" || vertical;
				return stack
					? [pw, ph * n + u * 0.2 * (n - 1)]
					: [pw * n + u * 0.25 * (n - 1), ph];
			}
			if (el.kind === "multiplier") {
				const n = el.steps.length;
				return vertical
					? [u * 1.6, n * u * 1.05 + (n - 1) * u * 0.15]
					: [n * u * 1.5 + (n - 1) * u * 0.15, u * 1.05];
			}
			if (el.kind === "ways") return [u * 4, u];
			if (el.kind === "meter") {
				const n = el.segments,
					lab = el.label ? u * 0.8 : 0;
				return vertical
					? [u * 1.4, n * u * 0.9 + lab]
					: [Math.max(n * u * 0.9, u * 3), u * 0.9 + lab];
			}
			const n = el.items.length;
			return vertical
				? [u * 1.6, n * u * 1.9 + (n - 1) * u * 0.3]
				: [n * u * 1.6 + (n - 1) * u * 0.3, u * 1.9];
		};
		// the size on a side: never wider than the reels' window across, nor than the frame
		const sized = (vertical, at) => {
			let u = u0 * pl.scale;
			let [w, h] = sizeOf(u, vertical);
			// beside the reels: no wider than the room there (a little smaller is better than nowhere)
			const side =
				at === "left"
					? G.SLOT_X - V.x0
					: at === "right"
						? V.x1 - (G.SLOT_X + G.SLOT_W)
						: Infinity;
			const fit = Math.min(
				1,
				(vertical ? Infinity : Math.max(G.WIN_W, u0 * 6) * pl.scale) / w,
				(V.w * 0.94) / w,
				(V.h * 0.6) / h,
				Math.max(0.55, (side * 0.86) / w),
			);
			if (fit < 1) {
				u *= fit;
				[w, h] = sizeOf(u, vertical);
			}
			return { u, w, h };
		};
		// Placed by `at` and stepped outwards until clear of the slot, the logo and
		// the elements already placed; a side without room falls back to another.
		const clear = (b) =>
			!taken.some(
				(o) => b.x0 < o.x1 && b.x1 > o.x0 && b.y0 < o.y1 && b.y1 > o.y0,
			);
		const tryAt = (at) => {
			const vertical = at === "left" || at === "right",
				{ u, w, h } = sized(vertical, at),
				m = u * 0.25,
				gap = u * 0.35,
				step = u * 0.25;
			const inX = (x) => clamp(x, V.x0 + m, Math.max(V.x0 + m, V.x1 - m - w));
			const inY = (y) => clamp(y, V.y0 + m, Math.max(V.y0 + m, V.y1 - m - h));
			for (let k = 0; k < 80; k++) {
				let x, y;
				if (at === "above" || at === "top-left" || at === "top-right") {
					y = G.SLOT_Y - gap - h - k * step;
					x = inX(
						at === "above"
							? G.WIN_X + (G.WIN_W - w) / 2
							: at === "top-left"
								? G.SLOT_X
								: G.SLOT_X + G.SLOT_W - w,
					);
					if (y < V.y0 + m) return null;
				} else if (at === "below") {
					y = G.SLOT_Y + G.SLOT_H + gap + k * step;
					x = inX(G.WIN_X + (G.WIN_W - w) / 2);
					if (y + h > V.y1 - m) return null;
				} else {
					y = inY(G.WIN_Y + (G.WIN_H - h) / 2);
					x =
						at === "left"
							? G.SLOT_X - gap - w - k * step
							: G.SLOT_X + G.SLOT_W + gap + k * step;
					if (x < V.x0 + m || x + w > V.x1 - m) return null;
				}
				const b = { x0: x, y0: y, x1: x + w, y1: y + h };
				if (clear(b)) return { ...b, u, w, h, vertical };
			}
			return null;
		};
		const order = {
			above: ["above", "below", "right", "left"],
			"top-left": ["top-left", "above", "below", "left", "right"],
			"top-right": ["top-right", "above", "below", "right", "left"],
			below: ["below", "above", "right", "left"],
			left: ["left", "right", "below", "above"],
			right: ["right", "left", "below", "above"],
		}[el.at];
		let spot = null;
		for (const at of order) if ((spot = tryAt(at))) break;
		if (!spot) {
			// nowhere clear: where it was asked for, inside the frame
			const vertical = el.at === "left" || el.at === "right",
				{ u, w, h } = sized(vertical, el.at);
			spot = {
				x0: clamp(G.WIN_X + (G.WIN_W - w) / 2, V.x0, V.x1 - w),
				y0: clamp(G.SLOT_Y - h, V.y0, V.y1 - h),
				u,
				w,
				h,
				vertical,
			};
		}
		// later elements keep clear of where this one sits automatically
		taken.push({
			x0: spot.x0,
			y0: spot.y0,
			x1: spot.x0 + spot.w,
			y1: spot.y0 + spot.h,
		});
		const { u, w, h, vertical } = spot,
			m = u * 0.25;
		const x = clamp(
				spot.x0 + pl.dx * V.w,
				V.x0 + m,
				Math.max(V.x0 + m, V.x1 - m - w),
			),
			y = clamp(
				spot.y0 + pl.dy * V.h,
				V.y0 + m,
				Math.max(V.y0 + m, V.y1 - m - h),
			);
		E.boxes["hud:" + index] = { x0: x, y0: y, x1: x + w, y1: y + h };

		if (el.kind === "jackpots") {
			const n = el.items.length,
				stack = el.layout === "stack" || vertical,
				pg = stack ? u * 0.2 : u * 0.25,
				pw = stack ? w : (w - pg * (n - 1)) / n,
				ph = stack ? (h - pg * (n - 1)) / n : h,
				tex = art(el.art);
			el.items.forEach((it, i) => {
				const px = stack ? x : x + i * (pw + pg),
					py = stack ? y + i * (ph + pg) : y;
				if (tex) sprite(tex, px + pw / 2, py + ph / 2, pw, ph);
				else plate(px, py, pw, ph, hex(it.color), 0.92, 0xffe6a0);
				const two = it.value != null;
				text(
					it.label,
					px + pw / 2,
					py + ph * (two ? 0.3 : 0.5),
					pw * 0.8,
					ph * (two ? 0.4 : 0.66),
				);
				if (two)
					text(
						E.fmt(it.value, spec.money.decimals),
						px + pw / 2,
						py + ph * 0.7,
						pw * 0.84,
						ph * 0.44,
					);
			});
		} else if (el.kind === "multiplier") {
			const n = el.steps.length,
				cw = vertical ? w : (w - (n - 1) * u * 0.15) / n,
				ch = vertical ? (h - (n - 1) * u * 0.15) / n : h;
			el.steps.forEach((step, i) => {
				const cx = vertical ? x : x + i * (cw + u * 0.15),
					cy = vertical ? y + i * (ch + u * 0.15) : y,
					on = i === v.lit;
				plate(cx, cy, cw, ch, on ? accent : 0x0a0612, on ? 0.95 : 0.7);
				text(
					"x" + step,
					cx + cw / 2,
					cy + ch / 2,
					cw * 0.8,
					ch * 0.7,
					on ? 1 : 0.55,
				);
			});
		} else if (el.kind === "ways") {
			plate(x, y, w, h, 0x0a0612, 0.85);
			text(
				v.ways.toLocaleString("en-US") + (el.label ? " " + el.label : ""),
				x + w / 2,
				y + h / 2,
				w * 0.86,
				h * 0.66,
			);
		} else if (el.kind === "meter") {
			const n = el.segments,
				lab = el.label ? u * 0.8 : 0;
			if (el.label) text(el.label, x + w / 2, y + lab / 2, w, lab * 0.8);
			const sy = y + lab,
				sw = vertical ? w : w / n,
				sh = vertical ? (h - lab) / n : h - lab;
			for (let i = 0; i < n; i++) {
				// a vertical meter fills from the bottom
				const k = vertical ? n - 1 - i : i,
					cx = vertical ? x : x + k * sw,
					cy = vertical ? sy + k * sh : sy,
					full = i < v.filled;
				plate(
					cx + sw * 0.06,
					cy + sh * 0.06,
					sw * 0.88,
					sh * 0.88,
					full ? accent : 0x0a0612,
					full ? 0.95 : 0.6,
				);
				const icon = art(el.icons[i % Math.max(1, el.icons.length)]);
				if (icon)
					sprite(
						icon,
						cx + sw / 2,
						cy + sh / 2,
						sw * 0.8,
						sh * 0.8,
						full ? 1 : 0.45,
					);
			}
		} else if (el.kind === "pots") {
			const n = el.items.length,
				pw = vertical ? w : (w - (n - 1) * u * 0.3) / n,
				ph = vertical ? (h - (n - 1) * u * 0.3) / n : h,
				r = Math.min(pw, ph * 0.75) / 2;
			el.items.forEach((it, j) => {
				const cx = (vertical ? x : x + j * (pw + u * 0.3)) + pw / 2,
					top = vertical ? y + j * (ph + u * 0.3) : y,
					cy = top + r,
					// each event drops a gem in the next pot; three fill one
					gems = Math.floor((v.filled + n - 1 - j) / n),
					level = clamp(gems / 3, 0, 1);
				g.circle(cx, cy, r)
					.fill({ color: 0x0a0612, alpha: 0.75 * fade })
					.stroke({
						width: Math.max(2, r * 0.12),
						color: hex(it.color),
						alpha: 0.95 * fade,
					});
				if (level > 0)
					g.circle(cx, cy, r * 0.82 * Math.sqrt(level)).fill({
						color: hex(it.color),
						alpha: 0.9 * fade,
					});
				text(
					it.label,
					cx,
					top + r * 2 + (ph - r * 2) / 2,
					pw,
					(ph - r * 2) * 0.8,
				);
			});
		}
	});
	P.end();
}

/** The win-screen frame behind the big-win title while it shows (Wrappin' Gold's tomb gateway). */
export function drawHudFrame(E) {
	const P = E.hudWinP;
	P.begin();
	const title = E.boxes.title,
		list: HudElement[] = E.spec.hud || [];
	if (title)
		list.forEach((el, index) => {
			if (!el.on || el.kind !== "winFrame") return;
			const tex = E.game.fx[el.art]?.tex;
			if (!tex) return;
			const pl = hudPlace(el, E.fmtKey),
				w = (title.x1 - title.x0) * 1.6 * pl.scale,
				h = w * (tex.height / tex.width),
				cx = (title.x0 + title.x1) / 2 + pl.dx * E.V.w,
				cy = (title.y0 + title.y1) / 2 + pl.dy * E.V.h,
				s = P.take();
			s.texture = tex;
			s.position.set(cx, cy);
			s.scale.set(w / tex.width);
			E.boxes["hud:" + index] = {
				x0: cx - w / 2,
				y0: cy - h / 2,
				x1: cx + w / 2,
				y1: cy + h / 2,
			};
		});
	P.end();
}
