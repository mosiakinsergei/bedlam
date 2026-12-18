import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "acorn";
import { zlibSync } from "fflate";
import { describe, expect, it } from "vitest";
import { checkSpec, type SlotCatalog } from "#/render/built-slot";
import { legacyOfDeadDkOsmm } from "#/render/fixtures/legacy-of-dead-dk-osmm";
import {
	type FormatId,
	FPS,
	type RenderProps,
	totalFrames,
} from "#/render/types";
import { type AeMeasure, describeAePackage, parseColor } from "./describe";
import { fontNames } from "./font-name";
import { buildJsx, scriptLiteral } from "./jsx";
import { FileNames, nameField, packageName } from "./naming";
import { buildReadme } from "./readme";
import type { AeComp, AeLayer, AePackage } from "./types";

/** Text measured as if every glyph were 0.55 em wide. */
const measure: AeMeasure = {
	twoTone: (_props, text, rect) => ({
		lines: [
			{ words: text[0].split(/\s+/).filter(Boolean), role: "subline" },
			{ words: text[1].split(/\s+/).filter(Boolean), role: "headline" },
		],
		scale: 0.8,
		lineHeight: 90,
		scrim: rect,
	}),
	metrics: () => ({ ascent: 0.92, descent: 0.24 }),
	width: (_style, text, size) => text.length * size * 0.55,
	disclaimerWidth: (_style, text, size) => text.length * size * 0.5,
};

const image = (name: string, width = 400, height = 300) => ({
	url: `/media/render-preview/c1/${name}`,
	width,
	height,
});

/** The fixture as the preview has it: clip, slot take, badges and label measured. */
function specs(
	change: (p: RenderProps) => RenderProps = (p) => p,
): Partial<Record<FormatId, RenderProps>> {
	const all = legacyOfDeadDkOsmm("/media/render-preview/c1");
	const out: Partial<Record<FormatId, RenderProps>> = {};
	for (const [id, props] of Object.entries(all) as [FormatId, RenderProps][])
		out[id] = change({
			...props,
			hook: {
				...props.hook,
				clip: {
					url: `/media/render-preview/c1/hook-${id === "landscape" ? "wide" : "tall"}.mp4`,
					width: id === "landscape" ? 1280 : 720,
					height: id === "landscape" ? 720 : 1280,
					seconds: 5,
				},
			},
			footage: {
				...props.footage,
				clip: {
					url: CUTOUT,
					width: 1280,
					height: 960,
					seconds: 6,
					transparent: true,
				},
			},
			disclaimer: {
				...props.disclaimer,
				badges: [
					image("badge-a.png", 200, 200),
					image("badge-b.png", 300, 100),
				],
			},
			aiLabel: image("ai-label.png", 240, 80),
		});
	return out;
}

const CUTOUT = "/media/render-preview/c1/slot-cutout.webm";
/** The cut-out's After Effects copy, made (as the export finds it). */
const aeFootage = { [CUTOUT]: { url: `${CUTOUT}?ae=1` } };

const build = (
	s = specs(),
	extra: Partial<Parameters<typeof describeAePackage>[0]> = {},
) =>
	describeAePackage({
		name: "Betinia_DK_Legacy-of-Dead_OSMM_2026-10-22_14-05",
		specs: s,
		measure,
		aeFootage,
		...extra,
	});

/** Every keyed or fixed number of a layer property, flattened. */
const numbers = (v: unknown): number[] =>
	typeof v === "number"
		? [v]
		: Array.isArray(v)
			? v.flatMap(numbers)
			: v && typeof v === "object" && "keys" in v
				? (v as { keys: { v: unknown }[] }).keys.flatMap((k) => numbers(k.v))
				: [];

const comp = (pkg: AePackage, name: string) => {
	const found = pkg.comps.find((c) => c.name === name);
	if (!found) throw new Error(`no comp ${name}`);
	return found;
};
const layer = (c: AeComp, name: string): AeLayer => {
	const found = c.layers.find((l) => l.name === name);
	if (!found) throw new Error(`no layer ${name} in ${c.name}`);
	return found;
};

