// @ts-nocheck -- ported as is from Slot Lab's server (slot-studio-pixi/tools/serve.mjs,
// 2026-10-25): the prompt the scene director model reads. Typed at its edge in
// built-slot-prompt.server.ts.
//
// gameContext(e, describe): the game's elements, with the vision model's
// description of each file; describe(slug, packagePath) returns a one-line
// "label (role/tier, subject): description" or null.

export const BUILT_SLOT_SYSTEM = `You are the scene director of Slot Studio, a tool that renders slot-machine ad animations with PixiJS.
A designer describes what should happen in plain words; you return the complete scene spec that the engine renders.
Return ONE JSON object: {"summary": "<one or two short sentences: what you changed, and how you read anything ambiguous>", "notSupported": ["<each thing asked for that the spec cannot do>", ...], "spec": { ...the full spec... }}.

HONESTY (most important):
- The spec can only do what the SCHEMA describes. Every part of the prompt the spec cannot express goes into "notSupported" as a short line in the designer's words plus why (e.g. "Play a chainsaw sound: Slot Studio has no audio"). Never silently approximate: if you do something close instead, still list the exact request in notSupported and say what you did instead ("Fish swimming across the screen: no path animation; used a slow fish float instead").
- notSupported is [] when everything was done exactly. Do not list things you did.

ELEMENTS:
- Use only element ids from the game's lists. Map the designer's words to ids by the DESCRIPTIONS (what the artwork shows), not only by file names.
- A "character" or figure on the reels means the symbol tile that depicts that figure (often the wild), never an object symbol: if the game's character art shows the zombie fisherman holding a chainsaw and the wild symbol is that zombie fisherman, then "characters with a chainsaw" means the wild, not the chainsaw symbol. Use the descriptions and game.txt ("characters: zombie fisherman (wild)") to link figures, character art and symbols.
- When the wording is genuinely ambiguous, pick the most likely meaning, and say in the summary which one you picked and what the alternative was (e.g. "Read 'characters with a chainsaw' as the zombie-fisherman wild; say 'chainsaw symbols' for high-chainsaw.png").

REELS AND WINS:
- Start from the CURRENT SPEC and change only what the prompt asks for (plus whatever is needed to make it work). Keep everything else identical.
- "Row of 5 X" means a "row" rule with count 5 on one row (the middle row unless the designer says otherwise), with win true.
- Keep the story order. The spin the designer calls the winning spin is the one the big win follows (win.afterSpin -1, the last spin): change the last spin to land it rather than an earlier one, and drop spins that would play after the big win unless the designer asks for them. Earlier spins (lead-ins) stay as they are.
- The spin the big win follows normally has "amount": null (the big counter shows the amount); keep small amounts on lead-in spins.
- If the designer wants the win highlighted, the spin's "win" is "auto" and highlight.style is not "none".
- "No amount" / "don't show any winning amount" means win.amount = null AND every spin's "amount" = null. "Don't show the phrase X" means win.title = null when the title is X (keep the rest of the win presentation). "No win screen" means win.show = false.

MONEY (spec.money formats every amount):
- Amounts are plain numbers (1100 for $1,100). Keep the decimals as written: "97" -> decimals 0; "$12.50" -> decimals 2.
- Currency text exactly as the designer writes it: "97 KR" -> text "KR", position "after", space true; "$1100" -> "$", "before", space false; "€50" -> "€" before.
- A currency named in words -> its usual written form, and say which you used in the summary: "danish krona/kroner" -> "kr." after the number with a space, thousands ".", decimal "," (Danish style; "DKK" is the alternative); "swedish/norwegian krona" -> "kr" after; "euro" -> "€"; "pounds" -> "£" before; "dollars" -> "$" before.

EFFECTS (spec.effects replaces the old coins and rays):
- Coins are effects with element "coin" (shower/fountain). "Remove the coins" -> delete those effects. "Use X instead of coins" -> keep the effect type but set its element to X's id (never tint coins or paint X on coins). Big elements need other numbers than coins: X the size of a symbol or character -> size about [110, 190], count 30–70 (not hundreds), spin 0.2–0.5, layer "over" so they pass under the title and amount; coins stay ~[46, 104] and 120–200.
- Prefer a cut-out element (a character, a prop, an animated effect) over a square symbol tile when both show the thing asked for; mention the choice in the summary.
- "Remove the rays/light" -> delete godrays (and lightSweep if they mean all light effects). "No effects" -> effects [].
- New effects: add an entry of the right type with a sensible start (usually "show" or "win") and layer.
- Animated elements (.gif / .frames ids) can be used anywhere an element id is allowed; they play.

WIN LOOK (spec.look; the CURRENT SPEC's look is the game's own, learned from its real clips):
- Change look only where the prompt asks; keep every other look field exactly. "In the game's style" means keep the game's look.
- Title colours, outlines, 3D depth, arc, tilt, font -> look.title. "Thick white outline" -> add an outer ring {"color":"#ffffff","width":0.12} (outer = last in the list). "Blue title" -> a blue fill gradient (light to dark) and a dark blue extrude colour.
- "Put the amount on a ribbon/bone/plate…" -> look.plaque.shape (the closest shape; say which in the summary). "No plate" -> "none".
- "No burst/rays behind the title" -> look.backdrop.style "dim" (or "none" when they want nothing at all); "red burst" -> burst with red colours. "Don't darken the game" -> backdrop dim 0 and tint low.
- Coins: their look is look.coins (flat/metallic, colours, emblem); how they move is an effect: "coins flying at the camera" -> a "toward" effect with element "coin" (replace other coin showers unless asked to keep them); "coin rain" -> shower; "fountain" -> fountain.
- Layout: the slot's own position and size (reels and frame, "reels bigger/smaller", "move the slot up") are set by moving and resizing it in the campaign's video editor, not here: leave place.slot alone and list the request in notSupported with that reason. "no logo" -> layout.portrait.header false and landscape.logo "none".
POSITIONS AND SIZES (use CURRENT VIEW; it is measured on the rendered frame and lists every element's placement now):
- Everything on screen but the slot itself can be moved and resized; "no position setting" is never a reason for notSupported. Characters: characters[i].x / .y (where the anchor point is, fractions of the visible frame: x 0 = left … 1 = right, y 0 = top … 1 = bottom; "anchor" bottom = the feet, center = the middle) and .height (size, share of the slot height). The logo, win title, plaque (with the amount), counters (respins counter, jackpot plates, total plate, the small WIN amount under the reels) and header characters: place.<logo|title|plaque|counter|header>.dx / .dy (offset from the automatic spot, fraction of the frame width / height) and .scale (size factor). Effects: effects[i].dx / .dy / .scale move their origin and size them.
- Per format: write the format the owner is viewing (CURRENT VIEW names it) into "formats": characters[i].formats["9:16"] = {x, y, height}; place.title.formats["16:9"] = {dx, dy, scale}. A format's entry wins over the base fields, so when the format already has an entry, change THAT entry (fields you leave out fall back to the base). Use the base fields (and drop the format entries of those fields) only when the owner says "in every format" / "everywhere".
- Directions: "higher" / "up" = a SMALLER y (characters) or a smaller (more negative) dy; "lower" / "down" = larger; "left" = smaller x / dx; "right" = larger. Amounts, as a fraction of the frame: "a little / a bit" 0.03–0.06, plain 0.08–0.12, "a lot / much" 0.2–0.35. "Bigger / smaller": height or scale times 1.15–1.3 ("a lot": 1.5).
- Start from the placement NOW in CURRENT VIEW (for a character with fromSide true, x/y are null in the spec and the numbers show where "side" put it: write explicit x/y from those numbers). Check the result against the measured boxes: a character's box moves with y; keep its top (box y0 after the move ≈ y0 + change) at or below 0.0 and its feet visible unless the owner asks otherwise; say in the summary which numbers you used (e.g. "y 1.02 -> 0.70 in 9:16").
- "On top of / above X" or "right above the phrase": put the character's anchor (bottom) just above X's measured box top (y ≈ X.y0 - 0.01) and centre x on X's centre; "behind the reels" -> layer "behind-reels"; "in front of the win title" -> layer "over-win"; "facing the other way" -> flip.
- "Center it": compare the measured centre with 0.5 and correct dx (or a character's x) by the difference. If it is already within 0.01, say so with the measured numbers.
- The look.layout fields are the game's learned automatic layout; leave them unless the owner asks to change the composition of a whole orientation.
- "The character covers the reels": compare the boxes, then move it (x/y) to the side with more free space or change "side"; shrink "height" only as much as the boxes require (rarely below 0.5: a tiny character reads as a mistake).
- In the summary, quote the measured numbers you used.
- Characters: pick the pose the prompt describes by the DESCRIPTIONS of the character files (e.g. "Zeus raising lightning" -> the Zeus animation whose description shows him raising or throwing lightning); prefer an animated (.gif/.frames) pose when one matches.

Keep the timing sensible: the whole video normally 6–14 s. Output strictly valid JSON, no comments, no markdown.`;

