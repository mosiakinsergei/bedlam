import type { PlayerRef } from "@remotion/player";
import { Plus, Trash2, TriangleAlert } from "lucide-react";
import type { RefObject } from "react";
import { Alert, AlertDescription } from "#/components/ui/alert";
import { Button } from "#/components/ui/button";
import {
	Field,
	FieldDescription,
	FieldGroup,
	FieldLabel,
	FieldLegend,
	FieldSet,
} from "#/components/ui/field";
import { Input } from "#/components/ui/input";
import { ToggleGroup, ToggleGroupItem } from "#/components/ui/toggle-group";
import { ConfirmAction } from "#/features/admin/admin-ui";
import type { Channel } from "#/features/automation/formats";
import { offerFieldsFor } from "#/features/campaigns/offer-editor";
import { OfferLayoutPicker } from "#/features/campaigns/offer-sample";
import {
	type CopyLines,
	EMPTY_OFFER,
	type OfferInput,
	type OfferLayoutId,
	offerLayoutFor,
} from "#/features/campaigns/static";
import { cn } from "#/lib/utils";
import type { RenderProps } from "#/render/types";
import { CopyTimingFields } from "./copy-timeline";
import type { BlockWords, TextBlock } from "./schemas";
import { blockLabel } from "./text-blocks";

/**
 * A video's texts (owner, 2026-10-28): a list of blocks, the selected
 * one's look, words and timing below it. The blocks belong to the
 * channel's layout; the words are this export's.
 */
