import {
	type LibraryFiles,
	type ManifestBody,
	manifestBody,
	manifestProblems,
} from "#/features/manifest/schema";
import { CONFLICT_MESSAGE, fail, ok, type Result } from "#/lib/result";
import { bundledProposal } from "../manifests/proposals.server";
import {
	materializeManifest,
	syncFromManifest,
} from "./asset-descriptions.server";
import {
	type AssetRow,
	type MotionFileRow,
	toAssetView,
	toMotionFileView,
} from "./content.server";
import {
	clearGuards,
	guard,
	isGuardFailure,
	isUniqueFailure,
	newId,
	nowIso,
} from "./util.server";

/**
 * Versioned game manifests for the ad-automation pilot. A draft can be
 * edited; approving it retires the previous approved version in the same
 * batch. Every write validates the whole body against the schema and the
 * game's actual library files.
 */

type Status = "draft" | "approved" | "retired";

interface ManifestRow {
	id: string;
	version: number;
	status: Status;
	body: string;
	source: string;
	approved_by: string | null;
	approved_at: string | null;
	revision: number;
	updated_at: string;
	updated_by: string;
}

export interface ManifestVersionView {
	id: string;
	version: number;
	status: Status;
	source: string;
	body: ManifestBody | null;
	approvedBy: string | null;
	approvedAt: string | null;
	updatedAt: string;
	updatedBy: string;
	revision: number;
}

function toVersionView(r: ManifestRow): ManifestVersionView {
	const parsed = manifestBody.safeParse(JSON.parse(r.body));
	return {
		id: r.id,
		version: r.version,
		status: r.status,
		source: r.source,
		body: parsed.success ? parsed.data : null,
		approvedBy: r.approved_by,
		approvedAt: r.approved_at,
		updatedAt: r.updated_at,
		updatedBy: r.updated_by,
		revision: r.revision,
	};
}

async function getGame(db: D1Database, gameId: string) {
	return db
		.prepare("SELECT id, slug, name FROM games WHERE id = ?")
		.bind(gameId)
		.first<{ id: string; slug: string; name: string }>();
}

async function libraryFiles(
	db: D1Database,
	game: { id: string; slug: string },
): Promise<LibraryFiles> {
	const [assets, motion] = await db.batch<{
		id: string;
		original_filename: string;
	}>([
		db
			.prepare("SELECT id, original_filename FROM assets WHERE game_id = ?")
			.bind(game.id),
		db
			.prepare(
				"SELECT id, original_filename FROM motion_files WHERE game_id = ?",
			)
			.bind(game.id),
	]);
	const toMap = (rows: { id: string; original_filename: string }[]) =>
		new Map(rows.map((r) => [r.id, { filename: r.original_filename }]));
	return {
		slug: game.slug,
		assets: toMap(assets.results),
		motion: toMap(motion.results),
	};
}

/** Every stored version of a game's manifest, newest first. */
export async function manifestVersions(db: D1Database, gameId: string) {
	const { results } = await db
		.prepare(
			"SELECT * FROM game_manifests WHERE game_id = ? ORDER BY version DESC",
		)
		.bind(gameId)
		.all<ManifestRow>();
	return results.map(toVersionView);
}

export async function getManifestPage(db: D1Database, gameId: string) {
	const game = await getGame(db, gameId);
	if (!game) return null;
	const [assets, motion, versions] = await db.batch([
		db
			.prepare(
				"SELECT * FROM assets WHERE game_id = ? ORDER BY category, display_order, id",
			)
			.bind(gameId),
		db
			.prepare(
				"SELECT * FROM motion_files WHERE game_id = ? ORDER BY kind, display_order, id",
			)
			.bind(gameId),
		db
			.prepare(
				"SELECT * FROM game_manifests WHERE game_id = ? AND status = 'approved'",
			)
			.bind(gameId),
	]);
	const current = (versions.results as unknown as ManifestRow[]).map(
		toVersionView,
	)[0];
	return {
		game,
		assets: (assets.results as unknown as AssetRow[]).map(toAssetView),
		motionFiles: (motion.results as unknown as MotionFileRow[]).map(
			toMotionFileView,
		),
		/** The current manifest, kept up to date as files are described. */
		manifest: current
			? { body: current.body, updatedAt: current.updatedAt }
			: null,
	};
}

