/**
 * Stand-in for the `cloudflare:workers` module on Node (aliased in
 * vite.config.ts): the env object, waitUntil and the base classes. The
 * bindings in `env` are filled by platform/install.ts at start-up.
 */
export const env: Record<string, unknown> = {};

const pending = new Set<Promise<unknown>>();

export function waitUntil(work: Promise<unknown>) {
	const p = Promise.resolve(work)
		.catch((error) => console.error("waitUntil task failed", error))
		.finally(() => pending.delete(p));
	pending.add(p);
}

/** Lets shutdown wait for background work. */
export async function drain(timeoutMs: number) {
	await Promise.race([
		Promise.allSettled([...pending]),
		new Promise((r) => setTimeout(r, timeoutMs)),
	]);
}

export interface ExecutionContextLike {
	waitUntil(work: Promise<unknown>): void;
	passThroughOnException(): void;
	props: Record<string, unknown>;
}

export const executionContext: ExecutionContextLike = {
	waitUntil,
	passThroughOnException() {},
	props: {},
};

export class WorkerEntrypoint<E = unknown> {
	protected ctx: ExecutionContextLike;
	protected env: E;
	constructor(ctx: ExecutionContextLike, environment: E) {
		this.ctx = ctx;
		this.env = environment;
	}
}

export interface DurableStorage {
	get<T>(key: string): Promise<T | undefined>;
	put(key: string | Record<string, unknown>, value?: unknown): Promise<void>;
	delete(key: string | string[]): Promise<boolean | number>;
	getAlarm(): Promise<number | null>;
	setAlarm(at: number | Date): Promise<void>;
	deleteAlarm(): Promise<void>;
}

export interface DurableState {
	storage: DurableStorage;
	id: { name: string; toString(): string };
	waitUntil(work: Promise<unknown>): void;
	blockConcurrencyWhile<T>(fn: () => Promise<T>): Promise<T>;
}

export class DurableObject<E = unknown> {
	protected ctx: DurableState;
	protected env: E;
	constructor(ctx: DurableState, environment: E) {
		this.ctx = ctx;
		this.env = environment;
	}
}