export function TextBlocksPanel({
	blocks,
	selected,
	onSelect,
	onAdd,
	onChange,
	onRemove,
	words,
	onWords,
	channel,
	offerAllowed,
	marketName,
	offerLayouts,
	brand,
	seconds,
	playerRef,
	canEdit,
	exportsInChannel,
	copyInput,
}: {
	blocks: TextBlock[];
	selected: TextBlock | null;
	onSelect: (id: string) => void;
	onAdd: () => void;
	onChange: (id: string, patch: Partial<TextBlock>) => void;
	onRemove: (id: string) => void;
	words: BlockWords | null;
	onWords: (change: (w: BlockWords) => BlockWords) => void;
	channel: Channel;
	offerAllowed: boolean;
	marketName: string;
	offerLayouts: readonly OfferLayoutId[];
	brand: RenderProps["brand"] | null;
	seconds: number;
	playerRef: RefObject<PlayerRef | null>;
	canEdit: boolean;
	exportsInChannel: number;
	copyInput: RefObject<HTMLInputElement | null>;
}) {
	const channelName = channel.toUpperCase();
	const isOffer = selected?.style === "offer" && channel === "psmm";
	const setLine = (i: 0 | 1, value: string) =>
		onWords((w) => {
			const next = [...(w.lines ?? ["", ""])] as CopyLines;
			next[i] = value;
			return { ...w, lines: next };
		});
	const setOfferPart = (key: keyof OfferInput, value: string) =>
		onWords((w) => ({
			...w,
			offer: { ...(w.offer ?? EMPTY_OFFER), [key]: value },
		}));

	return (
		<FieldSet disabled={!canEdit}>
			<div className="flex items-center justify-between gap-2">
				<FieldLegend variant="label">Text</FieldLegend>
				{canEdit && (
					<Button size="sm" variant="outline" onClick={onAdd}>
						<Plus data-icon="inline-start" />
						Add text here
					</Button>
				)}
			</div>
			<FieldDescription>
				{exportsInChannel > 1
					? `The texts and their timing are shared by all ${exportsInChannel} ${channelName} exports; each types its own words. Add text where the video is paused.`
					: `The texts and their timing are shared by every ${channelName} export; each types its own words. Add text where the video is paused.`}
			</FieldDescription>
			{blocks.length === 0 ? (
				<p className="text-sm text-muted-foreground">
					No text on this video yet.
				</p>
			) : (
				<div className="flex flex-col gap-1">
					{blocks.map((b) => {
						const on = b.id === selected?.id;
						return (
							<button
								key={b.id}
								type="button"
								aria-pressed={on}
								onClick={() => onSelect(b.id)}
								className={cn(
									"flex items-center justify-between gap-2 rounded-md border px-3 py-2 text-start text-sm outline-none hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring",
									on && "border-primary bg-muted",
								)}
							>
								<span>{blockLabel(blocks, b.id)}</span>
								<span className="text-xs text-muted-foreground">
									{b.style === "offer" && channel === "psmm"
										? "Welcome offer"
										: "Copy"}
								</span>
							</button>
						);
					})}
				</div>
			)}

			{selected && words && (
				<div className="flex flex-col gap-4 rounded-lg border p-3">
					{channel === "psmm" && (
						<Field>
							<FieldLabel id="text-style">Look</FieldLabel>
							<ToggleGroup
								type="single"
								variant="outline"
								size="sm"
								value={selected.style}
								onValueChange={(v) =>
									v && onChange(selected.id, { style: v as TextBlock["style"] })
								}
								aria-labelledby="text-style"
							>
								<ToggleGroupItem value="copy">Copy</ToggleGroupItem>
								<ToggleGroupItem value="offer">Welcome offer</ToggleGroupItem>
							</ToggleGroup>
						</Field>
					)}
					{isOffer && !offerAllowed && (
						<Alert>
							<TriangleAlert />
							<AlertDescription>
								{marketName}'s rules don't allow the welcome offer in PSMM ads.
								You can still use it here.
							</AlertDescription>
						</Alert>
					)}
					{isOffer ? (
						<>
							<OfferLayoutPicker
								value={offerLayoutFor(words.offerLayout, offerLayouts)}
								onChange={(v) => onWords((w) => ({ ...w, offerLayout: v }))}
								layouts={offerLayouts}
								brand={brand}
								offer={words.offer}
								disabled={!canEdit}
							/>
							<FieldGroup className="gap-3">
								{offerFieldsFor(offerLayouts).map(([key, label]) => (
									<Field key={key}>
										<FieldLabel htmlFor={`text-offer-${key}`}>
											{label}
										</FieldLabel>
										<Input
											id={`text-offer-${key}`}
											ref={key === "top" ? copyInput : undefined}
											value={words.offer?.[key] ?? ""}
											maxLength={60}
											onChange={(e) => setOfferPart(key, e.target.value)}
										/>
									</Field>
								))}
							</FieldGroup>
						</>
					) : (
						<FieldGroup className="gap-3">
							{([0, 1] as const).map((i) => (
								<Field key={i}>
									<FieldLabel htmlFor={`text-copy-${i}`}>
										{i === 0 ? "First line" : "Second line"}
									</FieldLabel>
									<Input
										id={`text-copy-${i}`}
										ref={i === 0 ? copyInput : undefined}
										value={words.lines?.[i] ?? ""}
										maxLength={60}
										onChange={(e) => setLine(i, e.target.value)}
									/>
								</Field>
							))}
						</FieldGroup>
					)}
					<CopyTimingFields
						timing={{
							in: selected.in,
							out: selected.out,
							inAnim: selected.inAnim,
							outAnim: selected.outAnim,
						}}
						seconds={seconds}
						playerRef={playerRef}
						disabled={!canEdit}
						onChange={(t) => onChange(selected.id, t)}
					/>
					{canEdit && (
						<ConfirmAction
							trigger={
								<Button size="sm" variant="ghost" className="self-start">
									<Trash2 data-icon="inline-start" />
									Remove this text
								</Button>
							}
							title="Remove this text?"
							description="It's removed from every export of this channel, with its timing."
							confirmLabel="Remove text"
							onConfirm={() => onRemove(selected.id)}
						/>
					)}
				</div>
			)}
		</FieldSet>
	);
}
