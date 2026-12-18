import { RotateCcw, Wand2 } from "lucide-react";
import { ChecksNote } from "#/components/error-note";
import { NumberField } from "#/components/number-field";
import { Button } from "#/components/ui/button";
import {
	Field,
	FieldDescription,
	FieldGroup,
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
import type { CampaignPage } from "#/server/db/campaigns.server";
import type { GameplayMoment } from "./script";

type Videos = NonNullable<CampaignPage["manifest"]>["motion"];

/**
 * The video's gameplay moment (owner, 2026-10-15: not the script's). It is
 * the best winning spin of the game's videos until a person picks another
 * video or other seconds here; "Back to automatic" lets it follow the
 * videos again. Saved with the video settings; a new moment makes new slot
 * takes.
 */
export function GameplayPicker({
	value,
	resolved,
	videos,
	onChange,
}: {
	/** The person's pick; null for automatic; undefined when never set. */
	value: GameplayMoment | null | undefined;
	resolved: CampaignPage["gameplay"];
	videos: Videos;
	onChange: (gameplay: GameplayMoment | null) => void;
}) {
	const shown =
		value === null
			? (resolved?.auto ?? null)
			: (value ?? resolved?.gameplay ?? null);
	const video = videos.find((v) => v.motionFileId === shown?.motionFileId);
	const pick = (change: Partial<GameplayMoment>) => {
		if (!shown) return;
		const { reason: _r, ...moment } = { ...shown, ...change };
		onChange(moment);
	};
	if (videos.length === 0)
		return (
			<FieldSet>
				<FieldLegend variant="label">Gameplay</FieldLegend>
				<FieldDescription>
					No gameplay video is described yet. Upload one under the game's Motion
					assets; the AI describes its spins and the best one is used here.
				</FieldDescription>
			</FieldSet>
		);
	return (
		<FieldSet>
			<FieldLegend variant="label">Gameplay</FieldLegend>
			<FieldDescription>
				{!shown
					? "No gameplay moment yet. Upload a gameplay video under Motion assets."
					: value
						? "Picked here; the slot takes are made again for it."
						: value === null || resolved?.automatic
							? "Picked automatically: the best winning spin of the game's videos, or a moment of them when none has one."
							: "The moment this campaign's script chose."}
			</FieldDescription>
			{shown && (
				<FieldGroup className="grid grid-cols-2 gap-3">
					<Field className="col-span-2">
						<FieldLabel htmlFor="gameplay-video">Video</FieldLabel>
						<Select
							value={shown.motionFileId}
							onValueChange={(id) => {
								const next = videos.find((v) => v.motionFileId === id);
								pick({
									motionFileId: id,
									// Start from a moment that fits in the new video.
									...(next?.suggested ?? {}),
								});
							}}
						>
							<SelectTrigger id="gameplay-video" className="w-full">
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								<SelectGroup>
									{videos.map((v) => (
										<SelectItem key={v.motionFileId} value={v.motionFileId}>
											{v.file}
											{v.wins.length > 0 &&
												` (win at ${v.wins.map((w) => `${w} s`).join(", ")})`}
										</SelectItem>
									))}
								</SelectGroup>
							</SelectContent>
						</Select>
					</Field>
					<Field>
						<FieldLabel htmlFor="gameplay-start">From (s)</FieldLabel>
						<SecondsInput
							id="gameplay-start"
							max={video?.duration}
							value={shown.start}
							onCommit={(v) => pick({ start: v })}
						/>
					</Field>
					<Field>
						<FieldLabel htmlFor="gameplay-end">To (s)</FieldLabel>
						<SecondsInput
							id="gameplay-end"
							max={video?.duration}
							value={shown.end}
							onCommit={(v) => pick({ end: v })}
						/>
					</Field>
				</FieldGroup>
			)}
			{!value && resolved && (
				<ChecksNote items={resolved.problems} boxed={false}>
					{video?.suggested && (
						<Button
							variant="outline"
							size="sm"
							className="mt-2 self-start"
							onClick={() => video.suggested && pick(video.suggested)}
						>
							<Wand2 data-icon="inline-start" />
							Use {video.suggested.start}–{video.suggested.end} s
						</Button>
					)}
				</ChecksNote>
			)}
			{(value || (value === undefined && resolved && !resolved.automatic)) && (
				<Button
					variant="ghost"
					size="sm"
					className="self-start"
					onClick={() => onChange(null)}
				>
					<RotateCcw data-icon="inline-start" />
					Back to automatic
				</Button>
			)}
		</FieldSet>
	);
}

/**
 * Seconds, used when typing is done (Enter or leaving the field): the
 * working area saves as it changes, and a half-typed time would make slot
 * takes for the wrong moment.
 */
function SecondsInput({
	id,
	max,
	value,
	onCommit,
}: {
	id: string;
	max?: number;
	value: number;
	onCommit: (value: number) => void;
}) {
	return (
		<NumberField
			id={id}
			step={0.1}
			min={0}
			max={max}
			value={value}
			onValueCommit={onCommit}
		/>
	);
}
