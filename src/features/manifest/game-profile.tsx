import { useRouter } from "@tanstack/react-router";
import { ChevronDown, Pencil, Sparkles } from "lucide-react";
import { type FormEvent, useState } from "react";
import { toast } from "sonner";
import { Badge } from "#/components/ui/badge";
import { Button } from "#/components/ui/button";
import {
	Collapsible,
	CollapsibleContent,
	CollapsibleTrigger,
} from "#/components/ui/collapsible";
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
import { Textarea } from "#/components/ui/textarea";
import { ConfirmAction } from "#/features/admin/admin-ui";
import { describeError, toastError } from "#/lib/use-action";
import type { GameProfile, ProfileView } from "./describe";
import { generateProfileFn, saveProfileFn } from "./describe.functions";

/**
 * What the AI knows about the game: theme, mechanic, features and look. Every
 * AI step (scripts, stills, clips) reads it with the game's described assets.
 */
export function GameProfileCard({
	gameId,
	profile,
	describedCount,
}: {
	gameId: string;
	profile: ProfileView | null;
	describedCount: number;
}) {
	const router = useRouter();
	const [open, setOpen] = useState(false);
	const [editing, setEditing] = useState(false);
	const [writing, setWriting] = useState(false);

	async function write() {
		setWriting(true);
		try {
			const result = await generateProfileFn({ data: { gameId } });
			if (result.ok) {
				toast.success("Wrote the game profile");
				await router.invalidate();
			} else toastError(result.message);
		} catch (cause) {
			toastError(describeError(cause));
		} finally {
			setWriting(false);
		}
	}

	if (!profile)
		return (
			<div className="flex flex-wrap items-center gap-3 rounded-xl border p-3 text-sm">
				<p className="min-w-0 flex-1 text-muted-foreground">
					{describedCount > 0
						? "No game profile yet. The AI writes it from the described images."
						: "Describe some images first; the AI then writes the game's profile from them."}
				</p>
				{describedCount > 0 && (
					<Button
						size="sm"
						variant="outline"
						disabled={writing}
						onClick={write}
					>
						{writing ? (
							<Spinner data-icon="inline-start" />
						) : (
							<Sparkles data-icon="inline-start" />
						)}
						Write profile
					</Button>
				)}
			</div>
		);

	const p = profile.profile;
	return (
		<Collapsible
			open={open}
			onOpenChange={setOpen}
			className="rounded-xl border p-3 text-sm"
		>
			<div className="flex items-center gap-2">
				<CollapsibleTrigger asChild>
					<Button
						variant="ghost"
						size="sm"
						className="-ml-2 min-w-0 flex-1 justify-start"
					>
						<ChevronDown
							data-icon="inline-start"
							className={open ? "rotate-180" : ""}
						/>
						<span className="font-semibold">About this game</span>
						<span className="truncate font-normal text-muted-foreground">
							{p.theme.join(" · ")}
						</span>
					</Button>
				</CollapsibleTrigger>
				<Button size="sm" variant="ghost" onClick={() => setEditing(true)}>
					<Pencil data-icon="inline-start" />
					Edit
				</Button>
			</div>
			<CollapsibleContent className="flex flex-col gap-2 pt-2">
				<p>{p.description}</p>
				<p className="text-muted-foreground">{p.mechanic}</p>
				{p.features.length > 0 && (
					<ul className="list-disc pl-5 text-muted-foreground">
						{p.features.map((f) => (
							<li key={f}>{f}</li>
						))}
					</ul>
				)}
				<div className="flex flex-wrap items-center gap-2">
					{p.max_win_x && (
						<Badge variant="secondary">Max win {p.max_win_x}x</Badge>
					)}
					<span className="text-xs text-muted-foreground">
						{profile.source === "ai"
							? "Written by the AI"
							: `Edited by ${profile.updatedBy}`}
					</span>
					{profile.source === "ai" ? (
						<Button
							size="xs"
							variant="ghost"
							disabled={writing}
							onClick={write}
						>
							{writing ? (
								<Spinner data-icon="inline-start" />
							) : (
								<Sparkles data-icon="inline-start" />
							)}
							Rewrite with AI
						</Button>
					) : (
						<ConfirmAction
							trigger={
								<Button size="xs" variant="ghost" disabled={writing}>
									{writing ? (
										<Spinner data-icon="inline-start" />
									) : (
										<Sparkles data-icon="inline-start" />
									)}
									Rewrite with AI
								</Button>
							}
							title="Replace the edited profile?"
							description={`The AI writes the profile again from the described images. ${profile.updatedBy}'s edits are replaced.`}
							confirmLabel="Rewrite profile"
							onConfirm={write}
						/>
					)}
				</div>
			</CollapsibleContent>
			{editing && (
				<ProfileDialog
					gameId={gameId}
					profile={profile}
					onClose={() => setEditing(false)}
				/>
			)}
		</Collapsible>
	);
}

