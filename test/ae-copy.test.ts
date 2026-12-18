import { describe, expect, it } from "vitest";
import { aeCopyKey, needsAeCopy } from "#/render/ae-copy";
import type { Renderer } from "#/server/db/campaign-renders.server";
import {
	aeCopyStates,
	webmFiles,
	withAeCopies,
} from "#/server/storage/ae-footage.server";
import { aeArgs, probedSource } from "../render/preview/args.mjs";

describe("the After Effects copy's ffmpeg command", () => {
	it("decodes VP9 with libvpx to keep the alpha and writes ProRes 4444", () => {
		const args = aeArgs("/data/source", "/data/out.mov", 4, {
			codec: "vp9",
			alpha: true,
		});
		// The decoder is chosen before the input; ffmpeg's own VP9 decoder drops alpha.
		const decoder = args.indexOf("libvpx-vp9");
		expect(decoder).toBeGreaterThan(-1);
		expect(args[decoder - 1]).toBe("-c:v");
		expect(decoder).toBeLessThan(args.indexOf("-i"));
		const after = args.slice(args.indexOf("-i"));
		expect(after.join(" ")).toContain("-c:v prores_ks -profile:v 4444");
		// A fixed quantiser and 8-bit alpha: half the default's size, same look.
		expect(after.join(" ")).toContain("-alpha_bits 8 -qscale:v 8");
		expect(after.join(" ")).toContain("-pix_fmt yuva444p10le");
		expect(after).toContain("-an");
		expect(args.slice(-1)).toEqual(["/data/out.mov"]);
		expect(args[args.indexOf("-f") + 1]).toBe("mov");
	});

	it("uses libvpx for VP8 alpha, and H.264 with sound without alpha", () => {
		const vp8 = aeArgs("i", "o", 2, { codec: "vp8", alpha: true });
		expect(vp8[vp8.indexOf("-i") - 1]).toBe("libvpx");
		const opaque = aeArgs("i", "o", 2, { codec: "vp9", alpha: false });
		expect(opaque).not.toContain("prores_ks");
		expect(opaque).not.toContain("libvpx-vp9");
		expect(opaque.join(" ")).toContain("-c:v libx264");
		expect(opaque.join(" ")).toContain("-c:a aac");
	});

	it("reads the codec and alpha flag from ffprobe", () => {
		expect(
			probedSource({
				streams: [{ codec_name: "vp9", tags: { alpha_mode: "1" } }],
				format: { duration: "6.04" },
			}),
		).toEqual({ codec: "vp9", alpha: true, seconds: 6.04 });
		expect(
			probedSource({ streams: [{ codec_name: "h264" }], format: {} }),
		).toEqual({ codec: "h264", alpha: false, seconds: null });
		expect(probedSource(null)).toEqual({
			codec: null,
			alpha: false,
			seconds: null,
		});
	});
});

describe("After Effects copies", () => {
	const bucket = (stored: string[]) =>
		({
			head: async (key: string) => (stored.includes(key) ? {} : null),
		}) as unknown as R2Bucket;

	it("are needed for WebM only and sit beside the original", () => {
		expect(needsAeCopy("video/webm")).toBe(true);
		expect(needsAeCopy("video/webm; codecs=vp9")).toBe(true);
		expect(needsAeCopy("video/mp4")).toBe(false);
		expect(aeCopyKey("campaigns/c1/slots/x.webm")).toBe(
			"campaigns/c1/slots/x.webm.ae.mov",
		);
		expect(withAeCopies(["a.webm", "b.mp4"])).toEqual([
			"a.webm",
			"b.mp4",
			"a.webm.ae.mov",
		]);
	});

	it("lists the WebM files a campaign's formats use", () => {
		const files = webmFiles([
			{
				files: {
					"cut.webm": { key: "k/cut.webm", mime: "video/webm", bytes: 1 },
					"hook.mp4": { key: "k/hook.mp4", mime: "video/mp4", bytes: 1 },
				},
			},
			{
				files: {
					"cut.webm": { key: "k/cut.webm", mime: "video/webm", bytes: 1 },
				},
			},
		]);
		expect([...files]).toEqual([["cut.webm", "k/cut.webm"]]);
	});

	it("reports made copies, asks the render Worker for the rest", async () => {
		const asked: string[][] = [];
		const renderer: Renderer = {
			start: async () => {},
			convertForAe: async (keys) => {
				asked.push(keys);
				return { "b.webm": "converting" };
			},
		};
		const states = await aeCopyStates(
			bucket(["a.webm.ae.mov"]),
			renderer,
			["a.webm", "b.webm", "c.webm"],
		);
		expect(asked).toEqual([["b.webm", "c.webm"]]);
		expect(states).toEqual({
			"a.webm": "ready",
			"b.webm": "converting",
			"c.webm": "unavailable",
		});
	});

	it("reads a render Worker from before the copies as unavailable", async () => {
		const old: Renderer = {
			start: async () => {},
			convertForAe: async () => {
				throw new Error("The RPC receiver does not implement the method");
			},
		};
		expect(await aeCopyStates(bucket([]), old, ["a.webm"])).toEqual({
			"a.webm": "unavailable",
		});
		expect(await aeCopyStates(bucket([]), null, ["a.webm"])).toEqual({
			"a.webm": "unavailable",
		});
	});
});
