import { UpstreamError } from "./openrouter.server";

/**
 * fal.ai queue client: submit a request, check its status, fetch the result.
 * Endpoint ids come from Manage → Automation, so models can change without a
 * deploy. Result URLs are fetched once and copied into private R2.
 */

const QUEUE = "https://queue.fal.run";

export interface FalSubmission {
	requestId: string;
	statusUrl: string;
	responseUrl: string;
}

function headers(key: string) {
	return {
		authorization: `Key ${key}`,
		"content-type": "application/json",
	};
}

/** Only fal's own hosts, so a stored URL can't point the Worker elsewhere. */
export function isFalUrl(value: string) {
	try {
		const url = new URL(value);
		return (
			url.protocol === "https:" &&
			(url.hostname === "fal.media" ||
				url.hostname.endsWith(".fal.media") ||
				url.hostname === "queue.fal.run" ||
				url.hostname.endsWith(".fal.run"))
		);
	} catch {
		return false;
	}
}

/**
 * Who the request is made for, as fal's ByteDance (Seedance) endpoints ask
 * of business accounts ("Required for B2B access"). One opaque id for the
 * workspace: no one's name or address leaves Bedlam. It does not stop
 * Seedance 2.5 taking a generated person for a real one (that check is hit
 * and miss with or without it, tested 2026-11-19).
 */
export const END_USER_ID = "bedlam-workspace";

/** The request with the end-user id the model's provider asks for. */
export function withEndUser(model: string, input: Record<string, unknown>) {
	return model.startsWith("bytedance/") && input.end_user_id === undefined
		? { ...input, end_user_id: END_USER_ID }
		: input;
}

export async function submit(
	key: string,
	model: string,
	input: Record<string, unknown>,
	fetcher: typeof fetch = fetch,
): Promise<FalSubmission> {
	if (!/^[a-z0-9-]+(\/[a-z0-9.-]+)+$/i.test(model))
		throw new UpstreamError(`"${model}" isn't a fal.ai endpoint id.`);
	const response = await fetcher(`${QUEUE}/${model}`, {
		method: "POST",
		headers: headers(key),
		body: JSON.stringify(withEndUser(model, input)),
	});
	const body = (await response.json().catch(() => null)) as {
		request_id?: string;
		status_url?: string;
		response_url?: string;
		detail?: unknown;
	} | null;
	if (
		!response.ok ||
		!body?.request_id ||
		!body.status_url ||
		!body.response_url
	)
		throw new UpstreamError(
			`fal.ai refused the request (${response.status})${body?.detail ? `: ${detailText(body.detail)}` : "."}`,
		);
	if (!isFalUrl(body.status_url) || !isFalUrl(body.response_url))
		throw new UpstreamError("fal.ai returned an unexpected URL.");
	return {
		requestId: body.request_id,
		statusUrl: body.status_url,
		responseUrl: body.response_url,
	};
}

/**
 * fal's error detail with its echo of our input shortened (no prompt, URLs
 * counted), so the reason and what fal received fit in what we keep.
 */
export function detailText(detail: unknown) {
	// fal's echo of the input shows what it made of the request; keep it, but
	// without the prompt and the long file URLs (counted instead).
	const echo = (input: unknown) =>
		input && typeof input === "object" && !Array.isArray(input)
			? Object.fromEntries(
					Object.entries(input as Record<string, unknown>)
						.filter(([k]) => k !== "prompt")
						.map(([k, v]) =>
							/_urls?$/.test(k)
								? [k, Array.isArray(v) ? `${v.length} files` : "a file"]
								: [k, v],
						),
				)
			: input;
	const strip = (d: unknown) =>
		d && typeof d === "object" && !Array.isArray(d)
			? Object.fromEntries(
					Object.entries(d as Record<string, unknown>).map(([k, v]) =>
						k === "input" ? [k, echo(v)] : [k, v],
					),
				)
			: d;
	const clean = Array.isArray(detail) ? detail.map(strip) : strip(detail);
	return JSON.stringify(clean).slice(0, 600);
}

const RUN = "https://fal.run";

/**
 * Runs a quick model (an image edit takes seconds) and waits for it. Returns
 * the result's file URL, checked to be on fal's hosts.
 */
export async function run(
	key: string,
	model: string,
	input: Record<string, unknown>,
	fetcher: typeof fetch = fetch,
): Promise<string> {
	if (!/^[a-z0-9-]+(\/[a-z0-9.-]+)+$/i.test(model))
		throw new UpstreamError(`"${model}" isn't a fal.ai endpoint id.`);
	const response = await fetcher(`${RUN}/${model}`, {
		method: "POST",
		headers: headers(key),
		body: JSON.stringify(input),
	});
	const body = (await response.json().catch(() => null)) as Record<
		string,
		unknown
	> | null;
	if (!response.ok || !body)
		throw new UpstreamError(
			`fal.ai failed (${response.status})${body?.detail ? `: ${detailText(body.detail)}` : "."}`,
		);
	const fileUrl = resultFileUrl(body);
	if (!fileUrl || !isFalUrl(fileUrl))
		throw new UpstreamError("fal.ai finished without a file.");
	return fileUrl;
}

