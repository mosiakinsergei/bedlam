// Render container: receives input files, renders one video or still at a
// time with the bundled Remotion templates and keeps the file until the
// Worker fetches it.
//   GET  /files        sizes of the stored input files
//   PUT  /files/:name  store an input file
//   POST /jobs         body: RenderSpec (src/render/spec.ts) or, with
//                      kind "still", StaticRenderSpec (src/render/static.ts),
//                      or kind "resize-video", ResizeVideoSpec (the same file)
//                      or kind "built-layer" / "built-video" (the built slot
//                      alone: a ProRes 4444 layer clip, or the whole as MP4)
//                      or kind "add-sound", AddSoundSpec (src/render/spec.ts):
//                      the campaign's sound laid on a finished MP4
//   GET  /jobs/:id     progress, stage and recent log lines
//   GET  /jobs/:id/output   the finished MP4; DELETE /jobs/:id cleans up
// Only the render Worker's Durable Object can reach this port.
import { slowCalls } from "./trace.mjs";
import { createReadStream, createWriteStream, readFileSync, rmSync } from "node:fs";
import { mkdir, readdir, readFile, rename, rm, stat } from "node:fs/promises";
import { createServer } from "node:http";
import { spawn, spawnSync } from "node:child_process";
import { availableParallelism, cpus, freemem, loadavg, totalmem } from "node:os";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import { Worker } from "node:worker_threads";
import {
	getVideoMetadata,
	RenderInternals,
	renderMedia,
	renderStill,
	selectComposition,
} from "@remotion/renderer";
import sharp from "sharp";

const PORT = 8080;
/** Sent on every response; the render Worker restarts a container whose
 * server doesn't match (an instance left on an older image). */
const SERVER_VERSION = "24";
const IN = "/data/in";
const OUT = "/data/out";
const SERVE_URL = "/app/bundle";
const FILE_PREFIX = "file:";
/**
 * The CPUs this instance may really use. Inside a Cloudflare container the
 * kernel can report far more cores than the instance's quota; sized by the
 * reported count, Chrome, ffmpeg and libvips start so many threads that the
 * quota throttles the whole instance (even this HTTP server stops
 * answering). Read the cgroup quota instead.
 */
async function cpuQuota() {
	try {
		const [quota, period] = (await readFile("/sys/fs/cgroup/cpu.max", "utf8"))
			.trim()
			.split(/\s+/);
		if (quota !== "max") return Math.max(1, Math.floor(Number(quota) / Number(period)));
	} catch {}
	try {
		const quota = Number(await readFile("/sys/fs/cgroup/cpu/cpu.cfs_quota_us", "utf8"));
		const period = Number(await readFile("/sys/fs/cgroup/cpu/cpu.cfs_period_us", "utf8"));
		if (quota > 0 && period > 0) return Math.max(1, Math.floor(quota / period));
	} catch {}
	return null;
}
const quota = await cpuQuota();
const CPUS = Math.max(
	1,
	Math.min(
		quota ?? Number.POSITIVE_INFINITY,
		Number(process.env.RENDER_CPUS) || 4,
		availableParallelism(),
	),
);
const SYSTEM = `cpus reported ${cpus().length}, available ${availableParallelism()}, quota ${quota ?? "none"}, using ${CPUS}; memory ${Math.round(freemem() / 2 ** 20)}/${Math.round(totalmem() / 2 ** 20)} MiB; load ${loadavg().map((n) => n.toFixed(1)).join(" ")}`;

/** How long starting a process takes here (Remotion starts several per job,
 * some synchronously, which blocks this server while they start). */
async function spawnProbe() {
	const timed = (label, run) => {
		const t = performance.now();
		run();
		return `${label} ${Math.round(performance.now() - t)} ms`;
	};
	const sync = [
		timed("true", () => spawnSync("true")),
		timed("sh", () => spawnSync("sh", ["-c", "command -v setpriv"])),
		timed("nproc", () => spawnSync("nproc")),
	];
	const t = performance.now();
	await new Promise((resolve) => spawn("true").on("exit", resolve).on("error", resolve));
	const limits = spawnSync("sh", ["-c", "ulimit -n; uname -r"], { encoding: "utf8" })
		.stdout?.trim()
		.replace(/\n/g, ", kernel ");
	const m = performance.now();
	let block = Buffer.alloc(1024 * 2 ** 20, 1);
	const touched = Math.round(performance.now() - m);
	block = null;
	return `memory 1 GiB ${touched} ms; spawn probe: ${sync.join(", ")}, async true ${Math.round(performance.now() - t)} ms; open files ${limits}`;
}

