/**
 * R2Bucket on any S3-compatible store (Railway Buckets, Cloudflare R2's S3
 * API, MinIO), for running Bedlam outside Cloudflare. Mirrors the parts of
 * the R2 binding API the app uses: get (with range), put, head, delete,
 * list and multipart uploads.
 */
import { Readable } from "node:stream";
import {
	AbortMultipartUploadCommand,
	CompleteMultipartUploadCommand,
	CreateMultipartUploadCommand,
	DeleteObjectsCommand,
	GetObjectCommand,
	HeadObjectCommand,
	ListObjectsV2Command,
	PutObjectCommand,
	S3Client,
	UploadPartCommand,
} from "@aws-sdk/client-s3";

interface HttpMetadata {
	contentType?: string;
	contentLanguage?: string;
	contentDisposition?: string;
	contentEncoding?: string;
	cacheControl?: string;
	cacheExpiry?: Date;
}

interface Range {
	offset?: number;
	length?: number;
	suffix?: number;
}

export interface S3Config {
	endpoint: string;
	region: string;
	bucket: string;
	accessKeyId: string;
	secretAccessKey: string;
	forcePathStyle?: boolean;
}

type Body =
	| ReadableStream
	| ArrayBuffer
	| ArrayBufferView
	| string
	| null
	| Blob;

class NodeR2Object {
	readonly storageClass = "Standard";
	readonly checksums = {};
	constructor(
		readonly key: string,
		readonly size: number,
		readonly etag: string,
		readonly uploaded: Date,
		readonly httpMetadata: HttpMetadata,
		readonly customMetadata: Record<string, string>,
		readonly range?: Range,
	) {}
	get httpEtag() {
		return `"${this.etag}"`;
	}
	get version() {
		return this.etag;
	}
	writeHttpMetadata(headers: Headers) {
		const m = this.httpMetadata;
		if (m.contentType) headers.set("content-type", m.contentType);
		if (m.contentLanguage) headers.set("content-language", m.contentLanguage);
		if (m.contentDisposition) headers.set("content-disposition", m.contentDisposition);
		if (m.contentEncoding) headers.set("content-encoding", m.contentEncoding);
		if (m.cacheControl) headers.set("cache-control", m.cacheControl);
	}
}

class NodeR2ObjectBody extends NodeR2Object {
	private used = false;
	constructor(
		base: NodeR2Object,
		private readonly stream: ReadableStream<Uint8Array>,
	) {
		super(
			base.key,
			base.size,
			base.etag,
			base.uploaded,
			base.httpMetadata,
			base.customMetadata,
			base.range,
		);
	}
	get body() {
		return this.stream;
	}
	get bodyUsed() {
		return this.used;
	}
	async arrayBuffer() {
		this.used = true;
		return new Response(this.stream).arrayBuffer();
	}
	async bytes() {
		return new Uint8Array(await this.arrayBuffer());
	}
	async text() {
		this.used = true;
		return new Response(this.stream).text();
	}
	async json<T>() {
		return JSON.parse(await this.text()) as T;
	}
	async blob() {
		this.used = true;
		return new Response(this.stream).blob();
	}
}

