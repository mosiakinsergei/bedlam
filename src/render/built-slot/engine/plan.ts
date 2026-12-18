// @ts-nocheck -- ported as is from the Slot Lab prototype (slot-studio-pixi/,
// reviewed against the real games in screenshots/v4). Typed at its edges:
// ../schema.ts (the spec) and ../index.ts (what the app calls).
// Turns a validated spec into a deterministic plan: every spin's landing
// grid, its winning cells, timings and the effects' particle seeds. Same spec (and
// seed) -> same plan -> same video.
import { firstOpenRow, reelRowsFor, resolveAnchor, timeline } from "./spec";

export const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
export function mkRng(seed) {
	let a = seed >>> 0 || 1;
	return () => {
		a |= 0;
		a = (a + 0x6d2b79f5) | 0;
		let t = Math.imul(a ^ (a >>> 15), 1 | a);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}
export const hash = (a, b, c) => {
	const x = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453;
	return x - Math.floor(x);
};
const key = (c, r) => c * 16 + r;

/**
 * The row a pay line passes on each reel, from a win's cells (reel * 16 +
 * row). A reel with one winner gives its row. A reel with several (an
 * expanded wild, a stacked symbol) takes the row nearest the line's on the
 * reels beside it, so the line runs straight through it instead of jumping
 * to its top cell. When no reel decides, the row most reels share does.
 */
export function paylineRows(cells) {
	const rows = new Map();
	for (const kk of cells) {
		const c = kk >> 4;
		if (!rows.has(c)) rows.set(c, []);
		rows.get(c).push(kk & 15);
	}
	const cs = [...rows.keys()].sort((a, b) => a - b);
	const out = new Map();
	for (const c of cs) if (rows.get(c).length === 1) out.set(c, rows.get(c)[0]);
	if (!out.size && cs.length) {
		const count = new Map();
		for (const c of cs)
			for (const r of new Set(rows.get(c)))
				count.set(r, (count.get(r) ?? 0) + 1);
		// the most shared row; the upper one on a tie
		const shared = [...count.entries()].sort(
			(a, b) => b[1] - a[1] || a[0] - b[0],
		)[0][0];
		for (const c of cs) if (rows.get(c).includes(shared)) out.set(c, shared);
	}
	for (const c of cs) {
		if (out.has(c)) continue;
		// the nearest reel whose row is settled (the left one on a tie)
		const near = cs
			.filter((d) => out.has(d))
			.sort((a, b) => Math.abs(a - c) - Math.abs(b - c) || a - b)[0];
		const want = out.get(near);
		out.set(
			c,
			[...rows.get(c)].sort(
				(a, b) => Math.abs(a - want) - Math.abs(b - want) || a - b,
			)[0],
		);
	}
	return out;
}

export function buildPlan(spec, opts = {}) {
	const R = mkRng(spec.seed * 2654435761 + 977);
	const ri = (a, b) => a + Math.floor(R() * (b - a + 1));
	const shuffle = (a) => {
		for (let i = a.length - 1; i > 0; i--) {
			const j = Math.floor(R() * (i + 1));
			[a[i], a[j]] = [a[j], a[i]];
		}
		return a;
	};
	const cols = spec.grid.cols;
	const pool = spec.symbols.pool.filter((p) => p.weight > 0);
	const totalW = pool.reduce((a, p) => a + p.weight, 0) || 1;
	const pickFrom = (avoid) => {
		const cand = pool.filter((p) => !avoid.has(p.id));
		const list = cand.length ? cand : pool;
		const tw = list.reduce((a, p) => a + p.weight, 0);
		let x = R() * tw;
		for (const p of list) {
			x -= p.weight;
			if (x <= 0) return p.id;
		}
		return list[list.length - 1].id;
	};
	const strip = () =>
		[...Array(40)].map(() => {
			let x = R() * totalW;
			for (const p of pool) {
				x -= p.weight;
				if (x <= 0) return p.id;
			}
			return pool[0].id;
		});

	/** random fill that avoids accidental wins: avoided symbols stay off, and nothing repeats too often */
	const fillGrid = (g, sp, avoid) => {
		const counts = {},
			cells = [];
		for (let c = 0; c < cols; c++)
			for (let r = 0; r < g[c].length; r++) {
				if (g[c][r] !== undefined) {
					if (g[c][r]) counts[g[c][r]] = (counts[g[c][r]] || 0) + 1;
				} else cells.push([c, r]);
			}
		const nCells = g.reduce((a, col) => a + col.length, 0),
			cap = Math.max(
				2,
				Math.ceil(nCells / Math.max(1, pool.length - avoid.size)) + 1,
			);
		for (const [c, r] of shuffle(cells)) {
			const left = g[c][r - 1],
				up = c > 0 ? g[c - 1][r] : null;
			const av = new Set(avoid);
			for (const id in counts) if (counts[id] >= cap) av.add(id);
			// no three in a row horizontally of the same symbol by chance
			if (c >= 2 && g[c - 1][r] && g[c - 1][r] === g[c - 2][r])
				av.add(g[c - 1][r]);
			if (left && R() < 0.5) av.add(left);
			if (up && R() < 0.3) av.add(up);
			const id = pickFrom(av);
			g[c][r] = id;
			counts[id] = (counts[id] || 0) + 1;
		}
		return g;
	};
	const emptyGrid = (sp) =>
		[...Array(cols)].map((_, c) => {
			const n = reelRowsFor(spec, sp, c),
				open = firstOpenRow(spec, sp, c);
			return [...Array(n)].map((_, r) => (r < open ? null : undefined));
		});

	const tl = timeline(spec);
	const spins = [];
	let prev = fillGrid(emptyGrid(null), null, new Set());
	const initial = prev;
	const topRand = () =>
		spec.grid.topReel
			? [...Array(spec.grid.topReel.count)].map(() => pickFrom(new Set()))
			: null;
	let prevTop = topRand(),
		prevPlan = null;
	// hold-and-win: coins locked in the current round (key -> {id, v}); respin lives; spot multiplier marks
	let locked = null,
		lives = 0;
	const marks = new Map();
	const R0 = spec.respin;
	const after =
		spec.win.afterSpin < 0 ? spec.spins.length - 1 : spec.win.afterSpin;
	spec.spins.forEach((sp, i) => {
		const g = emptyGrid(sp),
			win = new Set(),
			winSyms = new Set(),
			avoid = new Set();
		const open = (c) => firstOpenRow(spec, sp, c),
			rows = (c) => g[c].length;
		const freeCells = (cFrom = 0, cTo = cols - 1) => {
			const out = [];
			for (let c = cFrom; c <= cTo; c++)
				for (let r = open(c); r < rows(c); r++)
					if (g[c][r] === undefined) out.push([c, r]);
			return out;
		};
		// cascade: the survivors of the previous spin fall into the gaps; only the gaps at the top are new
		let fall = null;
		const fixed = new Set();
		const cascade =
			sp.cascade &&
			prevPlan &&
			prevPlan.burst &&
			prevPlan.win.size &&
			prev.every((col, c) => col.length === g[c].length);
		if (cascade) {
			fall = [];
			for (let c = 0; c < cols; c++) {
				const surv = [];
				for (let r = 0; r < prev[c].length; r++)
					if (prev[c][r] && !prevPlan.win.has(key(c, r))) surv.push(r);
				const n = rows(c),
					gaps = n - open(c) - surv.length;
				surv.forEach((r0, k) => {
					const r1 = open(c) + gaps + k;
					g[c][r1] = prev[c][r0];
					fixed.add(key(c, r1));
					fall.push({ c, from: r0, to: r1, id: prev[c][r0] });
				});
				for (let r = open(c); r < open(c) + gaps; r++)
					fall.push({ c, from: r - gaps, to: r, id: null, fresh: true });
			}
		}
		const put = (c, r, id, isWin) => {
			if (c < 0 || c >= cols || r < open(c) || r >= rows(c)) return;
			if (fixed.has(key(c, r)) && g[c][r] !== id) return; // a survivor stays what it is
			g[c][r] = id;
			if (isWin) {
				win.add(key(c, r));
				winSyms.add(id);
			}
		};
		if (sp.grid)
			sp.grid.forEach((col, c) =>
				col.forEach((id, r) => {
					if (id && r < rows(c) && r >= open(c)) put(c, r, id, false);
				}),
			);
		let collect = null;
		const expand = [],
			coins = new Map();
		// hold-and-win respin: the round's coins stay where they are, everything else is blank unless a coin lands
		const isRespin = sp.respin && R0;
		if (isRespin) {
			if (!locked) {
				locked = new Map();
				const pc = prevPlan && prevPlan.coins;
				if (pc) for (const [k, v] of pc) locked.set(k, v);
				lives = R0.lives;
			}
			for (const [k, v] of locked)
				if (k >> 4 < cols && (k & 15) < rows(k >> 4)) {
					g[k >> 4][k & 15] = v.id;
					fixed.add(k);
				}
		}
		for (const ru of sp.land) {
			if (ru.type === "coins") {
				const cand = ru.cells
					? ru.cells.filter(([c, r]) => g[c] && g[c][r] === undefined)
					: shuffle(freeCells());
				cand.slice(0, ru.count).forEach(([c, r], k) => {
					const id = ru.symbols[k % ru.symbols.length];
					g[c][r] = id;
					coins.set(key(c, r), {
						id,
						v: ru.values[Math.floor(R() * ru.values.length)],
						t: "new",
					});
					if (ru.win) win.add(key(c, r));
				});
				ru.symbols.forEach((id) => avoid.add(id));
				continue;
			}
			if (
				cascade &&
				ru.symbol &&
				(ru.type === "scatter" || ru.type === "cluster") &&
				ru.win
			) {
				// pay-anywhere / clusters: survivors of that symbol count towards the win
				const have = [];
				for (const k of fixed)
					if (g[k >> 4][k & 15] === ru.symbol) have.push(k);
				if (ru.type === "scatter") {
					have.forEach((k) => {
						win.add(k);
						winSyms.add(ru.symbol);
					});
					shuffle(freeCells())
						.slice(0, Math.max(0, ru.count - have.length))
						.forEach(([c, r]) => put(c, r, ru.symbol, true));
					avoid.add(ru.symbol);
					continue;
				}
			}
			if (ru.win && ru.symbol) avoid.add(ru.symbol);
			if (ru.type === "row")
				for (let c = ru.from; c < ru.from + ru.count; c++)
					put(c, ru.row, ru.symbol, ru.win);
			else if (ru.type === "line")
				ru.rows.forEach((r, c) => put(c, r, ru.symbol, ru.win));
			else if (ru.type === "cells")
				ru.cells.forEach(([c, r]) => put(c, r, ru.symbol, ru.win));
			else if (ru.type === "reel") {
				if (ru.expand) {
					const r0 = ri(open(ru.reel), rows(ru.reel) - 1);
					expand.push({ c: ru.reel, r0, symbol: ru.symbol });
				}
				for (let r = open(ru.reel); r < rows(ru.reel); r++)
					put(ru.reel, r, ru.symbol, ru.win);
			} else if (ru.type === "scatter")
				shuffle(freeCells())
					.slice(0, ru.count)
					.forEach(([c, r]) => put(c, r, ru.symbol, ru.win));
			else if (ru.type === "cluster") {
				const free = freeCells();
				if (!free.length) continue;
				const start = free[Math.floor(R() * free.length)],
					set = [start],
					has = new Set([key(...start)]);
				while (set.length < ru.count) {
					const front = [];
					for (const [c, r] of set)
						for (const [dc, dr] of [
							[1, 0],
							[-1, 0],
							[0, 1],
							[0, -1],
						]) {
							const cc = c + dc,
								rr = r + dr;
							if (
								cc < 0 ||
								cc >= cols ||
								rr < open(cc) ||
								rr >= rows(cc) ||
								g[cc][rr] !== undefined ||
								has.has(key(cc, rr))
							)
								continue;
							front.push([cc, rr]);
						}
					if (!front.length) break;
					const n = front[Math.floor(R() * front.length)];
					has.add(key(...n));
					set.push(n);
				}
				set.forEach(([c, r]) => put(c, r, ru.symbol, ru.win));
			} else if (ru.type === "ways") {
				for (let c = 0; c < ru.reels; c++) {
					const rs = shuffle(
						[...Array(rows(c) - open(c)).keys()]
							.map((k) => k + open(c))
							.filter(
								(r) =>
									g[c][r] === undefined ||
									g[c][r] === ru.symbol ||
									!fixed.has(key(c, r)),
							),
					).slice(0, R() < 0.35 ? 2 : 1);
					rs.forEach((r) => put(c, r, ru.symbol, ru.win));
				}
			} else if (ru.type === "collect") {
				avoid.add(ru.money);
				avoid.add(ru.wild);
				const wc = ru.reel != null ? ru.reel : cols - 1,
					wr = ri(open(wc), rows(wc) - 1);
				put(wc, wr, ru.wild, ru.win);
				const fish = shuffle(freeCells().filter(([c]) => c !== wc))
					.slice(0, ru.count)
					.map(([c, r]) => {
						put(c, r, ru.money, false);
						return { c, r, v: ru.values[Math.floor(R() * ru.values.length)] };
					});
				fish.sort((a, b) => a.c - b.c || a.r - b.r);
				collect = {
					wild: { c: wc, r: wr },
					fish,
					total: fish.reduce((a, f) => a + f.v, 0),
				};
				fish.forEach((f) => win.add(key(f.c, f.r)));
			}
		}
		if (Array.isArray(sp.win)) {
			win.clear();
			sp.win.forEach(([c, r]) => {
				win.add(key(c, r));
				if (g[c][r]) winSyms.add(g[c][r]);
			});
		} else if (sp.win === "none") win.clear();
		if (isRespin) {
			for (let c = 0; c < cols; c++)
				for (let r = 0; r < rows(c); r++)
					if (g[c][r] === undefined) g[c][r] = null;
		} else fillGrid(g, sp, avoid);
		// the round's coins: new ones join the locked set; the counter resets on new coins, else burns a life
		let round = null;
		if (isRespin) {
			const nNew = coins.size;
			for (const [k, v] of coins) locked.set(k, v);
			const before = lives;
			lives = nNew ? R0.lives : lives - 1;
			const all = new Map();
			for (const [k, v] of locked)
				all.set(k, { ...v, t: coins.has(k) ? "new" : "old" });
			round = {
				before,
				after: Math.max(0, lives),
				fresh: nNew,
				coins: all,
				last: !(spec.spins[i + 1] && spec.spins[i + 1].respin) || lives <= 0,
			};
			round.full = [...Array(cols).keys()].every((c) => g[c].every((x) => x));
			if (round.last) {
				const keys = [...all.keys()].sort(
					(a, b) => (a & 15) - (b & 15) || (a >> 4) - (b >> 4),
				);
				round.order = keys;
				round.total = keys.reduce(
					(s0, k) => s0 + coinValue(spec, all.get(k).v),
					0,
				);
			}
		} else if (locked && !sp.respin) locked = null;
		const tops = spec.grid.topReel
			? sp.top
				? sp.top.map((id) => id || pickFrom(new Set()))
				: topRand()
			: null;
		// spot multiplier marks (Sugar Rush): cells where winners exploded
		let markNow = null;
		if (spec.reels.markers) markNow = new Map(marks);
		if (Array.isArray(sp.win)) sp.win.forEach(([c, r]) => winSyms.add(g[c][r]));
		// before an expanding reel grows, it shows random symbols with the special one on a single row
		const pre = expand.length ? g.map((col) => col.slice()) : null;
		if (pre)
			for (const e of expand)
				for (let r = open(e.c); r < rows(e.c); r++)
					if (r !== e.r0) pre[e.c][r] = pickFrom(new Set([e.symbol, ...avoid]));
		const ph = tl.phases.filter((p) => p.i === i);
		const spinP = ph.find((p) => p.kind === "spin"),
			holdP = ph.find((p) => p.kind === "hold"),
			showP = ph.find((p) => p.kind === "show");
		const burst =
			sp.burst != null
				? sp.burst
				: spec.reels.mode === "tumble" || spec.reels.mode === "cluster";
		const mults = [];
		if (sp.multiply)
			for (let c = 0; c < cols; c++)
				for (let r = 0; r < g[c].length; r++) {
					const m = /(\d+)x/.exec(g[c][r] || "");
					if (m && /^multiplier-/.test(g[c][r])) mults.push({ c, r, v: +m[1] });
				}
		spins.push({
			i,
			from: prev,
			grid: g,
			pre,
			win,
			winSyms,
			collect,
			expand,
			amount: sp.amount,
			fall,
			coins: coins.size || isRespin ? (isRespin ? round.coins : coins) : null,
			round,
			respin: !!isRespin,
			top: tops,
			fromTop: prevTop,
			marks: markNow,
			mults: mults.length ? mults : null,
			mult: mults.reduce((a, m) => a + m.v, 0),
			t0: spinP.t0,
			tLand: spinP.t1,
			tHoldEnd: holdP.t1,
			show: showP || null,
			burst: burst && win.size > 0 && i < spec.spins.length - 1 && !showP,
			strips: [...Array(cols)].map(strip),
			rows: [...Array(cols)].map((_, c) => rows(c)),
			open: [...Array(cols)].map((_, c) => open(c)),
		});
		const me = spins[spins.length - 1];
		if (spec.reels.markers && me.burst)
			for (const k of win) marks.set(k, (marks.get(k) || 0) + 1);
		me.marksAfter = spec.reels.markers ? new Map(marks) : null;
		prev = g;
		prevTop = tops || prevTop;
		prevPlan = me;
	});
	matchRoundToWin(spec, spins, after);
	const show = spins.map((s) => s.show).find(Boolean) || null;
	const plan = {
		dur: tl.dur,
		phases: tl.phases,
		initial,
		spins,
		show,
		afterSpin: after,
	};
	const lastWin = [...spins].reverse().find((s) => s.win.size),
		bigSpin = spins[after] || lastWin;
	plan.times = {
		dur: tl.dur,
		spins,
		win: (bigSpin || { tLand: tl.dur * 0.6 }).tLand,
		show: show ? show.t0 : lastWin ? lastWin.tLand + 0.2 : tl.dur * 0.6,
		showEnd: show ? show.t1 : lastWin ? lastWin.tHoldEnd : tl.dur,
	};
	plan.effects = makeEffects(spec, plan);
	return plan;
}

/**
 * Bedlam (2026-10-25): when the big win follows a hold-and-win round, the
 * round's TOTAL WIN is the amount the win screen shows. The coins land with
 * values from the rule's list; here the round's cash coins are rescaled so
 * they add up to spec.win.amount exactly (rounded to the money decimals, the
 * last coin taking the remainder). Jackpot coins keep their own values. Every
 * spin that shows those coins gets the same values, so a coin never changes
 * once it has landed.
 */
function matchRoundToWin(spec, spins, after) {
	if (!spec.win.show || spec.win.amount == null) return;
	// The amount as the win screen shows it (the money's decimals).
	const step = 10 ** -(spec.money.decimals ?? 2);
	const target = Math.round(spec.win.amount / step) * step;
	const last = [...spins.entries()]
		.reverse()
		.find(([i, s]) => i <= after && s.round && s.round.last && s.round.order);
	if (!last) return;
	const [end, spin] = last;
	const keys = spin.round.order;
	const at = (k) => spin.round.coins.get(k);
	const cash = keys.filter((k) => typeof at(k).v === "number" && at(k).v > 0);
	const jackpots = keys
		.filter((k) => !cash.includes(k))
		.reduce((sum, k) => sum + coinValue(spec, at(k).v), 0);
	const cashSum = cash.reduce((sum, k) => sum + at(k).v, 0);
	const left = target - jackpots;
	if (!cash.length || cashSum <= 0 || left <= 0) return;
	const round2 = (v) => Math.max(step, Math.round(v / step) * step);
	const next = new Map();
	let given = 0;
	cash.forEach((k, i) => {
		const v =
			i === cash.length - 1
				? Math.round((left - given) / step) * step
				: round2((at(k).v * left) / cashSum);
		next.set(k, +v.toFixed(spec.money.decimals ?? 2));
		given += next.get(k);
	});
	// The round started at its trigger spin: rewrite the values everywhere it shows.
	let start = end;
	while (start > 0 && spins[start].respin) start--;
	for (let j = start; j <= end; j++)
		for (const maps of [spins[j].coins, spins[j].round && spins[j].round.coins])
			if (maps) for (const [k, e] of maps) if (next.has(k)) e.v = next.get(k);
	spin.round.total = +target.toFixed(spec.money.decimals ?? 2);
}

/** Cash value of a coin: a number, or a jackpot label's value from spec.respin.jackpots. */
export function coinValue(spec, v) {
	if (typeof v === "number") return v;
	const j =
		spec.respin &&
		spec.respin.jackpots.find((x) => x.label === String(v).toUpperCase());
	return j ? j.value : 0;
}

const ONE_SHOT = ["lightSweep", "godrays", "shockwave", "flash"];
/**
 * Effects: the time window and, per particle, a depth and eight random
 * numbers from a seed of its own (editing one effect never reshuffles the
 * grids or the other effects). The engine turns them into positions for t.
 */
function makeEffects(spec, plan) {
	return spec.effects.map((e, i) => {
		const R = mkRng(
			spec.seed * 7919 +
				(i + 1) * 104729 +
				e.type.length * 31 +
				(e.element || "").length,
		);
		let t0 = resolveAnchor(e.start, plan.times),
			t1 = e.end == null ? plan.dur : resolveAnchor(e.end, plan.times);
		if (!(t1 > t0)) t1 = Math.min(plan.dur + 0.01, t0 + 0.6);
		const one = ONE_SHOT.includes(e.type),
			n = one ? Math.max(1, Math.min(12, e.count)) : e.count;
		const parts = [...Array(n)].map(() => ({
			z: R(),
			r: [R(), R(), R(), R(), R(), R(), R(), R()],
		}));
		if (!one) parts.sort((a, b) => a.z - b.z); // far ones first
		return { i, e, t0, t1, parts };
	});
}
