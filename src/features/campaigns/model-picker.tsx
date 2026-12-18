import { Field, FieldDescription, FieldLabel } from "#/components/ui/field";
import {
	Select,
	SelectContent,
	SelectGroup,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "#/components/ui/select";
import { useAction } from "#/lib/use-action";
import {
	type CampaignModels,
	IMAGE_MODELS,
	type ImageModelId,
	modelLabel,
	VIDEO_MODELS,
	type VideoModelId,
} from "./ai-models";
import { setCampaignModelsFn } from "./campaigns.functions";

const DEFAULT = "default";

/**
 * Which image or video model the campaign makes its next results with.
 * "Default" follows whatever the admins set; results already made stay.
 */
export function ModelPicker({
	campaignId,
	models,
	kind,
	hint = true,
}: {
	campaignId: string;
	models: CampaignModels;
	kind: "image" | "video";
	/** The "results already made stay" line; off in toolbars. */
	hint?: boolean;
}) {
	const save = useAction(setCampaignModelsFn, { success: "Model changed" });
	const list = kind === "image" ? IMAGE_MODELS : VIDEO_MODELS;
	const id = `campaign-${kind}-model`;

	function change(value: string) {
		const picked = value === DEFAULT ? null : value;
		void save.run({
			id: campaignId,
			image:
				kind === "image" ? (picked as ImageModelId | null) : models.own.image,
			video:
				kind === "video" ? (picked as VideoModelId | null) : models.own.video,
		});
	}

	return (
		<Field className="max-w-xs">
			<FieldLabel htmlFor={id}>
				{kind === "image" ? "Image model" : "Video model"}
			</FieldLabel>
			<Select
				value={models.own[kind] ?? DEFAULT}
				onValueChange={change}
				disabled={save.pending}
			>
				<SelectTrigger id={id} size="sm">
					<SelectValue />
				</SelectTrigger>
				<SelectContent>
					<SelectGroup>
						<SelectItem value={DEFAULT}>
							Default ({modelLabel(models.defaults[kind])})
						</SelectItem>
						{list.map((m) => (
							<SelectItem key={m.id} value={m.id}>
								{m.name} · {m.provider}
							</SelectItem>
						))}
					</SelectGroup>
				</SelectContent>
			</Select>
			{hint && (
				<FieldDescription>
					Used for what you make next. Results already made stay.
				</FieldDescription>
			)}
		</Field>
	);
}
