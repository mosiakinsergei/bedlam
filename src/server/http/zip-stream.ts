/**
 * A streaming ZIP writer for "Download all assets": files are stored as they
 * are (images and video are compressed already), read from R2 one after the
 * other and written straight to the response, so a game of several GB never
 * has to fit in the Worker's memory. ZIP64 records are added only where a
 * size or offset needs them, so games over 4 GB work too (fflate's Zip has
 * no ZIP64).
 *
 * Every size is known before the first byte (from the objects themselves),
 * so the archive's exact length is known up front and the browser can show
 * real progress. The only per-byte work is the CRC-32 each entry needs.
 */

const MAX32 = 0xffff_ffff;
const MAX16 = 0xffff;
/** UTF-8 names (bit 11) and a data descriptor after the data (bit 3). */
const FLAGS = 0x0808;
const VERSION_ZIP64 = 45;
const VERSION_DEFAULT = 20;
/** Unix, so the external attributes below are read as file modes. */
const MADE_BY = (3 << 8) | VERSION_ZIP64;
const FILE_MODE = 0o100644;

export interface ZipEntryInput {
	/** Path inside the archive, folders separated by "/". */
	path: string;
	size: number;
}

export interface ZipPlanEntry extends ZipEntryInput {
	name: Uint8Array;
	/** Offset of the local header. */
	offset: number;
	/** Sizes need 64 bits (in the local extra, descriptor and central record). */
	zip64Size: boolean;
	/** The central record carries the offset in its ZIP64 extra. */
	zip64Offset: boolean;
}

export interface ZipPlan {
	entries: ZipPlanEntry[];
	centralOffset: number;
	centralSize: number;
	/** The end records need ZIP64 (offsets, sizes or the entry count). */
	zip64End: boolean;
	/** Exact length of the whole archive in bytes. */
	totalBytes: number;
}

const encoder = new TextEncoder();

/** Lays the archive out: where every record goes and how long it all is. */
export function planZip(
	inputs: ZipEntryInput[],
	opts: { forceZip64?: boolean } = {},
): ZipPlan {
	const force = opts.forceZip64 === true;
	let offset = 0;
	const entries: ZipPlanEntry[] = inputs.map((input) => {
		if (!Number.isSafeInteger(input.size) || input.size < 0)
			throw new Error(`Bad size for ${input.path}`);
		const name = encoder.encode(input.path);
		if (name.byteLength > MAX16) throw new Error("Name too long");
		const zip64Size = force || input.size >= MAX32;
		const entry: ZipPlanEntry = {
			...input,
			name,
			offset,
			zip64Size,
			zip64Offset: force || offset >= MAX32,
		};
		offset += localHeaderLength(entry) + input.size + descriptorLength(entry);
		return entry;
	});
	const centralOffset = offset;
	const centralSize = entries.reduce((sum, e) => sum + centralLength(e), 0);
	const zip64End =
		force ||
		entries.length >= MAX16 ||
		centralOffset >= MAX32 ||
		centralSize >= MAX32;
	const totalBytes =
		centralOffset + centralSize + (zip64End ? 56 + 20 : 0) + 22;
	return { entries, centralOffset, centralSize, zip64End, totalBytes };
}

const localExtraLength = (e: ZipPlanEntry) => (e.zip64Size ? 20 : 0);
const localHeaderLength = (e: ZipPlanEntry) =>
	30 + e.name.byteLength + localExtraLength(e);
const descriptorLength = (e: ZipPlanEntry) => (e.zip64Size ? 24 : 16);
const centralExtraLength = (e: ZipPlanEntry) => {
	const fields = (e.zip64Size ? 2 : 0) + (e.zip64Offset ? 1 : 0);
	return fields === 0 ? 0 : 4 + 8 * fields;
};
const centralLength = (e: ZipPlanEntry) =>
	46 + e.name.byteLength + centralExtraLength(e);

