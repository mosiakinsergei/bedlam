import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// @ts-expect-error -- plain ESM script module without type declarations.
import { multipartPut, signV4 } from "../scripts/lib/r2-s3.mjs";

describe("signV4", () => {
	it("matches AWS's published GET Object example", () => {
		// docs.aws.amazon.com/AmazonS3/latest/API/sig-v4-header-based-auth.html
		const headers = signV4({
			method: "GET",
			url: "https://examplebucket.s3.amazonaws.com/test.txt",
			headers: { range: "bytes=0-9" },
			payloadHash:
				"e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
			accessKeyId: "AKIAIOSFODNN7EXAMPLE",
			secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
			region: "us-east-1",
			date: new Date("2013-05-24T00:00:00Z"),
		});
		expect(headers.authorization).toBe(
			"AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request, SignedHeaders=host;range;x-amz-content-sha256;x-amz-date, Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41",
		);
	});
});

describe("multipartPut", () => {
	const creds = { accessKeyId: "a", secretAccessKey: "b", accountId: "acct" };
	const file = join(mkdtempSync(join(tmpdir(), "mp-")), "big.mp4");
	writeFileSync(file, new Uint8Array(25).map((_, i) => i));

	it("creates, sends equal parts and completes in order", async () => {
		const calls: { method: string; url: string; size: number }[] = [];
		const fetchImpl = async (url: string, init: RequestInit) => {
			const body = init.body as Uint8Array | string | undefined;
			calls.push({
				method: init.method ?? "GET",
				url,
				size: typeof body === "string" ? body.length : (body?.byteLength ?? 0),
			});
			if (url.endsWith("?uploads="))
				return new Response("<InitiateMultipartUploadResult><UploadId>u 1</UploadId></InitiateMultipartUploadResult>");
			if (url.includes("partNumber="))
				return new Response("", { headers: { etag: `"e${calls.length}"` } });
			return new Response("<CompleteMultipartUploadResult/>");
		};
		await multipartPut({
			creds,
			bucket: "bedlam-media",
			key: "motion/g/x.mp4",
			file,
			contentType: "video/mp4",
			partBytes: 10,
			fetchImpl,
		});
		expect(calls.map((c) => [c.method, new URL(c.url).search, c.size])).toEqual([
			["POST", "?uploads=", 0],
			["PUT", "?partNumber=1&uploadId=u%201", 10],
			["PUT", "?partNumber=2&uploadId=u%201", 10],
			["PUT", "?partNumber=3&uploadId=u%201", 5],
			["POST", "?uploadId=u%201", expect.any(Number)],
		]);
		expect(new URL(calls[0].url).host).toBe("acct.r2.cloudflarestorage.com");
	});

	it("aborts the upload when a part fails", async () => {
		const methods: string[] = [];
		const fetchImpl = async (url: string, init: RequestInit) => {
			methods.push(init.method ?? "GET");
			if (url.endsWith("?uploads="))
				return new Response("<UploadId>u</UploadId>");
			if (url.includes("partNumber=2")) return new Response("no", { status: 500 });
			return new Response("", { headers: { etag: '"e"' } });
		};
		await expect(
			multipartPut({
				creds,
				bucket: "b",
				key: "k",
				file,
				contentType: "video/mp4",
				partBytes: 10,
				fetchImpl,
			}),
		).rejects.toThrow(/500/);
		expect(methods).toEqual(["POST", "PUT", "PUT", "DELETE"]);
	});
});