describe("naming", () => {
	it("names the package Brand_MARKET_Game_CHANNEL_date_time", () => {
		expect(
			packageName(
				{
					brand: "Betinia",
					market: "dk",
					game: "Legacy of Dead",
					channel: "osmm",
				},
				new Date(2026, 9, 22, 14, 5),
			),
		).toBe("Betinia_DK_Legacy-of-Dead_OSMM_2026-10-22_14-05");
	});

	it("keeps fields to ASCII letters, digits and dashes", () => {
		expect(nameField("Book of Ra™ Deluxe & Co.")).toBe(
			"Book-of-RaTM-Deluxe-and-Co",
		);
		expect(nameField("Æblegrød")).toBe("Aeblegrod");
		expect(nameField("Sången")).toBe("Sangen");
		expect(nameField("!!!")).toBe("x");
	});

	it("gives each URL one path and numbers clashing roles", () => {
		const names = new FileNames();
		expect(names.path("images", "/a/x.png", "Game Logo").path).toBe(
			"Sources/Images/Game_Logo.png",
		);
		expect(names.path("images", "/a/x.png", "Other").isNew).toBe(false);
		expect(names.path("images", "/a/y.png", "Game Logo").path).toBe(
			"Sources/Images/Game_Logo_2.png",
		);
		expect(names.path("footage", "/a/z.webm?x=1", "Slot Take").path).toBe(
			"Sources/Footage/Slot_Take.webm",
		);
	});
});