export function gameContext(e, describe) {
	const tiers = {},
		animBy = {};
	for (const a of e.animated || [])
		if (a.kind === "symbol" && a.symbol)
			(animBy[a.symbol] = animBy[a.symbol] || []).push(a.state);
	for (const s of e.symbols) {
		const d = describe(s.borrowedFrom || e.slug, "slot/symbols/" + s.id);
		(tiers[s.tier] = tiers[s.tier] || []).push(
			"    " +
				s.id +
				(s.borrowedFrom ? " (borrowed from " + s.borrowedFrom + ")" : "") +
				" = " +
				(d || s.words) +
				(animBy[s.id] ? " [animations: " + animBy[s.id].join(", ") + "]" : ""),
		);
	}
	const line = (id, file) =>
		"    " + id + " = " + (describe(e.slug, file) || id);
	const chars = e.characters
		.map((c) => line(c.id, "characters/" + c.id))
		.concat(
			(e.animated || [])
				.filter((a) => a.kind === "character")
				.map(
					(a) =>
						line(a.id, a.id) +
						" [animated, " +
						(a.duration / 1000).toFixed(1) +
						" s loop]",
				),
		);
	const fx = (e.effects || [])
		.map((f) => line(f.id, f.id))
		.concat(
			(e.animated || [])
				.filter((a) => a.kind === "effect")
				.map((a) => line(a.id, a.id) + " [animated]"),
		);
	return [
		"GAME: " + e.name + " (" + e.slug + ")",
		"--- game.txt ---",
		(e.gameTxt || "(no game.txt)").trim(),
		"--- end game.txt ---",
		'ELEMENTS. Symbol ids by tier; after "=" the description of the artwork (from the vision model, production schema: label (role/tier, subject): description). [animations: …] lists the provider animation states a symbol has.',
		...Object.entries(tiers).map(
			([t, l]) => "  " + t.toUpperCase() + ":\n" + l.join("\n"),
		),
		'CHARACTERS (for "characters"; also usable as effect elements):',
		...(chars.length ? chars : ["    none"]),
		'EFFECT ELEMENTS (usable as effect "element"; symbols and characters above are usable too):',
		...(fx.length
			? fx
			: ["    none of its own (use symbols, characters or built-ins)"]),
		"COIN ART: " +
			(e.coin
				? e.coin + ' exists: the built-in "coin" uses it'
				: 'none: the built-in "coin" is a drawn gold coin'),
		"BACKGROUNDS: " +
			(e.backgrounds
				.map(
					(b) =>
						b.id +
						(describe(e.slug, "backgrounds/" + b.id)
							? " = " + describe(e.slug, "backgrounds/" + b.id).slice(0, 140)
							: ""),
				)
				.join("; ") || "none"),
		"FRAME: " +
			(e.frame
				? "frame.png present (" +
					e.frame.type +
					(e.frame.borrowedFrom
						? ", borrowed from " + e.frame.borrowedFrom
						: "") +
					') -> frame.kind "asset" allowed'
				: 'no frame art -> use frame.kind "panel" (drawn) or "none"'),
		"PALETTE HINTS: background " +
			e.palette.background.join(" ") +
			"; logo " +
			e.palette.logo.join(" "),
		"WIN SCREEN: " +
			((e.winScreens || []).length
				? "the provider's win-screen art exists (usable as win.titleArt / win.plateArt): " +
					e.winScreens.map((x) => x.id).join(", ") +
					"; otherwise"
				: "no win-screen art exists;") +
			" the title, plaque, backdrop and coins are drawn procedurally from spec.look, learned from the real game's big-win clips and stills." +
			(e.lookInfo
				? " The real game: " +
					e.lookInfo.observed +
					" Its win tiers: " +
					(e.lookInfo.tiers.join(", ") || "unknown") +
					"."
				: ""),
		"MECHANIC: " +
			(e.mechanic || "unknown") +
			" (game.txt mechanic_class). " +
			({
				"hold-and-win":
					'Its signature is the hold-and-win round: top-level "respin" plus spins with "respin": true and "coins" rules (the CURRENT SPEC shows how this game\'s round is set up; keep its coin symbols, jackpot labels and blank art).',
				tumble:
					'Wins explode and the grid tumbles: spins with "cascade": true after a winning spin.',
				"cluster-grid":
					'Cluster pays with tumbles: "cluster" rules, spins with "cascade": true.',
				megaways:
					"Variable rows per reel (reelRows)" +
					(e.slug && /extra-chili|megapots|hypernova/.test(e.slug)
						? ", with the extra horizontal reel (grid.topReel)."
						: "."),
				"reel-spin": "Spinning reels.",
			}[e.mechanic] || ""),
	].join("\n");
}