// Pin this process (and so Chrome, ffmpeg and libvips, which size their
// thread pools by the CPUs they may run on) to CPUS cores.
if (!process.env.RENDER_PINNED && availableParallelism() > CPUS) {
	const pinned = spawnSync("taskset", ["-V"]).status === 0;
	if (pinned) {
		console.log(`${SYSTEM}; pinning to ${CPUS} cores`);
		const child = spawn(
			"taskset",
			["-c", `0-${CPUS - 1}`, process.execPath, ...process.argv.slice(1)],
			{ stdio: "inherit", env: { ...process.env, RENDER_PINNED: "1" } },
		);
		for (const signal of ["SIGTERM", "SIGINT"])
			process.on(signal, () => child.kill(signal));
		child.on("exit", (code) => process.exit(code ?? 1));
		await new Promise(() => {});
	}
}
sharp.concurrency(CPUS);
// One browser tab per core, keeping one for encoding; RENDER_CONCURRENCY
// overrides it.
const CONCURRENCY = Math.max(
	1,
	Number(process.env.RENDER_CONCURRENCY) || Math.max(1, CPUS - 1),
);
const NAME = /^[a-zA-Z0-9._-]{1,120}$/;
await mkdir(IN, { recursive: true });
await mkdir(OUT, { recursive: true });

const fileUrl = (name) => `http://127.0.0.1:${PORT}/in/${name}`;
const nameOf = (url) =>
	typeof url === "string" && url.startsWith(FILE_PREFIX)
		? url.slice(FILE_PREFIX.length)
		: null;

/** Fills sizes and trims the Worker left for the container to measure. */
async function resolveProps(spec, timings = []) {
	const props = structuredClone(spec.props);
	const trims = new Set(spec.trim ?? []);
	const images = (
		spec.kind === "built-layer" || spec.kind === "built-video" || spec.kind === "add-sound"
			? []
			: spec.kind === "still"
			? [props.brand.logo, props.art, props.gameLogo, props.disclaimer.badge, props.aiLabel]
			: spec.kind === "resize-video"
			? [props.brand.logo, props.gameLogo, props.disclaimer.badge, props.aiLabel]
			: spec.kind === "acts"
			? [props.brand.logo, props.closing?.logo, props.closing?.background, props.disclaimer.badge, props.aiLabel]
			: [
					props.brand.logo,
					props.game.logo,
					props.game.background,
					props.game.packHero,
					...(props.game.symbols ?? []),
					props.hook.image,
					props.packshot,
					props.disclaimer.badge,
				]
	).filter(Boolean);
	for (const image of images) {
		const name = nameOf(image.url);
		if (!name) continue;
		const path = join(IN, name);
		const t = Date.now();
		if (!image.width || !image.height) {
			const meta = await sharp(path).metadata();
			image.width = meta.width;
			image.height = meta.height;
		}
		if (trims.has(name) && !image.trim) {
			const { info } = await sharp(path)
				.trim()
				.toBuffer({ resolveWithObject: true });
			image.trim = [
				-(info.trimOffsetLeft ?? 0),
				-(info.trimOffsetTop ?? 0),
				info.width,
				info.height,
			];
		}
		timings.push(`${name.slice(-12)} ${Date.now() - t} ms`);
	}
	// A Resizer video: its own size and length, as the file has them. With a
	// painted-out video, the length is the upload's (its sound, and maybe its
	// picture on top), the size the painted-out one's.
	if (spec.kind === "resize-video") {
		const name = nameOf(props.art.url);
		if (name) {
			const t = Date.now();
			const meta = await getVideoMetadata(join(IN, name));
			timings.push(`video metadata ${Date.now() - t} ms`);
			props.art.width = meta.width;
			props.art.height = meta.height;
			props.video = { ...props.video, seconds: meta.durationInSeconds };
		}
		const top = nameOf(props.overlay?.url ?? props.sound);
		if (top) {
			const meta = await getVideoMetadata(join(IN, top));
			props.video = { ...props.video, seconds: meta.durationInSeconds };
		}
	}
	const clip = props.hook?.clip;
	if (clip) {
		const name = nameOf(clip.url);
		if (name && (!clip.seconds || !clip.width)) {
			const t = Date.now();
			const meta = await getVideoMetadata(join(IN, name));
			timings.push(`clip metadata ${Date.now() - t} ms`);
			clip.width = meta.width;
			clip.height = meta.height;
			clip.seconds = meta.durationInSeconds;
		}
	}
	// Every file reference becomes a local URL the browser can range-read.
	return JSON.parse(
		JSON.stringify(props).replace(/"file:([^"]+)"/g, (_, name) =>
			JSON.stringify(fileUrl(name)),
		),
	);
}

