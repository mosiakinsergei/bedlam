/** Small helpers shared by D1 repositories. */

export const nowIso = () => new Date().toISOString();
export const newId = () => crypto.randomUUID();

/**
 * A statement that aborts the surrounding D1 batch (a transaction) unless the
 * SQL condition holds. Pair with `clearGuards` at the end of the batch.
 */
export function guard(db: D1Database, condition: string, ...params: unknown[]) {
	return db
		.prepare(
			`INSERT INTO write_guards (ok) SELECT CASE WHEN ${condition} THEN 1 ELSE 0 END`,
		)
		.bind(...params);
}

export const clearGuards = (db: D1Database) =>
	db.prepare("DELETE FROM write_guards");

export function isGuardFailure(error: unknown): boolean {
	return /CHECK constraint failed: ok = 1/.test(errorText(error));
}

export function isUniqueFailure(error: unknown): boolean {
	return /UNIQUE constraint failed/.test(errorText(error));
}

export function isForeignKeyFailure(error: unknown): boolean {
	return /FOREIGN KEY constraint failed/.test(errorText(error));
}

/**
 * A table or column a migration adds that hasn't run on this database yet
 * (0046's PGM version): reads treat it as absent instead of failing.
 */
export function isMissingSchema(error: unknown): boolean {
	return /no such (table|column)/.test(errorText(error));
}

/** The rows, or none while the migration that adds their table hasn't run. */
export async function unlessMissing<T>(read: () => Promise<T[]>): Promise<T[]> {
	try {
		return await read();
	} catch (error) {
		if (isMissingSchema(error)) return [];
		throw error;
	}
}

function errorText(error: unknown): string {
	if (error instanceof Error) {
		const cause = error.cause instanceof Error ? error.cause.message : "";
		return `${error.message} ${cause}`;
	}
	return String(error);
}

export function parseAliases(value: unknown): string[] {
	if (typeof value !== "string") return [];
	try {
		const parsed = JSON.parse(value);
		return Array.isArray(parsed)
			? parsed.filter((v) => typeof v === "string")
			: [];
	} catch {
		return [];
	}
}

export function cleanAliases(aliases: readonly string[]): string {
	const seen = new Set<string>();
	const out: string[] = [];
	for (const alias of aliases) {
		const trimmed = alias.trim().replace(/\s+/g, " ");
		const key = trimmed.toLowerCase();
		if (trimmed && !seen.has(key)) {
			seen.add(key);
			out.push(trimmed);
		}
	}
	return JSON.stringify(out);
}

/** D1 limits bound parameters per statement; keep IN lists small. */
export function placeholders(count: number) {
	return Array.from({ length: count }, () => "?").join(", ");
}