const splitLines = (v: string) =>
	v
		.split("\n")
		.map((s) => s.trim())
		.filter(Boolean);

function ProfileDialog({
	gameId,
	profile,
	onClose,
}: {
	gameId: string;
	profile: ProfileView;
	onClose: () => void;
}) {
	const router = useRouter();
	const p = profile.profile;
	const [description, setDescription] = useState(p.description);
	const [theme, setTheme] = useState(p.theme.join(", "));
	const [mechanic, setMechanic] = useState(p.mechanic);
	const [features, setFeatures] = useState(p.features.join("\n"));
	const [maxWin, setMaxWin] = useState(p.max_win_x ? String(p.max_win_x) : "");
	const [saving, setSaving] = useState(false);

	async function submit(event: FormEvent) {
		event.preventDefault();
		const next: GameProfile = {
			...p,
			description: description.trim(),
			theme: theme
				.split(",")
				.map((t) => t.trim().toLowerCase().replace(/\s+/g, "-"))
				.filter(Boolean),
			mechanic: mechanic.trim(),
			features: splitLines(features),
			max_win_x: Number(maxWin) > 0 ? Number(maxWin) : undefined,
		};
		setSaving(true);
		try {
			const result = await saveProfileFn({
				data: { gameId, revision: profile.revision, profile: next },
			});
			if (!result.ok) {
				toastError(result.message, result.details?.join(" "));
				if (result.code === "conflict") await router.invalidate();
				return;
			}
			toast.success("Profile saved");
			await router.invalidate();
			onClose();
		} catch (cause) {
			toastError(describeError(cause));
		} finally {
			setSaving(false);
		}
	}

	return (
		<Dialog open onOpenChange={(open) => !open && onClose()}>
			<DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
				<form onSubmit={submit} className="flex flex-col gap-4">
					<DialogHeader>
						<DialogTitle>Game profile</DialogTitle>
						<DialogDescription>
							What the AI knows about the game when it writes scripts and makes
							ads.
						</DialogDescription>
					</DialogHeader>
					<FieldGroup className="gap-3">
						<Field>
							<FieldLabel htmlFor="profile-description">Description</FieldLabel>
							<Textarea
								id="profile-description"
								rows={4}
								required
								maxLength={1500}
								value={description}
								onChange={(e) => setDescription(e.target.value)}
							/>
						</Field>
						<Field>
							<FieldLabel htmlFor="profile-theme">Theme</FieldLabel>
							<Input
								id="profile-theme"
								required
								value={theme}
								onChange={(e) => setTheme(e.target.value)}
							/>
							<FieldDescription>
								Up to six words, separated by commas.
							</FieldDescription>
						</Field>
						<Field>
							<FieldLabel htmlFor="profile-mechanic">Mechanic</FieldLabel>
							<Input
								id="profile-mechanic"
								required
								maxLength={300}
								value={mechanic}
								onChange={(e) => setMechanic(e.target.value)}
							/>
						</Field>
						<Field>
							<FieldLabel htmlFor="profile-features">Features</FieldLabel>
							<Textarea
								id="profile-features"
								rows={4}
								value={features}
								onChange={(e) => setFeatures(e.target.value)}
							/>
							<FieldDescription>One per line.</FieldDescription>
						</Field>
						<Field>
							<FieldLabel htmlFor="profile-max-win">Max win (x bet)</FieldLabel>
							<Input
								id="profile-max-win"
								inputMode="decimal"
								value={maxWin}
								onChange={(e) => setMaxWin(e.target.value)}
							/>
						</Field>
					</FieldGroup>
					<DialogFooter>
						<Button type="button" variant="outline" onClick={onClose}>
							Cancel
						</Button>
						<Button type="submit" disabled={saving}>
							{saving && <Spinner data-icon="inline-start" />}
							Save
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