let busy = Promise.resolve();
/** One render at a time; each uses every core. */
function exclusive(task) {
	const run = busy.then(task, task);
	busy = run.catch(() => {});
	return run;
}

/** Render jobs by id; each keeps its progress and the last log lines. */
const jobs = new Map();

function note(job, line) {
	job.log.push(`${new Date().toISOString()} ${line}`);
	if (job.log.length > 30) job.log.shift();
	console.log(`[${job.id}] ${line}`);
}

/**
 * Reads the renderer's files (Node modules, Chrome, shared libraries) once at
 * start. A fresh container can fetch image files lazily on first read, and
 * those reads block Node's event loop when a module or Chrome loads
 * mid-render; reading them up front, off the event loop, pays that once and
 * says how long it took.
 */
async function warmUp() {
	const started = Date.now();
	const files = [];
	const walk = async (dir) => {
		for (const entry of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
			const path = join(dir, entry.name);
			if (entry.isDirectory()) await walk(path);
			else if (entry.isFile()) files.push(path);
		}
	};
	for (const dir of ["/app", "/usr/local/bin", "/usr/lib/x86_64-linux-gnu"]) await walk(dir);
	let bytes = 0;
	let next = 0;
	const worker = async () => {
		while (next < files.length) {
			const path = files[next++];
			for await (const chunk of createReadStream(path).on("error", () => {}))
				bytes += chunk.length;
		}
	};
	await Promise.all(Array.from({ length: 8 }, worker));
	const seconds = (Date.now() - started) / 1000;
	return `warm-up read ${files.length} files, ${Math.round(bytes / 2 ** 20)} MiB in ${seconds.toFixed(1)} s (${Math.round(bytes / 2 ** 20 / Math.max(seconds, 0.1))} MiB/s)`;
}
const warm = warmUp().then(
	(line) => {
		console.log(line);
		return line;
	},
	(error) => `warm-up failed: ${error instanceof Error ? error.message : error}`,
);