/** Runs a model that answers in text (`output`), such as video understanding. */
export async function runText(
	key: string,
	model: string,
	input: Record<string, unknown>,
	fetcher: typeof fetch = fetch,
): Promise<string> {
	if (!/^[a-z0-9-]+(\/[a-z0-9.-]+)+$/i.test(model))
		throw new UpstreamError(`"${model}" isn't a fal.ai endpoint id.`);
	const response = await fetcher(`${RUN}/${model}`, {
		method: "POST",
		headers: headers(key),
		body: JSON.stringify(input),
	});
	const body = (await response.json().catch(() => null)) as {
		output?: unknown;
		detail?: unknown;
	} | null;
	if (!response.ok || !body)
		throw new UpstreamError(
			`fal.ai failed (${response.status})${body?.detail ? `: ${detailText(body.detail)}` : "."}`,
		);
	if (typeof body.output !== "string" || !body.output.trim())
		throw new UpstreamError("fal.ai answered without text.");
	return body.output;
}

const STORAGE = "https://rest.fal.ai/storage/upload";
/** fal's own client: files above this go up in parts. */
const SINGLE_UPLOAD_BYTES = 90 * 1024 * 1024;
/** Each part is read into memory, then sent (fal's client uses 10 MB). */
const PART_BYTES = 10 * 1024 * 1024;
const PART_TRIES = 3;

/** A stored object, read as it goes: a Worker can't hold a large video. */
export interface StreamedFile {
	body: ReadableStream<Uint8Array>;
	size: number;
}

/** Reads a stream in pieces of `size` bytes (the last may be shorter). */
async function* pieces(stream: ReadableStream<Uint8Array>, size: number) {
	const reader = stream.getReader();
	let buffer = new Uint8Array(size);
	let filled = 0;
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		let offset = 0;
		while (offset < value.length) {
			const take = Math.min(size - filled, value.length - offset);
			buffer.set(value.subarray(offset, offset + take), filled);
			filled += take;
			offset += take;
			if (filled === size) {
				yield buffer;
				buffer = new Uint8Array(size);
				filled = 0;
			}
		}
	}
	if (filled > 0) yield buffer.slice(0, filled);
}

async function initiate(
	key: string,
	path: "initiate" | "initiate-multipart",
	contentType: string,
	fileName: string,
	fetcher: typeof fetch,
) {
	const response = await fetcher(`${STORAGE}/${path}?storage_type=fal-cdn-v3`, {
		method: "POST",
		headers: headers(key),
		body: JSON.stringify({ content_type: contentType, file_name: fileName }),
	});
	const body = (await response.json().catch(() => null)) as {
		upload_url?: string;
		file_url?: string;
	} | null;
	if (!response.ok || !body?.upload_url || !body.file_url)
		throw new UpstreamError(
			`fal.ai storage refused the upload (${response.status}).`,
		);
	if (!body.upload_url.startsWith("https://") || !isFalUrl(body.file_url))
		throw new UpstreamError("fal.ai storage returned an unexpected URL.");
	return { uploadUrl: body.upload_url, fileUrl: body.file_url };
}

/** fal's multipart upload: each part PUT on its own, then completed. */
async function uploadParts(
	key: string,
	file: StreamedFile,
	contentType: string,
	fileName: string,
	fetcher: typeof fetch,
) {
	const { uploadUrl, fileUrl } = await initiate(
		key,
		"initiate-multipart",
		contentType,
		fileName,
		fetcher,
	);
	const url = new URL(uploadUrl);
	const at = (path: string | number) =>
		`${url.origin}${url.pathname}/${path}${url.search}`;
	const parts: { partNumber: number; etag: string }[] = [];
	let partNumber = 0;
	for await (const piece of pieces(file.body, PART_BYTES)) {
		partNumber++;
		let status = 0;
		for (let attempt = 0; attempt < PART_TRIES; attempt++) {
			const put = await fetcher(at(partNumber), {
				method: "PUT",
				body: piece,
			}).catch(() => null);
			status = put?.status ?? 0;
			const sent = put?.ok
				? ((await put.json().catch(() => null)) as {
						partNumber?: number;
						etag?: string;
					} | null)
				: null;
			if (sent?.etag) {
				parts.push({
					partNumber: sent.partNumber ?? partNumber,
					etag: sent.etag,
				});
				status = 0;
				break;
			}
		}
		if (status !== 0 || parts.length !== partNumber)
			throw new UpstreamError(
				`Uploading to fal.ai failed at part ${partNumber}${status ? ` (${status})` : ""}.`,
			);
	}
	const complete = await fetcher(at("complete"), {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({ parts }),
	});
	if (!complete.ok)
		throw new UpstreamError(
			`Finishing the upload to fal.ai failed (${complete.status}).`,
		);
	return fileUrl;
}

