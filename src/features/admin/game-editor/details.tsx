import { Link, useNavigate, useRouter } from "@tanstack/react-router";
import {
	Archive,
	ArchiveRestore,
	ExternalLink,
	ImageUp,
	Trash2,
} from "lucide-react";
import { type FormEvent, useRef, useState } from "react";
import { toast } from "sonner";
import { GameThumb } from "#/components/game-thumb";
import { Badge } from "#/components/ui/badge";
import { Button } from "#/components/ui/button";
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
import { Spinner } from "#/components/ui/spinner";
import type { GameCategory } from "#/features/games/categories";
import { CategoryPicker } from "#/features/games/category-ui";
import type { GameDetail } from "#/features/games/detail-types";
import { invalidateSearchIndex } from "#/features/search/search-cache";
import { postFile, toastError, useAction } from "#/lib/use-action";
import { ConfirmAction, FormError, splitList } from "../admin-ui";
import {
	archiveGameFn,
	createGameFn,
	restoreGameFn,
	updateGameFn,
} from "../catalog.functions";
import { removeGameIconFn } from "../content.functions";

type Provider = { id: string; name: string };

function ProviderSelect({
	id,
	value,
	onChange,
	providers,
}: {
	id: string;
	value: string;
	onChange: (v: string) => void;
	providers: Provider[];
}) {
	return (
		<Select value={value} onValueChange={onChange} required>
			<SelectTrigger id={id} className="w-full">
				<SelectValue placeholder="Choose a provider" />
			</SelectTrigger>
			<SelectContent>
				<SelectGroup>
					{providers.map((p) => (
						<SelectItem key={p.id} value={p.id}>
							{p.name}
						</SelectItem>
					))}
				</SelectGroup>
			</SelectContent>
		</Select>
	);
}

export function NewGameForm({ providers }: { providers: Provider[] }) {
	const navigate = useNavigate();
	const create = useAction(createGameFn, { success: "Game created" });
	const [name, setName] = useState("");
	const [providerId, setProviderId] = useState("");
	const [category, setCategory] = useState<GameCategory>("slot");
	const [aliases, setAliases] = useState("");

	async function submit(e: FormEvent) {
		e.preventDefault();
		const result = await create.run({
			name,
			providerId,
			category,
			aliases: splitList(aliases),
		});
		if (result?.ok)
			void navigate({
				to: "/admin/games/$gameId",
				params: { gameId: result.value.id },
			});
	}

	if (providers.length === 0) {
		return (
			<p className="text-sm text-muted-foreground">
				Add a provider first.{" "}
				<Link to="/admin/providers" className="underline underline-offset-4">
					Manage providers
				</Link>
			</p>
		);
	}

	return (
		<form onSubmit={submit} className="flex max-w-xl flex-col gap-4">
			<FieldGroup>
				<Field>
					<FieldLabel htmlFor="game-name">Name</FieldLabel>
					<Input
						id="game-name"
						value={name}
						onChange={(e) => setName(e.target.value)}
						required
						maxLength={120}
					/>
				</Field>
				<Field>
					<FieldLabel htmlFor="game-provider">Provider</FieldLabel>
					<ProviderSelect
						id="game-provider"
						value={providerId}
						onChange={setProviderId}
						providers={providers}
					/>
				</Field>
				<Field>
					<FieldLabel htmlFor="game-category">Category</FieldLabel>
					<CategoryPicker
						id="game-category"
						value={category}
						onChange={setCategory}
					/>
				</Field>
				<Field>
					<FieldLabel htmlFor="game-aliases">Aliases</FieldLabel>
					<Input
						id="game-aliases"
						value={aliases}
						onChange={(e) => setAliases(e.target.value)}
					/>
					<FieldDescription>
						Comma-separated alternative names, used by search.
					</FieldDescription>
				</Field>
			</FieldGroup>
			<FormError error={create.error} />
			<div>
				<Button type="submit" disabled={create.pending || !providerId}>
					{create.pending && <Spinner data-icon="inline-start" />}
					Create game
				</Button>
			</div>
		</form>
	);
}