async function render(job) {
	job.status = "rendering";
	job.startedAt = Date.now();
	note(job, `start ${job.spec.formatId}, concurrency ${CONCURRENCY}`);
	note(job, `system: ${systemNow()}`);
	job.stage = "warming up";
	note(job, await warm);
	note(job, await spawnProbe());
	job.stage = "measuring inputs";
	const timings = [];
	const inputProps = await resolveProps(job.spec, timings);
	note(job, `inputs measured: ${timings.join(", ")}`);
	job.stage = "opening the template";
	if (job.spec.kind === "still") {
		const composition = await selectComposition({
			serveUrl: SERVE_URL,
			id: "StaticAd",
			inputProps,
		});
		job.stage = "rendering";
		const jpeg = job.spec.imageFormat === "jpeg";
		const out = join(OUT, `${job.id}.${jpeg ? "jpg" : "png"}`);
		await renderStill({
			serveUrl: SERVE_URL,
			composition,
			inputProps,
			output: out,
			imageFormat: jpeg ? "jpeg" : "png",
			// Remotion rejects a quality setting for anything but JPEG.
			...(jpeg ? { jpegQuality: 92 } : {}),
			onBrowserLog: (log) => {
				if (log.type === "error" || log.type === "warning")
					note(job, `browser ${log.type}: ${log.text.slice(0, 200)}`);
			},
		});
		job.out = out;
		job.type = jpeg ? "image/jpeg" : "image/png";
		job.size = (await stat(out)).size;
		job.status = "done";
		job.progress = 1;
		note(job, `still done ${job.size} bytes in ${Date.now() - job.startedAt} ms`);
		return;
	}
	// The built slot ("Built from game art") draws with WebGL: this container
	// has no GPU, so those renders use Chromium's software GL (SwiftShader
	// behind ANGLE). Other renders keep the default.
	const gl = inputProps.footage?.built
		? { chromiumOptions: { gl: "swangle" } }
		: {};
	if (gl.chromiumOptions) note(job, "built slot: software WebGL (swangle)");
	if (job.spec.kind === "built-layer") return renderBuiltLayer(job, inputProps);
	if (job.spec.kind === "built-video") return renderBuiltVideo(job, inputProps);
	if (job.spec.kind === "add-sound") return addSound(job, inputProps);
	// A Resizer video keeps the upload's sound: the composition's main video
	// isn't muted, so Remotion mixes its audio into the MP4.
	const composition = await selectComposition({
		serveUrl: SERVE_URL,
		id:
			job.spec.kind === "resize-video"
				? "ResizeVideo"
				: job.spec.kind === "acts"
					? "ActsAd"
					: "SlotAd",
		inputProps,
		...gl,
	});
	note(job, `${composition.durationInFrames} frames`);
	job.stage = "rendering";
	const out = join(OUT, `${job.id}.mp4`);
	let lastNote = 0;
	await renderMedia({
		serveUrl: SERVE_URL,
		composition,
		inputProps,
		codec: "h264",
		outputLocation: out,
		...gl,
		concurrency: CONCURRENCY,
		// Bounded frame cache for the hook clip and footage.
		offthreadVideoCacheSizeInBytes: 512 * 1024 * 1024,
		onProgress: (p) => {
			job.progress = p.progress;
			job.stage = p.stitchStage;
			job.frames = p.renderedFrames;
			if (Date.now() - lastNote > 15000) {
				lastNote = Date.now();
				note(
					job,
					`${Math.round(p.progress * 100)}% rendered ${p.renderedFrames}, encoded ${p.encodedFrames}; load ${loadavg()[0].toFixed(1)}`,
				);
			}
		},
		onBrowserLog: (log) => {
			if (log.type === "error" || log.type === "warning")
				note(job, `browser ${log.type}: ${log.text.slice(0, 200)}`);
		},
	});
	job.out = out;
	job.size = (await stat(out)).size;
	job.status = "done";
	job.progress = 1;
	note(job, `done ${job.size} bytes in ${Date.now() - job.startedAt} ms`);
}

/**
 * ProRes 4444 for the After Effects export at a fixed quantiser with 8-bit
 * alpha (2026-10-29): prores_ks's default quality made a 13-second layer
 * 300-400 MB and a campaign's package over 2 GB. qscale 8 is less than half
 * the size and measured 45.8 dB PSNR against the default on a slot layer,
 * well past what the eye tells apart. ProRes 422 would be smaller still but
 * carries no alpha. Applied wherever ffmpeg encodes with prores_ks (the
 * parallel pre-stitch or the stitch; a stream copy is left alone).
 */
export const AE_PRORES_ARGS = ["-qscale:v", "8", "-alpha_bits", "8"];
function lighterProRes({ args }) {
	const i = args.indexOf("prores_ks");
	return i < 0 ? args : [...args.slice(0, i + 1), ...AE_PRORES_ARGS, ...args.slice(i + 1)];
}

/**
 * One layer group of a built slot for the After Effects export: the
 * BuiltSlot composition with only that group drawn, as ProRes 4444 with
 * alpha (AE reads it; WebM it doesn't), with Chromium's software WebGL.
 */
