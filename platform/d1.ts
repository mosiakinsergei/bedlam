/**
 * D1Database on Node's built-in SQLite (node:sqlite), for running Bedlam
 * outside Cloudflare (Railway). Mirrors the parts of the D1 API the app uses:
 * prepare/bind/first/all/run/raw, batch (one transaction) and exec.
 */
import { DatabaseSync, type StatementSync } from "node:sqlite";

type Value = null | number | bigint | string | Uint8Array;

function toSqlite(v: unknown): Value {
	if (v === undefined)
		throw new Error("D1_TYPE_ERROR: Type 'undefined' not supported for value 'undefined'");
	if (v === null) return null;
	if (typeof v === "boolean") return v ? 1 : 0;
	if (typeof v === "number" || typeof v === "bigint" || typeof v === "string") return v;
	if (v instanceof Uint8Array) return v;
	if (v instanceof ArrayBuffer) return new Uint8Array(v);
	if (ArrayBuffer.isView(v)) return new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
	if (Array.isArray(v) && v.every((n) => typeof n === "number")) return Uint8Array.from(v);
	return String(v);
}

/** D1 returns BLOBs as arrays of numbers. */
function fromRow(row: Record<string, unknown>) {
	const out: Record<string, unknown> = {};
	for (const [k, v] of Object.entries(row))
		out[k] = v instanceof Uint8Array ? Array.from(v) : v;
	return out;
}

function d1Error(error: unknown): Error {
	const message = error instanceof Error ? error.message : String(error);
	const wrapped = new Error(`D1_ERROR: ${message}`);
	(wrapped as { cause?: unknown }).cause = error;
	return wrapped;
}

export class NodeD1Database {
	readonly sqlite: DatabaseSync;
	private cache = new Map<string, StatementSync>();
	private inBatch = false;

	constructor(path: string) {
		this.sqlite = new DatabaseSync(path);
		this.sqlite.exec("PRAGMA journal_mode = WAL");
		this.sqlite.exec("PRAGMA busy_timeout = 5000");
		this.sqlite.exec("PRAGMA foreign_keys = ON");
		this.sqlite.exec("PRAGMA synchronous = NORMAL");
	}

	statement(sql: string): StatementSync {
		let s = this.cache.get(sql);
		if (!s) {
			s = this.sqlite.prepare(sql);
			if (this.cache.size > 2000) this.cache.clear();
			this.cache.set(sql, s);
		}
		return s;
	}

	prepare(sql: string) {
		return new NodeD1PreparedStatement(this, sql, []);
	}

	async batch(statements: NodeD1PreparedStatement[]) {
		if (this.inBatch) return statements.map((s) => s.execute());
		this.inBatch = true;
		this.sqlite.exec("BEGIN IMMEDIATE");
		try {
			const results = statements.map((s) => s.execute());
			this.sqlite.exec("COMMIT");
			return results;
		} catch (error) {
			try {
				this.sqlite.exec("ROLLBACK");
			} catch {}
			throw error instanceof Error && error.message.startsWith("D1_") ? error : d1Error(error);
		} finally {
			this.inBatch = false;
		}
	}

	async exec(sql: string) {
		const started = performance.now();
		try {
			this.sqlite.exec(sql);
		} catch (error) {
			throw d1Error(error);
		}
		const count = sql.split(";").filter((s) => s.trim()).length;
		return { count, duration: performance.now() - started };
	}

	withSession() {
		return this;
	}

	async dump(): Promise<ArrayBuffer> {
		throw new Error("dump is not supported");
	}
}

export class NodeD1PreparedStatement {
	constructor(
		private readonly d1: NodeD1Database,
		readonly sql: string,
		private readonly params: Value[],
	) {}

	bind(...values: unknown[]) {
		return new NodeD1PreparedStatement(this.d1, this.sql, values.map(toSqlite));
	}

	/** Runs the statement; rows when it returns any, plus the D1 meta. */
	execute() {
		const started = performance.now();
		let rows: Record<string, unknown>[] = [];
		let changes = 0;
		let lastRowId = 0;
		try {
			const s = this.d1.statement(this.sql);
			const returnsRows = s.columns().length > 0;
			if (returnsRows) {
				rows = (s.all(...this.params) as Record<string, unknown>[]).map(fromRow);
				const info = this.d1.statement("SELECT changes() AS c, last_insert_rowid() AS r").get() as {
					c: number;
					r: number;
				};
				if (!/^\s*(select|with|pragma)\b/i.test(this.sql) || /\breturning\b/i.test(this.sql)) {
					changes = Number(info.c);
					lastRowId = Number(info.r);
				}
			} else {
				const info = s.run(...this.params);
				changes = Number(info.changes);
				lastRowId = Number(info.lastInsertRowid);
			}
		} catch (error) {
			throw d1Error(error);
		}
		const duration = performance.now() - started;
		return {
			success: true as const,
			results: rows,
			meta: {
				duration,
				changes,
				last_row_id: lastRowId,
				changed_db: changes > 0,
				size_after: 0,
				rows_read: rows.length,
				rows_written: changes,
				served_by: "node-sqlite",
			},
		};
	}

	async run() {
		return this.execute();
	}

	async all() {
		return this.execute();
	}

	async first(column?: string) {
		const { results } = this.execute();
		const row = results[0];
		if (!row) return null;
		if (column === undefined) return row;
		if (!(column in row)) throw new Error(`D1_COLUMN_NOTFOUND: Column not found (${column})`);
		return row[column] ?? null;
	}

	async raw(options?: { columnNames?: boolean }) {
		const s = this.d1.statement(this.sql);
		let rows: unknown[][];
		try {
			const names = s.columns().map((c) => c.name);
			const objects = (s.all(...this.params) as Record<string, unknown>[]).map(fromRow);
			rows = objects.map((o) => names.map((n) => o[n]));
			if (options?.columnNames) return [names, ...rows];
		} catch (error) {
			throw d1Error(error);
		}
		return rows;
	}
}
