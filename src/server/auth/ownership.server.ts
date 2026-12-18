import { canModify } from "#/features/auth/permissions";
import { getDb } from "../config.server";
import { getContentOwner, type OwnedKind } from "../db/content.server";
import type { Identity } from "./access.server";
import { AuthError, authorize, requireUser } from "./guards.server";
import { SECURITY_HEADERS } from "./http.server";

async function allowed(identity: Identity, kind: OwnedKind, id: string) {
	if (identity.isAdmin) return true;
	return canModify(identity, await getContentOwner(getDb(), kind, id));
}

/** For server functions: the caller, if they added this content or are an admin. */
export async function requireOwnerOrAdmin(
	kind: OwnedKind,
	id: string,
): Promise<Identity> {
	const identity = await requireUser();
	if (!(await allowed(identity, kind, id))) throw new AuthError(403);
	return identity;
}

/** For server functions: the caller, if they may modify every one of these. */
export async function requireOwnerOrAdminOfAll(
	kind: OwnedKind,
	ids: string[],
): Promise<Identity> {
	const identity = await requireUser();
	for (const id of ids) {
		if (!(await allowed(identity, kind, id))) throw new AuthError(403);
	}
	return identity;
}

/** For server routes: the caller, or the error response to return. */
export async function authorizeOwner(
	request: Request,
	kind: OwnedKind,
	id: string,
): Promise<Identity | Response> {
	const identity = await authorize(request, "user");
	if (identity instanceof Response) return identity;
	if (await allowed(identity, kind, id)) return identity;
	return new Response("Forbidden", { status: 403, headers: SECURITY_HEADERS });
}
