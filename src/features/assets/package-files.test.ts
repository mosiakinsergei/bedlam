import { describe, expect, it } from "vitest";
import {
	assetFolder,
	assetIsDownloadOnly,
	assignZipPaths,
	classifyPackagePath,
	motionFolder,
	motionIsDownloadOnly,
	shownAssetSql,
	zipFileName,
} from "./package-files";

describe("previewable or download-only", () => {
	it("shows browser images, animated GIF included, and nothing else", () => {
		for (const mime of [
			"image/png",
			"image/jpeg",
			"image/gif",
			"image/webp",
			"image/avif",
		])
			expect(assetIsDownloadOnly({ mimeType: mime, downloadOnly: false })).toBe(
				false,
			);
		for (const mime of [
			"image/svg+xml",
			"image/vnd.adobe.photoshop",
			"image/tiff",
			"application/postscript",
			"application/pdf",
			"font/otf",
			"application/zip",
		])
			expect(assetIsDownloadOnly({ mimeType: mime, downloadOnly: false })).toBe(
				true,
			);
		// A PNG from sources/ or a PNG sequence stays download-only.
		expect(
			assetIsDownloadOnly({ mimeType: "image/png", downloadOnly: true }),
		).toBe(true);
	});

	it("shows motion files a browser plays, or will once the MOV preview is made", () => {
		const file = (patch: Partial<Parameters<typeof motionIsDownloadOnly>[0]>) =>
			motionIsDownloadOnly({
				downloadOnly: false,
				inlinePlayback: true,
				previewStatus: null,
				...patch,
			});
		expect(file({})).toBe(false);
		expect(file({ downloadOnly: true })).toBe(true);
		expect(file({ inlinePlayback: false })).toBe(true); // AEP, AAC-less …
		for (const status of ["pending", "processing", "ready"])
			expect(file({ inlinePlayback: false, previewStatus: status })).toBe(
				false,
			);
		expect(file({ inlinePlayback: false, previewStatus: "failed" })).toBe(true);
	});

	it("says the same in SQL", () => {
		expect(shownAssetSql("x")).toBe(
			"(x.download_only = 0 AND x.mime_type IN ('image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif'))",
		);
	});
});

describe("package layout", () => {
	const cases: [string, unknown][] = [
		[
			"logo/logo.png",
			{
				use: "asset",
				category: "logo",
				mime: "image/png",
				downloadOnly: false,
			},
		],
		[
			"characters/zeus-idle.gif",
			{
				use: "asset",
				category: "character",
				mime: "image/gif",
				downloadOnly: false,
			},
		],
		[
			"slot/symbols-animated/high-crown.win.gif",
			{
				use: "asset",
				category: "assets",
				mime: "image/gif",
				downloadOnly: false,
			},
		],
		[
			"key-art/banner-wide.jpg",
			{
				use: "asset",
				category: "assets",
				mime: "image/jpeg",
				downloadOnly: false,
			},
		],
		[
			"table/wheel.png",
			{
				use: "asset",
				category: "assets",
				mime: "image/png",
				downloadOnly: false,
			},
		],
		[
			"characters/wolf-tail.frames/000.png",
			{
				use: "asset",
				category: "character",
				mime: "image/png",
				downloadOnly: true,
			},
		],
		[
			"logo/logo.svg",
			{
				use: "asset",
				category: "logo",
				mime: "image/svg+xml",
				downloadOnly: false,
			},
		],
		[
			"sources/key-art-layered.psd",
			{
				use: "asset",
				category: "assets",
				mime: "image/vnd.adobe.photoshop",
				downloadOnly: true,
			},
		],
		[
			"sources/fonts/GameFont-Bold.otf",
			{
				use: "asset",
				category: "assets",
				mime: "font/otf",
				downloadOnly: true,
			},
		],
		[
			"sources/game-guide.pdf",
			{
				use: "asset",
				category: "assets",
				mime: "application/pdf",
				downloadOnly: true,
			},
		],
		[
			"sources/logo.png",
			{
				use: "asset",
				category: "assets",
				mime: "image/png",
				downloadOnly: true,
			},
		],
		[
			"sources/gameplay-recording-1.mp4",
			{ use: "motion", kind: "raw", mime: "video/mp4", downloadOnly: true },
		],
		[
			"sources/project.aep",
			{
				use: "motion",
				kind: "project",
				mime: "application/vnd.adobe.aftereffects.project",
				downloadOnly: true,
			},
		],
		[
			"gameplay/reference/reels.jpg",
			{
				use: "asset",
				category: "assets",
				mime: "image/jpeg",
				downloadOnly: false,
			},
		],
		[
			"gameplay/portrait/win-01.mp4",
			{ use: "motion", kind: "raw", mime: "video/mp4", downloadOnly: false },
		],
	];
	it.each(cases)("%s", (path, expected) => {
		expect(classifyPackagePath(path)).toEqual(expected);
	});

	it("leaves out notes, the provider's pack and stray files", () => {
		const skip = (path: string) => classifyPackagePath(path);
		expect(skip("game.txt")).toMatchObject({ use: "skip", warn: false });
		expect(skip("intake.json")).toMatchObject({ use: "skip", warn: false });
		expect(skip("INTAKE.md")).toMatchObject({ use: "skip", warn: false });
		expect(skip(".DS_Store")).toMatchObject({ use: "skip", warn: false });
		expect(skip("slot/.DS_Store")).toMatchObject({ use: "skip", warn: false });
		expect(skip("media-pack-from-provider/Game Art/a.png")).toMatchObject({
			use: "skip",
			warn: false,
		});
		expect(skip("banner.png")).toMatchObject({ use: "skip", warn: true });
		expect(skip("extras/banner.png")).toMatchObject({
			use: "skip",
			warn: true,
		});
		expect(skip("gameplay/notes.txt")).toMatchObject({
			use: "skip",
			warn: true,
		});
		expect(skip("slot/symbols-animated/wild.webm")).toMatchObject({
			use: "skip",
			warn: true,
		});
	});
});