describe("the package description", () => {
	it("has a resize per format, as long as Bedlam's video, with its three sections in order", () => {
		const s = specs();
		const pkg = build(s);
		expect(pkg.formats).toEqual([
			"stories",
			"reels",
			"portrait",
			"square",
			"youtube",
			"landscape",
		]);
		const reels = comp(pkg, "Reels 1080x1920");
		expect(reels.folder).toBe("Resizes");
		expect(reels.duration).toBeCloseTo(
			totalFrames(s.reels as RenderProps) / FPS,
			2,
		);
		const sections = reels.layers.filter((l) => l.name.startsWith("SECTION"));
		expect(sections.map((l) => l.name)).toEqual([
			"SECTION 1 Hook",
			"SECTION 2 Gameplay",
			"SECTION 3 Packshot",
		]);
		expect(sections[0].from).toBe(0);
		expect(sections[1].from).toBe(sections[0].to);
		expect(sections[2].from).toBe(sections[1].to);
		expect(sections[2].to).toBe(reels.duration);
		expect(pkg.open).toBe("stories");
	});

	it("draws the owner's zones as guides and leaves the logo out of OSMM Stories", () => {
		const pkg = build();
		const layer = (name: string, match: string) =>
			comp(pkg, name).layers.find((l) => l.name.includes(match));
		const guides = layer("Reels 1080x1920", "Safe Zones");
		if (guides?.type !== "guides") throw new Error("no guides");
		expect(guides.rects.map((r) => [r.name, r.rect])).toEqual([
			["Safe zone 1", [60, 222, 960, 806]],
			["Safe zone 2", [170, 1028, 740, 507]],
			["Disclaimer zone", [170, 1535, 740, 135]],
		]);
		expect(layer("Reels 1080x1920", "Brand")).toBeDefined();
		expect(layer("Stories 1080x1920", "LOGO")).toBeUndefined();
	});

	it("lists comps before the comps that use them, and every file it uses", () => {
		const pkg = build();
		const seen = new Set<string>();
		const files = new Set(pkg.files.map((f) => f.id));
		for (const c of pkg.comps) {
			for (const l of c.layers) {
				if (l.type === "comp") expect(seen.has(l.comp)).toBe(true);
				if (l.type === "footage") expect(files.has(l.file)).toBe(true);
			}
			seen.add(c.id);
		}
		expect(new Set(pkg.files.map((f) => f.path)).size).toBe(pkg.files.length);
	});

	it("plays the hook clip at Bedlam's speed and the picked slot take whole", () => {
		const pkg = build();
		const character = comp(pkg, "Portrait - Hook Character");
		const clip = layer(character, "HOOK Clip");
		expect(clip.type === "footage" && clip.stretch).toBeCloseTo(100 / 1.2, 2);
		const take = layer(comp(pkg, "Portrait - 2 Gameplay"), "SLOT Take");
		expect(take.type === "footage" && take.file).toBe(
			"Sources/Footage/Slot_Take_Cutout.mov",
		);
		expect(take.effects?.map((e) => e.type)).toEqual([
			"blur",
			"brightness",
			"shadow",
			"shadow",
		]);
	});

	it("reads the slot's placement from the render settings", () => {
		const centred = layer(comp(build(), "Square - 2 Gameplay"), "SLOT Take");
		const moved = layer(
			comp(
				build(specs((p) => ({ ...p, tweaks: { slotX: 0.1, slotY: -0.05 } }))),
				"Square - 2 Gameplay",
			),
			"SLOT Take",
		);
		const at = (l: AeLayer) => l.transform.position as [number, number];
		expect(at(moved)[0] - at(centred)[0]).toBeCloseTo(108, 1);
		expect(at(moved)[1] - at(centred)[1]).toBeCloseTo(-54, 1);
	});

	it("shows the recording, the win counter and the shake without a slot take", () => {
		const pkg = build(
			specs((p) => ({ ...p, footage: { ...p.footage, clip: null } })),
		);
		const gameplay = comp(pkg, "Square - 2 Gameplay");
		const recording = layer(gameplay, "SLOT Gameplay");
		expect(recording.type === "footage" && recording.start).toBeCloseTo(
			-3.9,
			3,
		);
		expect(recording.masks?.[0].rect).toEqual([300, 30, 1320, 835]);
		const win = layer(gameplay, "WIN Amount (stroke and glow)");
		expect(win.type === "text" && win.text.expression).toContain(
			"var amount = 1000;",
		);
		expect(win.type === "text" && win.text.text).toBe("1.000");
		const section = layer(comp(pkg, "Square 1080x1080"), "SECTION 2 Gameplay");
		expect(section.transform.position).toHaveProperty("keys");
	});

	it("includes the compliance pieces exactly: AI label first, then every badge, then the text", () => {
		const pkg = build();
		const d = comp(pkg, "Reels - Disclaimer");
		expect(d.layers.map((l) => l.name)).toEqual([
			"DISCLAIMER AI Label",
			"DISCLAIMER Badge 1",
			"DISCLAIMER Badge 2",
			"DISCLAIMER Text",
		]);
		const text = layer(d, "DISCLAIMER Text");
		expect(text.type === "text" && text.text.text).toBe(
			"18+. Spil ansvarligt. Stopspillet.dk. Udeluk dig via ROFUS.",
		);
		// The AI label is half the badges' height.
		const label = layer(d, "DISCLAIMER AI Label").transform.scale as number[];
		const badge = layer(d, "DISCLAIMER Badge 1").transform.scale as number[];
		expect((label[0] * 80) / (badge[0] * 200)).toBeCloseTo(0.5, 3);
	});

	it("sets the copy as text layers in the brand's styles and fonts", () => {
		const pkg = build(undefined, {
			fonts: {
				bebas: {
					postscript: "BebasNeue-Regular",
					label: "Bebas Neue Regular",
					url: "/media/render-preview/c1/bebas.ttf",
					fileName: "BebasNeue.ttf",
				},
			},
		});
		const copy = comp(pkg, "Portrait - Copy Opening");
		const texts = copy.layers.filter((l) => l.type === "text");
		expect(texts.length).toBeGreaterThanOrEqual(2);
		const first = texts[0];
		expect(first.type === "text" && first.text.font).toBe("BebasNeue-Regular");
		expect(first.type === "text" && first.text.text).toBe("OPDAG");
		expect(pkg.fonts.map((f) => f.postscript)).toContain("BebasNeue-Regular");
		expect(
			pkg.files.some((f) => f.path === "Fonts/BebasNeue.ttf" && !f.importable),
		).toBe(true);
	});

	it("sets each copy line in the style a person picked, turned with the block", () => {
		const plain = comp(build(), "Portrait - Copy Opening").layers.filter(
			(l) => l.type === "text",
		);
		const styled = comp(
			build(
				specs((p) => ({
					...p,
					tweaks: { ...p.tweaks, textRotate: 10 },
					copyLook: { headline: { lines: [{ role: "cta" }, {}] } },
				})),
			),
			"Portrait - Copy Opening",
		).layers.filter((l) => l.type === "text");
		expect(styled.length).toBe(plain.length);
		expect(styled.every((l) => l.transform.rotation === 10)).toBe(true);
		expect(plain.every((l) => !l.transform.rotation)).toBe(true);
	});

	it("adds a person's texts as text layers for the sections ticked", () => {
		const pkg = build(
			specs((p) => ({
				...p,
				texts: [
					{
						id: "t1",
						text: "Spil nu\n18+",
						role: "cta",
						x: 0.5,
						y: 0.8,
						size: 1.2,
						rotate: 0,
						show: { hook: false, slot: true, closing: true },
					},
				],
			})),
		);
		const main = pkg.comps.find(
			(c) => c.folder === "Resizes" && c.name.startsWith("Square"),
		);
		const added = (main?.layers ?? []).filter((l) =>
			l.name.startsWith("TEXT Added 1"),
		);
		// Two lines, one run of sections (the slot through the closing).
		expect(added.map((l) => l.name)).toEqual([
			"TEXT Added 1 Line 1",
			"TEXT Added 1 Line 2",
		]);
		const first = added[0];
		// Cased as the brand's style draws it.
		expect(first.type === "text" && first.text.text.toLowerCase()).toBe(
			"spil nu",
		);
		expect(first.from).toBeGreaterThan(0);
		expect(first.to).toBeCloseTo(main?.duration ?? 0, 2);
		expect(
			build()
				.comps.flatMap((c) => c.layers)
				.some((l) => l.name.startsWith("TEXT ")),
		).toBe(false);
	});

	it("puts the PSMM offer over the whole video in place of the copy", () => {
		const pkg = build(
			specs((p) => ({
				...p,
				channel: "psmm",
				offer: {
					text: {
						intro: "Velkomst",
						top: "100%",
						middle: "op til",
						bottom: "1000 kr",
						spins: "50 free spins",
					},
					layout: "side",
				},
			})),
		);
		const main = comp(pkg, "Square 1080x1080");
		expect(layer(main, "OFFER Welcome Offer").from).toBe(0);
		expect(pkg.comps.some((c) => c.name === "Square - Copy Opening")).toBe(
			false,
		);
		const offer = comp(pkg, "Square - Offer");
		expect(offer.layers.map((l) => l.name)).toContain("OFFER Second Amount");
	});

	it("sets the offer's lines where Bedlam draws them when they were measured", () => {
		const s = specs((p) => ({
			...p,
			channel: "psmm",
			offer: {
				text: {
					intro: "Välkomstbonus",
					top: "100%",
					middle: "upp till",
					bottom: "2500kr",
				},
				layout: "inline",
			},
		}));
		const line = (
			text: string,
			role: "offer" | "subline",
			centre: [number, number],
			rotation = 0,
		) => ({ text, role, size: 100, lineHeight: 100, centre, rotation });
		const pkg = build(s, {
			offers: {
				reels: {
					texts: [
						line("Välkomstbonus", "subline", [540, 1300]),
						line("100%", "offer", [300, 1400]),
						line("upp", "subline", [520, 1380]),
						line("till", "subline", [520, 1420]),
						line("2500kr", "offer", [760, 1400]),
						line("upright", "subline", [900, 1400], -90),
					],
					icons: [],
				},
			},
		});
		const reels = comp(pkg, "Reels - Offer");
		const names = reels.layers.map((l) => l.name);
		expect(names).toEqual(
			expect.arrayContaining([
				"OFFER Words 1",
				"OFFER Amount 1",
				"OFFER Amount 2",
				"OFFER Words 4",
			]),
		);
		// Baseline below the line box's centre: (100 - 1.16 * 100) / 2 + 92 - 50.
		const first = layer(reels, "OFFER Amount 1");
		expect(first.transform.position).toEqual([300, 1434]);
		const second = layer(reels, "OFFER Amount 2");
		expect(second.transform.position).toEqual([760, 1434]);
		// Turned upright, the baseline offset runs sideways.
		const upright = layer(reels, "OFFER Words 4");
		expect(upright.transform.rotation).toBe(-90);
		expect(upright.transform.position).toEqual([934, 1400]);
		// Formats without measured lines keep the simplified stack.
		expect(comp(pkg, "Square - Offer").layers.map((l) => l.name)).toContain(
			"OFFER Second Amount",
		);
	});

	it("names extensionless images PNG and Bedlam's renders MP4", () => {
		const pkg = build(
			specs((p) => ({
				...p,
				game: {
					...p.game,
					logo: p.game.logo && {
						...p.game.logo,
						url: "/media/g1?variant=original&v=3",
					},
				},
			})),
			{ references: { reels: "/media/campaign-renders/r1" } },
		);
		const logo = pkg.files.find((f) =>
			f.path.startsWith("Sources/Images/Game_Logo"),
		);
		expect(logo?.path).toMatch(/\.png$/);
		expect(logo?.source).toEqual({
			kind: "png",
			url: "/media/g1?variant=original&v=3",
		});
		const ref = pkg.files.find((f) => f.path.startsWith("Sources/Reference"));
		expect(ref?.path).toBe("Sources/Reference/Reference_Reels.mp4");
		for (const f of pkg.files) expect(f.path).not.toMatch(/\.bin$/);
	});

	it("adds Bedlam's render as a hidden guide layer when there is one", () => {
		const pkg = build(undefined, {
			references: { reels: "/media/campaign-renders/r1" },
		});
		const ref = layer(comp(pkg, "Reels 1080x1920"), "REF Bedlam Render");
		expect(ref.guide).toBe(true);
		expect(ref.visible).toBe(false);
		expect(() =>
			layer(comp(pkg, "Square 1080x1080"), "REF Bedlam Render"),
		).toThrow();
	});

	it("carries the cut-out's MOV copy, never a WebM After Effects would refuse", () => {
		const pkg = build();
		const cutout = pkg.files.find((f) =>
			f.path.startsWith("Sources/Footage/Slot_Take_Cutout"),
		);
		expect(cutout?.path).toBe("Sources/Footage/Slot_Take_Cutout.mov");
		expect(cutout?.source).toEqual({ kind: "url", url: `${CUTOUT}?ae=1` });
		expect(cutout?.importable).toBe(true);
		for (const f of pkg.files.filter((f) => f.importable))
			expect(f.path).not.toMatch(/\.(webm|webp|avif)$/i);
	});

	it("leaves a WebM without its copy out of the import, saying why", () => {
		const pkg = build(undefined, { aeFootage: {} });
		const cutout = pkg.files.find((f) =>
			f.path.startsWith("Sources/Footage/Slot_Take_Cutout"),
		);
		expect(cutout?.importable).toBe(false);
		expect(cutout?.unreadable).toMatch(/WebM/);
		expect(pkg.notes.join(" ")).toMatch(/WebM/);
		const jsx = buildJsx(pkg);
		expect(jsx).toContain("Slot_Take_Cutout.webm (a WebM, which After Effects");
		const log = runInFakeAe(jsx);
		expect(log.alerts[0]).toContain("Not imported");
		expect(log.alerts[0]).toContain("Slot_Take_Cutout.webm");
	});

	it("redraws WebP and AVIF images as PNG", () => {
		const pkg = build(
			specs((p) => ({
				...p,
				aiLabel: { ...image("ai-label.webp", 240, 80) },
			})),
		);
		const label = pkg.files.find((f) =>
			f.path.startsWith("Sources/Images/AI_Label"),
		);
		expect(label?.path).toBe("Sources/Images/AI_Label.png");
		expect(label?.source).toEqual({
			kind: "png",
			url: "/media/render-preview/c1/ai-label.webp",
		});
	});

	it("keeps every opacity in 0-100, though the copy's spring overshoots", () => {
		const pkg = build();
		for (const c of pkg.comps)
			for (const l of c.layers) {
				for (const n of numbers(l.transform.opacity)) {
					expect(n).toBeGreaterThanOrEqual(0);
					expect(n).toBeLessThanOrEqual(100);
				}
				for (const e of l.effects ?? [])
					if (e.type === "shadow") expect(e.opacity).toBeLessThanOrEqual(1);
			}
		const opening = layer(comp(pkg, "Square - 1 Hook"), "COPY Opening");
		expect(Math.max(...numbers(opening.transform.opacity))).toBe(100);
		const closing = layer(comp(pkg, "Square - 3 Packshot"), "COPY Closing");
		expect(Math.max(...numbers(closing.transform.opacity))).toBe(100);
	});

	it("carries no prompts or job details", () => {
		expect(JSON.stringify(build())).not.toMatch(/prompt|model|job/i);
	});
});

