import { CircleDashed, Clapperboard, ImageIcon } from "lucide-react";
import { Badge } from "#/components/ui/badge";
import type { Channel } from "#/features/automation/formats";
import { cn } from "#/lib/utils";

export type CampaignKind = "static" | "motion";

export const KIND_LABELS: Record<CampaignKind, string> = {
	static: "Static",
	motion: "Motion",
};

/**
 * Static ads or motion (videos), told apart by icon and word, never by
 * colour alone: an image for static, a clapperboard for motion.
 */
export function KindBadge({
	kind,
	className,
}: {
	kind: CampaignKind;
	className?: string;
}) {
	const Icon = kind === "static" ? ImageIcon : Clapperboard;
	return (
		<Badge
			variant={kind === "motion" ? "default" : "outline"}
			className={cn("gap-1", className)}
		>
			<Icon data-icon="inline-start" />
			{KIND_LABELS[kind]}
		</Badge>
	);
}

/** OSMM, PSMM, or "OSMM/PSMM later" while nobody has chosen. */
export function ChannelBadge({
	channel,
	chosen,
	className,
}: {
	channel: Channel;
	chosen: boolean;
	className?: string;
}) {
	if (!chosen)
		return (
			<Badge
				variant="outline"
				className={cn("text-muted-foreground", className)}
			>
				<CircleDashed data-icon="inline-start" />
				OSMM/PSMM later
			</Badge>
		);
	return (
		<Badge variant="secondary" className={className}>
			{channel.toUpperCase()}
		</Badge>
	);
}
