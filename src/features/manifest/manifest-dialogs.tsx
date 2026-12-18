import { type FormEvent, useId, useState } from "react";
import { Button } from "#/components/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "#/components/ui/dialog";
import {
	Field,
	FieldDescription,
	FieldGroup,
	FieldLabel,
	FieldLegend,
	FieldSet,
} from "#/components/ui/field";
import { Input } from "#/components/ui/input";
import { Textarea } from "#/components/ui/textarea";
import { FormError } from "#/features/admin/admin-ui";
import type { ActionFailure } from "#/lib/use-action";
import { cn } from "#/lib/utils";
import type { ManifestAsset, ManifestSlot } from "./schema";

/** The admin's adjustment of the slot recipe for videos. */

const commas = (v: string) =>
	v
		.split(",")
		.map((s) => s.trim())
		.filter(Boolean);

interface DialogProps {
	pending: boolean;
	error: ActionFailure | null;
	onClose: () => void;
}

function Shell({
	title,
	description,
	pending,
	error,
	onClose,
	onSubmit,
	children,
}: {
	title: string;
	description: string;
	pending: boolean;
	error: ActionFailure | null;
	onClose: () => void;
	onSubmit: () => void;
	children: React.ReactNode;
}) {
	function submit(event: FormEvent) {
		event.preventDefault();
		onSubmit();
	}
	return (
		<Dialog open onOpenChange={(open) => !open && onClose()}>
			<DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
				<form onSubmit={submit} className="flex flex-col gap-4">
					<DialogHeader>
						<DialogTitle>{title}</DialogTitle>
						<DialogDescription>{description}</DialogDescription>
					</DialogHeader>
					<FormError error={error} />
					<FieldGroup>{children}</FieldGroup>
					<DialogFooter>
						<Button type="button" variant="outline" onClick={onClose}>
							Cancel
						</Button>
						<Button type="submit" disabled={pending}>
							Save
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}

export interface SlotAssetChoice {
	assetId: string;
	subject: string;
	role: ManifestAsset["role"];
	previewUrl: string | null;
}

/** Most symbols sent as references (the frame comes on top). */
const MAX_SLOT_SYMBOLS = 8;

/**
 * The game's own slot recipe: where its video reels come from and, for the
 * video models, its frame, symbols, look and win banners.
 */
export function SlotDialog({
	slot,
	assets,
	pending,
	error,
	onClose,
	onSave,
}: DialogProps & {
	slot: ManifestSlot | null;
	assets: SlotAssetChoice[];
	onSave: (slot: ManifestSlot) => void;
}) {
	const id = useId();
	const [frame, setFrame] = useState<string | null>(slot?.frameAssetId ?? null);
	const [symbols, setSymbols] = useState<string[]>(slot?.elementAssetIds ?? []);
	const [look, setLook] = useState(slot?.look ?? "");
	const [winWords, setWinWords] = useState(slot?.winWords.join(", ") ?? "");
	const frames = assets.filter((a) => a.role === "frame");
	const pieces = assets.filter(
		(a) => a.role === "symbol" || a.role === "multiplier",
	);
	const toggle = (assetId: string) =>
		setSymbols((list) =>
			list.includes(assetId)
				? list.filter((x) => x !== assetId)
				: list.length < MAX_SLOT_SYMBOLS
					? [...list, assetId]
					: list,
		);
	const tile =
		"flex aspect-square items-center justify-center overflow-hidden rounded-md border bg-[repeating-conic-gradient(var(--muted)_0_25%,transparent_0_50%)] bg-[length:12px_12px] p-1 outline-none focus-visible:ring-2 focus-visible:ring-ring";
	const picture = (a: SlotAssetChoice) =>
		a.previewUrl ? (
			<img
				src={a.previewUrl}
				alt=""
				loading="lazy"
				className="size-full object-contain"
			/>
		) : (
			<span className="text-xs text-muted-foreground">{a.subject}</span>
		);
	return (
		<Shell
			title="Adjust the slot in videos"
			description="What the video models get to remake this game's reels. It applies to this game only and replaces what was worked out from its assets."
			pending={pending}
			error={error}
			onClose={onClose}
			onSubmit={() =>
				onSave({
					...(frame && { frameAssetId: frame }),
					elementAssetIds: symbols,
					look: look.trim(),
					winWords: commas(winWords),
				})
			}
		>
			<FieldSet>
				<FieldLegend variant="label">Reel frame</FieldLegend>
				<div className="grid grid-cols-4 gap-2">
					<button
						type="button"
						aria-pressed={frame === null}
						onClick={() => setFrame(null)}
						className={cn(
							tile,
							"text-xs text-muted-foreground",
							frame === null && "ring-2 ring-primary",
						)}
					>
						None
					</button>
					{frames.map((a) => (
						<button
							key={a.assetId}
							type="button"
							aria-pressed={frame === a.assetId}
							aria-label={`Frame: ${a.subject}`}
							title={a.subject}
							onClick={() => setFrame(a.assetId)}
							className={cn(tile, frame === a.assetId && "ring-2 ring-primary")}
						>
							{picture(a)}
						</button>
					))}
				</div>
				<FieldDescription>
					Pick the empty frame, the one with a see-through window for the reels.
				</FieldDescription>
			</FieldSet>
			<FieldSet>
				<FieldLegend variant="label">
					Symbols ({symbols.length} of {MAX_SLOT_SYMBOLS})
				</FieldLegend>
				<div className="grid grid-cols-5 gap-2 sm:grid-cols-6">
					{pieces.map((a) => (
						<button
							key={a.assetId}
							type="button"
							aria-pressed={symbols.includes(a.assetId)}
							aria-label={`Symbol: ${a.subject}`}
							title={a.subject}
							onClick={() => toggle(a.assetId)}
							className={cn(
								tile,
								symbols.includes(a.assetId) && "ring-2 ring-primary",
							)}
						>
							{picture(a)}
						</button>
					))}
				</div>
				<FieldDescription>
					Models that take few images get the frame and the first symbols you
					pick.
				</FieldDescription>
			</FieldSet>
			<Field>
				<FieldLabel htmlFor={`${id}-look`}>How the game looks</FieldLabel>
				<Textarea
					id={`${id}-look`}
					value={look}
					rows={4}
					maxLength={1000}
					onChange={(e) => setLook(e.target.value)}
				/>
				<FieldDescription>
					The grid, how a win is shown and its effects, in plain words.
				</FieldDescription>
			</Field>
			<Field>
				<FieldLabel htmlFor={`${id}-banners`}>Win banners</FieldLabel>
				<Input
					id={`${id}-banners`}
					value={winWords}
					onChange={(e) => setWinWords(e.target.value)}
				/>
				<FieldDescription>
					Words the game shows on big wins, separated by commas (SENSATIONAL!).
					Removed where a market shows no win.
				</FieldDescription>
			</Field>
		</Shell>
	);
}
