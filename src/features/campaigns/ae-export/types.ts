import type { FormatId, Rect } from "#/render/types";

/**
 * The After Effects package as data: every file it carries and every comp
 * and layer the import script builds. Pure JSON (it is embedded in the
 * ExtendScript as a literal), in AE units: pixels, seconds, percent for
 * scale and opacity, degrees, and colours as 0-1 RGB.
 *
 * Field names avoid ES3 reserved words (`in`, `default`...) because the
 * script that reads them runs in ExtendScript.
 */

export type Vec2 = [number, number];
export type RGB = [number, number, number];

/** A fixed value, or keyframes at comp times (seconds). */
export type Keyed<T> = T | { keys: { t: number; v: T }[]; hold?: boolean };

export interface AeTransform {
	anchor?: Vec2;
	position?: Keyed<Vec2>;
	scale?: Keyed<Vec2>;
	rotation?: Keyed<number>;
	opacity?: Keyed<number>;
}

export type AeEffect =
	| { type: "blur"; amount: Keyed<number> }
	/** CSS brightness(): a multiplier, applied with Levels. */
	| { type: "brightness"; amount: Keyed<number> }
	| {
			type: "shadow";
			color: RGB;
			/** 0-1. */
			opacity: number;
			/** Degrees, AE's: 180 is straight down. */
			direction: number;
			distance: number;
			softness: number;
	  }
	| {
			/** A vertical gradient fill clipped to the layer's own alpha. */
			type: "gradient";
			from: RGB;
			to: RGB;
			start: Vec2;
			end: Vec2;
	  };

export interface AeMask {
	/** In the layer's own pixels. */
	rect: Rect;
	feather?: Vec2;
	mode?: "add" | "intersect";
	name?: string;
}

export interface AeText {
	text: string;
	/** PostScript name AE needs; `fontLabel` is how people know the font. */
	font: string;
	fontLabel: string;
	size: number;
	fill: RGB;
	applyFill: boolean;
	stroke: { color: RGB; width: number } | null;
	/** AE tracking (1/1000 em). */
	tracking: number;
	justify: "left" | "center";
	/** Paragraph text in a box of this size; point text when absent. */
	box?: Vec2;
	leading?: number;
	/** Source Text expression (the win counter counting up). */
	expression?: string;
}

interface LayerBase {
	name: string;
	/** In and out points, comp seconds. */
	from: number;
	to: number;
	transform: AeTransform;
	effects?: AeEffect[];
	masks?: AeMask[];
	blend?: "screen";
	guide?: boolean;
	/** False: the layer starts hidden (eye off). */
	visible?: boolean;
	comment?: string;
}

export type AeLayer = LayerBase &
	(
		| {
				type: "footage";
				file: string;
				/** Comp time at which the source's first frame plays. */
				start: number;
				/** AE stretch in percent (100 / playback rate). */
				stretch?: number;
		  }
		| {
				/** A sound file: no picture, so no transform, masks or effects. */
				type: "audio";
				file: string;
				start: number;
				/** Audio Levels in decibels (0 is the file as made). */
				level: Keyed<number>;
		  }
		| { type: "comp"; comp: string; start: number }
		| { type: "solid"; color: RGB; size: Vec2 }
		| { type: "null" }
		| { type: "text"; text: AeText }
		| {
				type: "guides";
				rects: { name: string; rect: Rect; color: RGB }[];
		  }
	);

export type AeFolder = "Elements" | "Sections" | "Resizes";

export interface AeComp {
	id: string;
	name: string;
	folder: AeFolder;
	width: number;
	height: number;
	duration: number;
	/** Bottom to top, as the script adds them. */
	layers: AeLayer[];
	comment?: string;
}

/** A gradient Bedlam draws in CSS, rendered to a PNG for the package. */
export interface Shade {
	width: number;
	height: number;
	/** CSS gradient of the box, drawn at `width` x `height`. */
	gradient:
		| { kind: "linear"; angle: number; stops: ShadeStop[] }
		| {
				kind: "radial";
				/** Centre in the box, pixels. */
				centre: Vec2;
				/** Radii in pixels (an ellipse when they differ). */
				radius: Vec2;
				stops: ShadeStop[];
		  };
}
export interface ShadeStop {
	/** 0-1 along the gradient. */
	at: number;
	color: string;
}

export interface AeFile {
	id: string;
	/** Path inside the package. */
	path: string;
	source:
		| { kind: "url"; url: string }
		/** An image AE can't import (WebP, AVIF), redrawn as PNG. */
		| { kind: "png"; url: string }
		| { kind: "shade"; shade: Shade }
		| { kind: "font"; url: string };
	/** Not imported into AE (fonts are installed, not imported). */
	importable: boolean;
	/** Why footage AE can't read is left out (the script lists it). */
	unreadable?: string;
	/** Pixel size for images and shades, when known. */
	width?: number;
	height?: number;
}

export interface AeFontNote {
	label: string;
	postscript: string;
	file: string | null;
	note?: string;
}

export interface AePackage {
	name: string;
	fps: number;
	files: AeFile[];
	/** Children before the comps that use them. */
	comps: AeComp[];
	/** The comp the script opens when it is done. */
	open: string;
	formats: FormatId[];
	fonts: AeFontNote[];
	notes: string[];
}