const unquote = (etag?: string) => (etag ?? "").replace(/^W\//, "").replace(/"/g, "");

function metaFrom(res: {
	ContentType?: string;
	ContentLanguage?: string;
	ContentDisposition?: string;
	ContentEncoding?: string;
	CacheControl?: string;
}): HttpMetadata {
	const m: HttpMetadata = {};
	if (res.ContentType) m.contentType = res.ContentType;
	if (res.ContentLanguage) m.contentLanguage = res.ContentLanguage;
	if (res.ContentDisposition) m.contentDisposition = res.ContentDisposition;
	if (res.ContentEncoding) m.contentEncoding = res.ContentEncoding;
	if (res.CacheControl) m.cacheControl = res.CacheControl;
	return m;
}

function httpMetaInput(meta?: HttpMetadata | Headers) {
	if (!meta) return {};
	if (meta instanceof Headers)
		return {
			ContentType: meta.get("content-type") ?? undefined,
			ContentLanguage: meta.get("content-language") ?? undefined,
			ContentDisposition: meta.get("content-disposition") ?? undefined,
			ContentEncoding: meta.get("content-encoding") ?? undefined,
			CacheControl: meta.get("cache-control") ?? undefined,
		};
	return {
		ContentType: meta.contentType,
		ContentLanguage: meta.contentLanguage,
		ContentDisposition: meta.contentDisposition,
		ContentEncoding: meta.contentEncoding,
		CacheControl: meta.cacheControl,
	};
}

/** Buffers small bodies; streams go to S3 with a known length or via multipart. */
async function toBuffer(body: Body): Promise<Uint8Array> {
	if (body === null) return new Uint8Array();
	if (typeof body === "string") return new TextEncoder().encode(body);
	if (body instanceof ArrayBuffer) return new Uint8Array(body);
	if (ArrayBuffer.isView(body))
		return new Uint8Array(body.buffer, body.byteOffset, body.byteLength);
	return new Uint8Array(await new Response(body as BodyInit).arrayBuffer());
}

const isNotFound = (e: unknown) => {
	const err = e as { name?: string; $metadata?: { httpStatusCode?: number } };
	return (
		err?.name === "NoSuchKey" ||
		err?.name === "NotFound" ||
		err?.$metadata?.httpStatusCode === 404
	);
};

/** Parts of a streamed put: S3 needs ≥5 MiB parts. */
const STREAM_PART = 16 * 1024 * 1024;

export class NodeR2Bucket {
	readonly s3: S3Client;
	readonly bucket: string;

	constructor(cfg: S3Config) {
		this.bucket = cfg.bucket;
		this.s3 = new S3Client({
			endpoint: cfg.endpoint,
			region: cfg.region || "auto",
			forcePathStyle: cfg.forcePathStyle ?? false,
			credentials: {
				accessKeyId: cfg.accessKeyId,
				secretAccessKey: cfg.secretAccessKey,
			},
			requestChecksumCalculation: "WHEN_REQUIRED",
			responseChecksumValidation: "WHEN_REQUIRED",
		});
	}

	async head(key: string) {
		try {
			const r = await this.s3.send(new HeadObjectCommand({ Bucket: this.bucket, Key: key }));
			return new NodeR2Object(
				key,
				Number(r.ContentLength ?? 0),
				unquote(r.ETag),
				r.LastModified ?? new Date(),
				metaFrom(r),
				(r.Metadata ?? {}) as Record<string, string>,
			);
		} catch (e) {
			if (isNotFound(e)) return null;
			throw e;
		}
	}

	async get(key: string, options?: { range?: Range | Headers; onlyIf?: unknown }) {
		let rangeHeader: string | undefined;
		let range: Range | undefined;
		const r = options?.range;
		if (r instanceof Headers) rangeHeader = r.get("range") ?? undefined;
		else if (r) {
			range = r;
			if (r.suffix !== undefined) rangeHeader = `bytes=-${r.suffix}`;
			else {
				const start = r.offset ?? 0;
				rangeHeader =
					r.length !== undefined
						? `bytes=${start}-${start + r.length - 1}`
						: `bytes=${start}-`;
			}
		}
		try {
			const res = await this.s3.send(
				new GetObjectCommand({ Bucket: this.bucket, Key: key, Range: rangeHeader }),
			);
			let size = Number(res.ContentLength ?? 0);
			const cr = /\/(\d+)$/.exec(res.ContentRange ?? "");
			if (cr) size = Number(cr[1]);
			const base = new NodeR2Object(
				key,
				size,
				unquote(res.ETag),
				res.LastModified ?? new Date(),
				metaFrom(res),
				(res.Metadata ?? {}) as Record<string, string>,
				range,
			);
			const body = res.Body as Readable;
			const stream = Readable.toWeb(body) as unknown as ReadableStream<Uint8Array>;
			return new NodeR2ObjectBody(base, stream);
		} catch (e) {
			if (isNotFound(e)) return null;
			throw e;
		}
	}

	async put(
		key: string,
		value: Body,
		options?: {
			httpMetadata?: HttpMetadata | Headers;
			customMetadata?: Record<string, string>;
		},
	) {
		const meta = httpMetaInput(options?.httpMetadata);
		const Metadata = options?.customMetadata;
		if (value instanceof ReadableStream) {
			return this.putStream(key, value, meta, Metadata);
		}
		const bytes = await toBuffer(value);
		const r = await this.s3.send(
			new PutObjectCommand({
				Bucket: this.bucket,
				Key: key,
				Body: bytes,
				ContentLength: bytes.byteLength,
				Metadata,
				...meta,
			}),
		);
		return new NodeR2Object(
			key,
			bytes.byteLength,
			unquote(r.ETag),
			new Date(),
			metaFrom(meta),
			Metadata ?? {},
		);
	}

	/** Streams of unknown length: one put when small, else a multipart upload. */
	private async putStream(
		key: string,
		stream: ReadableStream,
		meta: ReturnType<typeof httpMetaInput>,
		Metadata?: Record<string, string>,
	) {
		const reader = stream.getReader();
		const chunks: Uint8Array[] = [];
		let buffered = 0;
		let total = 0;
		let uploadId: string | null = null;
		const parts: { PartNumber: number; ETag: string }[] = [];
		const flush = async () => {
			const body = concat(chunks, buffered);
			chunks.length = 0;
			buffered = 0;
			if (!uploadId) {
				const c = await this.s3.send(
					new CreateMultipartUploadCommand({ Bucket: this.bucket, Key: key, Metadata, ...meta }),
				);
				uploadId = c.UploadId ?? null;
			}
			const n = parts.length + 1;
			const p = await this.s3.send(
				new UploadPartCommand({
					Bucket: this.bucket,
					Key: key,
					UploadId: uploadId ?? undefined,
					PartNumber: n,
					Body: body,
					ContentLength: body.byteLength,
				}),
			);
			parts.push({ PartNumber: n, ETag: p.ETag ?? "" });
		};
		try {
			for (;;) {
				const { done, value } = await reader.read();
				if (done) break;
				const chunk = value instanceof Uint8Array ? value : new Uint8Array(value);
				chunks.push(chunk);
				buffered += chunk.byteLength;
				total += chunk.byteLength;
				if (buffered >= STREAM_PART) await flush();
			}
			if (!uploadId) {
				const body = concat(chunks, buffered);
				const r = await this.s3.send(
					new PutObjectCommand({
						Bucket: this.bucket,
						Key: key,
						Body: body,
						ContentLength: body.byteLength,
						Metadata,
						...meta,
					}),
				);
				return new NodeR2Object(key, total, unquote(r.ETag), new Date(), metaFrom(meta), Metadata ?? {});
			}
			if (buffered > 0) await flush();
			const done = await this.s3.send(
				new CompleteMultipartUploadCommand({
					Bucket: this.bucket,
					Key: key,
					UploadId: uploadId,
					MultipartUpload: { Parts: parts },
				}),
			);
			return new NodeR2Object(key, total, unquote(done.ETag), new Date(), metaFrom(meta), Metadata ?? {});
		} catch (e) {
			if (uploadId)
				await this.s3
					.send(new AbortMultipartUploadCommand({ Bucket: this.bucket, Key: key, UploadId: uploadId }))
					.catch(() => undefined);
			throw e;
		}
	}

	async delete(keys: string | string[]) {
		const list = (Array.isArray(keys) ? keys : [keys]).filter(Boolean);
		for (let i = 0; i < list.length; i += 1000) {
			const slice = list.slice(i, i + 1000);
			if (!slice.length) continue;
			await this.s3.send(
				new DeleteObjectsCommand({
					Bucket: this.bucket,
					Delete: { Objects: slice.map((Key) => ({ Key })), Quiet: true },
				}),
			);
		}
	}

	async list(options?: {
		prefix?: string;
		cursor?: string;
		limit?: number;
		delimiter?: string;
		include?: string[];
	}) {
		const r = await this.s3.send(
			new ListObjectsV2Command({
				Bucket: this.bucket,
				Prefix: options?.prefix,
				ContinuationToken: options?.cursor,
				MaxKeys: Math.min(options?.limit ?? 1000, 1000),
				Delimiter: options?.delimiter,
			}),
		);
		const objects = (r.Contents ?? []).map(
			(o) =>
				new NodeR2Object(
					o.Key ?? "",
					Number(o.Size ?? 0),
					unquote(o.ETag),
					o.LastModified ?? new Date(),
					{},
					{},
				),
		);
		return {
			objects,
			delimitedPrefixes: (r.CommonPrefixes ?? []).map((p) => p.Prefix ?? ""),
			truncated: Boolean(r.IsTruncated),
			cursor: r.NextContinuationToken,
		};
	}

	async createMultipartUpload(
		key: string,
		options?: { httpMetadata?: HttpMetadata | Headers; customMetadata?: Record<string, string> },
	) {
		const r = await this.s3.send(
			new CreateMultipartUploadCommand({
				Bucket: this.bucket,
				Key: key,
				Metadata: options?.customMetadata,
				...httpMetaInput(options?.httpMetadata),
			}),
		);
		return this.resumeMultipartUpload(key, r.UploadId ?? "");
	}

	resumeMultipartUpload(key: string, uploadId: string) {
		const bucket = this;
		return {
			key,
			uploadId,
			async uploadPart(partNumber: number, value: Body) {
				const body = await toBuffer(value);
				const r = await bucket.s3.send(
					new UploadPartCommand({
						Bucket: bucket.bucket,
						Key: key,
						UploadId: uploadId,
						PartNumber: partNumber,
						Body: body,
						ContentLength: body.byteLength,
					}),
				);
				return { partNumber, etag: unquote(r.ETag) };
			},
			async complete(parts: { partNumber: number; etag: string }[]) {
				const r = await bucket.s3.send(
					new CompleteMultipartUploadCommand({
						Bucket: bucket.bucket,
						Key: key,
						UploadId: uploadId,
						MultipartUpload: {
							Parts: [...parts]
								.sort((a, b) => a.partNumber - b.partNumber)
								.map((p) => ({ PartNumber: p.partNumber, ETag: `"${p.etag}"` })),
						},
					}),
				);
				const head = await bucket.head(key);
				return head ?? new NodeR2Object(key, 0, unquote(r.ETag), new Date(), {}, {});
			},
			async abort() {
				await bucket.s3.send(
					new AbortMultipartUploadCommand({ Bucket: bucket.bucket, Key: key, UploadId: uploadId }),
				);
			},
		};
	}
}

function concat(chunks: Uint8Array[], length: number) {
	const out = new Uint8Array(length);
	let at = 0;
	for (const c of chunks) {
		out.set(c, at);
		at += c.byteLength;
	}
	return out;
}
