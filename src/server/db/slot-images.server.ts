import { manifestBody } from "#/features/manifest/schema";

/**
 * Words that mark an image of the slot itself: a gameplay screenshot, its
 * reels. Not "Reels" alone, which also names an ad format.
 */
const SLOT_IMAGE =
	/\b(gameplay|screenshot|game screen|base game|slot grid|reel grid|the reels|on the reels|reels spin(?:ning)?)\b/i;

/** Promotional pictures that show the slot on a phone or in a banner. */
const NOT_SLOT = /\b(promotional|poster|smartphone|phone)\b/i;

/**
 * The game's images of the slot, to build slot-led art on: still
 * screenshots of the reels (key art described as gameplay), then win
 * screens, from the approved manifest.
 */
export async function slotImageChoices(db: D1Database, gameId: string) {
	const row = await db
		.prepare(
			"SELECT body FROM game_manifests WHERE game_id = ? AND status = 'approved'",
		)
		.bind(gameId)
		.first<{ body: string }>();
	const parsed = row ? manifestBody.safeParse(JSON.parse(row.body)) : null;
	if (!parsed?.success) return [];
	const manifest = parsed.data;
	const { results } = await db
		.prepare(
			"SELECT id FROM assets WHERE game_id = ? AND download_only = 0 AND mime_type IN ('image/png', 'image/jpeg', 'image/webp')",
		)
		.bind(gameId)
		.all<{ id: string }>();
	const stills = new Set(results.map((r) => r.id));
	const slotLike = manifest.assets.filter(
		(a) =>
			stills.has(a.assetId) &&
			!NOT_SLOT.test(`${a.subject} ${a.description}`) &&
			(a.role === "win_screen" ||
				(a.role === "key_art" &&
					SLOT_IMAGE.test(`${a.subject} ${a.description}`))),
	);
	return [
		...slotLike.filter((a) => a.role !== "win_screen"),
		...slotLike.filter((a) => a.role === "win_screen"),
	].map((a) => ({
		assetId: a.assetId,
		subject: a.subject,
		previewUrl: `/media/${a.assetId}?variant=preview`,
	}));
}