async function renderBuiltLayer(job, inputProps) {
	const chromiumOptions = { gl: "swangle" };
	const composition = await selectComposition({
		serveUrl: SERVE_URL,
		id: "BuiltSlot",
		inputProps,
		chromiumOptions,
	});
	note(job, `built layer ${inputProps.layer}: ${composition.durationInFrames} frames`);
	job.stage = "rendering";
	const out = join(OUT, `${job.id}.mov`);
	let lastNote = 0;
	await renderMedia({
		serveUrl: SERVE_URL,
		composition,
		inputProps,
		codec: "prores",
		proResProfile: "4444",
		pixelFormat: "yuva444p10le",
		ffmpegOverride: lighterProRes,
		imageFormat: "png",
		outputLocation: out,
		concurrency: CONCURRENCY,
		chromiumOptions,
		onProgress: (p) => {
			job.progress = p.progress;
			job.stage = p.stitchStage;
			job.frames = p.renderedFrames;
			if (Date.now() - lastNote > 15000) {
				lastNote = Date.now();
				note(job, `${Math.round(p.progress * 100)}% rendered ${p.renderedFrames}`);
			}
		},
		onBrowserLog: (log) => {
			if (log.type === "error" || log.type === "warning")
				note(job, `browser ${log.type}: ${log.text.slice(0, 200)}`);
		},
	});
	job.out = out;
	job.type = "video/quicktime";
	job.size = (await stat(out)).size;
	job.status = "done";
	job.progress = 1;
	note(job, `built layer done ${job.size} bytes in ${Date.now() - job.startedAt} ms`);
}

/**
 * The built slot alone as an MP4 (the Slot builder tool's Export video):
 * the BuiltSlot composition, the whole slot on its own background, as
 * H.264, with Chromium's software WebGL.
 */
async function renderBuiltVideo(job, inputProps) {
	const chromiumOptions = { gl: "swangle" };
	const composition = await selectComposition({
		serveUrl: SERVE_URL,
		id: "BuiltSlot",
		inputProps,
		chromiumOptions,
	});
	note(job, `built slot video: ${composition.durationInFrames} frames`);
	job.stage = "rendering";
	const out = join(OUT, `${job.id}.mp4`);
	let lastNote = 0;
	await renderMedia({
		serveUrl: SERVE_URL,
		composition,
		inputProps,
		codec: "h264",
		outputLocation: out,
		concurrency: CONCURRENCY,
		chromiumOptions,
		onProgress: (p) => {
			job.progress = p.progress;
			job.stage = p.stitchStage;
			job.frames = p.renderedFrames;
			if (Date.now() - lastNote > 15000) {
				lastNote = Date.now();
				note(job, `${Math.round(p.progress * 100)}% rendered ${p.renderedFrames}`);
			}
		},
		onBrowserLog: (log) => {
			if (log.type === "error" || log.type === "warning")
				note(job, `browser ${log.type}: ${log.text.slice(0, 200)}`);
		},
	});
	job.out = out;
	job.size = (await stat(out)).size;
	job.status = "done";
	job.progress = 1;
	note(job, `built slot video done ${job.size} bytes in ${Date.now() - job.startedAt} ms`);
}

/**
 * The campaign's sound on a video already rendered: the SlotAdSound
 * composition (the sound alone, on the video's own timeline) rendered as
 * AAC, then put in a copy of the MP4 with Remotion's ffmpeg, the picture
 * stream copied untouched.
 */