describe("the import script", () => {
	it("is ES3, which ExtendScript runs, data included", () => {
		const jsx = buildJsx(build());
		expect(() => parse(jsx, { ecmaVersion: 3 })).not.toThrow();
		expect([...jsx].every((c) => c.charCodeAt(0) < 128)).toBe(true);
	});

	it("matches its snapshot", () => {
		const pkg: AePackage = {
			name: "Pkg",
			fps: 30,
			files: [],
			comps: [
				{
					id: "a",
					name: "A",
					folder: "Resizes",
					width: 10,
					height: 10,
					duration: 1,
					layers: [],
				},
			],
			open: "a",
			formats: ["square"],
			fonts: [],
			notes: [],
		};
		expect(buildJsx(pkg)).toMatchSnapshot();
	});

	it("escapes text outside ASCII", () => {
		expect(scriptLiteral({ t: "Spil på Ærø " })).toBe(
			'{"t":"Spil p\\u00e5 \\u00c6r\\u00f8\\u2028"}',
		);
	});
});

/**
 * A stand-in for After Effects' scripting objects, enough to run the import
 * script end to end and catch runtime mistakes (it can't check AE itself).
 */
function runInFakeAe(jsx: string) {
	const log = {
		comps: [] as string[],
		layers: [] as string[],
		alerts: [] as string[],
		keys: 0,
		keyed: [] as string[],
	};
	// Like AE: percentages are bounded and refuse values outside 0-100, and
	// Levels' white points can't be keyframed (they live in its histogram).
	const prop = (name = ""): Record<string, unknown> => {
		const levels = /^ADBE Easy Levels2-/.test(name);
		const percent =
			name === "ADBE Opacity" || name === "ADBE Effect Mask Opacity";
		const check = (v: unknown) => {
			if (typeof v !== "number") return;
			if (percent && (v < 0 || v > 100))
				throw new Error(
					`After Effects error: Unable to call "setValueAtTime" because of parameter 2. Value ${v} out of range 0 to 100.`,
				);
		};
		const p: Record<string, unknown> = {
			name,
			value: levels ? 1 : [1, 1],
			numKeys: 0,
			canVaryOverTime: !levels,
			hasMin: percent,
			minValue: 0,
			hasMax: percent,
			maxValue: 100,
			matchName: name,
			propertyDepth: 1,
			propertyGroup: () => ({ name: "layer" }),
			setValue(v: unknown) {
				check(v);
				p.value = v;
			},
			setValueAtTime(_t: number, v: unknown) {
				if (!p.canVaryOverTime)
					throw new Error(
						"After Effects error: Can not perform any keyframe operations on this property because canVaryOverTime is false.",
					);
				check(v);
				log.keys++;
				log.keyed.push(name);
				(p.numKeys as number)++;
			},
			setInterpolationTypeAtKey() {},
			addProperty: (n: string) => prop(n),
			property: (n: string) => prop(n),
		};
		return p;
	};
	const textDocument = () => ({
		resetCharStyle() {},
		font: "",
		boxTextPos: [-5, -5],
	});
	const layerOf = (name: string) => {
		log.layers.push(name);
		const doc = {
			value: textDocument(),
			setValue(v: unknown) {
				doc.value = v as ReturnType<typeof textDocument>;
			},
			expression: "",
		};
		const layer: Record<string, unknown> = {
			name,
			inPoint: 0,
			outPoint: 10,
			startTime: 0,
			index: 1,
			property: (n: string) =>
				n === "ADBE Text Properties" ? { property: () => doc } : prop(n),
		};
		return layer;
	};
	const compOf = (name: string) => {
		log.comps.push(name);
		const layers = {
			add: () => layerOf("added"),
			addSolid: () => layerOf("solid"),
			addNull: () => layerOf("null"),
			addText: () => layerOf("text"),
			addBoxText: () => layerOf("box"),
			addShape: () => layerOf("shape"),
		};
		return {
			name,
			width: 100,
			height: 100,
			duration: 10,
			layers,
			openInViewer() {},
		};
	};
	const project = {
		items: {
			addFolder: (n: string) => ({ name: n }),
			addComp: (n: string) => compOf(n),
		},
		importFile: () => ({ mainSource: {} }),
	};
	const globals = {
		app: {
			project,
			beginUndoGroup() {},
			endUndoGroup() {},
			newProject: () => project,
		},
		$: { fileName: "/pkg/Import.jsx" },
		// ExtendScript's File works with and without `new`.
		File: function File(path: string) {
			return { exists: !path.includes("missing"), parent: { fsName: "/pkg" } };
		},
		ImportOptions: class {},
		Shape: class {},
		AlphaMode: { STRAIGHT: 1 },
		MaskMode: { ADD: 1, INTERSECT: 2 },
		BlendingMode: { SCREEN: 1 },
		KeyframeInterpolationType: { HOLD: 1 },
		ParagraphJustification: { LEFT_JUSTIFY: 1, CENTER_JUSTIFY: 2 },
		alert: (m: string) => log.alerts.push(m),
	};
	new Function(...Object.keys(globals), jsx)(...Object.values(globals));
	return log;
}