class Bytes {
	readonly buf: Uint8Array;
	private readonly view: DataView;
	private at = 0;
	constructor(length: number) {
		this.buf = new Uint8Array(length);
		this.view = new DataView(this.buf.buffer);
	}
	u16(v: number) {
		this.view.setUint16(this.at, v, true);
		this.at += 2;
		return this;
	}
	u32(v: number) {
		this.view.setUint32(this.at, v >>> 0, true);
		this.at += 4;
		return this;
	}
	u64(v: number) {
		this.view.setBigUint64(this.at, BigInt(v), true);
		this.at += 8;
		return this;
	}
	bytes(v: Uint8Array) {
		this.buf.set(v, this.at);
		this.at += v.byteLength;
		return this;
	}
}

/** MS-DOS time and date fields (local time is unknown here: UTC). */
function dosDateTime(date: Date) {
	const year = Math.max(1980, date.getUTCFullYear());
	return {
		time:
			(date.getUTCHours() << 11) |
			(date.getUTCMinutes() << 5) |
			Math.floor(date.getUTCSeconds() / 2),
		date:
			((year - 1980) << 9) |
			((date.getUTCMonth() + 1) << 5) |
			date.getUTCDate(),
	};
}

function localHeader(e: ZipPlanEntry, when: { time: number; date: number }) {
	const b = new Bytes(localHeaderLength(e))
		.u32(0x04034b50)
		.u16(e.zip64Size ? VERSION_ZIP64 : VERSION_DEFAULT)
		.u16(FLAGS)
		.u16(0) // stored
		.u16(when.time)
		.u16(when.date)
		.u32(0) // CRC and sizes follow in the data descriptor
		.u32(e.zip64Size ? MAX32 : 0)
		.u32(e.zip64Size ? MAX32 : 0)
		.u16(e.name.byteLength)
		.u16(localExtraLength(e))
		.bytes(e.name);
	if (e.zip64Size) b.u16(0x0001).u16(16).u64(0).u64(0);
	return b.buf;
}

function descriptor(e: ZipPlanEntry, crc: number) {
	const b = new Bytes(descriptorLength(e)).u32(0x08074b50).u32(crc);
	return e.zip64Size
		? b.u64(e.size).u64(e.size).buf
		: b.u32(e.size).u32(e.size).buf;
}

function centralRecord(
	e: ZipPlanEntry,
	crc: number,
	when: { time: number; date: number },
) {
	const b = new Bytes(centralLength(e))
		.u32(0x02014b50)
		.u16(MADE_BY)
		.u16(e.zip64Size || e.zip64Offset ? VERSION_ZIP64 : VERSION_DEFAULT)
		.u16(FLAGS)
		.u16(0)
		.u16(when.time)
		.u16(when.date)
		.u32(crc)
		.u32(e.zip64Size ? MAX32 : e.size)
		.u32(e.zip64Size ? MAX32 : e.size)
		.u16(e.name.byteLength)
		.u16(centralExtraLength(e))
		.u16(0) // comment
		.u16(0) // disk
		.u16(0) // internal attributes
		.u32((FILE_MODE << 16) >>> 0)
		.u32(e.zip64Offset ? MAX32 : e.offset)
		.bytes(e.name);
	if (centralExtraLength(e) > 0) {
		b.u16(0x0001).u16(centralExtraLength(e) - 4);
		if (e.zip64Size) b.u64(e.size).u64(e.size);
		if (e.zip64Offset) b.u64(e.offset);
	}
	return b.buf;
}

function endRecords(plan: ZipPlan) {
	const count = plan.entries.length;
	const b = new Bytes((plan.zip64End ? 56 + 20 : 0) + 22);
	if (plan.zip64End) {
		const zip64EndOffset = plan.centralOffset + plan.centralSize;
		b.u32(0x06064b50)
			.u64(44) // size of the rest of this record
			.u16(MADE_BY)
			.u16(VERSION_ZIP64)
			.u32(0)
			.u32(0)
			.u64(count)
			.u64(count)
			.u64(plan.centralSize)
			.u64(plan.centralOffset);
		b.u32(0x07064b50).u32(0).u64(zip64EndOffset).u32(1);
	}
	b.u32(0x06054b50)
		.u16(0)
		.u16(0)
		.u16(plan.zip64End ? MAX16 : count)
		.u16(plan.zip64End ? MAX16 : count)
		.u32(plan.zip64End ? MAX32 : plan.centralSize)
		.u32(plan.zip64End ? MAX32 : plan.centralOffset)
		.u16(0);
	return b.buf;
}

