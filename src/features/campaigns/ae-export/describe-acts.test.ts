import { describe, expect, it } from "vitest";
import type { ActsAdProps } from "#/render/acts-timing";
import type { AeMeasure } from "./describe";
import { describeActsPackage } from "./describe-acts";
import { buildJsx } from "./jsx";
import type { AeLayer } from "./types";

const image = (url: string, width = 600, height = 200) => ({
	url,
	width,
	height,
});
const style = {
	fontFileId: "f1",
	fontWeight: 700,
	fontSize: 80,
	color: "#ffffff",
	gradient: null,
	letterCase: "upper" as const,
	letterSpacing: 0.02,
	lineHeight: 1.1,
	strokeColor: "#000000",
	strokeWidth: 0,
	glowColor: "#000000",
	glowBlur: 0,
};
const props = {
	format: {
		id: "reels",
		width: 1080,
		height: 1920,
		safe: [[60, 250, 960, 1250]],
		disclaimer: [60, 1500, 960, 170],
		offer: null,
	},
	channel: "osmm",
	brand: {
		name: "Betinia",
		logo: image("/m/logo.png"),
		fonts: [],
		styles: {
			headline: style,
			subline: style,
			disclaimer: { ...style, fontSize: 28 },
		},
	},
	art: image("/m/s1.png", 1024, 1536),
	gameLogo: null,
	copy: ["", ""],
	offer: null,
	disclaimer: {
		text: "18+. Juega con responsabilidad.",
		badge: null,
		badges: [image("/m/badge.png", 100, 100)],
	},
	aiLabel: null,
	tweaks: {},
	acts: [
		{
			id: "a",
			seconds: 2,
			media: { kind: "video", url: "/m/a.mp4", start: 1, rate: 2 },
			transition: "whip",
		},
		{
			id: "b",
			seconds: 2,
			media: { kind: "video", url: "/m/b.mp4", start: 0, rate: 1 },
			transition: "fade",
		},
		{
			id: "c",
			seconds: 2,
			media: { kind: "image", url: "/m/c.png" },
			transition: "burst",
		},
	],
	closing: {
		seconds: 3,
		background: image("/m/s1.png", 1024, 1536),
		blur: 0.3,
		dim: 0.35,
		logoSize: 1,
		logo: image("/m/game.png", 800, 400),
	},
	texts: [
		{
			id: "main",
			copy: ["En directo", "Crazy Time"],
			offer: null,
			tweaks: { textX: 0, textY: 0, textSize: 1 },
			timing: { in: 2, out: 6, inAnim: "pop", outAnim: "fade" },
		},
	],
	sound: {
		music: { url: "/m/music.wav", seconds: 20 },
		fx: { whoosh: { url: "/m/whoosh.wav", seconds: 0.6 } },
		voice: null,
	},
} as unknown as ActsAdProps;

const measure: AeMeasure = {
	twoTone: (_p, text) => ({
		lines: [
			{ words: text[0].split(" "), role: "subline" },
			{ words: text[1].split(" "), role: "headline" },
		],
		scale: 0.5,
		lineHeight: 1.1,
		scrim: [0, 0, 1, 1],
	}),
	metrics: () => ({ ascent: 0.8, descent: 0.2 }),
	width: (_s, text, size) => text.length * size * 0.5,
	disclaimerWidth: (_s, text, size) => text.length * size * 0.5,
};

const pkg = describeActsPackage({
	name: "Betinia_ES_Crazy-Time_OSMM",
	specs: { reels: props },
	videos: {
		"/m/a.mp4": { width: 720, height: 1080 },
		"/m/b.mp4": { width: 720, height: 1080 },
	},
	fonts: {
		f1: {
			postscript: "Brand-Bold",
			label: "Brand Bold",
			url: "/m/f.ttf",
			fileName: "Brand-Bold.ttf",
		},
	},
	measure,
});
const comp = pkg.comps[0];
const layer = (name: string) => {
	const found = comp.layers.find((l) => l.name === name);
	if (!found) throw new Error(`no layer ${name}`);
	return found;
};
const keys = (v: unknown) => (v as { keys: { t: number; v: unknown }[] }).keys;

