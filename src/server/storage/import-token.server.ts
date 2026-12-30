import { timingSafeEqual } from "node:crypto";

/**
 * The drive import (drive-import.server.ts) runs from a script, not a browser,
 * so it can't hold a session. It sends `Authorization: Bearer <IMPORT_TOKEN>`.
 * The endpoints exist only while IMPORT_TOKEN (at least 32 characters) is set
 * on the server; unset it when the import is done.
 */
export function importEditor(request: Request): string | null {
	const token = process.env.IMPORT_TOKEN ?? "";
	if (token.length < 32) return null;
	const sent = (request.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
	const a = Buffer.from(sent);
	const b = Buffer.from(token);
	if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
	return process.env.IMPORT_AS?.trim().toLowerCase() || "drive-import";
}

export const notFound = () => new Response("Not found", { status: 404 });

export function decodeParam(value: string | null): string {
	if (!value) return "";
	try {
		return Buffer.from(value, "base64url").toString("utf8");
	} catch {
		return "";
	}
}

/** A drive path relative to the game folder: "/"-separated, no "..". */
export function cleanImportPath(path: string): string | null {
	const parts = path.split(/[\\/]+/).filter(Boolean);
	if (parts.length === 0 || parts.some((p) => p === "." || p === "..")) return null;
	return parts.join("/").slice(0, 900);
}
