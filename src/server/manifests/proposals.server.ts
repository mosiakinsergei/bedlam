/**
 * Manifest proposals committed under /manifests, one per game slug, bundled
 * into the Worker so an admin can import them. Nothing is read from disk at
 * runtime.
 */
const files = import.meta.glob<unknown>("/manifests/*.json", {
	eager: true,
	import: "default",
});

export function bundledProposal(slug: string) {
	const path = `/manifests/${slug}.json`;
	return path in files ? { path: path.slice(1), body: files[path] } : null;
}
