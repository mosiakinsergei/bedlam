import { createServerFn } from "@tanstack/react-start";
import { requireUser } from "#/server/auth/guards.server";
import { getDb } from "#/server/config.server";
import { getSearchProjection } from "#/server/db/search.server";

export const getSearchIndex = createServerFn().handler(async () => {
	await requireUser();
	return getSearchProjection(getDb());
});
