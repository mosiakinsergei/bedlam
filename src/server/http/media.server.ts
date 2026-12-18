import { contentDisposition } from "#/features/assets/files";
import { SECURITY_HEADERS } from "../auth/guards.server";

/**
 * Parses a single `bytes=` range against an object size. Returns null when
 * the header is absent or not a single byte range (serve the whole object),
 * or "unsatisfiable" when it starts past the end.
 */
export function parseByteRange(
	header: string | null,
	size: number,
): { offset: number; length: number } | "unsatisfiable" | null {
	if (!header) return null;
	const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
	if (!match || (match[1] === "" && match[2] === "")) return null;
	if (match[1] === "") {
		const suffix = Number(match[2]);
		if (suffix === 0) return "unsatisfiable";
		const length = Math.min(suffix, size);
		return { offset: size - length, length };
	}
	const start = Number(match[1]);
	if (start >= size) return "unsatisfiable";
	const end = match[2] === "" ? size - 1 : Math.min(Number(match[2]), size - 1);
	if (end < start) return null;
	return { offset: start, length: end - start + 1 };
}

/**
 * Streams a private R2 object through the authenticated Worker. Pass the
 * request to honour a single byte range, which video and audio seeking needs.
 */
export async function serveObject(
	bucket: R2Bucket,
	key: string,
	opts: {
		contentType: string;
		filename: string;
		disposition: "inline" | "attachment";
	},
	request?: Request,
): Promise<Response> {
	const notFound = () =>
		new Response("Not found", {
			status: 404,
			headers: SECURITY_HEADERS,
		});
	const headers = new Headers(SECURITY_HEADERS);
	headers.set("Content-Type", opts.contentType);
	headers.set(
		"Content-Disposition",
		contentDisposition(opts.disposition, opts.filename),
	);
	// URLs carry a revision, so private caching is safe; never public.
	headers.set("Cache-Control", "private, max-age=31536000, immutable");
	// Uploaded content is never an active document, even when opened directly.
	headers.set(
		"Content-Security-Policy",
		"default-src 'none'; img-src 'self' data:; media-src 'self'; style-src 'unsafe-inline'; sandbox",
	);
	headers.set("Cross-Origin-Resource-Policy", "same-origin");
	headers.set("Accept-Ranges", "bytes");

	const rangeHeader = request?.headers.get("Range") ?? null;
	if (rangeHeader) {
		const head = await bucket.head(key);
		if (!head) return notFound();
		const range = parseByteRange(rangeHeader, head.size);
		if (range === "unsatisfiable") {
			headers.set("Content-Range", `bytes */${head.size}`);
			return new Response(null, { status: 416, headers });
		}
		if (range) {
			const part = await bucket.get(key, { range });
			if (!part) return notFound();
			headers.set("Content-Length", String(range.length));
			headers.set(
				"Content-Range",
				`bytes ${range.offset}-${range.offset + range.length - 1}/${head.size}`,
			);
			return new Response(part.body, { status: 206, headers });
		}
	}

	const object = await bucket.get(key);
	if (!object) return notFound();
	headers.set("Content-Length", String(object.size));
	return new Response(object.body, { headers });
}

export function json(body: unknown, status = 200): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: {
			...SECURITY_HEADERS,
			"Content-Type": "application/json",
			"Cache-Control": "no-store",
		},
	});
}

export interface ParsedUpload {
	file: File;
	bytes: Uint8Array;
	fields: FormData;
}

/** Parses a single-file multipart upload after checking the declared size. */
export async function readUpload(
	request: Request,
	maxBytes: number,
): Promise<ParsedUpload | Response> {
	const declared = Number(request.headers.get("Content-Length") ?? "0");
	if (declared > maxBytes + 64 * 1024) {
		return json(
			{
				ok: false,
				code: "validation",
				message: "File is larger than the upload limit.",
			},
			413,
		);
	}
	let form: FormData;
	try {
		form = await request.formData();
	} catch {
		return json(
			{
				ok: false,
				code: "validation",
				message: "Expected a multipart file upload.",
			},
			400,
		);
	}
	const file = form.get("file");
	if (!(file instanceof File)) {
		return json(
			{ ok: false, code: "validation", message: "No file was provided." },
			400,
		);
	}
	if (file.size > maxBytes) {
		return json(
			{
				ok: false,
				code: "validation",
				message: `${file.name} is larger than the upload limit.`,
			},
			413,
		);
	}
	return {
		file,
		bytes: new Uint8Array(await file.arrayBuffer()),
		fields: form,
	};
}

export function intField(form: FormData, name: string): number | null {
	const raw = form.get(name);
	if (typeof raw !== "string" || !/^\d{1,6}$/.test(raw)) return null;
	const value = Number.parseInt(raw, 10);
	return value > 0 ? value : null;
}

/** Parses a small JSON body against a schema, or returns the error response. */
export async function readJson<T>(
	request: Request,
	schema: {
		safeParse(value: unknown): { success: true; data: T } | { success: false };
	},
): Promise<T | Response> {
	const declared = Number(request.headers.get("Content-Length") ?? "0");
	if (declared > 1024 * 1024)
		return json(
			{ ok: false, code: "validation", message: "Request is too large." },
			413,
		);
	let value: unknown;
	try {
		value = await request.json();
	} catch {
		return json(
			{ ok: false, code: "validation", message: "Expected a JSON body." },
			400,
		);
	}
	const parsed = schema.safeParse(value);
	if (!parsed.success)
		return json(
			{ ok: false, code: "validation", message: "Invalid request." },
			400,
		);
	return parsed.data;
}
