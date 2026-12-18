import { z } from "zod";
import type { AssetCategory } from "#/features/assets/files";
import {
	ASSET_ROLES,
	FRAMINGS,
	manifestAsset,
	manifestBody,
	POSES,
	SYMBOL_TIERS,
	USE_IN,
} from "./schema";

/**
 * Assets are the manifest: every static asset carries the manifest entry
 * that describes it, and the game's profile is the manifest's game section.
 * Shared by the upload review, the game page and the server.
 */

export const assetDescription = manifestAsset.omit({
	assetId: true,
	file: true,
});
export type AssetDescription = z.infer<typeof assetDescription>;

export const gameProfile = manifestBody.shape.game.omit({ slug: true });
export type GameProfile = z.infer<typeof gameProfile>;

export type DescriptionSource = "ai" | "edit" | "manifest";

export interface DescriptionView {
	description: AssetDescription;
	source: DescriptionSource;
	revision: number;
	updatedAt: string;
	updatedBy: string;
}

export interface ProfileView {
	profile: GameProfile;
	source: DescriptionSource;
	revision: number;
	updatedAt: string;
	updatedBy: string;
}

/**
 * Where a library image came from when it isn't the provider's art (set by
 * the package import): an AI-made stand-in for a missing symbol, a cut-out
 * from a layered master, or a still from a gameplay recording.
 */
export const ASSET_ORIGINS = ["generated", "extracted", "reference"] as const;
export type AssetOrigin = (typeof ASSET_ORIGINS)[number];

export function toOrigin(value: unknown): AssetOrigin | null {
	return (ASSET_ORIGINS as readonly unknown[]).includes(value)
		? (value as AssetOrigin)
		: null;
}

/** The sections the library shows, built from manifest roles. */
export const ASSET_GROUPS = [
	"logos",
	"characters",
	"symbols",
	"backgrounds",
	"props",
	"ui",
	"key_art",
	"references",
	"other",
] as const;
export type AssetGroup = (typeof ASSET_GROUPS)[number];
export const GROUP_LABELS: Record<AssetGroup, string> = {
	logos: "Logos",
	characters: "Characters",
	symbols: "Symbols",
	backgrounds: "Backgrounds and scenes",
	props: "Props and multipliers",
	ui: "UI and frames",
	key_art: "Key art",
	references: "Gameplay references",
	other: "Not described yet",
};

type Role = (typeof ASSET_ROLES)[number];
const ROLE_GROUP: Record<Role, AssetGroup> = {
	logo: "logos",
	character: "characters",
	symbol: "symbols",
	background: "backgrounds",
	prop: "props",
	multiplier: "props",
	frame: "ui",
	panel: "ui",
	win_screen: "ui",
	key_art: "key_art",
};

/** The group an asset shows under: its described role, else its upload category. */
export function groupFor(
	description: { role: Role } | null,
	category: AssetCategory,
	origin: AssetOrigin | null = null,
): AssetGroup {
	if (origin === "reference") return "references";
	if (description) return ROLE_GROUP[description.role];
	if (category === "logo") return "logos";
	if (category === "character") return "characters";
	return "other";
}

/** The old upload category kept in step with the role, for older readers. */
export function categoryFor(role: Role): AssetCategory {
	return role === "logo"
		? "logo"
		: role === "character"
			? "character"
			: "assets";
}

/** Roles in the order the editor lists them, with the group they land in. */
export const ROLE_OPTIONS = ASSET_ROLES.map((role) => ({
	role,
	group: ROLE_GROUP[role],
}));

export interface BackfillGame {
	id: string;
	slug: string;
	name: string;
	assets: number;
	described: number;
	/** Undescribed assets, in the order the backfill works through them. */
	pending: string[];
	hasProfile: boolean;
}

// AI replies ------------------------------------------------------------------

/**
 * The JSON schema the vision model must answer with (OpenRouter structured
 * output, strict). Optional manifest fields are nullable here and dropped
 * before validation.
 */
const stringList = (max: number) => ({
	type: "array",
	items: { type: "string" },
	maxItems: max,
});
const nullableEnum = (values: readonly string[]) => ({
	anyOf: [{ type: "string", enum: values }, { type: "null" }],
});
export const DESCRIPTION_JSON_SCHEMA = {
	type: "object",
	additionalProperties: false,
	required: [
		"label",
		"role",
		"subject",
		"tier",
		"pose",
		"framing",
		"alpha",
		"palette",
		"can_do",
		"must_not",
		"use_in",
		"value",
		"description",
		"notes",
	],
	properties: {
		label: { type: "string" },
		role: { type: "string", enum: ASSET_ROLES },
		subject: { type: "string" },
		tier: nullableEnum(SYMBOL_TIERS),
		pose: nullableEnum(POSES),
		framing: nullableEnum(FRAMINGS),
		alpha: { type: "boolean" },
		palette: stringList(4),
		can_do: stringList(12),
		must_not: stringList(12),
		use_in: { type: "array", items: { type: "string", enum: USE_IN } },
		value: { anyOf: [{ type: "number" }, { type: "null" }] },
		description: { type: "string" },
		notes: { anyOf: [{ type: "string" }, { type: "null" }] },
	},
} as const;

