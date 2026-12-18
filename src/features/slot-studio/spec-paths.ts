/**
 * The slot builder's settings read and write the spec by path ("timing.hold")
 * and take each number's range from the scene schema. Pure.
 */
import { type SceneSpec, sceneSpec } from "#/render/built-slot/schema";

// Paths into the spec, read and written by value.
export type Path = string;

export function get(spec: SceneSpec, path: Path): unknown {
	return path
		.split(".")
		.reduce<unknown>(
			(o, k) => (o as Record<string, unknown> | null)?.[k],
			spec,
		);
}

export function set(spec: SceneSpec, path: Path, value: unknown): SceneSpec {
	const next = structuredClone(spec);
	const keys = path.split(".");
	const last = keys.pop() as string;
	const parent = keys.reduce<Record<string, unknown>>(
		(o, k) => o[k] as Record<string, unknown>,
		next as unknown as Record<string, unknown>,
	);
	parent[last] = value;
	return next;
}

/** The schema's min and max for a number at this path. */
export function rangeOf(path: Path): { min: number; max: number } {
	// biome-ignore lint/suspicious/noExplicitAny: walking zod's shapes by key
	let node: any = sceneSpec;
	for (const key of path.split(".")) {
		while (node?.unwrap && !node.shape) node = node.unwrap();
		node = node?.shape?.[key];
	}
	while (node?.unwrap && node.minValue === undefined) node = node.unwrap();
	return { min: node?.minValue ?? 0, max: node?.maxValue ?? 1 };
}
