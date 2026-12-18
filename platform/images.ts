/** The Cloudflare Images binding's transform chain, on sharp. */
import sharp from "sharp";

interface Transform {
	width?: number;
	height?: number;
	fit?: "scale-down" | "contain" | "cover" | "crop" | "pad";
	rotate?: number;
}

interface Output {
	format: string;
	quality?: number;
	background?: string;
}

const FIT = {
	"scale-down": "inside",
	contain: "inside",
	cover: "cover",
	crop: "cover",
	pad: "contain",
} as const;

class Chain {
	private steps: Transform[] = [];
	constructor(private readonly input: ReadableStream<Uint8Array>) {}
	transform(t: Transform) {
		this.steps.push(t);
		return this;
	}
	async output(o: Output) {
		const bytes = new Uint8Array(await new Response(this.input).arrayBuffer());
		let img = sharp(bytes, { failOn: "none", limitInputPixels: false }).rotate();
		for (const t of this.steps) {
			if (t.rotate) img = img.rotate(t.rotate);
			if (t.width || t.height)
				img = img.resize({
					width: t.width,
					height: t.height,
					fit: FIT[t.fit ?? "scale-down"] ?? "inside",
					withoutEnlargement: !t.fit || t.fit === "scale-down",
				});
		}
		const format = o.format.replace(/^image\//, "");
		if (o.background && format !== "png" && format !== "webp" && format !== "avif")
			img = img.flatten({ background: o.background });
		const quality = o.quality ?? 85;
		if (format === "jpeg" || format === "jpg") img = img.jpeg({ quality });
		else if (format === "webp") img = img.webp({ quality });
		else if (format === "avif") img = img.avif({ quality });
		else img = img.png();
		const out = await img.toBuffer();
		const type = `image/${format === "jpg" ? "jpeg" : format}`;
		return {
			image: () => new Response(out).body as ReadableStream<Uint8Array>,
			contentType: () => type,
			response: () => new Response(out, { headers: { "content-type": type } }),
		};
	}
}

export class NodeImagesBinding {
	input(stream: ReadableStream<Uint8Array>) {
		return new Chain(stream);
	}
	async info(stream: ReadableStream<Uint8Array>) {
		const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
		const m = await sharp(bytes).metadata();
		return {
			format: `image/${m.format}`,
			fileSize: bytes.byteLength,
			width: m.width ?? 0,
			height: m.height ?? 0,
		};
	}
}