async function addSound(job, inputProps) {
	const composition = await selectComposition({
		serveUrl: SERVE_URL,
		id: "SlotAdSound",
		inputProps,
	});
	note(job, `sound: ${composition.durationInFrames} frames`);
	job.stage = "rendering the sound";
	const audio = join(OUT, `${job.id}.m4a`);
	await renderMedia({
		serveUrl: SERVE_URL,
		composition,
		inputProps,
		codec: "aac",
		audioBitrate: "192k",
		outputLocation: audio,
		concurrency: CONCURRENCY,
		onProgress: (p) => {
			job.progress = p.progress * 0.9;
		},
		onBrowserLog: (log) => {
			if (log.type === "error" || log.type === "warning")
				note(job, `browser ${log.type}: ${log.text.slice(0, 200)}`);
		},
	});
	job.stage = "adding the sound";
	const out = join(OUT, `${job.id}.mp4`);
	try {
		await RenderInternals.callFf({
			bin: "ffmpeg",
			args: [
				"-hide_banner",
				"-y",
				"-i",
				join(IN, job.spec.video),
				"-i",
				audio,
				"-map",
				"0:v:0",
				"-map",
				"1:a:0",
				"-c",
				"copy",
				"-movflags",
				"+faststart",
				out,
			],
			indent: false,
			logLevel: "error",
			binariesDirectory: null,
			cancelSignal: undefined,
		});
	} catch (error) {
		const detail = String(error?.stderr ?? error?.message ?? error)
			.split("\n")
			.filter(Boolean)
			.slice(-2)
			.join(" ");
		throw new Error(`Adding the sound failed: ${detail.slice(0, 300)}`);
	} finally {
		await rm(audio, { force: true });
	}
	job.out = out;
	job.size = (await stat(out)).size;
	job.status = "done";
	job.progress = 1;
	note(job, `sound added, ${job.size} bytes in ${Date.now() - job.startedAt} ms`);
}

function startJob(spec) {
	const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
	const job = { id, spec, status: "queued", progress: 0, stage: null, log: [] };
	jobs.set(id, job);
	exclusive(() => render(job)).catch((error) => {
		job.status = "failed";
		job.error = error instanceof Error ? error.message : String(error);
		// A deploy's SIGTERM can reach Remotion's compositor and Chrome too
		// (2026-10-29: a Resizer Stories render failed with "Compositor quit
		// with signal SIGTERM" mid-rollout): the file isn't at fault, so the
		// Worker tries it again on a fresh server.
		job.interrupted = draining || /signal SIG(TERM|KILL|INT)\b/.test(job.error);
		note(job, `failed${job.interrupted ? " (interrupted)" : ""}: ${job.error}`);
	});
	return job;
}

/**
 * Every second: how late the timer fired (event-loop stall or a paused
 * instance), how long a trivial fs call takes (libuv thread pool), and the
 * CPU split from /proc/stat including steal (time the host withheld).
 * Summarised every 15 s into the running job's log.
 */
