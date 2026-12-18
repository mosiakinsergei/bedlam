import { describe, expect, it, vi } from "vitest";
import { createTestBucket } from "../../../test/d1";

// media.server reads shared headers from the auth module, which loads Worker bindings.
vi.mock("cloudflare:workers", () => ({ env: {} }));

import { parseByteRange, serveObject } from "./media.server";

describe("parseByteRange", () => {
	it("parses single byte ranges", () => {
		expect(parseByteRange("bytes=0-99", 1000)).toEqual({
			offset: 0,
			length: 100,
		});
		expect(parseByteRange("bytes=900-", 1000)).toEqual({
			offset: 900,
			length: 100,
		});
		expect(parseByteRange("bytes=-100", 1000)).toEqual({
			offset: 900,
			length: 100,
		});
		expect(parseByteRange("bytes=990-5000", 1000)).toEqual({
			offset: 990,
			length: 10,
		});
	});

	it("serves the whole object for absent or unsupported ranges", () => {
		expect(parseByteRange(null, 1000)).toBeNull();
		expect(parseByteRange("bytes=0-1,5-6", 1000)).toBeNull();
		expect(parseByteRange("items=0-1", 1000)).toBeNull();
		expect(parseByteRange("bytes=50-10", 1000)).toBeNull();
	});

	it("flags ranges past the end", () => {
		expect(parseByteRange("bytes=1000-", 1000)).toBe("unsatisfiable");
		expect(parseByteRange("bytes=-0", 1000)).toBe("unsatisfiable");
	});
});

describe("serveObject ranges", () => {
	const opts = {
		contentType: "video/mp4",
		filename: "clip.mp4",
		disposition: "inline" as const,
	};

	it("answers a range request with 206 and the slice", async () => {
		const bucket = createTestBucket();
		await bucket.put("k", new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]));
		const response = await serveObject(
			bucket,
			"k",
			opts,
			new Request("https://x/", { headers: { Range: "bytes=2-4" } }),
		);
		expect(response.status).toBe(206);
		expect(response.headers.get("Content-Range")).toBe("bytes 2-4/10");
		expect(response.headers.get("Content-Length")).toBe("3");
		expect([...new Uint8Array(await response.arrayBuffer())]).toEqual([
			2, 3, 4,
		]);
	});

	it("returns 416 past the end and the whole file without a range", async () => {
		const bucket = createTestBucket();
		await bucket.put("k", new Uint8Array([0, 1, 2]));
		const past = await serveObject(
			bucket,
			"k",
			opts,
			new Request("https://x/", { headers: { Range: "bytes=5-" } }),
		);
		expect(past.status).toBe(416);
		const whole = await serveObject(
			bucket,
			"k",
			opts,
			new Request("https://x/"),
		);
		expect(whole.status).toBe(200);
		expect(whole.headers.get("Accept-Ranges")).toBe("bytes");
		expect(whole.headers.get("X-Content-Type-Options")).toBe("nosniff");
	});
});
