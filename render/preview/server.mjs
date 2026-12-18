// Preview container: turns one file at a time, with ffmpeg, into a
// browser-safe WebM preview of an uploaded MOV (VP9 + Opus, at most 1080p),
// or into a MOV After Effects imports of a WebM (`?profile=ae`: ProRes 4444
// with alpha, or H.264), and keeps it until the render Worker's
// PreviewRunner fetches it.
//   GET    /health            alive; every response carries x-preview-server
//   PUT    /input             store the source (drops any earlier job first)
//   POST   /jobs              start converting the stored source
//                             (?profile=ae for the After Effects copy)
//   GET    /jobs/:id          status, progress and recent log lines
//   GET    /jobs/:id/output   the finished WebM (or MOV)
//   DELETE /jobs/:id          stop and clean up
// Only the render Worker's Durable Object can reach this port; the container
// has no internet.
import { spawn } from "node:child_process";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, readFile, rename, rm, stat } from "node:fs/promises";
import { createServer } from "node:http";
import { availableParallelism } from "node:os";
import { pipeline } from "node:stream/promises";
import { aeArgs, ffmpegArgs, probedSource } from "./args.mjs";

const PORT = 8080;
/** Must match PREVIEW_SERVER_VERSION in ../src/previews.ts. */
const SERVER_VERSION = "2";
const DIR = "/data";
const INPUT = `${DIR}/source`;
/** Where each profile's output goes, and what it is served as. */
const PROFILES = {
	preview: { output: `${DIR}/preview.webm`, type: "video/webm" },
	ae: { output: `${DIR}/after-effects.mov`, type: "video/quicktime" },
};

/**
 * The CPUs this instance may really use: a container can report far more
 * cores than its quota, and libvpx sized by that count gets throttled.
 */
async function cpuQuota() {
	try {
		const [quota, period] = (await readFile("/sys/fs/cgroup/cpu.max", "utf8"))
			.trim()
			.split(/\s+/);
		if (quota !== "max") return Math.max(1, Math.floor(Number(quota) / Number(period)));
	} catch {}
	return null;
}
const CPUS = Math.max(1, Math.min((await cpuQuota()) ?? 4, availableParallelism(), 8));
await mkdir(DIR, { recursive: true });

/** The source's first video stream (codec, alpha) and length, for the job. */
function probe(path) {
	return new Promise((resolve) => {
		const child = spawn("ffprobe", [
			"-v",
			"error",
			"-select_streams",
			"v:0",
			"-show_entries",
			"format=duration:stream=codec_name:stream_tags=alpha_mode",
			"-of",
			"json",
			path,
		]);
		let out = "";
		child.stdout.on("data", (chunk) => {
			out += chunk;
		});
		child.on("error", () => resolve(probedSource(null)));
		child.on("close", () => {
			try {
				resolve(probedSource(JSON.parse(out)));
			} catch {
				resolve(probedSource(null));
			}
		});
	});
}

/** The one job; a new input replaces it. */
let job = null;

function note(line) {
	if (!job) return;
	job.log.push(`${new Date().toISOString()} ${line}`);
	if (job.log.length > 30) job.log.shift();
	console.log(`[${job.id}] ${line}`);
}

async function dropJob() {
	if (job?.child && job.child.exitCode === null) job.child.kill("SIGKILL");
	job = null;
	for (const { output } of Object.values(PROFILES)) {
		await rm(output, { force: true });
		await rm(`${output}.part`, { force: true });
	}
}

