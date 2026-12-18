// Renders the Legacy of Dead × Betinia DK OSMM test pack locally.
// Usage: node scripts/render-test.mjs <assets-dir> <out-dir> [format ...]
// The assets dir must hold the files named in
// src/render/fixtures/legacy-of-dead-dk-osmm.ts. Needs a Chromium headless
// shell; set REMOTION_BROWSER to its path if it isn't found automatically.
import { createReadStream, existsSync, mkdirSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, resolve } from "node:path";
import { bundle } from "@remotion/bundler";
import { renderMedia, selectComposition } from "@remotion/renderer";

const [assets, out, ...only] = process.argv.slice(2);
if (!assets || !out) {
	console.error("Usage: node scripts/render-test.mjs <assets-dir> <out-dir> [format ...]");
	process.exit(1);
}
const TYPES = { ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".mp4": "video/mp4", ".ttf": "font/ttf", ".otf": "font/otf" };
const server = createServer((req, res) => {
	const path = join(resolve(assets), decodeURIComponent(new URL(req.url, "http://x").pathname));
	if (!path.startsWith(resolve(assets)) || !existsSync(path)) {
		res.writeHead(404).end();
		return;
	}
	const size = statSync(path).size;
	const range = /bytes=(\d+)-(\d*)/.exec(req.headers.range ?? "");
	const headers = { "content-type": TYPES[extname(path)] ?? "application/octet-stream", "accept-ranges": "bytes", "access-control-allow-origin": "*" };
	if (range) {
		const start = Number(range[1]);
		const end = range[2] ? Number(range[2]) : size - 1;
		res.writeHead(206, { ...headers, "content-range": `bytes ${start}-${end}/${size}`, "content-length": end - start + 1 });
		createReadStream(path, { start, end }).pipe(res);
	} else {
		res.writeHead(200, { ...headers, "content-length": size });
		createReadStream(path).pipe(res);
	}
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}`;

const browserExecutable =
	process.env.REMOTION_BROWSER ??
	["/opt/pw-browsers/chromium_headless_shell-1194/chrome-linux/headless_shell"].find(existsSync) ??
	null;
mkdirSync(out, { recursive: true });
const serveUrl = await bundle({ entryPoint: resolve("src/render/index.ts") });
const { legacyOfDeadDkOsmm } = await import(resolve("src/render/fixtures/legacy-of-dead-dk-osmm.ts"));
const pack = legacyOfDeadDkOsmm(base);
for (const [id, inputProps] of Object.entries(pack)) {
	if (only.length && !only.includes(id)) continue;
	const composition = await selectComposition({ serveUrl, id: "SlotAd", inputProps, browserExecutable });
	const file = join(out, `legacy-of-dead_betinia_dk_osmm_${id}.mp4`);
	const started = Date.now();
	await renderMedia({ serveUrl, composition, inputProps, codec: "h264", outputLocation: file, browserExecutable, concurrency: 4 });
	console.log(`${id}: ${file} (${((Date.now() - started) / 1000).toFixed(1)} s)`);
}
server.close();
