import { z } from "zod";
import { driveUrlSchema } from "#/features/screencasts/schemas";
import { normalizeJiraKey } from "#/lib/normalize";
import { parseAirUrl } from "./links";

const id = z.string().min(1).max(64);

export const airUrlSchema = z
	.string()
	.trim()
	.max(2000)
	.transform((value, ctx) => {
		const url = parseAirUrl(value);
		if (!url) {
			ctx.addIssue({
				code: "custom",
				message: "Use an https://app.air.inc share link",
			});
			return z.NEVER;
		}
		return url;
	});

export const jiraKeysSchema = z
	.array(z.string().max(40))
	.max(20)
	.transform((keys, ctx) => {
		const out: string[] = [];
		for (const key of keys) {
			if (!key.trim()) continue;
			const normalized = normalizeJiraKey(key);
			if (!normalized) {
				ctx.addIssue({
					code: "custom",
					message: `“${key}” is not a Jira key like ADD-14590`,
				});
				return z.NEVER;
			}
			if (!out.includes(normalized)) out.push(normalized);
		}
		if (out.length === 0) {
			ctx.addIssue({
				code: "custom",
				message: "Add at least one Jira task ID",
			});
			return z.NEVER;
		}
		return out;
	});

export const projectInput = z.object({
	gameId: id,
	brandId: id,
	marketIds: z.array(id).min(1, "Choose at least one market").max(50),
	jiraKeys: jiraKeysSchema,
	airUrl: airUrlSchema,
	driveUrl: driveUrlSchema,
});
export const projectUpdate = projectInput
	.omit({ gameId: true })
	.extend({ id, revision: z.number().int().positive() });

export type ProjectInput = z.input<typeof projectInput>;
export type ProjectUpdate = z.input<typeof projectUpdate>;
export type ProjectData = z.output<typeof projectInput>;
export type ProjectUpdateData = z.output<typeof projectUpdate>;
