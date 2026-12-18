// Node HTTP server for the built app (Railway): static files from
// dist/client, everything else through the TanStack Start handler, plus the
// app's five-minute cron (src/server.ts `scheduled`).
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { Readable } from "node:stream";
import { fileURLToPath } from "node:url";
import { serve } from "srvx";

const root = fileURLToPath(new URL("../dist/client/", import.meta.url));
const app = (await import("../dist/server/server.js")).default;
const pending = new Set();
const executionContext = {
	waitUntil(work) {
		const p = Promise.resolve(work)
			.catch((error) => console.error("background task failed", error))
			.finally(() => pending.delete(p));
		pending.add(p);
	},
	passThroughOnException() {},
	props: {},
};
const drain = (ms) =>
	Promise.race([Promise.allSettled([...pending]), new Promise((r) => setTimeout(r, ms))]);

const TYPES = {
	".js": "text/javascript; charset=utf-8",
	".mjs": "text/javascript; charset=utf-8",
	".css": "text/css; charset=utf-8",
	".html": "text/html; charset=utf-8",
	".json": "application/json",
	".svg": "image/svg+xml",
	".png": "image/png",
	".jpg": "image/jpeg",
	".jpeg": "image/jpeg",
	".webp": "image/webp",
	".ico": "image/x-icon",
	".woff": "font/woff",
	".woff2": "font/woff2",
	".ttf": "font/ttf",
	".txt": "text/plain; charset=utf-8",
	".webmanifest": "application/manifest+json",
	".mp4": "video/mp4",
	".webm": "video/webm",
	".mp3": "audio/mpeg",
	".wasm": "application/wasm",
};

async function staticFile(request) {
	if (request.method !== "GET" && request.method !== "HEAD") return null;
	const path = decodeURIComponent(new URL(request.url).pathname);
	if (path === "/" || path.endsWith("/")) return null;
	const file = normalize(join(root, path));
	if (!file.startsWith(root)) return null;
	const info = await stat(file).catch(() => null);
	if (!info?.isFile()) return null;
	const headers = new Headers({
		"content-type": TYPES[extname(file).toLowerCase()] ?? "application/octet-stream",
		"content-length": String(info.size),
		"cache-control": path.startsWith("/assets/")
			? "public, max-age=31536000, immutable"
			: "public, max-age=3600",
	});
	if (request.method === "HEAD") return new Response(null, { headers });
	return new Response(Readable.toWeb(createReadStream(file)), { headers });
}

const port = Number(process.env.PORT ?? 3000);
const server = serve({
	port,
	hostname: process.env.HOST ?? "::",
	async fetch(request) {
		try {
			return (await staticFile(request)) ?? (await app.fetch(request, {}, executionContext));
		} catch (error) {
			console.error("request failed", error);
			return new Response("Internal error", { status: 500 });
		}
	},
});
await server.ready();
console.log(`bedlam listening on ${port}`);

// The app's cron, every five minutes on the clock like the Worker trigger.
if (process.env.DISABLE_CRON !== "true" && typeof app.scheduled === "function") {
	const run = () => {
		const scheduledTime = Math.floor(Date.now() / 60000) * 60000;
		app
			.scheduled({ scheduledTime, cron: "*/5 * * * *" }, {}, executionContext)
			.catch((error) => console.error("cron failed", error));
	};
	const msToNext = 5 * 60000 - (Date.now() % (5 * 60000));
	setTimeout(() => {
		run();
		setInterval(run, 5 * 60000);
	}, msToNext);
}

for (const signal of ["SIGTERM", "SIGINT"]) {
	process.on(signal, async () => {
		console.log(`${signal}: shutting down`);
		await server.close().catch(() => undefined);
		await drain(20_000);
		process.exit(0);
	});
}
