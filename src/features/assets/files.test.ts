import { describe, expect, it } from "vitest";
import { inspectUpload, isActiveSvg, safeDownloadName } from "./files";

const bytes = (...b: number[]) =>
	new Uint8Array([...b, ...new Array(32).fill(0)]);
const text = (s: string) => new TextEncoder().encode(s);

describe("inspectUpload", () => {
	it("sniffs real types and ignores the declared MIME", () => {
		expect(
			inspectUpload(
				bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a),
				"a.png",
			),
		).toMatchObject({ ok: true, mime: "image/png", previewable: true });
		expect(inspectUpload(bytes(0xff, 0xd8, 0xff, 0xe0), "a.jpg")).toMatchObject(
			{ ok: true, mime: "image/jpeg" },
		);
		expect(inspectUpload(text("GIF89a......"), "a.gif")).toMatchObject({
			ok: true,
			mime: "image/gif",
		});
		expect(inspectUpload(text("RIFF\0\0\0\0WEBPVP8 "), "a.webp")).toMatchObject(
			{ ok: true, mime: "image/webp" },
		);
		expect(
			inspectUpload(
				new Uint8Array([0, 0, 0, 0x1c, ...text("ftypavif"), 0, 0, 0, 0]),
				"a.avif",
			),
		).toMatchObject({ ok: true, mime: "image/avif" });
	});
	it("accepts PSD/TIFF as downloads without a native preview", () => {
		expect(inspectUpload(text("8BPS\0\x01......"), "a.psd")).toMatchObject({
			ok: true,
			mime: "image/vnd.adobe.photoshop",
			previewable: false,
		});
		expect(inspectUpload(bytes(0x49, 0x49, 0x2a, 0x00), "a.tif")).toMatchObject(
			{ ok: true, mime: "image/tiff", previewable: false },
		);
	});
	it("rejects spoofed files", () => {
		expect(
			inspectUpload(text("<html><script>alert(1)</script>"), "logo.png").ok,
		).toBe(false);
		expect(inspectUpload(text("MZ\x90\0"), "logo.jpg").ok).toBe(false);
	});
	it("previews only inert SVG", () => {
		expect(
			inspectUpload(
				text(
					'<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"><rect/></svg>',
				),
				"a.svg",
			),
		).toMatchObject({ ok: true, mime: "image/svg+xml", previewable: true });
		expect(
			inspectUpload(text('<svg onload="alert(1)"></svg>'), "a.svg"),
		).toMatchObject({ ok: true, previewable: false });
	});
});

describe("isActiveSvg", () => {
	it.each([
		"<svg><script>x</script></svg>",
		'<svg><a href="javascript:x"/></svg>',
		"<svg><foreignObject/></svg>",
		'<svg><image href="https://evil.example/x.png"/></svg>',
		'<svg><use xlink:href="http://evil/x#a"/></svg>',
		"<svg><style>@import url(https://evil)</style></svg>",
	])("flags %s", (svg) => expect(isActiveSvg(svg)).toBe(true));
	it("allows internal references", () => {
		expect(
			isActiveSvg('<svg><use href="#a"/><rect fill="url(#g)"/></svg>'),
		).toBe(false);
	});
});

describe("safeDownloadName", () => {
	it("strips path and control characters", () => {
		expect(safeDownloadName("../../etc/pa\u0000ss\nwd.png")).toBe("passwd.png");
		expect(safeDownloadName("")).toBe("download");
	});
});
