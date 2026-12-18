/**
 * Stand-in for `@cloudflare/containers` on Node: each named container is a
 * render or preview server reached over HTTP (Railway private networking),
 * mapped by platform/install.ts.
 */
export class Container<E = unknown> {
	defaultPort = 8080;
	sleepAfter = "10m";
	enableInternet = true;
	constructor(
		protected ctx?: unknown,
		protected env?: E,
	) {}
}

export interface ContainerPool {
	/** The base URL (no trailing slash) of the named container, or null. */
	resolve(name: string): string | null;
	label: string;
}

export function getContainer(pool: unknown, name: string) {
	const p = pool as ContainerPool;
	const base = p.resolve(name);
	return {
		async fetch(input: string | Request, init?: RequestInit): Promise<Response> {
			if (!base)
				return new Response(`No ${p.label} server for "${name}"`, { status: 503 });
			const src = typeof input === "string" ? new URL(input) : new URL(input.url);
			const url = `${base}${src.pathname}${src.search}`;
			const options: RequestInit & { duplex?: "half" } = { ...(init ?? {}) };
			if (typeof input !== "string") {
				options.method ??= input.method;
				options.headers ??= input.headers;
				if (!options.body && input.body) options.body = input.body;
			}
			if (options.body instanceof ReadableStream) options.duplex = "half";
			try {
				return await fetch(url, options);
			} catch (error) {
				console.error(`${p.label} ${name} unreachable`, error instanceof Error ? error.message : error);
				return new Response(`${p.label} server unreachable`, { status: 503 });
			}
		},
		/** Can't restart a Railway service from here; a no-op. */
		async destroy() {},
		async stop() {},
		async start() {},
	};
}
