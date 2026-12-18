import { describe, expect, it } from "vitest";
import { createTestBucket } from "../../../test/d1";
import { upload } from "./fal.server";

const MB = 1024 * 1024;
/** Byte-wise, without a deep diff of megabytes. */
const same = (a: Uint8Array, b: Uint8Array) =>
	Buffer.from(a).equals(Buffer.from(b));

/**
 * fal storage as its own client uses it: one PUT for a small file, or
 * numbered part PUTs answering their etag, then "complete".
 */
function storage(opts: { failPart?: number; failTimes?: number } = {}) {
	const singles: { contentType: string | null; bytes: Uint8Array }[] = [];
	const parts = new Map<number, Uint8Array>();
	let completed: { partNumber: number; etag: string }[] | null = null;
	let failed = 0;
	const fetcher = (async (url: string, init?: RequestInit) => {
		if (url.includes("/storage/upload/initiate-multipart?"))
			return Response.json({
				upload_url: "https://upload.fal.media/multi/abc?token=t",
				file_url: "https://v3.fal.media/files/big",
			});
		if (url.includes("/storage/upload/initiate?"))
			return Response.json({
				upload_url: "https://upload.fal.media/1",
				file_url: "https://v3.fal.media/files/1",
			});
		const bytes = new Uint8Array(await new Request(url, init).arrayBuffer());
		const part = /\/multi\/abc\/(\d+)\?token=t$/.exec(url);
		if (part) {
			const n = Number(part[1]);
			if (n === opts.failPart && failed < (opts.failTimes ?? 1)) {
				failed++;
				return new Response(null, { status: 500 });
			}
			parts.set(n, bytes);
			return Response.json({ partNumber: n, etag: `e${n}` });
		}
		if (url === "https://upload.fal.media/multi/abc/complete?token=t") {
			completed = JSON.parse(new TextDecoder().decode(bytes)).parts;
			return Response.json({});
		}
		singles.push({
			contentType: new Headers(init?.headers).get("content-type"),
			bytes,
		});
		return new Response(null);
	}) as typeof fetch;
	return {
		fetcher,
		singles,
		parts,
		completed: () => completed,
		/** The parts joined in order. */
		joined: () => {
			const list = [...parts.entries()].sort((a, b) => a[0] - b[0]);
			const out = new Uint8Array(list.reduce((n, [, p]) => n + p.length, 0));
			let at = 0;
			for (const [, p] of list) {
				out.set(p, at);
				at += p.length;
			}
			return out;
		},
	};
}

async function stored(size: number) {
	const bucket = createTestBucket();
	const video = new Uint8Array(size).map((_, i) => i % 251);
	await bucket.put("motion/v.mov", video);
	const object = await bucket.get("motion/v.mov");
	if (!object) throw new Error("missing");
	return { object, video };
}

describe("fal uploads", () => {
	it("send a large stored video in 10 MB parts, then complete it", async () => {
		const { object, video } = await stored(25 * MB + 7);
		const fal = storage();
		await expect(
			upload("key", object, "video/quicktime", "gameplay.mp4", fal.fetcher),
		).resolves.toBe("https://v3.fal.media/files/big");
		expect([...fal.parts.keys()]).toEqual([1, 2, 3]);
		expect(fal.parts.get(1)?.length).toBe(10 * MB);
		expect(fal.parts.get(3)?.length).toBe(5 * MB + 7);
		expect(same(fal.joined(), video)).toBe(true);
		expect(fal.completed()).toEqual([
			{ partNumber: 1, etag: "e1" },
			{ partNumber: 2, etag: "e2" },
			{ partNumber: 3, etag: "e3" },
		]);
		expect(fal.singles).toEqual([]);
	});

	it("try a failed part again, and say so when it keeps failing", async () => {
		const { object, video } = await stored(12 * MB);
		const retried = storage({ failPart: 2, failTimes: 2 });
		await upload("key", object, "video/mp4", "a.mp4", retried.fetcher);
		expect(same(retried.joined(), video)).toBe(true);

		const again = await stored(12 * MB);
		const broken = storage({ failPart: 2, failTimes: 3 });
		await expect(
			upload("key", again.object, "video/mp4", "a.mp4", broken.fetcher),
		).rejects.toThrow("Uploading to fal.ai failed at part 2 (500).");
		expect(broken.completed()).toBeNull();
	});

	it("send a small stored file in one request", async () => {
		const { object, video } = await stored(300_000);
		const fal = storage();
		await expect(
			upload("key", object, "video/mp4", "clip.mp4", fal.fetcher),
		).resolves.toBe("https://v3.fal.media/files/1");
		expect(fal.singles).toHaveLength(1);
		expect(fal.singles[0].contentType).toBe("video/mp4");
		expect(same(fal.singles[0].bytes, video)).toBe(true);
	});

	it("still send bytes already in memory", async () => {
		const fal = storage();
		await upload(
			"key",
			new Uint8Array([1, 2, 3]).buffer,
			"image/png",
			"a.png",
			fal.fetcher,
		);
		expect(fal.singles[0].bytes).toEqual(new Uint8Array([1, 2, 3]));
	});
});
