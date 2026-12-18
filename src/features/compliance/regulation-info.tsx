import { Scale } from "lucide-react";
import { Button } from "#/components/ui/button";
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "#/components/ui/tooltip";
import {
	describeWinLimit,
	type WinRule,
} from "#/features/automation/win-limits";
import { MARKET_RULES, type MarketRules, offerAllowed } from "./rules";

/**
 * The market's regulation at a glance, for people creating campaigns: they
 * don't edit or apply it (the AI and the checks do), so it sits behind an
 * icon with a tooltip.
 */
export function RegulationInfo({
	market,
	channel,
	rules,
	winLimit,
}: {
	market: string;
	channel: "osmm" | "psmm" | null;
	rules: MarketRules;
	winLimit: WinRule | null;
}) {
	const active = MARKET_RULES.filter((r) => rules.rules.includes(r.id));
	return (
		<Tooltip>
			<TooltipTrigger asChild>
				<Button
					type="button"
					variant="ghost"
					size="icon-sm"
					aria-label={`${market} regulation`}
				>
					<Scale />
				</Button>
			</TooltipTrigger>
			<TooltipContent className="max-w-sm text-left">
				<div className="flex flex-col gap-1.5 py-1">
					<p className="font-semibold">
						{market}
						{channel ? ` · ${channel.toUpperCase()}` : ""}: the AI follows these
						rules
					</p>
					<ul className="list-inside list-disc">
						{channel && (
							<li>
								{offerAllowed(channel, rules)
									? "The welcome offer replaces the copy"
									: channel === "psmm"
										? "No welcome offer in this market"
										: "No paid offer (organic)"}
							</li>
						)}
						{channel && <li>Wins on screen: {describeWinLimit(winLimit)}</li>}
						{active.map((r) => (
							<li key={r.id}>{r.label}</li>
						))}
					</ul>
					{rules.notes && <p className="opacity-90">{rules.notes}</p>}
					{active.length === 0 && !rules.notes && (
						<p className="opacity-90">
							No market rules recorded yet beyond the disclaimer.
						</p>
					)}
				</div>
			</TooltipContent>
		</Tooltip>
	);
}
