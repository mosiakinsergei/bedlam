import { z } from "zod";
import { idSchema } from "#/features/admin/schemas";
import { SFX_ROLES, type SfxRole } from "#/render/sound";

/**
 * A campaign's sound (DEVELOPMENT_PLAN.md phase 7): the brief a model writes
 * from the game (music style, one prompt per effect, a voice), what was made
 * from it, and the person's switches. Shared by the server and the editor.
 */

/**
 * ElevenLabs's own voices the win title can be said in; the brief picks
 * the one that fits the game's world.
 */
export const VOICES = [
	{
		id: "nPczCjzI2devNBz1zQrb",
		name: "Brian",
		style: "deep, resonant American man; epic announcer",
	},
	{
		id: "JBFqnCBsd6RMkjVDRZzb",
		name: "George",
		style: "warm, mature British man; storyteller, adventure",
	},
	{
		id: "onwK4e9ZLuTAKqWW03F9",
		name: "Daniel",
		style: "authoritative British man; broadcaster, mythic",
	},
	{
		id: "N2lVS1w4EtoT3dxV91iT",
		name: "Callum",
		style: "husky, intense man; dark, edgy",
	},
	{
		id: "TX3LPaxmHKxFdv7VOQHJ",
		name: "Liam",
		style: "energetic young American man; fun, arcade",
	},
	{
		id: "IKne3meq5aSn9XLyUdCD",
		name: "Charlie",
		style: "laid-back Australian man; casual, sunny",
	},
	{
		id: "pqHfZKP75CVOyWhpRwCE",
		name: "Bill",
		style: "old, gravelly American man; western, wise",
	},
	{
		id: "FGY2WhTYpPnrIDTdsKH5",
		name: "Laura",
		style: "upbeat young American woman; bright, playful",
	},
	{
		id: "pFZP5JQG7iQjIQuC4Bku",
		name: "Lily",
		style: "velvety British woman; elegant, mystical",
	},
	{
		id: "cgSgspJ2msm6clMCkdW9",
		name: "Jessica",
		style: "lively, expressive American woman; candy, party",
	},
] as const;
export type VoiceId = (typeof VOICES)[number]["id"];
const voiceIds = VOICES.map((v) => v.id) as [VoiceId, ...VoiceId[]];

const line = (max: number) => z.string().trim().min(1).max(max);
const styleList = z.array(z.string().trim().min(1).max(60)).max(16);

/** What the brief model writes for one campaign. */
export const soundBrief = z.object({
	music: z.object({
		/** One line people read: "Adventurous Egyptian orchestral, hand drums…". */
		summary: line(200),
		styles: styleList.min(3),
		avoid: styleList,
		/** What each section does: the hook, the slot building, the win, the end. */
		sections: z.object({
			intro: line(300),
			build: line(300),
			win: line(300),
			outro: line(300),
		}),
	}),
	fx: z.object(
		Object.fromEntries(SFX_ROLES.map((r) => [r, line(400)])) as Record<
			SfxRole,
			ReturnType<typeof line>
		>,
	),
	voice: z.object({
		voiceId: z.enum(voiceIds),
		/** An ElevenLabs v3 audio tag for the delivery, without brackets. */
		delivery: line(40),
	}),
});
export type SoundBrief = z.infer<typeof soundBrief>;

/**
 * A brief as stored: one written before an effect was added lacks its
 * prompt, which makes the brief be written again when that effect is made.
 */
const storedBrief = soundBrief.extend({ fx: soundBrief.shape.fx.partial() });
export type StoredBrief = z.infer<typeof storedBrief>;

/** The campaign's switches and what the last brief was, as stored. */
export const soundSettings = z.object({
	/** The person switched the sound off: videos render silent. */
	off: z.boolean().optional(),
	/** Say the win title (opt-in, owner 2026-10-28). */
	voice: z.boolean().optional(),
	brief: storedBrief.optional(),
	/** The person's own words for the last music and effects. */
	musicNote: z.string().max(300).optional(),
	fxNote: z.string().max(300).optional(),
	/** The length the music was made for, to tell when the video outgrew it. */
	musicSeconds: z.number().positive().optional(),
	/** How the reference went: used, or why not. */
	reference: z
		.object({
			motionFileId: z.string(),
			used: z.boolean(),
			note: z.string().max(300).optional(),
			/** ElevenLabs's id for it, from before the move to fal (2026-11-23). */
			songId: z.string().max(100).optional(),
		})
		.optional(),
});
export type SoundSettings = z.infer<typeof soundSettings>;

export function parseSoundSettings(
	raw: string | null | undefined,
): SoundSettings {
	if (!raw) return {};
	try {
		const parsed = soundSettings.safeParse(JSON.parse(raw));
		return parsed.success ? parsed.data : {};
	} catch {
		return {};
	}
}

/** The video's sections as the editor measured them, for the music's plan. */
export const soundTimelineInput = z.object({
	cut1: z.number().min(0).max(60),
	cut2: z.number().min(0).max(120),
	total: z.number().min(3).max(180),
	win: z.number().min(0).max(180).nullable(),
});
export type SoundTimelineInput = z.infer<typeof soundTimelineInput>;

/** "Make the sound" and its parts made again, with the person's words. */
export const makeSoundInput = z.object({
	id: idSchema,
	/** "missing": only what failed or was never made. */
	part: z.enum(["all", "music", "fx", "voice", "missing"]),
	note: z.string().trim().max(300).optional(),
	timeline: soundTimelineInput,
});
export type MakeSoundInput = z.infer<typeof makeSoundInput>;

export const soundSwitchInput = z.object({
	id: idSchema,
	off: z.boolean().optional(),
	voice: z.boolean().optional(),
});

/** What the editor shows of a campaign's sound. */
export interface SoundView {
	off: boolean;
	voice: boolean;
	/** Something is being made right now. */
	making: boolean;
	music: { ready: boolean; summary: string | null; seconds: number | null };
	/** Effects made, by role. */
	fx: SfxRole[];
	voiceReady: boolean;
	/** Some files were made before loudness matching. */
	stale: boolean;
	/** The latest failures, in words, newest first. */
	errors: string[];
	reference: { used: boolean; note: string | null } | null;
	/** Prompts, for admins only. */
	brief: StoredBrief | null;
}
