import { Check, Copy } from "lucide-react";
import { type ComponentProps, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "#/components/ui/button";
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "#/components/ui/tooltip";

/** The browser can put an image on the clipboard (not every one can). */
export function useCanCopyImages() {
	const [can, setCan] = useState(false);
	useEffect(() => {
		setCan(
			typeof ClipboardItem !== "undefined" &&
				typeof navigator.clipboard?.write === "function",
		);
	}, []);
	return can;
}

/** An image file as PNG, the one image type every clipboard takes. */
async function asPng(blob: Blob): Promise<Blob> {
	if (blob.type === "image/png") return blob;
	const url = URL.createObjectURL(blob);
	try {
		const img = new Image();
		img.src = url;
		await img.decode();
		const canvas = document.createElement("canvas");
		canvas.width = img.naturalWidth || 512;
		canvas.height = img.naturalHeight || 512;
		canvas.getContext("2d")?.drawImage(img, 0, 0);
		return await new Promise((resolve, reject) =>
			canvas.toBlob(
				(png) => (png ? resolve(png) : reject(new Error("No PNG"))),
				"image/png",
			),
		);
	} finally {
		URL.revokeObjectURL(url);
	}
}

/**
 * Puts an image on the clipboard. The fetch is handed over as a promise
 * so Safari keeps the click's permission while it loads.
 */
export function copyImage(url: string) {
	const png = fetch(url, { credentials: "same-origin" })
		.then((r) => {
			if (!r.ok) throw new Error(`HTTP ${r.status}`);
			return r.blob();
		})
		.then(asPng);
	return navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
}

/**
 * Copies text or an image, then shows a check for a moment and a toast,
 * so the person knows it worked without looking away.
 */
export function CopyButton({
	what,
	text,
	imageUrl,
	label,
	iconOnly = false,
	variant = "outline",
	size = "sm",
	className,
}: {
	/** What is copied, for the toast and the accessible name: "Disclaimer". */
	what: string;
	text?: string;
	imageUrl?: string;
	label?: string;
	iconOnly?: boolean;
	variant?: ComponentProps<typeof Button>["variant"];
	size?: ComponentProps<typeof Button>["size"];
	className?: string;
}) {
	const [done, setDone] = useState(false);
	const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
	useEffect(() => () => clearTimeout(timer.current), []);
	const copy = async () => {
		try {
			if (imageUrl) await copyImage(imageUrl);
			else await navigator.clipboard.writeText(text ?? "");
			setDone(true);
			clearTimeout(timer.current);
			timer.current = setTimeout(() => setDone(false), 1500);
			toast.success(`${what} copied`);
		} catch {
			toast.error(
				imageUrl
					? "This browser couldn't copy the image. Download it instead."
					: "Couldn't copy. Select the text and copy it instead.",
			);
		}
	};
	const icon = done ? (
		<Check data-icon="inline-start" />
	) : (
		<Copy data-icon="inline-start" />
	);
	const button = (
		<Button
			type="button"
			variant={variant}
			size={iconOnly ? (size === "sm" ? "icon-sm" : "icon") : size}
			aria-label={iconOnly ? `Copy ${what.toLowerCase()}` : undefined}
			onClick={() => void copy()}
			className={className}
		>
			{icon}
			{!iconOnly && (done ? "Copied" : (label ?? "Copy"))}
		</Button>
	);
	if (!iconOnly) return button;
	return (
		<Tooltip>
			<TooltipTrigger asChild>{button}</TooltipTrigger>
			<TooltipContent>
				{done ? "Copied" : `Copy ${what.toLowerCase()}`}
			</TooltipContent>
		</Tooltip>
	);
}
