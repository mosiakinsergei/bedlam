import { Joystick } from "lucide-react";
import { useState } from "react";
import { cn } from "#/lib/utils";

function initials(name: string) {
	const letters = name
		.split(/\s+/)
		.filter((w) => /^[\p{L}\p{N}]/u.test(w))
		.slice(0, 2)
		.map((w) => w[0]?.toUpperCase())
		.join("");
	return letters || null;
}

/**
 * Small square game thumbnail reused in navigation, search, and cards.
 * Falls back to initials (or the Joystick icon) without a broken image.
 */
export function GameThumb({
	name,
	src,
	className,
}: {
	name: string;
	src: string | null;
	className?: string;
}) {
	const [failed, setFailed] = useState(false);
	const fallback = initials(name);
	return (
		<span
			className={cn(
				"relative inline-flex size-8 shrink-0 items-center justify-center overflow-hidden rounded-md border bg-muted text-xs font-semibold text-muted-foreground",
				className,
			)}
			aria-hidden="true"
		>
			{src && !failed ? (
				<img
					src={src}
					alt=""
					loading="lazy"
					decoding="async"
					// Fit, never crop: wide logos keep their full width.
					className="size-full object-contain"
					onError={() => setFailed(true)}
				/>
			) : fallback ? (
				fallback
			) : (
				<Joystick className="size-1/2" />
			)}
		</span>
	);
}