describe("a video in acts as an After Effects package", () => {
	it("makes one comp per format, as long as the video", () => {
		expect(comp).toMatchObject({
			name: "Reels 1080x1920",
			width: 1080,
			height: 1920,
			duration: 9,
			folder: "Resizes",
		});
		// Bottom to top: earlier acts sit above the ones they hand over to.
		const order = comp.layers.map((l) => l.name);
		expect(order.indexOf("Act 1")).toBeGreaterThan(order.indexOf("Act 2"));
		expect(order.indexOf("Act 3")).toBeGreaterThan(
			order.indexOf("Closing background"),
		);
	});

	it("places each act's video at its start second and speed", () => {
		const one = layer("Act 1") as Extract<AeLayer, { type: "footage" }>;
		// Starts 1 s into its video at 2×: the source's first frame would
		// have played half a second before the comp begins.
		expect(one).toMatchObject({ from: 0, to: 2, start: -0.5, stretch: 50 });
		// A 720x1080 video fills the 1080x1920 frame, as object-fit: cover.
		expect(one.transform.anchor).toEqual([360, 540]);
		// The whip pan out: it slides and blurs over the cut's last frames.
		const slide = keys(one.transform.position);
		expect(slide[0]).toEqual({ t: 1.73, v: [540, 960] });
		expect((slide[slide.length - 1].v as number[])[0]).toBeLessThan(0);
		expect(one.effects?.[0]).toMatchObject({ type: "blur" });
		// The crossfade: act 2 plays on a little, fading over act 3.
		const two = layer("Act 2");
		expect(two.to).toBe(4.27);
		expect(keys(two.transform.opacity)).toEqual([
			{ t: 4, v: 100 },
			{ t: 4.27, v: 0 },
		]);
		// An act without a video is its still.
		expect(layer("Act 3")).toMatchObject({ type: "footage", from: 4, to: 6 });
	});

	it("carries the closing, the copy with its timing, the disclaimer and the sound", () => {
		expect(layer("Closing background")).toMatchObject({ from: 6, to: 9 });
		expect(keys(layer("Game logo").transform.opacity)[0]).toEqual({
			t: 6,
			v: 0,
		});
		expect(layer("Brand logo")).toMatchObject({ from: 0, to: 9 });
		const line = layer("Copy 1, line 2") as Extract<AeLayer, { type: "text" }>;
		expect(line).toMatchObject({ from: 2, to: 6 });
		// In the brand's font, cased as the style draws it, at its size.
		expect(line.text).toMatchObject({
			text: "CRAZY TIME",
			font: "Brand-Bold",
			size: 40,
			justify: "center",
		});
		expect(keys(line.transform.opacity).map((k) => k.t)).toEqual([
			2, 2.5, 5.6, 6,
		]);
		expect(layer("Disclaimer")).toMatchObject({ type: "text" });
		expect(layer("Badge 1")).toMatchObject({ type: "footage" });
		expect(layer("Sound: music")).toMatchObject({
			type: "audio",
			from: 0,
			to: 9,
		});
		expect(layer("Sound: whoosh")).toMatchObject({
			type: "audio",
			from: 1.733,
		});
	});

	it("lists every file once and writes an import script", () => {
		const paths = pkg.files.map((f) => f.path);
		expect(new Set(paths).size).toBe(paths.length);
		expect(paths).toContain("Sources/Footage/Act_1.mp4");
		expect(paths).toContain("Sources/Audio/Sound_music.wav");
		expect(paths).toContain("Fonts/Brand-Bold.ttf");
		// The still behind the logo and act 3's own still are different files.
		expect(
			paths.filter((p) => p.startsWith("Sources/Images/")).length,
		).toBeGreaterThan(3);
		const jsx = buildJsx(pkg);
		expect(jsx).toContain("Reels 1080x1920");
		expect(jsx.length).toBeGreaterThan(1000);
		expect(pkg.notes.join(" ")).toContain("burst of coins");
	});
});
