import { z } from "zod";
import { parseDriveUrl } from "#/features/projects/links";

export const SCREENCAST_KINDS = ["raw", "edited"] as const;
export type ScreencastKind = (typeof SCREENCAST_KINDS)[number];
export const KIND_LABELS: Record<ScreencastKind, string> = {
	raw: "Raw screencast",
	edited: "Edited screencast",
};

export const driveUrlSchema = z
	.string()
	.trim()
	.max(2000)
	.transform((value, ctx) => {
		const url = parseDriveUrl(value);
		if (!url) {
			ctx.addIssue({
				code: "custom",
				message: "Use an https://drive.google.com or docs.google.com link",
			});
			return z.NEVER;
		}
		return url;
	});

const label = z
	.string()
	.trim()
	.max(120)
	.transform((v) => v || null)
	.nullable()
	.optional();

export const screencastInput = z.object({
	gameId: z.string().min(1).max(64),
	kind: z.enum(SCREENCAST_KINDS),
	url: driveUrlSchema,
	label,
});
export const screencastUpdate = z.object({
	id: z.string().min(1).max(64),
	revision: z.number().int().positive(),
	url: driveUrlSchema,
	label,
});

export type ScreencastInput = z.input<typeof screencastInput>;
export type ScreencastUpdate = z.input<typeof screencastUpdate>;

export function screencastLabel(
	link: { label: string | null; kind: ScreencastKind },
	index: number,
) {
	return link.label || `${KIND_LABELS[link.kind]} ${index + 1}`;
}
