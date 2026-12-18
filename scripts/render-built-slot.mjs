// Renders a game's built slot locally through the Remotion bundle (the same
// code the render container runs), with Chromium's software WebGL, and checks
// that it is deterministic: each frame is rendered twice and must hash the
// same. Reads Slot Lab's prepared data (slot-studio-pixi/) and the packages
// (tmp/game-assets/) from disk; nothing touches production.
//
//   node scripts/render-built-slot.mjs <slug> [out dir] [--transparent] [--stage x,y,w,h]
//     [--formats 9:16,16:9] [--times 1,3.5] [--prod] [--hud tmp/game-hud/<slug>.json] [--spec <file>]
// --prod reads the game's setup from production D1 and its files from R2 (read
// only; source the repo .env), now that the packages are no longer on disk.
// --hud draws that game UI list (the write-game-hud run's answer) in the spec.
// --transparent and --stage draw it the way an ad does: no background, the
// reels fitted into the slot box (canvas pixels).
import { createHash } from "node:crypto";
import { createReadStream, existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, resolve } from "node:path";
import { bundle } from "@remotion/bundler";
import { renderMedia, renderStill, selectComposition } from "@remotion/renderer";
import { execFileSync } from "node:child_process";
import { getObject, s3Credentials } from "./lib/r2-s3.mjs";

const args = process.argv.slice(2);
const opt = (name, fallback) => {
	const i = args.indexOf(name);
	return i >= 0 ? args[i + 1] : fallback;
};
const valued = new Set([opt("--formats"), opt("--times"), opt("--stage"), opt("--layer"), opt("--mov"), opt("--hud"), opt("--spec")].filter(Boolean));
const prod = args.includes("--prod");
const layer = opt("--layer") ?? null;
const stage = opt("--stage") ? opt("--stage").split(",").map(Number) : null;
const [slug, outDir = "tmp/built-slot-renders"] = args.filter((a) => !a.startsWith("--") && !valued.has(a));
if (!slug) {
	console.error("Usage: node scripts/render-built-slot.mjs <slug> [out dir] [--transparent] [--formats 9:16,16:9] [--times 1,3.5]");
	process.exit(1);
}
const transparent = args.includes("--transparent");
const formats = opt("--formats", "9:16,16:9").split(",");
const SIZES = { "9:16": [1080, 1920], "4:5": [1080, 1350], "1:1": [1080, 1080], "16:9": [1920, 1080] };

const LAB = resolve("slot-studio-pixi");
const ASSETS = resolve("tmp/game-assets");
const TYPES = { ".png": "image/png", ".jpg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp", ".json": "application/json" };
const enc = (p) => p.split("/").map(encodeURIComponent).join("/");
let catalog, spec, origin, server;
const files = {};
const atlases = {};