async function convert(current) {
	const source = await probe(INPUT);
	const { seconds } = source;
	if (job !== current) return;
	const { output } = PROFILES[current.profile];
	note(
		`${current.profile}: source ${source.codec ?? "unknown codec"}${source.alpha ? " with alpha" : ""}, ${seconds ?? "unknown"} s, ${CPUS} threads`,
	);
	const tmp = `${output}.part`;
	const args =
		current.profile === "ae"
			? aeArgs(INPUT, tmp, CPUS, source)
			: ffmpegArgs(INPUT, tmp, CPUS);
	const child = spawn("ffmpeg", args);
	current.child = child;
	current.status = "running";
	let tail = "";
	child.stdout.on("data", (chunk) => {
		const match = /out_time_us=(\d+)/g;
		let last = null;
		for (const m of String(chunk).matchAll(match)) last = m;
		if (last && seconds)
			current.progress = Math.min(0.99, Number(last[1]) / 1e6 / seconds);
	});
	child.stderr.on("data", (chunk) => {
		tail = (tail + chunk).slice(-4000);
	});
	const code = await new Promise((resolve) => {
		child.on("error", (error) => {
			tail += `\n${error.message}`;
			resolve(-1);
		});
		child.on("close", resolve);
	});
	if (job !== current) return;
	if (code !== 0) {
		current.status = "failed";
		// The last meaningful ffmpeg line says why (e.g. no video stream).
		const lines = tail.split("\n").map((l) => l.trim()).filter(Boolean);
		current.error = `ffmpeg stopped (${code}): ${lines.slice(-2).join(" ").slice(0, 400)}`;
		note(current.error);
		await rm(tmp, { force: true });
		return;
	}
	await rename(tmp, output);
	current.size = (await stat(output)).size;
	current.status = "done";
	current.progress = 1;
	note(`done ${current.size} bytes in ${Math.round((Date.now() - current.startedAt) / 1000)} s`);
}

const view = (j) => ({
	id: j.id,
	status: j.status,
	progress: j.progress,
	size: j.size ?? null,
	error: j.error ?? null,
	log: j.log.slice(-8),
});

const json = (res, status, body) => {
	res.writeHead(status, { "content-type": "application/json" });
	res.end(JSON.stringify(body));
};

const server = createServer(async (req, res) => {
	res.setHeader("x-preview-server", SERVER_VERSION);
	const url = new URL(req.url ?? "/", "http://x");
	const [, area, id, part] = url.pathname.split("/");
	try {
		if (req.method === "GET" && area === "health") {
			res.writeHead(200).end(`ok, ${CPUS} cpus, job ${job?.status ?? "none"}`);
			return;
		}
		if (req.method === "PUT" && area === "input" && !id) {
			// One file at a time: the runner only sends a new source once it
			// has given up on (or finished with) the previous one.
			await dropJob();
			await rm(INPUT, { force: true });
			const tmp = `${INPUT}.part`;
			await rm(tmp, { force: true });
			await pipeline(req, createWriteStream(tmp));
			await rename(tmp, INPUT);
			const { size } = await stat(INPUT);
			json(res, 200, { size });
			return;
		}
		if (area === "jobs") {
			if (req.method === "POST" && !id) {
				const info = await stat(INPUT).catch(() => null);
				if (!info) {
					json(res, 409, { error: "No source stored." });
					return;
				}
				const profile = url.searchParams.get("profile") === "ae" ? "ae" : "preview";
				await dropJob();
				const current = {
					profile,
					id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`,
					status: "queued",
					progress: 0,
					log: [],
					startedAt: Date.now(),
				};
				job = current;
				convert(current).catch((error) => {
					if (job !== current) return;
					current.status = "failed";
					current.error = error instanceof Error ? error.message : String(error);
					note(`failed: ${current.error}`);
				});
				json(res, 202, view(current));
				return;
			}
			if (!job || job.id !== id) {
				json(res, 404, { error: "No such job (the container may have restarted)." });
				return;
			}
			if (req.method === "GET" && !part) {
				json(res, 200, view(job));
				return;
			}
			if (req.method === "GET" && part === "output" && job.status === "done") {
				const { output, type } = PROFILES[job.profile];
				res.writeHead(200, {
					"content-type": type,
					"content-length": job.size,
				});
				createReadStream(output).pipe(res);
				return;
			}
			if (req.method === "DELETE" && !part) {
				await dropJob();
				await rm(INPUT, { force: true });
				res.writeHead(204).end();
				return;
			}
		}
		res.writeHead(404).end();
	} catch (error) {
		console.error(error);
		if (!res.headersSent)
			res
				.writeHead(500, { "content-type": "text/plain" })
				.end(error instanceof Error ? error.message.slice(0, 500) : "Failed");
		else res.destroy();
	}
});
server.requestTimeout = 0;
server.listen(PORT, () => console.log(`preview container on ${PORT}, ${CPUS} cpus`));
