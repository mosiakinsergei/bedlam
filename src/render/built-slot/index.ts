/**
 * Slot Studio ("Built from game art"): the typed edge of the ported engine.
 * The engine itself (./engine) is the Slot Lab prototype as reviewed; this
 * module validates specs against a game's catalog and checks the result
 * against the zod schema, so whatever is stored, rendered or exported is a
 * SceneSpec.
 */
import {
	ctxFromCatalog,
	SCHEMA_DOC,
	timeline,
	validateSpec,
} from "./engine/spec";
import { type SceneSpec, sceneSpec } from "./schema";

/** Plain JSON, as stored and sent to the browser and the renderer. */
export type Json =
	| string
	| number
	| boolean
	| null
	| Json[]
	| { [key: string]: Json };

/**
 * A game's catalog entry as Slot Lab wrote it (elements by package path).
 * Only what the app reads is named; the engine reads the rest.
 */
export interface SlotCatalog {
	slug: string;
	dir: string;
	name?: string;
	symbols: { id: string; src: string; tier?: string }[];
	characters: { id: string; src: string }[];
	backgrounds: { id: string; src: string }[];
	effects?: (string | { id: string; src: string })[];
	winScreens?: { id: string; src: string }[];
	frame?: { src: string; reelsBg?: string } | null;
	logo?: { src: string } | null;
	/**
	 * Every logo of the game (added when the slot is loaded, not stored); the
	 * spec's logo.file picks one by id, else the catalog's logo shows.
	 */
	logos?: SlotLogo[];
	animated?: { id: string; kind: string; base: string; sheets: string[] }[];
	look?: Json;
	/** The game's own UI around the reels (game_slot_setups.hud), for specs without one. */
	hud?: Json;
	[key: string]: Json | undefined;
}

export type SlotLogo = {
	id: string;
	src: string;
	label: string;
	width: number | null;
	height: number | null;
	/** Same-origin preview for the picker. */
	preview: string;
	/** The logo the catalog picked at import, shown when the spec picks none. */
	isDefault: boolean;
};

export interface SpecCheck {
	ok: boolean;
	/** What the normaliser changed or dropped, for the person and the prompt model. */
	errors: string[];
	spec: SceneSpec;
}

/**
 * Normalises a spec for a game (unknown elements, ranges, defaults; older
 * versions migrated) and checks it against the schema. Throws only when the
 * normaliser's output breaks the schema, which is a bug, not bad input.
 */
export function checkSpec(
	input: unknown,
	catalog: SlotCatalog | null,
): SpecCheck {
	const result = validateSpec(input, catalog ? ctxFromCatalog(catalog) : {});
	const parsed = sceneSpec.safeParse(result.spec);
	if (!parsed.success)
		throw new Error(
			`Slot spec normaliser produced an invalid spec: ${parsed.error.issues
				.slice(0, 3)
				.map((i) => `${i.path.join(".")}: ${i.message}`)
				.join("; ")}`,
		);
	return { ok: result.ok, errors: result.errors, spec: parsed.data };
}

/** Length in seconds and the phases the timeline shows. */
export function specTimeline(spec: SceneSpec): {
	dur: number;
	phases: { kind: string; name: string; t0: number; t1: number; i?: number }[];
} {
	return timeline(spec);
}

/** The schema text the prompt model reads. */
export const SPEC_DOC: string = SCHEMA_DOC;
