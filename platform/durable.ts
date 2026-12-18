/**
 * Durable Objects on one Node process: one instance per name, storage and
 * alarms kept in the app's SQLite so a restart picks the queues up again.
 */
import type { NodeD1Database } from "./d1";
import type { DurableObject, DurableState } from "./base";
import { waitUntil } from "./base";

type Ctor<E> = new (ctx: DurableState, env: E) => DurableObject<E>;

export function ensureDurableTables(d1: NodeD1Database) {
	d1.sqlite.exec(`CREATE TABLE IF NOT EXISTS _node_do_storage (
		ns TEXT NOT NULL, name TEXT NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL,
		PRIMARY KEY (ns, name, key));
	CREATE TABLE IF NOT EXISTS _node_do_alarms (
		ns TEXT NOT NULL, name TEXT NOT NULL, at INTEGER NOT NULL,
		PRIMARY KEY (ns, name));`);
}

export class DurableNamespace<E, T extends DurableObject<E>> {
	private instances = new Map<string, Instance<E, T>>();
	constructor(
		readonly ns: string,
		private readonly cls: Ctor<E>,
		private readonly env: E,
		private readonly d1: NodeD1Database,
	) {}

	getByName(name: string): T {
		let inst = this.instances.get(name);
		if (!inst) {
			inst = new Instance<E, T>(this.ns, name, this.cls, this.env, this.d1);
			this.instances.set(name, inst);
		}
		return inst.object;
	}

	idFromName(name: string) {
		return { name, toString: () => name };
	}

	get(id: { name: string }): T {
		return this.getByName(id.name);
	}

	/** Re-arms alarms saved before a restart. */
	restore() {
		const rows = this.d1.sqlite
			.prepare("SELECT name FROM _node_do_alarms WHERE ns = ?")
			.all(this.ns) as { name: string }[];
		for (const r of rows) {
			this.getByName(r.name);
			this.instances.get(r.name)?.armFromStore();
		}
	}
}

class Instance<E, T extends DurableObject<E>> {
	readonly object: T;
	private timer: NodeJS.Timeout | null = null;
	private running = false;
	private rerun = false;

	constructor(
		private readonly ns: string,
		private readonly name: string,
		cls: Ctor<E>,
		env: E,
		private readonly d1: NodeD1Database,
	) {
		const db = d1.sqlite;
		const self = this;
		const state: DurableState = {
			id: { name, toString: () => name },
			waitUntil,
			blockConcurrencyWhile: (fn) => fn(),
			storage: {
				async get<V>(key: string) {
					const row = db
						.prepare("SELECT value FROM _node_do_storage WHERE ns = ? AND name = ? AND key = ?")
						.get(ns, name, key) as { value: string } | undefined;
					return row ? (JSON.parse(row.value) as V) : undefined;
				},
				async put(key: string | Record<string, unknown>, value?: unknown) {
					const entries = typeof key === "string" ? [[key, value] as const] : Object.entries(key);
					const s = db.prepare(
						"INSERT INTO _node_do_storage (ns, name, key, value) VALUES (?, ?, ?, ?) ON CONFLICT (ns, name, key) DO UPDATE SET value = excluded.value",
					);
					for (const [k, v] of entries) s.run(ns, name, k, JSON.stringify(v ?? null));
				},
				async delete(key: string | string[]) {
					const keys = Array.isArray(key) ? key : [key];
					let n = 0;
					const s = db.prepare("DELETE FROM _node_do_storage WHERE ns = ? AND name = ? AND key = ?");
					for (const k of keys) n += Number(s.run(ns, name, k).changes);
					return Array.isArray(key) ? n : n > 0;
				},
				async getAlarm() {
					const row = db
						.prepare("SELECT at FROM _node_do_alarms WHERE ns = ? AND name = ?")
						.get(ns, name) as { at: number } | undefined;
					return row ? Number(row.at) : null;
				},
				async setAlarm(at: number | Date) {
					const t = typeof at === "number" ? at : at.getTime();
					db.prepare(
						"INSERT INTO _node_do_alarms (ns, name, at) VALUES (?, ?, ?) ON CONFLICT (ns, name) DO UPDATE SET at = excluded.at",
					).run(ns, name, t);
					self.arm(t);
				},
				async deleteAlarm() {
					db.prepare("DELETE FROM _node_do_alarms WHERE ns = ? AND name = ?").run(ns, name);
					if (self.timer) clearTimeout(self.timer);
					self.timer = null;
				},
			},
		};
		this.object = new cls(state, env) as T;
	}

	armFromStore() {
		const row = this.d1.sqlite
			.prepare("SELECT at FROM _node_do_alarms WHERE ns = ? AND name = ?")
			.get(this.ns, this.name) as { at: number } | undefined;
		if (row) this.arm(Number(row.at));
	}

	private arm(at: number) {
		if (this.timer) clearTimeout(this.timer);
		if (this.running) {
			this.rerun = true;
			return;
		}
		const delay = Math.max(0, Math.min(at - Date.now(), 2_147_000_000));
		this.timer = setTimeout(() => void this.fire(), delay);
	}

	private async fire() {
		this.timer = null;
		const row = this.d1.sqlite
			.prepare("SELECT at FROM _node_do_alarms WHERE ns = ? AND name = ?")
			.get(this.ns, this.name) as { at: number } | undefined;
		if (!row) return;
		if (Number(row.at) > Date.now() + 5) {
			this.arm(Number(row.at));
			return;
		}
		// The alarm is consumed before it runs; the handler sets the next one.
		this.d1.sqlite
			.prepare("DELETE FROM _node_do_alarms WHERE ns = ? AND name = ? AND at = ?")
			.run(this.ns, this.name, row.at);
		this.running = true;
		this.rerun = false;
		try {
			const alarm = (this.object as unknown as { alarm?: () => Promise<void> }).alarm;
			if (alarm) await alarm.call(this.object);
		} catch (error) {
			console.error(`alarm ${this.ns}/${this.name} failed`, error);
			const retry = Date.now() + 10_000;
			this.d1.sqlite
				.prepare(
					"INSERT INTO _node_do_alarms (ns, name, at) VALUES (?, ?, ?) ON CONFLICT (ns, name) DO NOTHING",
				)
				.run(this.ns, this.name, retry);
		} finally {
			this.running = false;
		}
		if (this.rerun || !this.timer) this.armFromStore();
	}
}
