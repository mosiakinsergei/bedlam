import { useState } from "react";
import { cn } from "#/lib/utils";

/**
 * A brand kit's logos as same-origin, signed-in media URLs: `light` is the
 * kit's logo for dark backgrounds, `dark` the one for light backgrounds.
 */
export interface BrandLogos {
	light: string | null;
	dark: string | null;
}

/**
 * A brand's logo, small and fit inside its box without cropping. With both
 * kit logos, each theme gets the one made for it; with one, it sits on a
 * small backdrop of the colour it was made for wherever the page's theme
 * would not suit it. With none, or when the image fails, the brand name
 * shows as plain text. Pass `decorative` when the name is shown beside it.
 */
export function BrandLogo({
	name,
	logo,
	decorative = false,
	className,
}: {
	name: string;
	logo: BrandLogos | undefined;
	decorative?: boolean;
	className?: string;
}) {
	const [failed, setFailed] = useState<string[]>([]);
	const ok = (src: string | null) =>
		src && !failed.includes(src) ? src : null;
	const light = ok(logo?.light ?? null);
	const dark = ok(logo?.dark ?? null);
	const alt = decorative ? "" : name;
	const onError = (src: string) => () => setFailed((f) => [...f, src]);
	const img = (src: string, extra?: string) => (
		<img
			key={src}
			src={src}
			alt={alt}
			loading="lazy"
			decoding="async"
			onError={onError(src)}
			className={cn("h-full w-auto max-w-32 object-contain", extra)}
		/>
	);

	if (!light && !dark)
		return decorative ? null : (
			<span className={cn("text-sm font-medium text-foreground", className)}>
				{name}
			</span>
		);

	if (light && dark)
		return (
			<span className={cn("inline-flex h-5 shrink-0 items-center", className)}>
				{img(dark, "dark:hidden")}
				{img(light, "hidden dark:block")}
			</span>
		);

	// One logo: give it the background it was made for when the theme differs.
	return (
		<span
			className={cn(
				"inline-flex h-5 shrink-0 items-center rounded-sm",
				light
					? "bg-foreground px-1 py-0.5 dark:bg-transparent dark:p-0"
					: "dark:bg-foreground dark:px-1 dark:py-0.5",
				className,
			)}
		>
			{img((light ?? dark) as string)}
		</span>
	);
}
