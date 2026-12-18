// Measured from the owner's safe-zone PNGs of 2026-11-19 (green unsafe,
// white safe, red disclaimer), in pixels of the format's own canvas.

export type Point = [number, number];

export type CheckFormat = {
	id: CheckFormatId;
	label: string;
	channel: "psmm" | "osmm";
	surface: "stories" | "reels" | "feed";
	width: number;
	height: number;
	/** Where copy, logos and offers may sit, as polygons. */
	safe: Point[][];
	disclaimer?: [number, number, number, number];
	note: string;
};

export const CHECK_FORMAT_IDS = [
	"psmm-stories",
	"psmm-reels",
	"psmm-post-4x5",
	"psmm-post-1x1",
	"osmm-stories",
	"osmm-reels",
	"osmm-reels-cover",
] as const;
export type CheckFormatId = (typeof CHECK_FORMAT_IDS)[number];

const box = (x: number, y: number, w: number, h: number): Point[] => [
	[x, y],
	[x + w, y],
	[x + w, y + h],
	[x, y + h],
];

export const CHECK_FORMATS: Record<CheckFormatId, CheckFormat> = {
	"psmm-stories": {
		id: "psmm-stories",
		label: "PSMM · Stories (paid)",
		channel: "psmm",
		surface: "stories",
		width: 1080,
		height: 1920,
		safe: [box(65, 145, 950, 1432)],
		disclaimer: [0, 1741, 1080, 141],
		note: "Disclaimer in the red band, under the Learn more button.",
	},
	"psmm-reels": {
		id: "psmm-reels",
		label: "PSMM · Reels (paid)",
		channel: "psmm",
		surface: "reels",
		width: 1080,
		height: 1920,
		// The left side narrows at y 1007, the right at 1019 (the buttons column).
		safe: [
			[
				[60, 119],
				[1020, 119],
				[1020, 1019],
				[910, 1019],
				[910, 1362],
				[170, 1362],
				[170, 1007],
				[60, 1007],
			],
		],
		disclaimer: [170, 1362, 740, 118],
		note: "Narrower below the middle: the buttons column sits on the right.",
	},
	"psmm-post-4x5": {
		id: "psmm-post-4x5",
		label: "PSMM · Post 4:5 (paid)",
		channel: "psmm",
		surface: "feed",
		width: 1080,
		height: 1350,
		safe: [box(33, 33, 1014, 1284)],
		note: "33 px all round; the disclaimer may sit anywhere inside.",
	},
	"psmm-post-1x1": {
		id: "psmm-post-1x1",
		label: "PSMM · Post 1:1 (paid)",
		channel: "psmm",
		surface: "feed",
		width: 1080,
		height: 1080,
		safe: [box(33, 33, 1014, 1014)],
		note: "33 px all round; the disclaimer may sit anywhere inside.",
	},
	"osmm-stories": {
		id: "osmm-stories",
		label: "OSMM · Stories (organic)",
		channel: "osmm",
		surface: "stories",
		width: 1080,
		height: 1920,
		safe: [box(65, 145, 950, 1725)],
		note: "No brand logo in OSMM Stories.",
	},
	"osmm-reels": {
		id: "osmm-reels",
		label: "OSMM · Reels, animation (organic)",
		channel: "osmm",
		surface: "reels",
		width: 1080,
		height: 1920,
		safe: [
			[
				[60, 222],
				[1020, 222],
				[1020, 1028],
				[910, 1028],
				[910, 1535],
				[170, 1535],
				[170, 1028],
				[60, 1028],
			],
		],
		disclaimer: [170, 1535, 740, 135],
		note: "Narrower below the middle: the buttons column sits on the right.",
	},
	"osmm-reels-cover": {
		id: "osmm-reels-cover",
		label: "OSMM · Reels, static cover (organic)",
		channel: "osmm",
		surface: "reels",
		width: 1080,
		height: 1920,
		safe: [box(0, 285, 1080, 1350)],
		note: "The profile grid shows only the middle 4:5 of a static cover.",
	},
};

export type Detection = {
	format: CheckFormatId | null;
	/** The size the file name gives, if any. */
	namedSize: [number, number] | null;
	/** Why the format was picked, or what is missing. */
	reason: string;
};

const words = (name: string) =>
	name
		.toLowerCase()
		.replace(/\.[a-z0-9]+$/, "")
		.replace(/[^a-z0-9]+/g, " ");

export function detectFormat(
	name: string,
	kind: "image" | "video",
	actual?: [number, number] | null,
): Detection {
	const text = words(name);
	const size = /(\d{3,4})\s*x\s*(\d{3,4})/.exec(text);
	const namedSize: [number, number] | null = size
		? [Number(size[1]), Number(size[2])]
		: null;
	const [w, h] = namedSize ?? actual ?? [0, 0];

	const has = (re: RegExp) => re.test(` ${text} `);
	let channel: "psmm" | "osmm" | null = has(/psmm|paid|sponsored|\bads?\b/)
		? "psmm"
		: has(/osmm|organic/)
			? "osmm"
			: null;
	let surface: CheckFormat["surface"] | null = has(/stor(y|ies)/)
		? "stories"
		: has(/reels?\b/)
			? "reels"
			: has(/\b(post|feed)\b/)
				? "feed"
				: null;

	const ratio = h > 0 ? w / h : 0;
	const near = (r: number) => ratio > 0 && Math.abs(ratio - r) < 0.01;
	const square = has(/\b1 ?x ?1\b|square/) || near(1);
	const portrait = has(/\b4 ?x ?5\b|portrait/) || near(4 / 5);
	if (!surface && (square || portrait)) surface = "feed";
	// Only paid campaigns have posts.
	if (surface === "feed") channel = "psmm";

	if (!channel || !surface) {
		const missing = [!channel && "PSMM or OSMM", !surface && "Stories or Reels"]
			.filter(Boolean)
			.join(" and ");
		return {
			format: null,
			namedSize,
			reason: `The name doesn't say ${missing}.`,
		};
	}

	if (surface === "feed") {
		if (square)
			return { format: "psmm-post-1x1", namedSize, reason: "Post, 1:1" };
		if (portrait)
			return { format: "psmm-post-4x5", namedSize, reason: "Post, 4:5" };
		return { format: null, namedSize, reason: "A post, but not 1:1 or 4:5." };
	}
	if (surface === "stories")
		return { format: `${channel}-stories`, namedSize, reason: "Stories" };
	if (channel === "osmm" && (kind === "image" || has(/cover|static/)))
		return {
			format: "osmm-reels-cover",
			namedSize,
			reason: "Reels, a still: static cover",
		};
	return { format: `${channel}-reels`, namedSize, reason: "Reels" };
}

/** Problems with the file's size against its format, empty when it fits. */
export function sizeProblems(
	format: CheckFormat,
	actual: [number, number] | null,
	namedSize: [number, number] | null,
): string[] {
	const problems: string[] = [];
	const want = `${format.width}×${format.height}`;
	if (actual) {
		const [w, h] = actual;
		if (Math.abs(w / h - format.width / format.height) > 0.01)
			problems.push(
				`The file is ${w}×${h}, not the ${want} shape: it's shown letterboxed.`,
			);
		else if (w !== format.width)
			problems.push(`The file is ${w}×${h}; the format is ${want}.`);
	}
	if (
		namedSize &&
		actual &&
		(namedSize[0] !== actual[0] || namedSize[1] !== actual[1])
	)
		problems.push(
			`The name says ${namedSize[0]}×${namedSize[1]}, the file is ${actual[0]}×${actual[1]}.`,
		);
	return problems;
}
