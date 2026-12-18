import { notFound } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireUser } from "#/server/auth/guards.server";
import { getConfig, getDb } from "#/server/config.server";
import { getLibrarySnapshot, listBrands } from "#/server/db/catalog.server";
import { getGameDetail } from "#/server/db/content.server";

/** Viewer identity and role flag; the only auth data the client receives. */
export const getViewer = createServerFn().handler(async () => {
	const user = await requireUser();
	return {
		email: user.email,
		isAdmin: user.isAdmin,
	};
});

export const getLibrary = createServerFn().handler(async () => {
	const user = await requireUser();
	const snapshot = await getLibrarySnapshot(getDb());
	return {
		...snapshot,
		viewer: {
			email: user.email,
			isAdmin: user.isAdmin,
			canSignOut: user.canSignOut === true,
		},
		jiraBaseUrl: getConfig().jiraBaseUrl,
	};
});

export const getGame = createServerFn()
	.validator(z.object({ slug: z.string().min(1).max(100) }))
	.handler(async ({ data }) => {
		await requireUser();
		const db = getDb();
		const [game, brands] = await Promise.all([
			getGameDetail(db, data.slug),
			listBrands(db),
		]);
		if (!game) throw notFound();
		const { maxUploadBytes, maxMotionBytes } = getConfig();
		// What the page's add-content mode needs; everyone signed in can add.
		const editing = {
			brands: brands.map(({ id, name, archived }) => ({ id, name, archived })),
			maxUploadBytes,
			maxMotionBytes,
		};
		return { ...game, editing };
	});