/**
 * Writes the planned archive. `open` gives each entry's bytes (exactly its
 * planned size); `write` must wait while the reader is behind, which is what
 * keeps memory flat. Throws when a file is missing or not the planned size,
 * since the promised length can then no longer be kept.
 */
export async function writeZip(
	plan: ZipPlan,
	open: (index: number) => Promise<ReadableStream<Uint8Array> | null>,
	write: (chunk: Uint8Array) => Promise<void>,
	now = new Date(),
) {
	const when = dosDateTime(now);
	const crcs: number[] = [];
	for (const [index, entry] of plan.entries.entries()) {
		const body = await open(index);
		if (!body) throw new Error(`Missing file: ${entry.path}`);
		await write(localHeader(entry, when));
		let crc = CRC_START;
		let written = 0;
		const reader = body.getReader();
		for (;;) {
			const { done, value } = await reader.read();
			if (done) break;
			written += value.byteLength;
			if (written > entry.size) {
				await reader.cancel();
				throw new Error(`${entry.path} is larger than recorded`);
			}
			crc = crc32Update(crc, value);
			await write(value);
		}
		if (written !== entry.size)
			throw new Error(`${entry.path} is smaller than recorded`);
		const final = crc32Final(crc);
		crcs.push(final);
		await write(descriptor(entry, final));
	}
	for (const [index, entry] of plan.entries.entries())
		await write(centralRecord(entry, crcs[index], when));
	await write(endRecords(plan));
}

// ---------------------------------------------------------------------------
// CRC-32 (IEEE), slicing by 8: about 1 GB/s in V8, so a 4 GB game costs a few
// seconds of CPU.

const TABLE = (() => {
	const t = new Uint32Array(256 * 8);
	for (let n = 0; n < 256; n++) {
		let c = n;
		for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
		t[n] = c >>> 0;
	}
	for (let n = 0; n < 256; n++)
		for (let k = 1; k < 8; k++) {
			const prev = t[(k - 1) * 256 + n];
			t[k * 256 + n] = (prev >>> 8) ^ t[prev & 0xff];
		}
	return t;
})();

export const CRC_START = 0xffff_ffff;

export function crc32Update(crc: number, data: Uint8Array): number {
	let c = crc >>> 0;
	let i = 0;
	const end8 = data.byteLength - (data.byteLength % 8);
	const t = TABLE;
	while (i < end8) {
		const a =
			(c ^
				(data[i] |
					(data[i + 1] << 8) |
					(data[i + 2] << 16) |
					(data[i + 3] << 24))) >>>
			0;
		const b =
			(data[i + 4] |
				(data[i + 5] << 8) |
				(data[i + 6] << 16) |
				(data[i + 7] << 24)) >>>
			0;
		c =
			t[1792 + (a & 0xff)] ^
			t[1536 + ((a >>> 8) & 0xff)] ^
			t[1280 + ((a >>> 16) & 0xff)] ^
			t[1024 + (a >>> 24)] ^
			t[768 + (b & 0xff)] ^
			t[512 + ((b >>> 8) & 0xff)] ^
			t[256 + ((b >>> 16) & 0xff)] ^
			t[b >>> 24];
		i += 8;
	}
	for (; i < data.byteLength; i++) c = t[(c ^ data[i]) & 0xff] ^ (c >>> 8);
	return c >>> 0;
}

export const crc32Final = (crc: number) => (crc ^ CRC_START) >>> 0;

export const crc32 = (data: Uint8Array) =>
	crc32Final(crc32Update(CRC_START, data));