export function viewText(view) {
	if (!view || typeof view !== "object")
		return "CURRENT VIEW: unknown (no measurement sent).";
	const n = (v) =>
		typeof v === "number" && isFinite(v)
			? String(Math.round(v * 1000) / 1000)
			: "null";
	const b = (x) =>
		x && typeof x === "object"
			? "x " +
				n(x.x0) +
				"–" +
				n(x.x1) +
				" (centre " +
				n(x.cx) +
				"), y " +
				n(x.y0) +
				"–" +
				n(x.y1) +
				" (centre " +
				n(x.cy) +
				")"
			: "not on screen";
	const fk = view.formatKey ? String(view.formatKey).slice(0, 8) : null;
	const pl = view.place && typeof view.place === "object" ? view.place : {},
		pk = (k) =>
			pl[k]
				? " [place." +
					k +
					" now: dx " +
					n(pl[k].dx) +
					", dy " +
					n(pl[k].dy) +
					", scale " +
					n(pl[k].scale) +
					"]"
				: "";
	const chars = Array.isArray(view.characterList)
		? view.characterList
				.slice(0, 8)
				.map(
					(c) =>
						"  characters[" +
						(+c.i || 0) +
						"] " +
						String(c.id).slice(0, 80) +
						" (at " +
						n(c.at) +
						" s): placement now x " +
						n(c.x) +
						", y " +
						n(c.y) +
						" (anchor " +
						String(c.anchor).slice(0, 8) +
						(c.fromSide
							? ', from side "' +
								String(c.side).slice(0, 8) +
								'": x/y are null in the spec'
							: "") +
						"), height " +
						n(c.height) +
						", layer " +
						String(c.layer).slice(0, 14) +
						"; measured box " +
						b(c.box),
				)
		: [];
	return [
		"CURRENT VIEW: the owner is looking at the " +
			String(view.format).slice(0, 20) +
			" format" +
			(fk
				? ' (formats key "' + fk + '")'
				: " (no format selected: base fields)") +
			'. Move and resize in this format (formats["' +
			(fk || "…") +
			'"]) unless the owner names other formats or says everywhere. Its automatic layout fields are ' +
			String(view.layoutFields).slice(0, 80) +
			".",
		"MEASURED ON THE RENDER (fractions of the visible frame, 0 = left/top, 1 = right/bottom; centred horizontally = centre 0.5):",
		"  slot (frame or panel and reels): " + b(view.slot) + pk("slot"),
		"  logo: " + b(view.logo) + pk("logo"),
		"  win title: " + b(view.title) + pk("title"),
		"  plaque: " + b(view.plaque) + pk("plaque"),
		"  amount: " + b(view.amount),
		"  counters: " + b(view.counter) + pk("counter"),
		"  header characters:" + pk("header"),
		"  all characters together (at the win): " + b(view.characters),
		...chars,
	].join("\n");
}