describe("the import script, run against a stand-in for After Effects", () => {
	it("builds every comp and layer without warnings", () => {
		const pkg = build(
			specs((p) => ({ ...p, footage: { ...p.footage, clip: null } })),
		);
		const log = runInFakeAe(buildJsx(pkg));
		expect(log.comps).toEqual(pkg.comps.map((c) => c.name));
		expect(log.layers.length).toBe(
			pkg.comps.reduce((n, c) => n + c.layers.length, 0),
		);
		expect(log.keys).toBeGreaterThan(100);
		expect(log.alerts).toHaveLength(1);
		expect(log.alerts[0]).not.toContain("Warnings");
	});

	it("animates brightness through Effect Opacity and imports the cut-out, without warnings", () => {
		const pkg = build();
		const log = runInFakeAe(buildJsx(pkg));
		expect(log.alerts).toHaveLength(1);
		expect(log.alerts[0]).not.toContain("Warnings");
		expect(log.alerts[0]).not.toContain("Not imported");
		expect(log.alerts[0]).not.toContain("Held");
		expect(log.keyed).toContain("ADBE Effect Mask Opacity");
		expect(log.keyed.some((n) => n.startsWith("ADBE Easy Levels2"))).toBe(
			false,
		);
	});

	it("clamps values to the property's range and holds what can't be animated", () => {
		const pkg: AePackage = {
			name: "Pkg",
			fps: 30,
			files: [],
			comps: [
				{
					id: "c",
					name: "C",
					folder: "Resizes",
					width: 100,
					height: 100,
					duration: 1,
					layers: [
						{
							type: "null",
							name: "Spring",
							from: 0,
							to: 1,
							transform: {
								opacity: {
									keys: [
										{ t: 0, v: 0 },
										{ t: 0.5, v: 100.46 },
										{ t: 1, v: 100 },
									],
								},
							},
						},
					],
				},
			],
			open: "c",
			formats: [],
			fonts: [],
			notes: [],
		};
		const log = runInFakeAe(buildJsx(pkg));
		expect(log.alerts[0]).not.toContain("Warnings");
		expect(log.keys).toBe(3);
	});
});