let health = "no samples yet";
// A second clock on its own thread: if only this (main) thread is blocked,
// the worker's timer stays on time; if the whole instance is paused, it is
// late as well.
// Slot 0: the worker's own worst lateness; slot 1: the main thread's last
// heartbeat (seconds). When the main thread misses its heartbeat for 5 s the
// worker records what it is blocked on (its syscall and kernel wait channel)
// and what every process is doing, in /tmp/stall.txt.
const workerLate = new Int32Array(new SharedArrayBuffer(8));
new Worker(
	`const { workerData } = require("node:worker_threads");
	const fs = require("node:fs");
	const late = new Int32Array(workerData);
	const read = (p) => { try { return fs.readFileSync(p, "utf8").trim(); } catch { return "?"; } };
	let last = Date.now();
	let reported = 0;
	setInterval(() => {
		const now = Date.now();
		Atomics.store(late, 0, Math.max(Atomics.load(late, 0), now - last - 1000));
		last = now;
		const beat = Atomics.load(late, 1);
		const stalled = Math.floor(now / 1000) - beat;
		if (stalled < 5 || beat === reported) return;
		reported = beat;
		const me = process.pid;
		const lines = ["main thread stalled " + stalled + " s: syscall " + read("/proc/" + me + "/task/" + me + "/syscall").split(" ")[0] + ", wchan " + read("/proc/" + me + "/task/" + me + "/wchan")];
		for (const pid of fs.readdirSync("/proc").filter((n) => /^\\d+$/.test(n))) {
			const stat = read("/proc/" + pid + "/stat");
			const m = /^\\d+ \\((.*)\\) (\\S) (\\d+)/.exec(stat);
			if (!m) continue;
			const cmd = read("/proc/" + pid + "/cmdline").replace(/\\0/g, " ").slice(0, 80);
			lines.push(pid + " " + m[1] + " " + m[2] + " ppid " + m[3] + " wchan " + read("/proc/" + pid + "/wchan") + " syscall " + read("/proc/" + pid + "/syscall").split(" ")[0] + " | " + cmd);
		}
		fs.writeFileSync("/tmp/stall.txt", lines.join("\\n"));
	}, 1000);`,
	{ eval: true, workerData: workerLate.buffer },
).unref();
setInterval(() => Atomics.store(workerLate, 1, Math.floor(Date.now() / 1000)), 500).unref();
{
	const cpuTimes = () => {
		const [, ...fields] = readFileSync("/proc/stat", "utf8").split("\n")[0].trim().split(/\s+/);
		const [user, nice, system, idle, iowait, irq, softirq, steal] = fields.map(Number);
		return { busy: user + nice + system + irq + softirq, idle, iowait, steal: steal || 0 };
	};
	let window = { start: Date.now(), cpu: cpuTimes(), maxLate: 0, maxFs: 0 };
	let last = Date.now();
	setInterval(() => {
		const now = Date.now();
		window.maxLate = Math.max(window.maxLate, now - last - 1000);
		last = now;
		const probe = performance.now();
		stat("/").then(() => {
			window.maxFs = Math.max(window.maxFs, performance.now() - probe);
		});
		if (now - window.start < 15000) return;
		const cpu = cpuTimes();
		const d = {
			busy: cpu.busy - window.cpu.busy,
			idle: cpu.idle - window.cpu.idle,
			iowait: cpu.iowait - window.cpu.iowait,
			steal: cpu.steal - window.cpu.steal,
		};
		const total = Math.max(1, d.busy + d.idle + d.iowait + d.steal);
		const pct = (n) => `${Math.round((100 * n) / total)}%`;
		health = `health ${Math.round((now - window.start) / 1000)} s: timer late up to ${window.maxLate} ms (other thread ${Atomics.exchange(workerLate, 0, 0)} ms), fs call up to ${Math.round(window.maxFs)} ms, cpu busy ${pct(d.busy)} iowait ${pct(d.iowait)} steal ${pct(d.steal)} idle ${pct(d.idle)}, load ${loadavg()[0].toFixed(1)}`;
		let stall = null;
		try {
			stall = readFileSync("/tmp/stall.txt", "utf8");
			rmSync("/tmp/stall.txt");
		} catch {}
		for (const job of jobs.values())
			if (job.status === "rendering") {
				note(job, health);
				if (stall) note(job, stall.split("\n").slice(0, 2).join(" ; "));
				if (slowCalls.length) note(job, `slow calls: ${slowCalls.splice(0).join(" ; ")}`);
			}
		window = { start: now, cpu, maxLate: 0, maxFs: 0 };
	}, 1000).unref();
}

const systemNow = () =>
	`${SYSTEM.split(";")[0]}; free ${Math.round(freemem() / 2 ** 20)} MiB; load ${loadavg()
		.map((n) => n.toFixed(1))
		.join(" ")}`;

const jobView = (job) => ({
	id: job.id,
	status: job.status,
	progress: job.progress,
	stage: job.stage,
	frames: job.frames ?? 0,
	size: job.size ?? null,
	error: job.error ?? null,
	interrupted: job.interrupted ?? false,
	log: job.log.slice(-8),
});

const json = (res, status, body) => {
	res.writeHead(status, { "content-type": "application/json" });
	res.end(JSON.stringify(body));
};

function sendFile(req, res, path, size, type) {
	const range = /bytes=(\d+)-(\d*)/.exec(req.headers.range ?? "");
	// The renderer's page runs on another local origin (fonts load via CORS).
	const headers = {
		"content-type": type,
		"accept-ranges": "bytes",
		"access-control-allow-origin": "*",
	};
	if (range) {
		const start = Number(range[1]);
		const end = range[2] ? Number(range[2]) : size - 1;
		res.writeHead(206, {
			...headers,
			"content-range": `bytes ${start}-${end}/${size}`,
			"content-length": end - start + 1,
		});
		createReadStream(path, { start, end }).pipe(res);
	} else {
		res.writeHead(200, { ...headers, "content-length": size });
		createReadStream(path).pipe(res);
	}
}

