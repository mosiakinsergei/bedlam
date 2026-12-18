import {
	ArrowDown,
	ArrowUp,
	ExternalLink,
	Pencil,
	Plus,
	Trash2,
} from "lucide-react";
import { type FormEvent, useState } from "react";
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
} from "#/components/ui/field";
import { Input } from "#/components/ui/input";
import { Spinner } from "#/components/ui/spinner";
import { useCanModifyCheck } from "#/features/auth/use-can-modify";
import type { ScreencastView } from "#/features/games/detail-types";
import {
	KIND_LABELS,
	type ScreencastKind,
	screencastLabel,
} from "#/features/screencasts/schemas";
import { useAction } from "#/lib/use-action";
import { ConfirmAction, FormError } from "../admin-ui";
import {
	createScreencastFn,
	deleteScreencastFn,
	reorderScreencastsFn,
	updateScreencastFn,
} from "../content.functions";

export function ScreencastManager({
	gameId,
	raw,
	edited,
}: {
	gameId: string;
	raw: ScreencastView[];
	edited: ScreencastView[];
}) {
	return (
		<div className="grid gap-6 xl:grid-cols-2">
			<LinkSection gameId={gameId} kind="raw" links={raw} />
			<LinkSection gameId={gameId} kind="edited" links={edited} />
		</div>
	);
}

function LinkSection({
	gameId,
	kind,
	links,
}: {
	gameId: string;
	kind: ScreencastKind;
	links: ScreencastView[];
}) {
	const [editing, setEditing] = useState<ScreencastView | "new" | null>(null);
	const remove = useAction(deleteScreencastFn, { success: "Link removed" });
	const reorder = useAction(reorderScreencastsFn);
	const canModify = useCanModifyCheck();

	function move(index: number, to: number) {
		const ids = links.map((l) => l.id);
		const [id] = ids.splice(index, 1);
		ids.splice(to, 0, id);
		void reorder.run({ gameId, kind, ids });
	}

	return (
		<section className="flex flex-col gap-3" aria-labelledby={`${kind}-links`}>
			<div className="flex items-center gap-2">
				<h2 id={`${kind}-links`} className="flex-1 text-sm font-semibold">
					{KIND_LABELS[kind]}s
				</h2>
				<Button size="sm" variant="outline" onClick={() => setEditing("new")}>
					<Plus data-icon="inline-start" />
					Add link
				</Button>
			</div>
			<FormError error={remove.error ?? reorder.error} />
			{links.length === 0 ? (
				<p className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">
					No links yet.
				</p>
			) : (
				<ul className="flex flex-col divide-y rounded-xl border">
					{links.map((link, i) => (
						<li key={link.id} className="flex items-center gap-1 p-2">
							<a
								href={link.url}
								target="_blank"
								rel="noopener noreferrer"
								className="min-w-0 flex-1 rounded px-1 text-sm underline-offset-4 hover:underline"
							>
								<span className="block truncate font-medium">
									{screencastLabel(link, i)}
								</span>
								<span className="block truncate text-xs text-muted-foreground">
									{link.url}
								</span>
							</a>
							<ExternalLink
								className="size-3.5 text-muted-foreground"
								aria-hidden="true"
							/>
							<Button
								size="icon-sm"
								variant="ghost"
								aria-label="Move up"
								disabled={i === 0 || reorder.pending}
								onClick={() => move(i, i - 1)}
							>
								<ArrowUp />
							</Button>
							<Button
								size="icon-sm"
								variant="ghost"
								aria-label="Move down"
								disabled={i === links.length - 1 || reorder.pending}
								onClick={() => move(i, i + 1)}
							>
								<ArrowDown />
							</Button>
							{canModify(link.createdBy) && (
								<>
									<Button
										size="icon-sm"
										variant="ghost"
										aria-label={`Edit ${screencastLabel(link, i)}`}
										onClick={() => setEditing(link)}
									>
										<Pencil />
									</Button>
									<ConfirmAction
										trigger={
											<Button
												size="icon-sm"
												variant="ghost"
												aria-label={`Remove ${screencastLabel(link, i)}`}
											>
												<Trash2 />
											</Button>
										}
										title="Remove this link?"
										description="Only the link is removed from the library. The Drive file or folder is not affected."
										confirmLabel="Remove"
										onConfirm={() => remove.run({ id: link.id })}
									/>
								</>
							)}
						</li>
					))}
				</ul>
			)}
			{editing && (
				<LinkDialog
					gameId={gameId}
					kind={kind}
					link={editing === "new" ? null : editing}
					onClose={() => setEditing(null)}
				/>
			)}
		</section>
	);
}

function LinkDialog({
	gameId,
	kind,
	link,
	onClose,
}: {
	gameId: string;
	kind: ScreencastKind;
	link: ScreencastView | null;
	onClose: () => void;
}) {
	const create = useAction(createScreencastFn, { success: "Link added" });
	const update = useAction(updateScreencastFn, { success: "Link saved" });
	const action = link ? update : create;
	const [url, setUrl] = useState(link?.url ?? "");
	const [label, setLabel] = useState(link?.label ?? "");

	async function submit(e: FormEvent) {
		e.preventDefault();
		const result = link
			? await update.run({ id: link.id, revision: link.revision, url, label })
			: await create.run({ gameId, kind, url, label });
		if (result?.ok) onClose();
	}

	return (
		<Dialog open onOpenChange={(open) => !open && onClose()}>
			<DialogContent>
				<form onSubmit={submit} className="flex flex-col gap-4">
					<DialogHeader>
						<DialogTitle>
							{link ? "Edit" : "Add"} {KIND_LABELS[kind].toLowerCase()} link
						</DialogTitle>
						<DialogDescription>
							Google Drive file or folder link. Video stays in Drive.
						</DialogDescription>
					</DialogHeader>
					<FieldGroup>
						<Field>
							<FieldLabel htmlFor="link-url">Drive URL</FieldLabel>
							<Input
								id="link-url"
								type="url"
								value={url}
								onChange={(e) => setUrl(e.target.value)}
								required
								placeholder="https://drive.google.com/…"
							/>
						</Field>
						<Field>
							<FieldLabel htmlFor="link-label">Label (optional)</FieldLabel>
							<Input
								id="link-label"
								value={label}
								onChange={(e) => setLabel(e.target.value)}
								maxLength={120}
							/>
							<FieldDescription>
								Defaults to “{KIND_LABELS[kind]} N”.
							</FieldDescription>
						</Field>
					</FieldGroup>
					<FormError error={action.error} />
					<DialogFooter>
						<Button type="button" variant="outline" onClick={onClose}>
							Cancel
						</Button>
						<Button type="submit" disabled={action.pending}>
							{action.pending && <Spinner data-icon="inline-start" />}
							Save
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
