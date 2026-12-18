import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { crc32 as nodeCrc32 } from "node:zlib";
import { unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { crc32, planZip, writeZip } from "./zip-stream";

function bytes(n: number, seed: number) {
	const out = new Uint8Array(n);
	for (let i = 0; i < n; i++) out[i] = (i * 31 + seed * 7) & 0xff;
	return out;
}

function streamOf(data: Uint8Array, chunk = 1000) {
	return new ReadableStream<Uint8Array>({
		start(controller) {
			for (let i = 0; i < data.byteLength; i += chunk)
				controller.enqueue(data.subarray(i, i + chunk));
			controller.close();
		},
	});
}

async function build(
	files: { path: string; data: Uint8Array }[],
	opts: { forceZip64?: boolean } = {},
) {
	const plan = planZip(
		files.map((f) => ({ path: f.path, size: f.data.byteLength })),
		opts,
	);
	const chunks: Uint8Array[] = [];
	await writeZip(
		plan,
		async (i) => streamOf(files[i].data),
		async (c) => {
			chunks.push(c.slice());
		},
	);
	const out = new Uint8Array(chunks.reduce((s, c) => s + c.byteLength, 0));
	let at = 0;
	for (const c of chunks) {
		out.set(c, at);
		at += c.byteLength;
	}
	return { plan, zip: out };
}

const files = [
	{ path: "logo/logo.png", data: bytes(5000, 1) },
	{ path: "slot/symbols/wild.png", data: bytes(12345, 2) },
	{ path: "sources/Überblick game guide.pdf", data: bytes(7, 3) },
	{ path: "gameplay/portrait/empty.mp4", data: new Uint8Array(0) },
];

describe("crc32", () => {
	it("matches zlib for every tail length", () => {
		for (let n = 0; n < 40; n++) {
			const data = bytes(n * 37, n);
			expect(crc32(data)).toBe(nodeCrc32(data));
		}
	});
});

describe("streaming ZIP", () => {
	it("writes exactly the planned length and unzips to the originals", async () => {
		const { plan, zip } = await build(files);
		expect(zip.byteLength).toBe(plan.totalBytes);
		expect(plan.zip64End).toBe(false);
		const out = unzipSync(zip);
		for (const f of files) expect(out[f.path]).toEqual(f.data);
	});

	it("writes ZIP64 records that standard tools read", async () => {
		const { plan, zip } = await build(files, { forceZip64: true });
		expect(zip.byteLength).toBe(plan.totalBytes);
		expect(plan.zip64End).toBe(true);
		const dir = mkdtempSync(join(tmpdir(), "zip64-"));
		const file = join(dir, "a.zip");
		writeFileSync(file, zip);
		let python: string;
		try {
			python = execFileSync(
				"python3",
				[
					"-c",
					"import sys,zipfile,hashlib\nz=zipfile.ZipFile(sys.argv[1])\nassert z.testzip() is None\nfor i in z.infolist(): print(i.filename, i.file_size, hashlib.sha256(z.read(i)).hexdigest())",
					file,
				],
				{ encoding: "utf8" },
			);
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
			throw error;
		}
		const { createHash } = await import("node:crypto");
		expect(python.trim().split("\n")).toEqual(
			files.map(
				(f) =>
					`${f.path} ${f.data.byteLength} ${createHash("sha256").update(f.data).digest("hex")}`,
			),
		);
	});

	it("plans ZIP64 only past 4 GiB", () => {
		const plan = planZip([
			{ path: "a.mp4", size: 3 * 1024 ** 3 },
			{ path: "b.mp4", size: 2 * 1024 ** 3 },
			{ path: "c.mp4", size: 5 * 1024 ** 3 },
		]);
		expect(plan.entries.map((e) => [e.zip64Size, e.zip64Offset])).toEqual([
			[false, false],
			[false, false],
			[true, true],
		]);
		expect(plan.zip64End).toBe(true);
		expect(plan.totalBytes).toBeGreaterThan(10 * 1024 ** 3);
	});

	it("refuses a file that isn't its recorded size", async () => {
		const plan = planZip([{ path: "a.png", size: 10 }]);
		await expect(
			writeZip(
				plan,
				async () => streamOf(bytes(11, 1)),
				async () => {},
			),
		).rejects.toThrow(/larger/);
		await expect(
			writeZip(
				plan,
				async () => streamOf(bytes(9, 1)),
				async () => {},
			),
		).rejects.toThrow(/smaller/);
		await expect(
			writeZip(
				plan,
				async () => null,
				async () => {},
			),
		).rejects.toThrow(/Missing/);
	});

	it("computes CRC-32 fast enough for multi-GB games", () => {
		const data = bytes(64 * 1024 * 1024, 9);
		const start = performance.now();
		crc32(data);
		const ms = performance.now() - start;
		// Logged for the record; a loose bound keeps CI machines happy.
		console.log(
			`crc32: ${((64 / ms) * 1000).toFixed(0)} MB/s (${ms.toFixed(0)} ms for 64 MB)`,
		);
		expect(ms).toBeLessThan(2000);
	});
});
