import type { AssetCategory } from "#/features/assets/files";
import type { GameCategory } from "#/features/games/categories";
import type {
	AssetGroup,
	AssetOrigin,
	DescriptionView,
	ProfileView,
} from "#/features/manifest/describe";
import type { MotionKind, PreviewStatus } from "#/features/motion/files";
import type { ScreencastKind } from "#/features/screencasts/schemas";

export interface AssetView {
	id: string;
	category: AssetCategory;
	label: string;
	filename: string;
	mimeType: string;
	byteSize: number;
	width: number | null;
	height: number | null;
	/** Authenticated same-origin preview, or null when no safe preview exists. */
	previewUrl: string | null;
	downloadUrl: string;
	hasPreviewDerivative: boolean;
	/**
	 * Left off the game page and kept for "Download all assets" (and Add
	 * content): a type no browser previews, or a package source.
	 */
	downloadOnly: boolean;
	revision: number;
	displayOrder: number;
	/** Email of whoever added it; null for content added before ownership. */
	createdBy: string | null;
	/** Not the provider's own art: AI-made, cut from a master, or a gameplay still. */
	origin: AssetOrigin | null;
	/** The library section it shows under, from its described role. */
	group: AssetGroup;
	/** Its manifest entry; null until described. */
	description: DescriptionView | null;
}

export interface ScreencastView {
	id: string;
	kind: ScreencastKind;
	url: string;
	label: string | null;
	revision: number;
	createdBy: string | null;
}

/** A video, audio or After Effects file stored in private R2. */
export interface MotionFileView {
	id: string;
	kind: MotionKind;
	label: string;
	filename: string;
	mimeType: string;
	byteSize: number;
	/**
	 * Inline playback URL (the file itself, or its WebM preview for a MOV),
	 * or null when there is nothing a browser can play yet.
	 */
	playUrl: string | null;
	/**
	 * The WebM preview of a QuickTime file: pending or processing while
	 * ffmpeg makes it, failed when it couldn't (download only). Null for
	 * files that play as they are or have no preview.
	 */
	previewStatus: PreviewStatus | null;
	downloadUrl: string;
	/**
	 * Left off the game page and kept for "Download all assets" (and Add
	 * content): a package source, or nothing a browser can play.
	 */
	downloadOnly: boolean;
	revision: number;
	createdBy: string | null;
}

export interface ProjectView {
	id: string;
	revision: number;
	brandId: string;
	brandName: string;
	markets: { id: string; code: string; name: string }[];
	jiraKeys: string[];
	airUrl: string;
	driveUrl: string;
	updatedAt: string;
	createdBy: string | null;
}

export interface GameDetail {
	id: string;
	slug: string;
	name: string;
	aliases: string[];
	archived: boolean;
	category: GameCategory;
	revision: number;
	iconUrl: string | null;
	/** Square page logo; falls back to the thumbnail. */
	logoUrl: string | null;
	provider: { id: string; slug: string; name: string };
	/** Official game page on the provider's website, when recorded. */
	providerUrl: string | null;
	ranks: { marketId: string; code: string; name: string; rank: number }[];
	assets: AssetView[];
	screencasts: { raw: ScreencastView[]; edited: ScreencastView[] };
	projects: ProjectView[];
	motionFiles: MotionFileView[];
	/** What "Download all assets" holds: every file, download-only ones too. */
	download: { files: number; bytes: number; downloadOnly: number };
	updatedAt: string;
	updatedBy: string;
	/** What the AI knows about the game; null until written. */
	profile: ProfileView | null;
}