describe("the campaign's sound", () => {
	const withSound = () =>
		build(
			specs((p) => ({
				...p,
				sound: {
					music: { url: "/media/render-preview/c1/music.wav", seconds: 20 },
					fx: {
						whoosh: { url: "/media/render-preview/c1/whoosh.wav", seconds: 1 },
						logo_in: { url: "/media/render-preview/c1/logo.wav", seconds: 1 },
					},
					voice: null,
				},
			})),
		);

	it("goes in as audio layers on their cues, the music faded", () => {
		const pkg = withSound();
		expect(
			pkg.files.filter((f) => f.path.startsWith("Sources/Audio/")).length,
		).toBeGreaterThanOrEqual(2);
		expect(pkg.files.map((f) => f.path)).toContain("Sources/Audio/Music.wav");
		const sound = pkg.comps.find((c) => c.id === "reels-sound");
		expect(sound?.layers.length).toBeGreaterThan(1);
		expect(sound?.layers.every((l) => l.type === "audio")).toBe(true);
		const music = sound?.layers[0];
		expect(music?.name).toBe("SOUND Music");
		// One file for every format, and the resize plays the Sound comp.
		const main = pkg.comps.find((c) => c.id === "reels");
		expect(main?.layers[0]).toMatchObject({
			type: "comp",
			comp: "reels-sound",
		});
		for (const l of sound?.layers ?? []) {
			expect(l.to).toBeGreaterThan(l.from);
			for (const n of numbers(l.type === "audio" ? l.level : 0))
				expect(n).toBeLessThanOrEqual(6);
		}
	});

	it("is imported and levelled by the script without warnings", () => {
		const log = runInFakeAe(buildJsx(withSound()));
		expect(log.alerts[0]).not.toContain("Warnings");
		expect(log.alerts[0]).not.toContain("Not imported");
		// The music's fade is keyed on Audio Levels.
		expect(log.keyed).toContain("ADBE Audio Levels");
	});

	it("leaves a silent campaign as it was", () => {
		expect(build().comps.some((c) => c.id.endsWith("-sound"))).toBe(false);
	});
});

