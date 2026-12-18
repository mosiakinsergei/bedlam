import { Field, FieldDescription, FieldLabel } from "#/components/ui/field";
import { Spinner } from "#/components/ui/spinner";
import { ToggleGroup, ToggleGroupItem } from "#/components/ui/toggle-group";
import { FormError } from "#/features/admin/admin-ui";
import type { Version } from "#/features/automation/formats";
import { useAction } from "#/lib/use-action";
import { cn } from "#/lib/utils";
import { setChannelFn } from "./campaigns.functions";

/**
 * OSMM or PSMM, the version the editors show (owner, 2026-10-22): it
 * decides the text layout (copy, or the welcome offer) and the disclaimer,
 * never the art or motion, so the same visuals make both sets of files.
 * A campaign with the YouTube PGM version (owner, 2026-10-23) offers it as
 * a third, in 1920x1080. In the video working area the version shown is
 * the one rendered, so it shows as picked even before anyone chose
 * (`shownAsPicked`); PGM always shows as picked.
 */
export function ChannelChoice({
	id,
	campaignId,
	channel,
	chosen,
	pgm = false,
	description,
	shownAsPicked = false,
	inline = false,
}: {
	/** Unique per page: the choice can show in more than one place. */
	id: string;
	campaignId: string;
	/** The version shown. */
	channel: Version;
	chosen: boolean;
	/** Whether the campaign has the YouTube PGM version. */
	pgm?: boolean;
	description?: string;
	shownAsPicked?: boolean;
	/** Label beside the toggle, for a toolbar. */
	inline?: boolean;
}) {
	const set = useAction(setChannelFn);
	const value = chosen || shownAsPicked || channel === "pgm" ? channel : "";
	return (
		<Field
			orientation={inline ? "horizontal" : "vertical"}
			className={cn(inline && "w-auto")}
		>
			<FieldLabel
				id={`${id}-label`}
				className={cn("flex items-center gap-2", inline && "w-auto")}
			>
				Version
				{set.pending && <Spinner />}
			</FieldLabel>
			<ToggleGroup
				type="single"
				variant="outline"
				size="sm"
				aria-labelledby={`${id}-label`}
				className="w-fit"
				value={value}
				disabled={set.pending}
				onValueChange={(v) => {
					if (!v || v === value) return;
					void set.run({ id: campaignId, channel: v as Version });
				}}
			>
				<ToggleGroupItem value="osmm" className="px-3">
					OSMM · copy
				</ToggleGroupItem>
				<ToggleGroupItem value="psmm" className="px-3">
					PSMM · offer
				</ToggleGroupItem>
				{pgm && (
					<ToggleGroupItem value="pgm" className="px-3">
						PGM · YouTube
					</ToggleGroupItem>
				)}
			</ToggleGroup>
			{description && <FieldDescription>{description}</FieldDescription>}
			<FormError error={set.error} />
		</Field>
	);
}