/**
 * Puts a file on fal's CDN so a model can read it (a video is too large to
 * send inline). Pass an R2 object for a stored video: it is read 10 MB at a
 * time and sent in parts, since a Worker has 128 MB of memory and fal takes
 * at most 90 MB in one request. Returns the file's fal URL.
 */
export async function upload(
	key: string,
	bytes: ArrayBuffer | StreamedFile,
	contentType: string,
	fileName: string,
	fetcher: typeof fetch = fetch,
): Promise<string> {
	let body: ArrayBuffer;
	if (bytes instanceof ArrayBuffer) body = bytes;
	else if (bytes.size > PART_BYTES)
		return uploadParts(key, bytes, contentType, fileName, fetcher);
	else body = await new Response(bytes.body).arrayBuffer();
	if (body.byteLength > SINGLE_UPLOAD_BYTES)
		throw new UpstreamError("The file is too large to send to fal.ai.");
	const { uploadUrl, fileUrl } = await initiate(
		key,
		"initiate",
		contentType,
		fileName,
		fetcher,
	);
	const put = await fetcher(uploadUrl, {
		method: "PUT",
		headers: { "content-type": contentType },
		body,
	});
	if (!put.ok)
		throw new UpstreamError(`Uploading to fal.ai failed (${put.status}).`);
	return fileUrl;
}

export type FalStatus = "queued" | "running" | "done" | "failed";

export async function status(
	key: string,
	statusUrl: string,
	fetcher: typeof fetch = fetch,
): Promise<FalStatus> {
	if (!isFalUrl(statusUrl)) throw new UpstreamError("Unexpected status URL.");
	const response = await fetcher(statusUrl, { headers: headers(key) });
	const body = (await response.json().catch(() => null)) as {
		status?: string;
	} | null;
	if (!response.ok || !body?.status)
		throw new UpstreamError(`fal.ai status check failed (${response.status}).`);
	switch (body.status) {
		case "IN_QUEUE":
			return "queued";
		case "IN_PROGRESS":
			return "running";
		case "COMPLETED":
			return "done";
		default:
			return "failed";
	}
}

/**
 * Asks fal to stop a queued or running request (best effort: a request
 * that already finished or can't be cancelled is left as it is).
 */
export async function cancel(
	key: string,
	statusUrl: string,
	fetcher: typeof fetch = fetch,
) {
	if (!isFalUrl(statusUrl) || !statusUrl.endsWith("/status")) return;
	await fetcher(statusUrl.replace(/\/status$/, "/cancel"), {
		method: "PUT",
		headers: headers(key),
	}).catch(() => null);
}

/** The first image or video URL in a fal result, whatever the model's shape. */
export function resultFileUrl(result: unknown): string | null {
	if (!result || typeof result !== "object") return null;
	const r = result as Record<string, unknown>;
	const pick = (v: unknown): string | null =>
		v &&
		typeof v === "object" &&
		typeof (v as { url?: unknown }).url === "string"
			? (v as { url: string }).url
			: null;
	if (pick(r.video)) return pick(r.video);
	if (pick(r.image)) return pick(r.image);
	if (Array.isArray(r.images) && pick(r.images[0])) return pick(r.images[0]);
	if (Array.isArray(r.videos) && pick(r.videos[0])) return pick(r.videos[0]);
	return null;
}

export async function result(
	key: string,
	responseUrl: string,
	fetcher: typeof fetch = fetch,
	/**
	 * Hosts besides fal's this model's files may come from (Bria's video
	 * background removal answers with its own storage).
	 */
	alsoFrom: (url: URL) => boolean = () => false,
): Promise<{ fileUrl: string } | { error: string }> {
	if (!isFalUrl(responseUrl)) throw new UpstreamError("Unexpected result URL.");
	const response = await fetcher(responseUrl, { headers: headers(key) });
	const body = (await response.json().catch(() => null)) as Record<
		string,
		unknown
	> | null;
	if (!response.ok || !body)
		return {
			error: `fal.ai failed (${response.status})${body?.detail ? `: ${detailText(body.detail)}` : "."}`,
		};
	const fileUrl = resultFileUrl(body);
	if (!fileUrl) return { error: "fal.ai finished without a file." };
	if (isFalUrl(fileUrl)) return { fileUrl };
	let url: URL | null = null;
	try {
		url = new URL(fileUrl);
	} catch {}
	if (url?.protocol === "https:" && alsoFrom(url)) return { fileUrl };
	return {
		error: `fal.ai answered with a file on an unexpected host (${url?.hostname ?? "not a URL"}).`,
	};
}
