// Multipart uploads to R2 through its S3-compatible API, for package files
// larger than one `wrangler r2 object put` takes (300 MiB). Needs an R2 API
// token's S3 credentials: R2_ACCESS_KEY_ID and R2_SECRET_ACCESS_KEY, plus
// CLOUDFLARE_ACCOUNT_ID. Signing is AWS Signature Version 4, by hand, so no
// SDK is added for one script.
import { createHash, createHmac } from "node:crypto";
import { closeSync, openSync, readSync, statSync } from "node:fs";

/** 64 MiB parts: R2 wants equal parts (the last may be smaller), ≥ 5 MiB. */
export const PART_BYTES = 64 * 1024 * 1024;

export function s3Credentials(env = process.env) {
	const { R2_ACCESS_KEY_ID: accessKeyId, R2_SECRET_ACCESS_KEY: secretAccessKey, CLOUDFLARE_ACCOUNT_ID: accountId } = env;
	return accessKeyId && secretAccessKey && accountId ? { accessKeyId, secretAccessKey, accountId } : null;
}

const sha256Hex = (data) => createHash("sha256").update(data).digest("hex");
const hmac = (key, data) => createHmac("sha256", key).update(data).digest();
/** RFC 3986 encoding, as SigV4 wants it. */
const encode = (value) => encodeURIComponent(value).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

/**
 * Signs a request with AWS Signature Version 4. Returns the headers to send
 * (the given ones plus x-amz-date, x-amz-content-sha256 and Authorization).
 */
export function signV4({ method, url, headers = {}, payloadHash, accessKeyId, secretAccessKey, region = "auto", service = "s3", date = new Date() }) {
	const u = new URL(url);
	const amzDate = date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
	const day = amzDate.slice(0, 8);
	const all = { ...headers, host: u.host, "x-amz-date": amzDate, "x-amz-content-sha256": payloadHash };
	const names = Object.keys(all)
		.map((n) => n.toLowerCase())
		.sort();
	const lower = Object.fromEntries(Object.entries(all).map(([k, v]) => [k.toLowerCase(), String(v).trim().replace(/\s+/g, " ")]));
	const canonicalHeaders = names.map((n) => `${n}:${lower[n]}\n`).join("");
	const signedHeaders = names.join(";");
	const query = [...u.searchParams]
		.map(([k, v]) => [encode(k), encode(v)])
		.sort(([a, av], [b, bv]) => (a < b ? -1 : a > b ? 1 : av < bv ? -1 : av > bv ? 1 : 0))
		.map(([k, v]) => `${k}=${v}`)
		.join("&");
	const path = u.pathname
		.split("/")
		.map((s) => encode(decodeURIComponent(s)))
		.join("/");
	const canonical = [method, path, query, canonicalHeaders, signedHeaders, payloadHash].join("\n");
	const scope = `${day}/${region}/${service}/aws4_request`;
	const toSign = ["AWS4-HMAC-SHA256", amzDate, scope, sha256Hex(canonical)].join("\n");
	const key = hmac(hmac(hmac(hmac(`AWS4${secretAccessKey}`, day), region), service), "aws4_request");
	const signature = createHmac("sha256", key).update(toSign).digest("hex");
	return {
		...headers,
		"x-amz-date": amzDate,
		"x-amz-content-sha256": payloadHash,
		authorization: `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
	};
}

function readPart(file, offset, length) {
	const fd = openSync(file, "r");
	try {
		const buf = Buffer.alloc(length);
		let at = 0;
		while (at < length) {
			const n = readSync(fd, buf, at, length - at, offset + at);
			if (n === 0) throw new Error(`${file} ended early`);
			at += n;
		}
		return buf;
	} finally {
		closeSync(fd);
	}
}

/**
 * Uploads `file` to `bucket/key` in parts. Aborts the upload on any failure
 * so no parts linger. `fetchImpl` is for tests.
 */
export async function multipartPut({ creds, bucket, key, file, contentType, partBytes = PART_BYTES, fetchImpl = fetch, onPart }) {
	const base = `https://${creds.accountId}.r2.cloudflarestorage.com/${bucket}/${key.split("/").map(encode).join("/")}`;
	const send = async (method, url, body, headers = {}) => {
		const payload = body ?? "";
		const signed = signV4({ method, url, headers, payloadHash: sha256Hex(payload), ...creds });
		const response = await fetchImpl(url, { method, headers: signed, body: body ?? undefined });
		if (!response.ok) throw new Error(`${method} ${new URL(url).search || "object"}: ${response.status} ${(await response.text()).slice(0, 300)}`);
		return response;
	};
	const created = await (await send("POST", `${base}?uploads=`, null, { "content-type": contentType })).text();
	const uploadId = /<UploadId>([^<]+)<\/UploadId>/.exec(created)?.[1];
	if (!uploadId) throw new Error("R2 gave no upload id");
	const withId = (extra) => `${base}?${extra ? `${extra}&` : ""}uploadId=${encode(uploadId)}`;
	try {
		const size = statSync(file).size;
		const parts = [];
		for (let n = 1, offset = 0; offset < size; n++, offset += partBytes) {
			const body = readPart(file, offset, Math.min(partBytes, size - offset));
			const response = await send("PUT", withId(`partNumber=${n}`), body);
			const etag = response.headers.get("etag");
			if (!etag) throw new Error(`part ${n} has no ETag`);
			parts.push({ n, etag });
			onPart?.(n, Math.ceil(size / partBytes));
		}
		const xml = `<CompleteMultipartUpload>${parts.map((p) => `<Part><PartNumber>${p.n}</PartNumber><ETag>${p.etag}</ETag></Part>`).join("")}</CompleteMultipartUpload>`;
		await send("POST", withId(""), xml, { "content-type": "application/xml" });
	} catch (error) {
		await send("DELETE", withId(""), null).catch(() => {});
		throw error;
	}
}

/** SHA-256 of a stored object, streamed back through the S3 API. */
export async function storedSha256({ creds, bucket, key, fetchImpl = fetch }) {
	const url = `https://${creds.accountId}.r2.cloudflarestorage.com/${bucket}/${key.split("/").map(encode).join("/")}`;
	const headers = signV4({ method: "GET", url, payloadHash: sha256Hex(""), ...creds });
	const response = await fetchImpl(url, { headers });
	if (!response.ok || !response.body) throw new Error(`GET ${key}: ${response.status}`);
	const hash = createHash("sha256");
	for await (const chunk of response.body) hash.update(chunk);
	return hash.digest("hex");
}

/** A stored object's bytes, through the S3 API. */
export async function getObject({ creds, bucket, key, fetchImpl = fetch }) {
	const url = `https://${creds.accountId}.r2.cloudflarestorage.com/${bucket}/${key.split("/").map(encode).join("/")}`;
	const headers = signV4({ method: "GET", url, payloadHash: sha256Hex(""), ...creds });
	const response = await fetchImpl(url, { headers });
	if (!response.ok) throw new Error(`GET ${key}: ${response.status}`);
	return Buffer.from(await response.arrayBuffer());
}
