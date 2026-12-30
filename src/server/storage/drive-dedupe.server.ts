/**
 * One-off cleanup after the Slot Gameplays import (owner, 2026-12-30): drops
 * imported images that look the same as another image of the same game, then
 * shows the imported images that are left so the describe cron picks them up.
 *
 * - Look: a 16×16 colour thumbnail (alpha flattened on grey) plus the aspect
 *   ratio. Two images match when the thumbnails differ by at most 6 of 255 on
 *   average and the aspect ratios are within 3% (a re-encode or resize of the
 *   same art lands under 5; a recolour, crop or mirror well above).
 * - Only imported rows (package path "Slot Gameplays/…") are ever deleted. An
 *   imported image matching an older image goes; two matching imported images
 *   keep the one with more pixels (then more bytes).
 * - Left-over imported images become shown, unless they are frames of a
 *   sequence or a sprite sheet (planFile's rule) or not previewable.
 *
 * Runs at start when DRIVE_DEDUPE is "report:<id>" or "apply:<id>"; a marker
 * file next to the database keeps each id from running twice. Results go to
 * the log as lines starting with [drive-dedupe].
 */
import { existsSync, writeFileSync } from "node:fs";
import sharp from "sharp";
import { PREVIEWABLE_IMAGE_TYPES } from "#/features/assets/package-files";
import { deleteAsset } from "./assets.server";
import { IMPORT_PREFIX, planFile } from "./drive-import.server";

interface Row {
	id: string;
	game_id: string;
	object_key: string;
	mime_type: string;
	byte_size: number;
	width: number | null;
	height: number | null;
	package_path: string | null;
	download_only: number;
}

interface Seen extends Row {
	thumb: Buffer;
	ratio: number;
	pixels: number;
	imported: boolean;
}

const log = (...args: unknown[]) => console.log("[drive-dedupe]", ...args);

async function lookOf(bytes: Uint8Array) {
	const meta = await sharp(bytes, { animated: false, limitInputPixels: false }).metadata();
	const thumb = await sharp(bytes, { animated: false, limitInputPixels: false })
		.flatten({ background: { r: 128, g: 128, b: 128 } })
		.removeAlpha()
		.resize(16, 16, { fit: "fill" })
		.raw()
		.toBuffer();
	const w = meta.width ?? 1;
	const h = meta.height ?? 1;
	return { thumb, ratio: w / h, pixels: w * h };
}

/** Mean absolute difference of two 16×16 RGB thumbnails (0–255). */
function distance(a: Buffer, b: Buffer) {
	let sum = 0;
	for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i]);
	return sum / a.length;
}

const same = (a: Seen, b: Seen) =>
	Math.abs(a.ratio / b.ratio - 1) <= 0.03 && distance(a.thumb, b.thumb) <= 6;

/** True when `a` should be kept over `b` (both imported). */
const better = (a: Seen, b: Seen) =>
	a.pixels !== b.pixels ? a.pixels > b.pixels : a.byte_size >= b.byte_size;

export async function runDriveDedupe(db: D1Database, bucket: R2Bucket, apply: boolean) {
	const types = PREVIEWABLE_IMAGE_TYPES.map((t) => `'${t}'`).join(", ");
	const games = (
		await db
			.prepare(`SELECT DISTINCT game_id FROM assets WHERE package_path LIKE 'Slot Gameplays/%' AND mime_type IN (${types})`)
			.all<{ game_id: string }>()
	).results.map((r) => r.game_id);
	log(`start mode=${apply ? "apply" : "report"} games=${games.length}`);
	const totals = { games: games.length, imported: 0, older: 0, duplicates: 0, dupOfOlder: 0, dupOfImported: 0, unreadable: 0, shown: 0, deleted: 0, deleteErrors: 0 };
	for (const gameId of games) {
		const rows = (
			await db
				.prepare(
					`SELECT id, game_id, object_key, mime_type, byte_size, width, height, package_path, download_only
					FROM assets WHERE game_id = ? AND mime_type IN (${types})`,
				)
				.bind(gameId)
				.all<Row>()
		).results;
		const seen: Seen[] = [];
		for (const row of rows) {
			try {
				const object = await bucket.get(row.object_key);
				if (!object) throw new Error("missing");
				const look = await lookOf(new Uint8Array(await object.arrayBuffer()));
				seen.push({ ...row, ...look, imported: (row.package_path ?? "").startsWith(IMPORT_PREFIX) });
			} catch {
				totals.unreadable++;
			}
		}
		const older = seen.filter((s) => !s.imported);
		const imported = seen.filter((s) => s.imported).sort((a, b) => (better(a, b) ? -1 : 1));
		totals.older += older.length;
		totals.imported += imported.length;
		const kept: Seen[] = [];
		const drop: Seen[] = [];
		for (const s of imported) {
			if (older.some((o) => same(o, s))) {
				drop.push(s);
				totals.dupOfOlder++;
			} else if (kept.some((k) => same(k, s))) {
				drop.push(s);
				totals.dupOfImported++;
			} else kept.push(s);
		}
		totals.duplicates += drop.length;
		const show = kept.filter((k) => k.download_only === 1 && !planFile((k.package_path ?? "").slice(IMPORT_PREFIX.length), false).downloadOnly);
		totals.shown += show.length;
		log(`game=${gameId} older=${older.length} imported=${imported.length} drop=${drop.length} show=${show.length}`);
		if (!apply) continue;
		for (const d of drop) {
			try {
				await deleteAsset(db, bucket, d.id);
				totals.deleted++;
			} catch {
				totals.deleteErrors++;
			}
		}
		for (const s of show) {
			await db
				.prepare("UPDATE assets SET download_only = 0, revision = revision + 1, updated_at = ? WHERE id = ?")
				.bind(new Date().toISOString(), s.id)
				.run();
		}
	}
	log("done", JSON.stringify(totals));
	return totals;
}

/** Starts the cleanup in the background when DRIVE_DEDUPE asks for a run not yet done. */
export function maybeRunDriveDedupe(db: D1Database, bucket: R2Bucket, databasePath: string) {
	const value = process.env.DRIVE_DEDUPE ?? "";
	const match = /^(report|apply):([\w.-]+)$/.exec(value);
	if (!match) return;
	const marker = `${databasePath}.dedupe-${match[1]}-${match[2]}`;
	if (existsSync(marker)) return;
	writeFileSync(marker, new Date().toISOString());
	runDriveDedupe(db, bucket, match[1] === "apply").catch((error) => log("failed", String(error)));
}