describe("the README", () => {
	it("lists the resizes, fonts and what isn't rebuilt", () => {
		const text = buildReadme(build());
		expect(text).toContain("Reels 1080x1920");
		expect(text).toContain("Barlow");
		expect(text).toContain("Not rebuilt");
	});
});

describe("colours", () => {
	it("reads hex, rgb() and rgba()", () => {
		expect(parseColor("#FF8000")).toEqual({ rgb: [1, 0.502, 0], alpha: 1 });
		expect(parseColor("#00000099").alpha).toBeCloseTo(0.6, 2);
		expect(parseColor("rgba(255,186,40,0.95)")).toEqual({
			rgb: [1, 0.729, 0.157],
			alpha: 0.95,
		});
		expect(parseColor("transparent").alpha).toBe(0);
	});
});

/** A minimal sfnt with only a name table. */
function sfnt(names: Record<number, string>) {
	const records = Object.entries(names);
	const strings = records.map(([, v]) => {
		const out = new Uint8Array(v.length * 2);
		for (let i = 0; i < v.length; i++) out[i * 2 + 1] = v.charCodeAt(i);
		return out;
	});
	const storage = 6 + records.length * 12;
	const name = new Uint8Array(
		storage + strings.reduce((s, x) => s + x.length, 0),
	);
	const nv = new DataView(name.buffer);
	nv.setUint16(2, records.length);
	nv.setUint16(4, storage);
	let offset = 0;
	records.forEach(([id], i) => {
		const at = 6 + i * 12;
		nv.setUint16(at, 3);
		nv.setUint16(at + 2, 1);
		nv.setUint16(at + 4, 0x409);
		nv.setUint16(at + 6, Number(id));
		nv.setUint16(at + 8, strings[i].length);
		nv.setUint16(at + 10, offset);
		name.set(strings[i], storage + offset);
		offset += strings[i].length;
	});
	return name;
}

describe("font names", () => {
	const table = sfnt({ 1: "Bebas Neue", 2: "Regular", 6: "BebasNeue-Regular" });

	it("reads the PostScript name and family from TrueType", () => {
		const file = new Uint8Array(12 + 16 + table.length);
		const v = new DataView(file.buffer);
		v.setUint32(0, 0x10000);
		v.setUint16(4, 1);
		file.set([110, 97, 109, 101], 12);
		v.setUint32(12 + 8, 28);
		v.setUint32(12 + 12, table.length);
		file.set(table, 28);
		expect(fontNames(file)).toEqual({
			postscript: "BebasNeue-Regular",
			family: "Bebas Neue",
			style: "Regular",
		});
	});

	it("reads a compressed WOFF table", () => {
		const packed = zlibSync(table);
		const file = new Uint8Array(44 + 20 + packed.length);
		const v = new DataView(file.buffer);
		file.set([119, 79, 70, 70], 0);
		v.setUint16(12, 1);
		file.set([110, 97, 109, 101], 44);
		v.setUint32(44 + 4, 64);
		v.setUint32(44 + 8, packed.length);
		v.setUint32(44 + 12, table.length);
		file.set(packed, 64);
		expect(fontNames(file)?.postscript).toBe("BebasNeue-Regular");
	});

	it("gives up on files it can't read", () => {
		expect(
			fontNames(new Uint8Array([119, 79, 70, 50, 0, 0, 0, 0, 0, 0, 0, 0])),
		).toBeNull();
	});
});