if (prod) {
	// Production, read only: the setup from D1, every file through the R2 S3 API.
	const d1 = (sql) =>
		JSON.parse(
			execFileSync("npx", ["wrangler", "d1", "execute", "bedlam", "--remote", "--json", "--command", sql], {
				encoding: "utf8",
				maxBuffer: 256 * 1024 * 1024,
				stdio: ["ignore", "pipe", "pipe"],
			}),
		)[0].results;
	const q = (v) => `'${String(v).replaceAll("'", "''")}'`;
	const [row] = d1(
		`SELECT s.catalog, s.default_spec, s.look FROM game_slot_setups s JOIN games g ON g.id = s.game_id WHERE g.slug = ${q(slug)}`,
	);
	if (!row?.catalog) {
		console.error(`Production has no built slot for ${slug}.`);
		process.exit(1);
	}
	catalog = JSON.parse(row.catalog);
	const look = row.look ? JSON.parse(row.look) : null;
	if (look?.look) catalog.look = look.look;
	spec = JSON.parse(row.default_spec);
	const srcs = [
		...[catalog.symbols, catalog.characters, catalog.backgrounds, catalog.winScreens ?? []].flat().map((e) => e.src),
		...(catalog.effects ?? []).filter((e) => typeof e === "object").map((e) => e.src),
		catalog.frame?.src,
		catalog.frame?.reelsBg,
		catalog.logo?.src,
	].filter(Boolean);
	// <provider>/<slug>/<path>: the game's own file, or a sibling's.
	const split = (src) => {
		const [, s2, ...rest] = src.split("/");
		return s2 && rest.length ? { slug: s2, path: rest.join("/") } : null;
	};
	const slugs = [...new Set(srcs.map((x) => split(x)?.slug).filter(Boolean))];
	const keys = new Map();
	for (const r of d1(
		`SELECT a.package_path, a.object_key, g.slug FROM assets a JOIN games g ON g.id = a.game_id WHERE g.slug IN (${slugs.map(q).join(",")}) AND a.package_path IS NOT NULL`,
	))
		keys.set(`${r.slug}/${r.package_path}`, r.object_key);
	const animSlugs = [...new Set((catalog.animated ?? []).map((a) => a.base.split("/").at(-1)).filter(Boolean))];
	if (animSlugs.length)
		for (const r of d1(
			`SELECT f.path, f.object_key, g.slug FROM game_slot_files f JOIN games g ON g.id = f.game_id WHERE g.slug IN (${animSlugs.map(q).join(",")})`,
		))
			keys.set(`anim:${r.slug}/${r.path}`, r.object_key);
	const creds = s3Credentials();
	const cache = new Map();
	server = createServer(async (req, res) => {
		const objectKey = decodeURIComponent(new URL(req.url, "http://x").pathname.slice(1));
		try {
			if (!cache.has(objectKey)) cache.set(objectKey, getObject({ creds, bucket: "bedlam-media", key: objectKey }));
			const body = await cache.get(objectKey);
			res.writeHead(200, { "content-type": TYPES[extname(objectKey)] ?? "application/octet-stream", "access-control-allow-origin": "*" });
			res.end(body);
		} catch {
			res.writeHead(404).end();
		}
	});
	await new Promise((ok) => server.listen(0, ok));
	origin = `http://127.0.0.1:${server.address().port}`;
	for (const src of srcs) {
		const at = split(src);
		const k = at && keys.get(`${at.slug}/${at.path}`);
		if (k) files[src] = `${origin}/${enc(k)}`;
	}
	for (const a of catalog.animated ?? []) {
		const s2 = a.base.split("/").at(-1);
		for (const sheet of a.sheets) {
			const k = keys.get(`anim:${s2}/${sheet}`);
			if (k) atlases[`${a.base}/${sheet}`] = `${origin}/${enc(k)}`;
		}
	}
	console.log(`Production: ${Object.keys(files).length}/${srcs.length} files, ${Object.keys(atlases).length} atlases.`);
} else {
	catalog = JSON.parse(readFileSync(join(LAB, "data/catalog.json"), "utf8"))[slug];
	if (!catalog) {
		console.error(`Slot Lab has no catalog entry for ${slug}.`);
		process.exit(1);
	}
	const lookFile = join(LAB, "data/looks", `${slug}.json`);
	if (existsSync(lookFile)) catalog.look = JSON.parse(readFileSync(lookFile, "utf8")).look;
	spec = JSON.parse(readFileSync(join(LAB, "specs", `${slug}.default.json`), "utf8"));

	// A local file server standing in for the media routes (and the container's inputs).
	server = createServer((req, res) => {
		const url = new URL(req.url, "http://x");
		const [, root, ...rest] = decodeURIComponent(url.pathname).split("/");
		const base = root === "assets" ? ASSETS : root === "lab" ? LAB : null;
		const path = base && join(base, ...rest);
		if (!path || !path.startsWith(base) || !existsSync(path) || !statSync(path).isFile()) {
			res.writeHead(404).end();
			return;
		}
		res.writeHead(200, { "content-type": TYPES[extname(path)] ?? "application/octet-stream", "access-control-allow-origin": "*" });
		createReadStream(path).pipe(res);
	});
	await new Promise((ok) => server.listen(0, ok));
	origin = `http://127.0.0.1:${server.address().port}`;
	for (const group of [catalog.symbols, catalog.characters, catalog.backgrounds, catalog.winScreens ?? []])
		for (const e of group) files[e.src] = `${origin}/assets/${enc(e.src)}`;
	for (const e of catalog.effects ?? []) if (typeof e === "object") files[e.src] = `${origin}/assets/${enc(e.src)}`;
	for (const src of [catalog.frame?.src, catalog.frame?.reelsBg, catalog.logo?.src]) if (src) files[src] = `${origin}/assets/${enc(src)}`;
	for (const a of catalog.animated ?? [])
		for (const sheet of a.sheets) atlases[`${a.base}/${sheet}`] = `${origin}/lab/${enc(a.base.replace(/^data\//, "data/"))}/${encodeURIComponent(sheet)}`;
}
// --hud: draw a game UI list in the spec (the write-game-hud run's answer).
if (opt("--hud")) spec.hud = JSON.parse(readFileSync(opt("--hud"), "utf8")).hud;
// --spec: render this spec instead of the stored default ({spec, hud} as the
// slot-defaults scripts write it, or a bare spec), to check a change before it is applied.
if (opt("--spec")) {
	const given = JSON.parse(readFileSync(opt("--spec"), "utf8"));
	spec = given.spec ?? given;
	if (given.hud) spec.hud = given.hud;
}

