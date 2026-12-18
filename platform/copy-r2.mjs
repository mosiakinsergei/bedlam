// One-off copy of the Cloudflare R2 bucket into the S3 bucket (Railway),
// through the Cloudflare REST API. Skips keys already there with the same
// size, so it can be re-run until "copied all". Env: CF_API_TOKEN,
// CF_ACCOUNT_ID, CF_R2_BUCKET, S3_* (as for the app), COPY_CONCURRENCY.
import {
	HeadObjectCommand,
	ListObjectsV2Command,
	PutObjectCommand,
	S3Client,
	CreateMultipartUploadCommand,
	UploadPartCommand,
	CompleteMultipartUploadCommand,
	AbortMultipartUploadCommand,
} from "@aws-sdk/client-s3";

const token = process.env.CF_API_TOKEN;
const account = process.env.CF_ACCOUNT_ID;
const source = process.env.CF_R2_BUCKET ?? "bedlam-media";
const base = `https://api.cloudflare.com/client/v4/accounts/${account}/r2/buckets/${source}/objects`;
const auth = { Authorization: `Bearer ${token}` };
const bucket = process.env.S3_BUCKET;
const s3 = new S3Client({
	endpoint: process.env.S3_ENDPOINT,
	region: process.env.S3_REGION ?? "auto",
	forcePathStyle: process.env.S3_FORCE_PATH_STYLE === "true",
	credentials: { accessKeyId: process.env.S3_ACCESS_KEY_ID, secretAccessKey: process.env.S3_SECRET_ACCESS_KEY },
	requestChecksumCalculation: "WHEN_REQUIRED",
	responseChecksumValidation: "WHEN_REQUIRED",
});
const CONCURRENCY = Number(process.env.COPY_CONCURRENCY ?? 12);
const PART = 64 * 1024 * 1024;
const limit = process.env.COPY_LIMIT ? Number(process.env.COPY_LIMIT) : Infinity;
const prefix = process.env.COPY_PREFIX ?? "";

async function cf(path, init) {
	for (let attempt = 1; ; attempt++) {
		const res = await fetch(base + path, { ...init, headers: { ...auth, ...(init?.headers ?? {}) } }).catch((e) => e);
		if (res instanceof Response && (res.ok || res.status === 404)) return res;
		if (attempt >= 6) throw new Error(`CF ${path}: ${res instanceof Response ? res.status + " " + (await res.text()).slice(0, 200) : res}`);
		await new Promise((r) => setTimeout(r, 2000 * attempt));
	}
}

async function listSource() {
	const all = [];
	let cursor;
	for (;;) {
		const q = new URLSearchParams({ per_page: "1000" });
		if (cursor) q.set("cursor", cursor);
		if (prefix) q.set("prefix", prefix);
		const d = await (await cf(`?${q}`)).json();
		for (const o of d.result) all.push({ key: o.key, size: o.size, type: o.http_metadata?.contentType, meta: o.custom_metadata ?? {} });
		if (!d.result_info?.is_truncated) break;
		cursor = d.result_info.cursor;
	}
	return all;
}

async function listTarget() {
	const have = new Map();
	let token;
	do {
		const r = await s3.send(new ListObjectsV2Command({ Bucket: bucket, ContinuationToken: token, Prefix: prefix || undefined }));
		for (const o of r.Contents ?? []) have.set(o.Key, Number(o.Size));
		token = r.NextContinuationToken;
	} while (token);
	return have;
}

async function readExactly(reader, state, n) {
	const out = new Uint8Array(n);
	let at = 0;
	while (at < n) {
		if (!state.buf || state.off >= state.buf.length) {
			const { done, value } = await reader.read();
			if (done) break;
			state.buf = value;
			state.off = 0;
		}
		const take = Math.min(n - at, state.buf.length - state.off);
		out.set(state.buf.subarray(state.off, state.off + take), at);
		at += take;
		state.off += take;
	}
	return at === n ? out : out.subarray(0, at);
}

async function copy(o) {
	const res = await cf(`/${o.key.split("/").map(encodeURIComponent).join("/")}`);
	if (res.status === 404) return "missing";
	const common = { Bucket: bucket, Key: o.key, ContentType: o.type || undefined, Metadata: Object.keys(o.meta).length ? o.meta : undefined };
	const reader = res.body.getReader();
	const state = {};
	if (o.size <= PART) {
		const body = await readExactly(reader, state, o.size);
		if (body.length !== o.size) throw new Error(`short read ${o.key}`);
		await s3.send(new PutObjectCommand({ ...common, Body: body, ContentLength: body.length }));
		return "ok";
	}
	const { UploadId } = await s3.send(new CreateMultipartUploadCommand(common));
	try {
		const parts = [];
		let left = o.size;
		for (let n = 1; left > 0; n++) {
			const body = await readExactly(reader, state, Math.min(PART, left));
			if (!body.length) throw new Error(`short read ${o.key}`);
			const p = await s3.send(new UploadPartCommand({ Bucket: bucket, Key: o.key, UploadId, PartNumber: n, Body: body, ContentLength: body.length }));
			parts.push({ PartNumber: n, ETag: p.ETag });
			left -= body.length;
		}
		await s3.send(new CompleteMultipartUploadCommand({ Bucket: bucket, Key: o.key, UploadId, MultipartUpload: { Parts: parts } }));
		return "ok";
	} catch (e) {
		await s3.send(new AbortMultipartUploadCommand({ Bucket: bucket, Key: o.key, UploadId })).catch(() => {});
		throw e;
	}
}

const started = Date.now();
const [src, have] = await Promise.all([listSource(), listTarget()]);
const todo = src.filter((o) => have.get(o.key) !== o.size).slice(0, limit);
const total = todo.reduce((s, o) => s + o.size, 0);
console.log(`source ${src.length} objects; target has ${have.size}; to copy ${todo.length} (${(total / 1e9).toFixed(2)} GB)`);
let done = 0, bytes = 0, failed = 0, i = 0;
const log = setInterval(() => {
	const mb = bytes / 1e6, s = (Date.now() - started) / 1000;
	console.log(`progress ${done}/${todo.length} files, ${(bytes / 1e9).toFixed(2)}/${(total / 1e9).toFixed(2)} GB, ${(mb / s).toFixed(1)} MB/s, failed ${failed}`);
}, 30000);
await Promise.all(
	Array.from({ length: CONCURRENCY }, async () => {
		while (i < todo.length) {
			const o = todo[i++];
			for (let attempt = 1; attempt <= 4; attempt++) {
				try {
					const r = await copy(o);
					if (r === "missing") console.log(`gone from source: ${o.key}`);
					bytes += o.size;
					break;
				} catch (e) {
					if (attempt === 4) {
						failed++;
						console.error(`FAILED ${o.key}: ${e?.message ?? e}`);
					} else await new Promise((r) => setTimeout(r, 3000 * attempt));
				}
			}
			done++;
		}
	}),
);
clearInterval(log);
console.log(`${failed ? "finished with failures" : "copied all"}: ${done} files, ${(bytes / 1e9).toFixed(2)} GB in ${Math.round((Date.now() - started) / 60000)} min, failed ${failed}`);
if (process.env.COPY_KEEP_ALIVE === "true") setInterval(() => {}, 1 << 30);