export const PROFILE_JSON_SCHEMA = {
	type: "object",
	additionalProperties: false,
	required: [
		"description",
		"theme",
		"mechanic",
		"features",
		"max_win_x",
		"win_style",
	],
	properties: {
		description: { type: "string" },
		theme: stringList(6),
		mechanic: { type: "string" },
		features: stringList(12),
		max_win_x: { anyOf: [{ type: "number" }, { type: "null" }] },
		win_style: {
			anyOf: [
				{
					type: "object",
					additionalProperties: false,
					required: ["font", "gradient", "stroke", "glow"],
					properties: {
						font: { type: "string", enum: ["rounded", "serif", "brand"] },
						gradient: { type: "array", items: { type: "string" } },
						stroke: { type: "string" },
						glow: { type: "string" },
					},
				},
				{ type: "null" },
			],
		},
	},
} as const;

export function toSlug(value: string) {
	return (
		value
			.toLowerCase()
			.normalize("NFKD")
			.replace(/[̀-ͯ]/g, "")
			.replace(/[^a-z0-9]+/g, "-")
			.replace(/^-+|-+$/g, "")
			.slice(0, 60)
			.replace(/-+$/, "") || "asset"
	);
}

const cleanWords = (value: unknown, max: number, slugs = false) =>
	(Array.isArray(value) ? value : [])
		.filter((v): v is string => typeof v === "string")
		.map((v) => (slugs ? toSlug(v) : v.trim().replace(/\s+/g, " ")))
		.filter((v, i, all) => v.length > 0 && all.indexOf(v) === i)
		.map((v) => v.slice(0, 120))
		.slice(0, max);

const text = (value: unknown, max: number) =>
	typeof value === "string" ? value.trim().slice(0, max) : "";

/**
 * Tidies a model reply into a description the schema accepts: nulls dropped,
 * words trimmed and de-duplicated, fields that don't apply to the role
 * removed. What it can't fix is left for validation to report.
 */
export function normalizeDescription(raw: unknown): {
	label: string;
	description: unknown;
} {
	const r = (raw && typeof raw === "object" ? raw : {}) as Record<
		string,
		unknown
	>;
	const role = r.role as Role;
	const out: Record<string, unknown> = {
		role,
		subject: toSlug(text(r.subject, 200) || text(r.label, 200)),
		alpha: r.alpha === true,
		palette: cleanWords(r.palette, 4, true),
		can_do: cleanWords(r.can_do, 12),
		must_not: cleanWords(r.must_not, 12),
		use_in: cleanWords(r.use_in, USE_IN.length).filter((u) =>
			(USE_IN as readonly string[]).includes(u),
		),
		description: text(r.description, 1000),
	};
	if (role === "symbol" && typeof r.tier === "string") out.tier = r.tier;
	if (typeof r.pose === "string") out.pose = r.pose;
	if (typeof r.framing === "string") out.framing = r.framing;
	if (role === "multiplier" && typeof r.value === "number" && r.value > 0)
		out.value = r.value;
	const notes = text(r.notes, 500);
	if (notes) out.notes = notes;
	return { label: text(r.label, 200), description: out };
}

export function normalizeProfile(raw: unknown): unknown {
	const r = (raw && typeof raw === "object" ? raw : {}) as Record<
		string,
		unknown
	>;
	const out: Record<string, unknown> = {
		description: text(r.description, 1500),
		theme: cleanWords(r.theme, 6, true),
		mechanic: text(r.mechanic, 300),
		features: cleanWords(r.features, 12),
	};
	if (typeof r.max_win_x === "number" && r.max_win_x > 0)
		out.max_win_x = r.max_win_x;
	const win = r.win_style as Record<string, unknown> | null | undefined;
	if (win && typeof win === "object") {
		const hex = (v: unknown) =>
			typeof v === "string" ? v.trim().toUpperCase() : v;
		const style = {
			font: win.font,
			gradient: Array.isArray(win.gradient)
				? win.gradient.slice(0, 4).map(hex)
				: [],
			stroke: hex(win.stroke),
			glow: hex(win.glow),
		};
		// A malformed win style is dropped rather than failing the profile.
		if (manifestBody.shape.game.shape.win_style.safeParse(style).success)
			out.win_style = style;
	}
	return out;
}

/** Validation messages for people, naming the field. */
export function describeIssues(error: z.ZodError) {
	return error.issues
		.slice(0, 10)
		.map((i) => `${i.path.join(".") || "description"}: ${i.message}`);
}

/** The cross-field rule the manifest enforces, checked before saving. */
export function descriptionProblems(d: AssetDescription) {
	return d.role === "multiplier" && d.value === undefined
		? ["A multiplier needs its value."]
		: [];
}

// Server function inputs ------------------------------------------------------

const id = z.string().trim().min(1).max(64);

export const describeInput = z.object({ assetId: id });

export const saveDescriptionsInput = z.object({
	gameId: id,
	items: z
		.array(
			z.object({
				assetId: id,
				label: z.string().trim().min(1).max(200).optional(),
				/** Validated in full on the server. */
				description: z.unknown(),
				/** The model that wrote it, when the person kept its answer. */
				model: z.string().max(200).nullable().optional(),
				/** The description's revision when editing one; absent for new ones. */
				revision: z.number().int().positive().nullable().optional(),
			}),
		)
		.min(1)
		.max(100),
});

export const profileInput = z.object({ gameId: id });

export const saveProfileInput = z.object({
	gameId: id,
	/** Null for a game that has no profile yet. */
	revision: z.number().int().positive().nullable(),
	profile: z.unknown(),
});
