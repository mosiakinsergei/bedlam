import { Clapperboard, Film, FolderKanban, Images } from "lucide-react";
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "#/components/ui/tooltip";
import type { ContentCounts } from "#/features/games/types";
import { cn } from "#/lib/utils";

export const INDICATORS = [
	{ key: "assets", label: "Static assets", icon: Images },
	{ key: "raw", label: "Raw screencasts", icon: Clapperboard },
	{ key: "edited", label: "Edited screencasts", icon: Film },
	{ key: "projects", label: "Projects", icon: FolderKanban },
] as const satisfies readonly {
	key: keyof ContentCounts;
	label: string;
	icon: unknown;
}[];

/**
 * Four availability indicators derived from recorded content. Presence means
 * records exist, not that an external link is reachable. Counts are always
 * shown as text so meaning never depends on color alone.
 */
export function ContentIndicators({
	counts,
	className,
}: {
	counts: ContentCounts;
	className?: string;
}) {
	return (
		<ul
			className={cn("flex flex-wrap items-center gap-1", className)}
			aria-label="Recorded content"
		>
			{INDICATORS.map(({ key, label, icon: Icon }) => {
				const count = counts[key];
				return (
					<li key={key}>
						<Tooltip>
							<TooltipTrigger asChild>
								<span
									role="img"
									// biome-ignore lint/a11y/noNoninteractiveTabindex: tooltip must be keyboard reachable.
									tabIndex={0}
									className={cn(
										"inline-flex h-6 items-center gap-1 rounded-md border px-1.5 text-xs tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring",
										count > 0
											? "bg-secondary text-secondary-foreground"
											: "border-dashed text-muted-foreground",
									)}
									aria-label={`${label}: ${count === 0 ? "none recorded" : count}`}
								>
									<Icon className="size-3.5" aria-hidden="true" />
									{count}
								</span>
							</TooltipTrigger>
							<TooltipContent>
								{label}: {count === 0 ? "none recorded" : `${count} recorded`}
							</TooltipContent>
						</Tooltip>
					</li>
				);
			})}
		</ul>
	);
}
