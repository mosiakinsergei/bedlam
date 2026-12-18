import { notFound } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { AuthError, requireUser } from "#/server/auth/guards.server";
import { requireOwnerOrAdmin } from "#/server/auth/ownership.server";
import {
	getAiKeys,
	getDb,
	getMedia,
	getRenderer,
} from "#/server/config.server";
import {
	listVideoJobs,
	refreshVideoJobs,
	startVideoExpansion,
} from "#/server/db/resize-video-jobs.server";
import * as resizes from "#/server/db/resizes.server";
import {
	exportCopySave,
	exportDisclaimer,
	exportFormatsSave,
	exportRef,
	exportsAdd,
	resizeExpand,
	resizeGameInput,
	resizeLayoutSave,
	resizeRef,
	resizeRename,
	resizeRenderInput,
	resizeVideoExpand,
} from "./schemas";

/**
 * The Resizer's server functions. Everyone signed in sees every resize and
 * downloads its files; only the person who uploaded one (or an admin)
 * changes it, its exports, or makes its files.
 */

/** The owner (or an admin) of the resize an export belongs to. */
async function requireExportOwner(exportId: string) {
	const resizeId = await resizes.resizeOfExport(getDb(), exportId);
	if (!resizeId) throw new AuthError(403);
	return requireOwnerOrAdmin("resize", resizeId);
}

export const listResizesFn = createServerFn().handler(async () => {
	await requireUser();
	return resizes.listResizes(getDb());
});

export const getResizeFn = createServerFn()
	.validator(resizeRef)
	.handler(async ({ data }) => {
		const { email, isAdmin } = await requireUser();
		const page = await resizes.getResize(getDb(), data.id);
		if (!page) throw notFound();
		return {
			...page,
			canEdit: isAdmin || page.resize.createdBy === email,
			setup: {
				ai: Boolean(getAiKeys().falKey),
				render: getRenderer() !== null,
			},
		};
	});

export const renameResizeFn = createServerFn({ method: "POST" })
	.validator(resizeRename)
	.handler(async ({ data }) => {
		const { email } = await requireOwnerOrAdmin("resize", data.id);
		return resizes.renameResize(getDb(), data, email);
	});

export const setResizeGameFn = createServerFn({ method: "POST" })
	.validator(resizeGameInput)
	.handler(async ({ data }) => {
		const { email } = await requireOwnerOrAdmin("resize", data.id);
		return resizes.setResizeGame(getDb(), data, email);
	});

export const saveResizeLayoutFn = createServerFn({ method: "POST" })
	.validator(resizeLayoutSave)
	.handler(async ({ data }) => {
		const { email } = await requireOwnerOrAdmin("resize", data.id);
		return resizes.saveResizeLayout(getDb(), data, email);
	});

export const deleteResizeFn = createServerFn({ method: "POST" })
	.validator(resizeRef)
	.handler(async ({ data }) => {
		await requireOwnerOrAdmin("resize", data.id);
		return resizes.deleteResize(getDb(), getMedia(), data.id);
	});

export const addExportsFn = createServerFn({ method: "POST" })
	.validator(exportsAdd)
	.handler(async ({ data }) => {
		const { email } = await requireOwnerOrAdmin("resize", data.id);
		return resizes.addExports(getDb(), data, email);
	});

export const removeExportFn = createServerFn({ method: "POST" })
	.validator(exportRef)
	.handler(async ({ data }) => {
		await requireExportOwner(data.id);
		return resizes.removeExport(getDb(), getMedia(), data.id);
	});

/** An OSMM export's sizes: Reels, Stories and YouTube (PGM). */
export const setExportFormatsFn = createServerFn({ method: "POST" })
	.validator(exportFormatsSave)
	.handler(async ({ data }) => {
		const { email } = await requireExportOwner(data.id);
		return resizes.setExportFormats(getDb(), data, email);
	});

export const saveExportCopyFn = createServerFn({ method: "POST" })
	.validator(exportCopySave)
	.handler(async ({ data }) => {
		const { email } = await requireExportOwner(data.id);
		return resizes.saveExportCopy(getDb(), data, email);
	});

/** The disclaimer picker's call: `id` is the export's. */
export const setExportDisclaimerFn = createServerFn({ method: "POST" })
	.validator(exportDisclaimer)
	.handler(async ({ data }) => {
		const { email } = await requireExportOwner(data.id);
		return resizes.setExportDisclaimer(getDb(), data, email);
	});

export const getExportPreviewFn = createServerFn()
	.validator(exportRef)
	.handler(async ({ data }) => {
		await requireUser();
		return resizes.exportPreviewSpecs(getDb(), data.id);
	});

export const expandResizeFormatFn = createServerFn({ method: "POST" })
	.validator(resizeExpand)
	.handler(async ({ data }) => {
		const { email } = await requireOwnerOrAdmin("resize", data.id);
		return resizes.expandResizeFormat(
			getDb(),
			getMedia(),
			data,
			email,
			getAiKeys(),
		);
	});

export const startResizeRendersFn = createServerFn({ method: "POST" })
	.validator(resizeRenderInput)
	.handler(async ({ data }) => {
		const { email } = await requireOwnerOrAdmin("resize", data.id);
		return resizes.startResizeRenders(getDb(), data, email, getRenderer());
	});

export const getResizeRendersFn = createServerFn()
	.validator(resizeRef)
	.handler(async ({ data }) => {
		await requireUser();
		return resizes.getResizeRenders(getDb(), data.id);
	});

/** Paints a video out for one format with every model picked. */
export const startVideoExpansionFn = createServerFn({ method: "POST" })
	.validator(resizeVideoExpand)
	.handler(async ({ data }) => {
		const { email } = await requireOwnerOrAdmin("resize", data.id);
		return startVideoExpansion(getDb(), getMedia(), data, email, getAiKeys());
	});

/**
 * Checks the requests in flight and returns the resize's painted-out
 * videos. Anyone viewing may ask: it only saves what the models finished.
 */
export const refreshVideoJobsFn = createServerFn({ method: "POST" })
	.validator(resizeRef)
	.handler(async ({ data }) => {
		await requireUser();
		await refreshVideoJobs(getDb(), getMedia(), data.id, getAiKeys());
		return listVideoJobs(getDb(), data.id);
	});
