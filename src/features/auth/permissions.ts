/**
 * Who may change a piece of game content (an image, motion file, footage
 * link or project): admins, and whoever added it. Content added before
 * ownership was recorded has no owner, so only admins may change it. The
 * server enforces the same rule in ownership.server.ts; this copy only
 * decides which controls to show.
 */
export function canModify(
	viewer: { email: string; isAdmin: boolean },
	createdBy: string | null | undefined,
): boolean {
	if (viewer.isAdmin) return true;
	return typeof createdBy === "string" && createdBy === viewer.email;
}