describe("the built slot in the package", () => {
	const fixture = JSON.parse(
		readFileSync(
			join(
				import.meta.dirname,
				"..",
				"..",
				"..",
				"render",
				"built-slot",
				"fixtures",
				"sweet-bonanza-1000.json",
			),
			"utf8",
		),
	) as { catalog: SlotCatalog; spec: unknown };
	const spec = checkSpec(fixture.spec, fixture.catalog).spec;
	spec.money = {
		text: "kr.",
		position: "after",
		space: true,
		decimals: 2,
		thousands: ".",
		decimal: ",",
	};
	spec.win.amount = 1250.5;
	const builtSpecs = () =>
		specs((p) => ({
			...p,
			footage: {
				...p.footage,
				clip: null,
				url: "",
				built: {
					game: { catalog: fixture.catalog, files: {}, atlases: {} },
					spec,
					seconds: 9,
				},
			},
		}));

	it("is a precomp of named layer clips, bottom to top at their places, with a hidden live amount", () => {
		const pkg = build(builtSpecs(), {
			builtLayers: {
				reels: {
					// Out of order on purpose: the package stacks them as the scene does.
					clips: [
						{
							layer: "win-title",
							url: "/media/built-layers/t",
							crop: [200, 300, 680, 220],
						},
						{
							layer: "slot-reels",
							url: "/media/built-layers/r",
							crop: [100, 600, 880, 760],
						},
						{
							layer: "fx-top",
							url: "/media/built-layers/c",
							crop: [0, 0, 1080, 1920],
						},
					],
					win: { count: 6.2, countEnd: 8.6 },
					amountAt: [540, 1100],
				},
			},
		});
		const built = comp(pkg, "Reels - Built slot");
		const names = built.layers.map((l) => l.name);
		expect(names.slice(0, 3)).toEqual([
			"SLOT Reels and symbols",
			"WIN Title",
			"FX Coins and effects",
		]);
		const reels = layer(built, "SLOT Reels and symbols");
		expect(reels).toMatchObject({
			type: "footage",
			from: 0,
			to: 9,
			transform: { anchor: [440, 380], position: [540, 980] },
		});
		const file = pkg.files.find(
			(f) =>
				f.source.kind === "url" && f.source.url === "/media/built-layers/r",
		);
		expect(file?.path).toMatch(
			/^Sources\/Footage\/Built_Slot_Reels_and_symbols_Reels\.mov$/,
		);
		const live = built.layers.filter((l) => l.name === "WIN Amount live text");
		expect(live.length).toBeGreaterThan(0);
		for (const l of live) {
			expect(l.visible).toBe(false);
			expect(l.from).toBe(6.2);
			if (l.type === "text") expect(l.text.expression).toMatch(/"kr\."/);
		}
		// The gameplay section holds the precomp, diving in like a take.
		const gameplay = comp(pkg, "Reels - 2 Gameplay");
		const slot = layer(gameplay, "SLOT Built slot");
		expect(slot).toMatchObject({ type: "comp", comp: built.id });
		expect(numbers(slot.transform.scale).length).toBeGreaterThan(2);
		// The import script still parses with the new layers in it.
		expect(() => parse(buildJsx(pkg), { ecmaVersion: 3 })).not.toThrow();
	});

	it("says so when the layers weren't ready", () => {
		const pkg = build(builtSpecs(), { builtLayers: {} });
		expect(pkg.notes.join("\n")).toMatch(
			/built slot's layers weren't rendered in time/,
		);
		expect(pkg.comps.some((c) => c.name.endsWith("Built slot"))).toBe(false);
	});
});

describe("built slot layer crops", () => {
	it("keep only the part on the canvas", async () => {
		const { onCanvas } = await import("./crop");
		expect(onCanvas([-40, 100, 300, 200], 1080, 1350)).toEqual([
			0, 100, 260, 200,
		]);
		expect(onCanvas([900, -10, 400, 50], 1080, 1350)).toEqual([
			900, 0, 180, 40,
		]);
		expect(onCanvas([10, 10, 0, 20], 1080, 1350)).toBeNull();
		expect(onCanvas(null, 1080, 1350)).toBeNull();
	});
});