/** Names the part of the manifest an issue is in, the way a reviewer sees it. */
function where(raw: unknown, path: PropertyKey[]) {
	const [section, index, part, sub] = path;
	const list =
		raw && typeof raw === "object" && typeof section === "string"
			? (raw as Record<string, unknown>)[section]
			: undefined;
	const entry =
		Array.isArray(list) && typeof index === "number" ? list[index] : undefined;
	const file =
		entry && typeof entry === "object" && "file" in entry
			? String((entry as { file: unknown }).file)
			: null;
	if (!file) return path.length > 0 ? path.join(".") : "manifest";
	if (part === "segments" && typeof sub === "number")
		return `${file}, spin ${sub + 1}`;
	return part === undefined ? file : `${file}, ${String(part)}`;
}

/** Parses and cross-checks a body; returns the clean body or the reasons it can't be saved. */
async function validate(
	db: D1Database,
	game: { id: string; slug: string },
	raw: unknown,
): Promise<Result<ManifestBody>> {
	const parsed = manifestBody.safeParse(raw);
	if (!parsed.success)
		return fail(
			"validation",
			"The manifest doesn't match the schema.",
			parsed.error.issues
				.slice(0, 20)
				.map((i) => `${where(raw, i.path)}: ${i.message}`),
		);
	const problems = manifestProblems(parsed.data, await libraryFiles(db, game));
	if (problems.length > 0)
		return fail(
			"validation",
			"The manifest doesn't match this game's files.",
			problems.slice(0, 20),
		);
	return ok(parsed.data);
}

async function insertDraft(
	db: D1Database,
	gameId: string,
	body: ManifestBody,
	source: string,
	editor: string,
): Promise<Result<{ id: string }>> {
	const draft = await db
		.prepare(
			"SELECT version FROM game_manifests WHERE game_id = ? AND status = 'draft'",
		)
		.bind(gameId)
		.first<number>("version");
	if (draft !== null)
		return fail(
			"duplicate",
			`Version ${draft} is still a draft. Edit, approve or discard it first.`,
		);
	const id = newId();
	const now = nowIso();
	try {
		await db
			.prepare(
				`INSERT INTO game_manifests (id, game_id, version, status, body, source, created_at, updated_at, updated_by)
				VALUES (?, ?, (SELECT COALESCE(MAX(version), 0) + 1 FROM game_manifests WHERE game_id = ?),
					'draft', ?, ?, ?, ?, ?)`,
			)
			.bind(id, gameId, gameId, JSON.stringify(body), source, now, now, editor)
			.run();
	} catch (error) {
		if (isUniqueFailure(error)) return fail("conflict", CONFLICT_MESSAGE);
		throw error;
	}
	return ok({ id });
}

/** Imports the proposal committed for this game as a new draft. */
export async function importProposal(
	db: D1Database,
	gameId: string,
	editor: string,
): Promise<Result<{ id: string }>> {
	const game = await getGame(db, gameId);
	if (!game) return fail("not_found", "Game not found.");
	const proposal = bundledProposal(game.slug);
	if (!proposal)
		return fail("not_found", `No manifest proposal for ${game.slug}.`);
	const body = await validate(db, game, proposal.body);
	if (!body.ok) return body;
	return insertDraft(db, gameId, body.value, proposal.path, editor);
}

async function getRow(db: D1Database, id: string) {
	return db
		.prepare(
			"SELECT m.*, g.slug FROM game_manifests m JOIN games g ON g.id = m.game_id WHERE m.id = ?",
		)
		.bind(id)
		.first<ManifestRow & { game_id: string; slug: string }>();
}

