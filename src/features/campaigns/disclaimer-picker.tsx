import {
	Field,
	FieldDescription,
	FieldLabel,
	FieldLegend,
	FieldSet,
} from "#/components/ui/field";
import {
	Select,
	SelectContent,
	SelectGroup,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "#/components/ui/select";
import { Switch } from "#/components/ui/switch";
import { FormError } from "#/features/admin/admin-ui";
import type { Result } from "#/lib/result";
import { useAction } from "#/lib/use-action";
import { setDisclaimerFn } from "./static.functions";

export interface DisclaimerChoice {
	/** The approved texts to pick from: a language, or a version such as "long". */
	variants: string[];
	variant: string | null;
	aiLabel: boolean;
	/** European markets: the AI label can be switched on. */
	usesAiLabel: boolean;
	aiLabelUploaded: boolean;
}

/** "default" is the market's standard text; "sport-odds" reads "Sport odds". */
export const variantLabel = (v: string) =>
	v === "default"
		? "Standard"
		: (v.charAt(0).toUpperCase() + v.slice(1)).replace(/-/g, " ");

/**
 * The disclaimer's text (its language or version) and the AI label, saved at once and shared by
 * the static ads and the videos. Every badge of the market always shows.
 * The Resizer passes its own action, saving one export's choice.
 */
export function DisclaimerPicker({
	id = "video",
	campaignId,
	choice,
	action = setDisclaimerFn,
}: {
	/** Unique per page: the static and video editors can both show it. */
	id?: string;
	/** The campaign's id, or the action's own record (a Resizer export). */
	campaignId: string;
	choice: DisclaimerChoice;
	action?: (opts: {
		data: { id: string; variant: string; aiLabel: boolean };
	}) => Promise<Result>;
}) {
	const save = useAction(action, { success: "Disclaimer changed" });
	const variant = choice.variant ?? choice.variants[0] ?? "default";
	if (choice.variants.length < 2 && !choice.usesAiLabel) return null;
	const run = (next: { variant?: string; aiLabel?: boolean }) =>
		void save.run({
			id: campaignId,
			variant: next.variant ?? variant,
			aiLabel: next.aiLabel ?? choice.aiLabel,
		});
	return (
		<FieldSet>
			<FieldLegend variant="label">Disclaimer</FieldLegend>
			{choice.variants.length > 1 && (
				<Field>
					<FieldLabel htmlFor={`${id}-disclaimer`}>Text</FieldLabel>
					<Select
						value={variant}
						onValueChange={(v) => run({ variant: v })}
						disabled={save.pending}
					>
						<SelectTrigger id={`${id}-disclaimer`} className="w-full">
							<SelectValue />
						</SelectTrigger>
						<SelectContent>
							<SelectGroup>
								{choice.variants.map((v) => (
									<SelectItem key={v} value={v}>
										{variantLabel(v)}
									</SelectItem>
								))}
							</SelectGroup>
						</SelectContent>
					</Select>
				</Field>
			)}
			{choice.usesAiLabel && (
				<>
					<Field orientation="horizontal">
						<Switch
							id={`${id}-ai-label`}
							checked={choice.aiLabel}
							disabled={
								save.pending || (!choice.aiLabelUploaded && !choice.aiLabel)
							}
							onCheckedChange={(on) => run({ aiLabel: on })}
						/>
						<FieldLabel htmlFor={`${id}-ai-label`}>AI label</FieldLabel>
					</Field>
					<FieldDescription>
						{choice.aiLabelUploaded
							? "Turn it on when the ads show a face that could pass for a real person. It shows before the badges, in the static ads and the videos."
							: "No AI label image is uploaded yet. An admin adds it under Admin → Compliance."}
					</FieldDescription>
				</>
			)}
			<FormError error={save.error} />
		</FieldSet>
	);
}
