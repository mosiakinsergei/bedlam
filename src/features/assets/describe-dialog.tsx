import { useRouter } from "@tanstack/react-router";
import { Sparkles } from "lucide-react";
import { type FormEvent, useState } from "react";
import { toast } from "sonner";
import { Button } from "#/components/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "#/components/ui/dialog";
import { Field, FieldLabel } from "#/components/ui/field";
import { Input } from "#/components/ui/input";
import { Spinner } from "#/components/ui/spinner";
import type { AssetView } from "#/features/games/detail-types";
import {
	describeAssetFn,
	generateProfileFn,
	saveDescriptionsFn,
} from "#/features/manifest/describe.functions";
import { invalidateSearchIndex } from "#/features/search/search-cache";
import { describeError, toastError } from "#/lib/use-action";
import { AssetPreview } from "./asset-grid";
import {
	type DescriptionDraft,
	DescriptionFields,
	draftProblems,
	emptyDraft,
	fromDraft,
	toDraft,
} from "./description-fields";

/** Fix or write one asset's description; anyone signed in can. */
export function DescribeDialog({
	gameId,
	asset,
	onClose,
}: {
	gameId: string;
	asset: AssetView;
	onClose: () => void;
}) {
	const router = useRouter();
	const [label, setLabel] = useState(asset.label);
	const [draft, setDraft] = useState<DescriptionDraft>(
		asset.description
			? toDraft(asset.description.description)
			: emptyDraft(asset.label),
	);
	const [model, setModel] = useState<string | null>(null);
	const [asking, setAsking] = useState(false);
	const [saving, setSaving] = useState(false);
	const problems = draftProblems(draft);

	async function ask() {
		setAsking(true);
		try {
			const result = await describeAssetFn({ data: { assetId: asset.id } });
			if (result.ok) {
				setDraft(toDraft(result.value.description));
				if (result.value.label && !asset.description)
					setLabel(result.value.label);
				setModel(result.value.model);
			} else toastError(result.message);
		} catch (cause) {
			toastError(describeError(cause));
		} finally {
			setAsking(false);
		}
	}

	async function submit(event: FormEvent) {
		event.preventDefault();
		if (problems.length > 0) return;
		setSaving(true);
		try {
			const result = await saveDescriptionsFn({
				data: {
					gameId,
					items: [
						{
							assetId: asset.id,
							label: label.trim(),
							description: fromDraft(draft),
							model,
							revision: asset.description?.revision ?? null,
						},
					],
				},
			});
			if (!result.ok) {
				toastError(result.message, result.details?.join(" "));
				if (result.code === "conflict") await router.invalidate();
				return;
			}
			toast.success("Description saved");
			if (result.value.needsProfile) {
				const profile = await generateProfileFn({ data: { gameId } });
				if (!profile.ok) toastError(`Game profile: ${profile.message}`);
			}
			invalidateSearchIndex();
			await router.invalidate();
			onClose();
		} catch (cause) {
			toastError(describeError(cause));
		} finally {
			setSaving(false);
		}
	}

	const busy = asking || saving;
	return (
		<Dialog open onOpenChange={(open) => !open && onClose()}>
			<DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
				<form onSubmit={submit} className="flex flex-col gap-4">
					<DialogHeader>
						<DialogTitle>
							{asset.description ? "Edit description" : "Describe image"}
						</DialogTitle>
						<DialogDescription>
							What the AI knows about {asset.filename} when it writes scripts
							and makes ads.
						</DialogDescription>
					</DialogHeader>
					<div className="flex gap-3">
						<div className="bg-checker flex size-24 shrink-0 items-center justify-center rounded-md p-1">
							<AssetPreview asset={asset} className="max-h-full max-w-full" />
						</div>
						<div className="flex min-w-0 flex-1 flex-col gap-2">
							<Field>
								<FieldLabel htmlFor="describe-label">Name</FieldLabel>
								<Input
									id="describe-label"
									value={label}
									required
									maxLength={200}
									disabled={busy}
									onChange={(e) => setLabel(e.target.value)}
								/>
							</Field>
							<div>
								<Button
									type="button"
									size="sm"
									variant="outline"
									disabled={busy}
									onClick={ask}
								>
									{asking ? (
										<Spinner data-icon="inline-start" />
									) : (
										<Sparkles data-icon="inline-start" />
									)}
									{asset.description ? "Ask the AI again" : "Ask the AI"}
								</Button>
							</div>
						</div>
					</div>
					<DescriptionFields
						value={draft}
						onChange={setDraft}
						disabled={busy}
					/>
					{problems.length > 0 && (
						<p className="text-xs text-destructive">{problems.join(" ")}</p>
					)}
					<DialogFooter>
						<Button type="button" variant="outline" onClick={onClose}>
							Cancel
						</Button>
						<Button type="submit" disabled={busy || problems.length > 0}>
							{saving && <Spinner data-icon="inline-start" />}
							Save
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