export async function saveManifestDraft(
	db: D1Database,
	input: { id: string; revision: number; body: unknown },
	editor: string,
): Promise<Result> {
	const row = await getRow(db, input.id);
	if (!row) return fail("not_found", "Manifest not found.");
	if (row.status !== "draft")
		return fail(
			"validation",
			"Approved and retired versions can't change. Start a new version instead.",
		);
	const body = await validate(
		db,
		{ id: row.game_id, slug: row.slug },
		input.body,
	);
	if (!body.ok) return body;
	try {
		await db.batch([
			guard(
				db,
				"EXISTS (SELECT 1 FROM game_manifests WHERE id = ? AND revision = ? AND status = 'draft')",
				input.id,
				input.revision,
			),
			db
				.prepare(
					`UPDATE game_manifests SET body = ?, source = 'edit', revision = revision + 1,
						updated_at = ?, updated_by = ? WHERE id = ?`,
				)
				.bind(JSON.stringify(body.value), nowIso(), editor, input.id),
			clearGuards(db),
		]);
	} catch (error) {
		if (isGuardFailure(error)) return fail("conflict", CONFLICT_MESSAGE);
		throw error;
	}
	return ok();
}

/** Approves a draft, re-checked against the game's current files, and retires the old approved version. */
export async function approveManifest(
	db: D1Database,
	input: { id: string; revision: number },
	editor: string,
): Promise<Result> {
	const row = await getRow(db, input.id);
	if (!row) return fail("not_found", "Manifest not found.");
	const body = await validate(
		db,
		{ id: row.game_id, slug: row.slug },
		JSON.parse(row.body),
	);
	if (!body.ok) return body;
	const now = nowIso();
	try {
		await db.batch([
			guard(
				db,
				"EXISTS (SELECT 1 FROM game_manifests WHERE id = ? AND revision = ? AND status = 'draft')",
				input.id,
				input.revision,
			),
			db
				.prepare(
					`UPDATE game_manifests SET status = 'retired', revision = revision + 1, updated_at = ?, updated_by = ?
					WHERE game_id = ? AND status = 'approved'`,
				)
				.bind(now, editor, row.game_id),
			db
				.prepare(
					`UPDATE game_manifests SET status = 'approved', approved_by = ?, approved_at = ?,
						revision = revision + 1, updated_at = ?, updated_by = ? WHERE id = ?`,
				)
				.bind(editor, now, now, editor, input.id),
			clearGuards(db),
		]);
	} catch (error) {
		if (isGuardFailure(error)) return fail("conflict", CONFLICT_MESSAGE);
		throw error;
	}
	// The asset cards and profile follow the approved manifest; assets
	// described since the draft was started are folded back in.
	await syncFromManifest(db, row.game_id, body.value, editor);
	const rebuilt = await materializeManifest(db, row.game_id, editor);
	return rebuilt.ok ? ok() : rebuilt;
}

/** Starts a draft from an approved or retired version. */
export async function newManifestVersion(
	db: D1Database,
	id: string,
	editor: string,
): Promise<Result<{ id: string }>> {
	const row = await getRow(db, id);
	if (!row) return fail("not_found", "Manifest not found.");
	const parsed = manifestBody.safeParse(JSON.parse(row.body));
	if (!parsed.success)
		return fail("validation", "That version no longer matches the schema.");
	return insertDraft(db, row.game_id, parsed.data, "edit", editor);
}

/** Deletes a draft. Approved and retired versions are kept as the record. */
export async function discardManifestDraft(
	db: D1Database,
	id: string,
): Promise<Result> {
	const status = await db
		.prepare("SELECT status FROM game_manifests WHERE id = ?")
		.bind(id)
		.first<string>("status");
	if (status === null) return ok();
	if (status !== "draft")
		return fail("validation", "Only drafts can be discarded.");
	await db
		.prepare("DELETE FROM game_manifests WHERE id = ? AND status = 'draft'")
		.bind(id)
		.run();
	return ok();
}