const TYPES = {
	png: "image/png",
	jpg: "image/jpeg",
	jpeg: "image/jpeg",
	webp: "image/webp",
	svg: "image/svg+xml",
	mp4: "video/mp4",
	webm: "video/webm",
	mp3: "audio/mpeg",
	wav: "audio/wav",
	m4a: "audio/mp4",
	ttf: "font/ttf",
	otf: "font/otf",
	woff: "font/woff",
	woff2: "font/woff2",
};

const server = createServer(async (req, res) => {
	res.setHeader("x-render-server", SERVER_VERSION);
	const url = new URL(req.url ?? "/", "http://x");
	const [, area, name] = url.pathname.split("/");
	try {
		if (req.method === "GET" && area === "files" && !name) {
			// Sizes of the stored inputs, so the Worker only sends what's new.
			const sizes = {};
			for (const file of await readdir(IN)) {
				if (file.endsWith(".part")) continue;
				sizes[file] = (await stat(join(IN, file))).size;
			}
			res.writeHead(200, { "content-type": "application/json" });
			res.end(JSON.stringify(sizes));
			return;
		}
		if ((area === "files" || area === "in") && name && NAME.test(name)) {
			const path = join(IN, name);
			if (req.method === "PUT" && area === "files") {
				const tmp = `${path}.part`;
				await pipeline(req, createWriteStream(tmp));
				await rename(tmp, path);
				res.writeHead(204).end();
				return;
			}
			const info = await stat(path).catch(() => null);
			if (!info) {
				res.writeHead(404).end();
				return;
			}
			const ext = name.split(".").pop()?.toLowerCase() ?? "";
			sendFile(req, res, path, info.size, TYPES[ext] ?? "application/octet-stream");
			return;
		}
		if (area === "jobs") {
			// POST /jobs starts a render and answers at once; the Worker polls.
			if (req.method === "POST" && !name) {
				if (draining) {
					json(res, 503, { error: "This server is being replaced." });
					return;
				}
				const chunks = [];
				for await (const chunk of req) chunks.push(chunk);
				const job = startJob(JSON.parse(Buffer.concat(chunks).toString("utf8")));
				json(res, 202, jobView(job));
				return;
			}
			const job = name ? jobs.get(name) : null;
			if (!job) {
				json(res, 404, { error: "No such job (the container may have restarted)." });
				return;
			}
			const part = url.pathname.split("/")[3];
			if (req.method === "GET" && !part) {
				json(res, 200, jobView(job));
				return;
			}
			if (req.method === "GET" && part === "output" && job.status === "done") {
				res.writeHead(200, {
					"content-type": job.type ?? "video/mp4",
					"content-length": job.size,
				});
				createReadStream(job.out).pipe(res);
				return;
			}
			if (req.method === "DELETE") {
				if (job.out) await rm(job.out, { force: true });
				jobs.delete(job.id);
				res.writeHead(204).end();
				return;
			}
		}
		if (url.pathname === "/health") {
			res.writeHead(200).end(`${systemNow()}\n${health}`);
			return;
		}
		res.writeHead(404).end();
	} catch (error) {
		console.error(error);
		if (!res.headersSent)
			res
				.writeHead(500, { "content-type": "text/plain" })
				.end(error instanceof Error ? error.message.slice(0, 500) : "Render failed");
		else res.destroy();
	}
});
/*
 * A deploy replaces this instance with SIGTERM and up to 15 minutes before
 * SIGKILL. Finish the file being rendered and let the Worker fetch it, take
 * no new one, then exit (owner, 2026-10-26: every merge restarted renders).
 */
let draining = false;
process.on("SIGTERM", () => {
	if (draining) return;
	draining = true;
	console.log("SIGTERM: finishing the current file, then exiting");
	const busy = () =>
		[...jobs.values()].some((j) => ["queued", "rendering", "done"].includes(j.status));
	setInterval(() => {
		if (!busy()) process.exit(0);
	}, 2000).unref();
	setTimeout(() => process.exit(0), 14 * 60 * 1000).unref();
	if (!busy()) process.exit(0);
});
server.requestTimeout = 0;
server.listen(PORT, () =>
	console.log(`render container on ${PORT}, concurrency ${CONCURRENCY}; ${SYSTEM}`),
);
