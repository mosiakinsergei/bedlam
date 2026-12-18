import { getRouteApi } from "@tanstack/react-router";
import { canModify } from "./permissions";

const rootApi = getRouteApi("/_app");

/** Whether the signed-in person may edit or delete content added by `createdBy`. */
export function useCanModify(createdBy: string | null | undefined): boolean {
	const { viewer } = rootApi.useLoaderData();
	return canModify(viewer, createdBy);
}

/** The same check for lists: call it per item inside a map. */
export function useCanModifyCheck(): (
	createdBy: string | null | undefined,
) => boolean {
	const { viewer } = rootApi.useLoaderData();
	return (createdBy) => canModify(viewer, createdBy);
}
