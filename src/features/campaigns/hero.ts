/**
 * The characters a person can pick to lead a campaign: the manifest assets
 * the script accepts as its hook (role "character", or tagged for the hook),
 * characters first. The AI chooses among the same when nobody picks.
 */
export function heroCandidates<
	T extends { role: string; use_in?: readonly string[]; hook?: boolean },
>(assets: readonly T[]): T[] {
	const eligible = assets.filter(
		(a) => a.role === "character" || a.hook || a.use_in?.includes("hook"),
	);
	return [
		...eligible.filter((a) => a.role === "character"),
		...eligible.filter((a) => a.role !== "character"),
	];
}