export function GameDetailsEditor({
	game,
	providers,
}: {
	game: GameDetail;
	providers: Provider[];
}) {
	const router = useRouter();
	const navigate = useNavigate();
	const update = useAction(updateGameFn, { success: "Game saved" });
	const archive = useAction(archiveGameFn, { success: "Game archived" });
	const restore = useAction(restoreGameFn, { success: "Game restored" });
	const removeIcon = useAction(removeGameIconFn, { success: "Icon removed" });
	const [name, setName] = useState(game.name);
	const [slug, setSlug] = useState(game.slug);
	const [providerId, setProviderId] = useState(game.provider.id);
	const [category, setCategory] = useState<GameCategory>(game.category);
	const [aliases, setAliases] = useState(game.aliases.join(", "));
	const [providerUrl, setProviderUrl] = useState(game.providerUrl ?? "");
	const [uploading, setUploading] = useState(false);
	const fileInput = useRef<HTMLInputElement>(null);

	async function submit(e: FormEvent) {
		e.preventDefault();
		await update.run({
			id: game.id,
			revision: game.revision,
			name,
			slug,
			providerId,
			category,
			aliases: splitList(aliases),
			providerUrl,
		});
	}

	async function uploadIcon(file: File) {
		setUploading(true);
		const result = await postFile(`/api/games/${game.id}/icon`, file);
		setUploading(false);
		if (result.ok) {
			toast.success("Icon updated");
			invalidateSearchIndex();
			await router.invalidate();
		} else toastError(result.message);
	}

	return (
		<div className="flex flex-col gap-8">
			<section
				className="flex flex-wrap items-center gap-4"
				aria-labelledby="icon-heading"
			>
				<GameThumb
					name={game.name}
					src={game.iconUrl}
					className="size-20 rounded-xl text-xl"
				/>
				<div className="flex flex-col gap-2">
					<h2 id="icon-heading" className="text-sm font-semibold">
						Thumbnail
					</h2>
					<p className="text-xs text-muted-foreground">
						Used in navigation, search, cards, and as the game page logo. It is
						fitted inside a square, never cropped. Uploading replaces any
						imported logo. PNG, JPEG, WebP, AVIF, GIF or simple SVG, up to 2
						MiB.
					</p>
					<div className="flex gap-2">
						<input
							ref={fileInput}
							type="file"
							accept=".png,.jpg,.jpeg,.webp,.avif,.gif,.svg"
							className="sr-only"
							tabIndex={-1}
							onChange={(e) => {
								const file = e.target.files?.[0];
								e.target.value = "";
								if (file) void uploadIcon(file);
							}}
						/>
						<Button
							size="sm"
							variant="outline"
							disabled={uploading}
							onClick={() => fileInput.current?.click()}
						>
							{uploading ? (
								<Spinner data-icon="inline-start" />
							) : (
								<ImageUp data-icon="inline-start" />
							)}
							{game.iconUrl ? "Replace" : "Upload"}
						</Button>
						{game.iconUrl && (
							<Button
								size="sm"
								variant="ghost"
								disabled={removeIcon.pending}
								onClick={() => removeIcon.run({ id: game.id })}
							>
								<Trash2 data-icon="inline-start" />
								Remove
							</Button>
						)}
					</div>
				</div>
			</section>

			<form onSubmit={submit} className="flex max-w-xl flex-col gap-4">
				<FieldGroup>
					<Field>
						<FieldLabel htmlFor="edit-name">Name</FieldLabel>
						<Input
							id="edit-name"
							value={name}
							onChange={(e) => setName(e.target.value)}
							required
							maxLength={120}
						/>
					</Field>
					<Field>
						<FieldLabel htmlFor="edit-slug">URL slug</FieldLabel>
						<Input
							id="edit-slug"
							value={slug}
							onChange={(e) => setSlug(e.target.value)}
							required
							pattern="[a-z0-9]+(-[a-z0-9]+)*"
							maxLength={80}
						/>
						<FieldDescription>
							Changing this breaks previously shared links.
						</FieldDescription>
					</Field>
					<Field>
						<FieldLabel htmlFor="edit-provider">Provider</FieldLabel>
						<ProviderSelect
							id="edit-provider"
							value={providerId}
							onChange={setProviderId}
							providers={providers}
						/>
					</Field>
					<Field>
						<FieldLabel htmlFor="edit-provider-url">Provider page</FieldLabel>
						<Input
							id="edit-provider-url"
							type="url"
							inputMode="url"
							value={providerUrl}
							onChange={(e) => setProviderUrl(e.target.value)}
							placeholder="https://"
							maxLength={2000}
						/>
						<FieldDescription>
							Optional link to this game on the provider's own website.
						</FieldDescription>
					</Field>
					<Field>
						<FieldLabel htmlFor="edit-category">Category</FieldLabel>
						<CategoryPicker
							id="edit-category"
							value={category}
							onChange={setCategory}
						/>
					</Field>
					<Field>
						<FieldLabel htmlFor="edit-aliases">Aliases</FieldLabel>
						<Input
							id="edit-aliases"
							value={aliases}
							onChange={(e) => setAliases(e.target.value)}
						/>
						<FieldDescription>
							Comma-separated alternative names, used by search.
						</FieldDescription>
					</Field>
				</FieldGroup>
				<FormError error={update.error} />
				<div className="flex flex-wrap gap-2">
					<Button type="submit" disabled={update.pending}>
						{update.pending && <Spinner data-icon="inline-start" />}
						Save details
					</Button>
					{!game.archived && (
						<Button asChild variant="outline">
							<Link to="/games/$gameSlug" params={{ gameSlug: game.slug }}>
								<ExternalLink data-icon="inline-start" />
								View in library
							</Link>
						</Button>
					)}
				</div>
				<p className="text-xs text-muted-foreground">
					Last updated {new Date(game.updatedAt).toLocaleString()} by{" "}
					{game.updatedBy}
				</p>
			</form>

			<section
				className="flex flex-wrap items-center gap-3 rounded-xl border p-4"
				aria-labelledby="archive-heading"
			>
				<div className="min-w-0 flex-1">
					<h2
						id="archive-heading"
						className="flex items-center gap-2 text-sm font-semibold"
					>
						Archive{" "}
						{game.archived && <Badge variant="secondary">Archived</Badge>}
					</h2>
					<p className="text-sm text-muted-foreground">
						{game.archived
							? "Restoring returns the game to browsing and search. It is not re-added to any market list."
							: "Archiving hides the game from browsing and search and removes it from every market list (other ranks move up). All content is kept."}
					</p>
				</div>
				{game.archived ? (
					<Button
						variant="outline"
						disabled={restore.pending}
						onClick={() => restore.run({ id: game.id })}
					>
						<ArchiveRestore data-icon="inline-start" />
						Restore
					</Button>
				) : (
					<ConfirmAction
						trigger={
							<Button variant="outline">
								<Archive data-icon="inline-start" />
								Archive
							</Button>
						}
						title={`Archive ${game.name}?`}
						description={`It will be removed from ${game.ranks.length} market list(s) and hidden from browsing. Content is retained.`}
						confirmLabel="Archive"
						onConfirm={async () => {
							const result = await archive.run({ id: game.id });
							if (result?.ok) void navigate({ to: "/admin" });
						}}
					/>
				)}
				<FormError error={archive.error ?? restore.error} />
			</section>
		</div>
	);
}