console.log("Bundling src/render…");
const serveUrl = await bundle({ entryPoint: resolve("src/render/index.ts") });
mkdirSync(outDir, { recursive: true });

const chromiumOptions = { gl: "swangle" };
// --mov <seconds>: render that much of the layer as ProRes 4444 with alpha, as the
// render container does for the After Effects export.
if (opt("--mov")) {
	const [width, height] = SIZES[formats[0]];
	const inputProps = { game: { catalog, files, atlases }, spec, seconds: Number(opt("--mov")), format: formats[0], width, height, stage, transparent, layer };
	const composition = await selectComposition({ serveUrl, id: "BuiltSlot", inputProps, chromiumOptions });
	const output = join(outDir, `${slug}_${formats[0].replace(":", "x")}${layer ? `_${layer}` : ""}.mov`);
	await renderMedia({ serveUrl, composition, inputProps, codec: "prores", proResProfile: "4444", pixelFormat: "yuva444p10le", imageFormat: "png", outputLocation: output, chromiumOptions });
	console.log(`ProRes 4444 written: ${output} (${(statSync(output).size / 1048576).toFixed(1)} MB, ${composition.durationInFrames} frames)`);
	server.close();
	process.exit(0);
}
const hashes = [];
let failed = false;
for (const format of formats) {
	const [width, height] = SIZES[format];
	const inputProps = { game: { catalog, files, atlases }, spec, seconds: 0, format, width, height, stage, transparent, layer };
	// The timeline length comes from the scene; ask the composition for it.
	const composition = await selectComposition({ serveUrl, id: "BuiltSlot", inputProps: { ...inputProps, seconds: 20 }, chromiumOptions });
	const times = opt("--times", "0.5,2,4").split(",").map(Number);
	for (const t of times) {
		const frame = Math.min(composition.durationInFrames - 1, Math.round(t * 30));
		const shots = [];
		for (const n of [1, 2]) {
			const output = join(outDir, `${slug}_${format.replace(":", "x")}${transparent ? "_layer" : ""}${layer ? `_${layer}` : ""}_${t}s${n === 2 ? "_again" : ""}.png`);
			await renderStill({ serveUrl, composition: { ...composition, props: inputProps }, inputProps: { ...inputProps, seconds: 20 }, frame, output, imageFormat: "png", chromiumOptions });
			shots.push(createHash("sha256").update(readFileSync(output)).digest("hex"));
		}
		const same = shots[0] === shots[1];
		failed ||= !same;
		hashes.push(`${format} ${t}s frame ${frame}: ${same ? "same" : "DIFFERENT"} ${shots[0].slice(0, 16)}`);
		console.log(hashes.at(-1));
	}
}
server.close();
console.log(failed ? "Not deterministic: see the _again frames." : `Deterministic: every frame rendered twice hashes the same. Stills in ${outDir}/.`);
process.exit(failed ? 1 : 0);