describe("Download all assets", () => {
	const file = (patch: {
		filename: string;
		packagePath?: string | null;
		folder?: string;
	}) => ({
		objectKey: "k",
		bytes: 1,
		packagePath: null,
		folder: "other",
		...patch,
	});

	it("keeps package paths and files uploads by role", () => {
		const paths = assignZipPaths([
			file({ filename: "wild.png", packagePath: "slot/symbols/wild.png" }),
			file({
				filename: "000.png",
				packagePath: "characters/wolf-tail.frames/000.png",
			}),
			file({ filename: "Wild.PNG", folder: "slot/symbols" }),
			file({ filename: "wild.png", folder: "slot/symbols" }),
			file({ filename: "../../etc/passwd", packagePath: "../sources/a.pdf" }),
			file({ filename: "a/b.png", folder: "other" }),
		]).map((f) => f.path);
		expect(paths).toEqual([
			"slot/symbols/wild.png",
			"characters/wolf-tail.frames/000.png",
			"slot/symbols/Wild (2).PNG",
			"slot/symbols/wild (3).png",
			"sources/a.pdf",
			"other/a_b.png",
		]);
	});

	it("puts uploads in the package's folders", () => {
		const asset = (
			role: string | null,
			category = "assets",
			downloadOnly = false,
			gameCategory: "slot" | "live" = "slot",
		) => assetFolder({ role, category, downloadOnly, gameCategory });
		expect(asset("symbol")).toBe("slot/symbols");
		expect(asset("symbol", "assets", false, "live")).toBe("table");
		expect(asset("win_screen")).toBe("slot/win-screens");
		expect(asset("key_art")).toBe("key-art");
		expect(asset(null, "logo")).toBe("logo");
		expect(asset(null, "character")).toBe("characters");
		expect(asset(null)).toBe("other");
		expect(asset("logo", "logo", true)).toBe("sources");
		expect(motionFolder({ kind: "raw", downloadOnly: false })).toBe("gameplay");
		expect(motionFolder({ kind: "audio", downloadOnly: false })).toBe("audio");
		expect(motionFolder({ kind: "project", downloadOnly: false })).toBe(
			"sources",
		);
		expect(motionFolder({ kind: "raw", downloadOnly: true })).toBe("sources");
	});

	it("names the archive after the game and the day", () => {
		const day = new Date("2026-10-24T12:00:00Z");
		expect(zipFileName("Big Bass Halloween 2", day)).toBe(
			"Big Bass Halloween 2_assets_2026-10-24.zip",
		);
		expect(zipFileName('Huff N/Puff: "Grand"?', day)).toBe(
			"Huff N Puff Grand_assets_2026-10-24.zip",
		);
	});
});
