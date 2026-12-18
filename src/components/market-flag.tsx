import { Globe } from "lucide-react";
import { useState } from "react";
import { marketCountry } from "#/lib/market-country";
import { cn } from "#/lib/utils";

/**
 * SVG flags from `country-flag-icons` (3:2), emitted as files and fetched only
 * when shown. Emoji flags don't render on Windows, so they aren't used.
 */
const FLAGS = import.meta.glob<string>(
	"/node_modules/country-flag-icons/3x2/*.svg",
	{ eager: true, query: "?no-inline", import: "default" },
);

function flagUrl(country: string | null) {
	return country
		? (FLAGS[`/node_modules/country-flag-icons/3x2/${country}.svg`] ?? null)
		: null;
}

/**
 * A market's country flag, 3:2 and decorative: the market's name or code is
 * always shown beside it. Markets without a country show a globe.
 */
export function MarketFlag({
	code,
	className,
}: {
	code: string;
	className?: string;
}) {
	const [failed, setFailed] = useState(false);
	const src = flagUrl(marketCountry(code));
	return (
		<span
			aria-hidden="true"
			className={cn(
				"inline-flex h-3 w-[1.125rem] shrink-0 items-center justify-center overflow-hidden rounded-[2px] bg-muted text-muted-foreground ring-1 ring-border",
				className,
			)}
		>
			{src && !failed ? (
				<img
					src={src}
					alt=""
					loading="lazy"
					decoding="async"
					className="size-full object-cover"
					onError={() => setFailed(true)}
				/>
			) : (
				<Globe className="size-[85%]" />
			)}
		</span>
	);
}

/** The flag with the market's name and code, or its code alone. */
export function MarketLabel({
	market,
	className,
	flagClassName,
	short = false,
}: {
	market: { code: string; name: string };
	className?: string;
	flagClassName?: string;
	/** Only the code beside the flag (the name goes in a title). */
	short?: boolean;
}) {
	return (
		<span
			className={cn("inline-flex min-w-0 items-center gap-1.5", className)}
			title={short ? market.name : undefined}
		>
			<MarketFlag code={market.code} className={flagClassName} />
			<span className="truncate">
				{short
					? market.code.toUpperCase()
					: `${market.name} (${market.code.toUpperCase()})`}
			</span>
		</span>
	);
}
