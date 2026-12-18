import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";

/**
 * Minimal D1Database-compatible adapter over node:sqlite for repository tests.
 * Implements the subset Bedlam uses: prepare/bind/first/all/run/raw and an
 * atomic batch() that rolls back every statement when one fails.
 */
class TestStatement {
	constructor(
		private readonly db: DatabaseSync,
		readonly sql: string,
		readonly params: SQLInputValue[] = [],
	) {}

	bind(...values: unknown[]) {
		return new TestStatement(
			this.db,
			this.sql,
			values.map((v) =>
				v === undefined ? null : typeof v === "boolean" ? Number(v) : v,
			) as SQLInputValue[],
		);
	}

	async first<T>(column?: string): Promise<T | null> {
		const row = this.db.prepare(this.sql).get(...this.params) as
			| Record<string, unknown>
			| undefined;
		if (!row) return null;
		return (column ? row[column] : { ...row }) as T;
	}

	async all<T>() {
		return this.execAll<T>();
	}

	execAll<T>() {
		const stmt = this.db.prepare(this.sql);
		if (/^\s*(select|with)\b/i.test(this.sql) || /\breturning\b/i.test(this.sql)) {
			const rows = stmt.all(...this.params).map((r) => ({ ...r })) as T[];
			return { success: true, results: rows, meta: { changes: 0 } };
		}
		const info = stmt.run(...this.params);
		return {
			success: true,
			results: [] as T[],
			meta: {
				changes: Number(info.changes),
				last_row_id: Number(info.lastInsertRowid),
			},
		};
	}

	async run() {
		return this.execAll();
	}

	async raw<T>() {
		const rows = this.db.prepare(this.sql).all(...this.params);
		return rows.map((r) => Object.values(r)) as T[];
	}
}

/** Applies every migration, or only those sorting before `opts.before`. */
export function createTestD1(opts: { before?: string } = {}) {
	const db = new DatabaseSync(":memory:");
	db.exec("PRAGMA foreign_keys = ON;");
	const dir = join(import.meta.dirname, "..", "migrations");
	const files = readdirSync(dir)
		.filter((f) => f.endsWith(".sql"))
		.filter((f) => !opts.before || f < opts.before)
		.sort();
	for (const file of files) {
		db.exec(readFileSync(join(dir, file), "utf8"));
	}
	const d1 = {
		prepare: (sql: string) => new TestStatement(db, sql),
		async batch(statements: TestStatement[]) {
			db.exec("BEGIN");
			try {
				const results = statements.map((s) => s.execAll());
				db.exec("COMMIT");
				return results;
			} catch (error) {
				db.exec("ROLLBACK");
				throw error;
			}
		},
		async exec(sql: string) {
			db.exec(sql);
			return { count: 0, duration: 0 };
		},
	};
	return d1 as unknown as D1Database;
}

/** In-memory R2 stand-in with optional injected failures. */
export function createTestBucket() {
	const objects = new Map<
		string,
		{ body: Uint8Array; httpMetadata?: R2HTTPMetadata; customMetadata?: Record<string, string> }
	>();
	const failures = { put: false, delete: false };
	const uploads = new Map<
		string,
		{ key: string; parts: Map<number, { etag: string; body: Uint8Array }> }
	>();
	const bucket = {
		objects,
		uploads,
		failures,
		async put(
			key: string,
			value: ArrayBuffer | Uint8Array | string,
			options?: R2PutOptions,
		) {
			if (failures.put) throw new Error("injected R2 put failure");
			const body =
				typeof value === "string"
					? new TextEncoder().encode(value)
					: new Uint8Array(value instanceof ArrayBuffer ? value : value.buffer.slice(0));
			objects.set(key, {
				body,
				httpMetadata: options?.httpMetadata as R2HTTPMetadata,
				customMetadata: options?.customMetadata,
			});
			return { key, size: body.byteLength };
		},
		async get(key: string, options?: { range?: { offset: number; length: number } }) {
			const o = objects.get(key);
			if (!o) return null;
			const body = options?.range
				? o.body.slice(options.range.offset, options.range.offset + options.range.length)
				: o.body;
			return {
				key,
				size: o.body.byteLength,
				httpMetadata: o.httpMetadata,
				body: new Response(body as unknown as BodyInit).body,
				async arrayBuffer() {
					return body.buffer;
				},
			};
		},
		async head(key: string) {
			const o = objects.get(key);
			return o ? { key, size: o.body.byteLength } : null;
		},
		async createMultipartUpload(key: string) {
			const uploadId = `mpu-${uploads.size + 1}-${key}`;
			uploads.set(uploadId, { key, parts: new Map() });
			return { key, uploadId };
		},
		resumeMultipartUpload(key: string, uploadId: string) {
			return {
				key,
				uploadId,
				async uploadPart(partNumber: number, value: Uint8Array) {
					if (failures.put) throw new Error("injected R2 part failure");
					const upload = uploads.get(uploadId);
					if (!upload || upload.key !== key) throw new Error("no such upload");
					const etag = `etag-${partNumber}-${value.byteLength}`;
					upload.parts.set(partNumber, { etag, body: new Uint8Array(value) });
					return { partNumber, etag };
				},
				async complete(parts: { partNumber: number; etag: string }[]) {
					const upload = uploads.get(uploadId);
					if (!upload) throw new Error("no such upload");
					const chunks = parts.map((p) => {
						const stored = upload.parts.get(p.partNumber);
						if (!stored || stored.etag !== p.etag) throw new Error("bad part");
						return stored.body;
					});
					const body = new Uint8Array(chunks.reduce((n, c) => n + c.byteLength, 0));
					let at = 0;
					for (const c of chunks) {
						body.set(c, at);
						at += c.byteLength;
					}
					objects.set(key, { body });
					uploads.delete(uploadId);
					return { key, size: body.byteLength };
				},
				async abort() {
					if (!uploads.delete(uploadId)) throw new Error("no such upload");
				},
			};
		},
		async delete(keys: string | string[]) {
			if (failures.delete) throw new Error("injected R2 delete failure");
			for (const k of Array.isArray(keys) ? keys : [keys]) objects.delete(k);
		},
	};
	return bucket as unknown as R2Bucket & {
		objects: typeof objects;
		failures: typeof failures;
		uploads: typeof uploads;
	};
}
