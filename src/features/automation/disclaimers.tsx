import { CheckCircle2, CopyPlus, Pencil, Plus, Trash2 } from "lucide-react";
import { type FormEvent, useState } from "react";
import { Badge } from "#/components/ui/badge";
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
import {
	Select,
	SelectContent,
	SelectGroup,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "#/components/ui/select";
import { Textarea } from "#/components/ui/textarea";
import { ConfirmAction, FormError } from "#/features/admin/admin-ui";
import { useAction } from "#/lib/use-action";
import {
	approveDisclaimerFn,
	createDisclaimerFn,
	deleteDisclaimerFn,
	newDisclaimerVersionFn,
	updateDisclaimerFn,
} from "./compliance.functions";
import {
	DISCLAIMER_PLACEHOLDERS,
	type Version,
	ZONE_CHANNEL_LABELS,
	ZONE_CHANNELS,
} from "./formats";
import type { DisclaimerView } from "./types";

const STATUS_LABEL = {
	draft: "Draft",
	approved: "Approved",
	retired: "Retired",
} as const;

/** Groups versions by channel and variant, newest first. */
function group(disclaimers: DisclaimerView[]) {
	const groups = new Map<string, DisclaimerView[]>();
	for (const d of disclaimers) {
		const key = `${d.channel}|${d.variant}`;
		groups.set(key, [...(groups.get(key) ?? []), d]);
	}
	return [...groups.values()];
}

/** One market's disclaimers. They apply to every brand advertising there. */
export function Disclaimers({
	market,
	disclaimers,
}: {
	market: { id: string; name: string };
	disclaimers: DisclaimerView[];
}) {
	const [editing, setEditing] = useState<DisclaimerView | "new" | null>(null);
	const approve = useAction(approveDisclaimerFn, {
		success: "Disclaimer approved",
	});
	const newVersion = useAction(newDisclaimerVersionFn, {
		success: "New draft started",
	});
	const remove = useAction(deleteDisclaimerFn, { success: "Draft deleted" });

	return (
		<div className="flex flex-col gap-4">
			<div className="flex flex-wrap items-end gap-3">
				<p className="min-w-0 flex-1 text-sm text-muted-foreground">
					The renderer pastes the approved version word for word; the AI never
					writes or changes it. Approved text is fixed: to change it, start a
					new version and approve that.
				</p>
				<Button variant="outline" size="sm" onClick={() => setEditing("new")}>
					<Plus data-icon="inline-start" />
					New disclaimer
				</Button>
			</div>
			<FormError error={approve.error ?? newVersion.error ?? remove.error} />
			{disclaimers.length === 0 && (
				<p className="rounded-xl border p-4 text-sm text-muted-foreground">
					No disclaimers for {market.name} yet.
				</p>
			)}
			{group(disclaimers).map((versions) => {
				const head = versions[0];
				const hasDraft = versions.some((v) => v.status === "draft");
				return (
					<section
						key={`${head.channel}-${head.variant}`}
						className="flex flex-col gap-2 rounded-xl border p-3"
						aria-label={`${market.name} ${head.channel.toUpperCase()} ${head.variant}`}
					>
						<h4 className="text-sm font-semibold">
							{ZONE_CHANNEL_LABELS[head.channel]}
							{head.variant !== "default" && ` · ${head.variant}`}
						</h4>
						<ul className="flex flex-col gap-2">
							{versions.map((d) => (
								<li
									key={d.id}
									className={
										d.status === "retired"
											? "rounded-lg bg-muted/40 p-3 text-muted-foreground"
											: "rounded-lg bg-muted/40 p-3"
									}
								>
									<div className="flex flex-wrap items-center gap-2">
										<Badge
											variant={
												d.status === "approved" ? "default" : "secondary"
											}
										>
											{STATUS_LABEL[d.status]}
										</Badge>
										<span className="text-xs text-muted-foreground">
											v{d.version} ·{" "}
											{d.status === "approved" && d.approvedBy
												? `approved by ${d.approvedBy} on ${d.approvedAt?.slice(0, 10)}`
												: `edited by ${d.updatedBy} on ${d.updatedAt.slice(0, 10)}`}
										</span>
										<span className="ml-auto flex gap-1">
											{d.status === "draft" && (
												<>
													<Button
														variant="ghost"
														size="icon-sm"
														aria-label={`Edit draft v${d.version}`}
														onClick={() => setEditing(d)}
													>
														<Pencil />
													</Button>
													<ConfirmAction
														trigger={
															<Button
																variant="ghost"
																size="icon-sm"
																aria-label={`Delete draft v${d.version}`}
															>
																<Trash2 />
															</Button>
														}
														title={`Delete draft v${d.version}?`}
														description="Approved and retired versions are kept."
														onConfirm={() => remove.run({ id: d.id })}
													/>
													<ConfirmAction
														trigger={
															<Button size="sm">
																<CheckCircle2 data-icon="inline-start" />
																Approve
															</Button>
														}
														title={`Approve v${d.version}?`}
														description="Renders will use this exact text from now on. The current approved version, if any, is retired."
														confirmLabel="Approve"
														tone="default"
														onConfirm={() =>
															approve.run({ id: d.id, revision: d.revision })
														}
													/>
												</>
											)}
											{d.status === "approved" && !hasDraft && (
												<Button
													variant="outline"
													size="sm"
													onClick={() => newVersion.run({ id: d.id })}
													disabled={newVersion.pending}
												>
													<CopyPlus data-icon="inline-start" />
													New version
												</Button>
											)}
										</span>
									</div>
									<p className="mt-2 whitespace-pre-wrap text-sm">{d.body}</p>
								</li>
							))}
						</ul>
					</section>
				);
			})}
			{editing && (
				<DisclaimerDialog
					market={market}
					disclaimer={editing === "new" ? null : editing}
					onClose={() => setEditing(null)}
				/>
			)}
		</div>
	);
}

function DisclaimerDialog({
	market,
	disclaimer,
	onClose,
}: {
	market: { id: string; name: string };
	disclaimer: DisclaimerView | null;
	onClose: () => void;
}) {
	const [channel, setChannel] = useState<Version>(
		disclaimer?.channel ?? "osmm",
	);
	const [variant, setVariant] = useState(disclaimer?.variant ?? "default");
	const [body, setBody] = useState(disclaimer?.body ?? "");
	const create = useAction(createDisclaimerFn, { success: "Draft saved" });
	const update = useAction(updateDisclaimerFn, { success: "Draft saved" });

	async function submit(event: FormEvent) {
		event.preventDefault();
		const result = disclaimer
			? await update.run({
					id: disclaimer.id,
					revision: disclaimer.revision,
					body,
					// Badges and the AI label belong to the market now.
					badgeFileId: null,
					aiLabelFileId: null,
				})
			: await create.run({
					marketId: market.id,
					channel,
					variant,
					body,
					badgeFileId: null,
					aiLabelFileId: null,
				});
		if (result?.ok) onClose();
	}

	return (
		<Dialog open onOpenChange={(open) => !open && onClose()}>
			<DialogContent className="sm:max-w-xl">
				<form onSubmit={submit} className="flex flex-col gap-4">
					<DialogHeader>
						<DialogTitle>
							{disclaimer
								? `Edit ${market.name} draft v${disclaimer.version}`
								: `New ${market.name} disclaimer`}
						</DialogTitle>
						<DialogDescription>
							Saved as a draft. Approve it to use it in renders.
						</DialogDescription>
					</DialogHeader>
					<FormError error={create.error ?? update.error} />
					<FieldGroup>
						{!disclaimer && (
							<div className="grid gap-4 sm:grid-cols-2">
								<Field>
									<FieldLabel htmlFor="disclaimer-channel">Channel</FieldLabel>
									<Select
										value={channel}
										onValueChange={(v) => setChannel(v as Version)}
									>
										<SelectTrigger id="disclaimer-channel" className="w-full">
											<SelectValue />
										</SelectTrigger>
										<SelectContent>
											<SelectGroup>
												{ZONE_CHANNELS.map((c) => (
													<SelectItem key={c} value={c}>
														{ZONE_CHANNEL_LABELS[c]}
													</SelectItem>
												))}
											</SelectGroup>
										</SelectContent>
									</Select>
									<FieldDescription>
										PSMM and PGM without their own use the OSMM text.
									</FieldDescription>
								</Field>
								<Field>
									<FieldLabel htmlFor="disclaimer-variant">Language</FieldLabel>
									<Input
										id="disclaimer-variant"
										value={variant}
										onChange={(e) => setVariant(e.target.value)}
									/>
									<FieldDescription>
										"default", or a language such as "english" or "spanish".
										Each campaign picks one.
									</FieldDescription>
								</Field>
							</div>
						)}
						<Field>
							<FieldLabel htmlFor="disclaimer-body">Exact text</FieldLabel>
							<Textarea
								id="disclaimer-body"
								value={body}
								rows={5}
								required
								maxLength={2000}
								onChange={(e) => setBody(e.target.value)}
							/>
							<FieldDescription>
								PSMM terms can repeat offer numbers with placeholders filled
								from the campaign:{" "}
								{DISCLAIMER_PLACEHOLDERS.map((p) => `{${p}}`).join(", ")}.
							</FieldDescription>
						</Field>
					</FieldGroup>
					<DialogFooter>
						<Button type="button" variant="outline" onClick={onClose}>
							Cancel
						</Button>
						<Button type="submit" disabled={create.pending || update.pending}>
							Save draft
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
