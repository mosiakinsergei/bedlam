import type { BrandFileKind } from "./brand-files";
import type { Version, ZoneChannel, Zones } from "./formats";
import type { LetterCase, TextRole } from "./schemas";

/** Shapes the brand kit, compliance and automation settings pages receive. */

/** A stored file as the pages see it: brand kit files and compliance badges. */
export interface StoredFileView<K extends string = string> {
	id: string;
	kind: K;
	label: string;
	filename: string;
	mimeType: string;
	byteSize: number;
	width: number | null;
	height: number | null;
	revision: number;
	/** Inline URL when the browser can show the file, else null. */
	previewUrl: string | null;
	downloadUrl: string;
}

export type BrandFileView = StoredFileView<BrandFileKind>;
export type ComplianceFileView = StoredFileView<"badge">;

export interface TextStyleView {
	id: string;
	role: TextRole;
	name: string;
	fontFileId: string | null;
	fontWeight: number;
	fontSize: number;
	color: string;
	gradient: string[] | null;
	letterCase: LetterCase;
	letterSpacing: number;
	lineHeight: number;
	strokeColor: string | null;
	strokeWidth: number;
	glowColor: string | null;
	glowBlur: number;
	/** A drop shadow below the letters; null for none. */
	shadowColor: string | null;
	shadowY: number;
	shadowBlur: number;
	revision: number;
}

export interface DisclaimerView {
	id: string;
	marketId: string;
	/** OSMM, PSMM or YouTube PGM (PGM's are kept in their own table). */
	channel: Version;
	variant: string;
	body: string;
	badgeFileId: string | null;
	aiLabelFileId: string | null;
	version: number;
	status: "draft" | "approved" | "retired";
	approvedBy: string | null;
	approvedAt: string | null;
	updatedAt: string;
	updatedBy: string;
	revision: number;
}

export interface AdFormatView {
	id: string;
	name: string;
	width: number;
	height: number;
	zones: Zones | null;
	/** The channels the owner's list makes it valid for; empty: legacy. */
	channels: ZoneChannel[];
	revision: number;
	updatedAt: string;
	updatedBy: string;
}

export interface MarketLocaleView {
	marketId: string;
	code: string;
	name: string;
	locale: {
		language: string;
		currency: string;
		amountPattern: string;
		thousandsSeparator: string;
		decimalSeparator: string;
		revision: number;
	} | null;
}
