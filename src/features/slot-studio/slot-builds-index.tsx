import { getRouteApi, Link, useNavigate } from "@tanstack/react-router";
import { Cherry, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { GameThumb } from "#/components/game-thumb";
import { Button } from "#/components/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	DialogTrigger,
} from "#/components/ui/dialog";
import {
	Empty,
	EmptyContent,
	EmptyDescription,
	EmptyHeader,
	EmptyMedia,
	EmptyTitle,
} from "#/components/ui/empty";
import {
	Field,
	FieldDescription,
	FieldGroup,
	FieldLabel,
} from "#/components/ui/field";
import { Spinner } from "#/components/ui/spinner";
import {
	ConfirmAction,
	FormError,
	PageHeader,
} from "#/features/admin/admin-ui";
import { GamePicker } from "#/features/resizer/game-picker";
import { useAction } from "#/lib/use-action";
import { createSlotBuildFn, deleteSlotBuildFn } from "./slot-builds.functions";

const routeApi = getRouteApi("/_app/slot-builder/");

const who = (email: string) => email.split("@")[0];

/**
 * The Slot builder tool (owner, 2026-12-10): every slot built outside a
 * campaign, the one changed last first, and New slot. A slot is a game's
 * own slot animation, set up in the builder and exported as a video or an
 * After Effects project.
 */
export function SlotBuildsIndex() {
	const { builds, games } = routeApi.useLoaderData();
	const remove = useAction(deleteSlotBuildFn, { success: "Slot deleted" });
	return (
		<div className="flex flex-col gap-6 p-4 md:p-6">
			<PageHeader
				title="Slot builder"
				description="Pick a game, set up its slot animation, and export it as a video or an After Effects project."
				actions={<NewSlot games={games} />}
			/>
			{builds.length === 0 ? (
				<Empty className="border">
					<EmptyHeader>
						<EmptyMedia variant="icon">
							<Cherry />
						</EmptyMedia>
						<EmptyTitle>No slots yet</EmptyTitle>
						<EmptyDescription>
							{games.length
								? "Start with a game. Its slot opens as the game's default, ready to change."
								: "No game has a built slot yet. A game gets one when its asset package is imported."}
						</EmptyDescription>
					</EmptyHeader>
					{games.length > 0 && (
						<EmptyContent>
							<NewSlot games={games} />
						</EmptyContent>
					)}
				</Empty>
			) : (
				<ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
					{builds.map((b) => (
						<li
							key={b.id}
							className="flex items-center gap-3 rounded-lg border p-3"
						>
							<Link
								to="/slot-builder/$buildId"
								params={{ buildId: b.id }}
								className="group flex min-w-0 flex-1 items-center gap-3 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
							>
								<GameThumb
									name={b.game.name}
									src={b.game.iconUrl}
									className="size-12 shrink-0 rounded-md"
								/>
								<span className="min-w-0">
									<span className="block truncate text-sm font-medium group-hover:underline">
										{b.game.name}
									</span>
									<span className="block truncate text-xs text-muted-foreground">
										{b.edited
											? `Changed by ${who(b.updatedBy)}, ${new Date(b.updatedAt).toLocaleDateString()}`
											: `The game's default · started by ${who(b.createdBy)}`}
									</span>
								</span>
							</Link>
							{b.canDelete && (
								<ConfirmAction
									trigger={
										<Button
											variant="ghost"
											size="icon"
											aria-label={`Delete the ${b.game.name} slot`}
											disabled={remove.pending}
										>
											<Trash2 />
										</Button>
									}
									title={`Delete the ${b.game.name} slot?`}
									description="Its settings, its history and the videos and After Effects layers made from it are deleted. Campaigns and the game's own slot aren't touched."
									onConfirm={() => remove.run({ id: b.id })}
								/>
							)}
						</li>
					))}
				</ul>
			)}
		</div>
	);
}

/** New slot: only the game is asked; everything else is set up in the builder. */
function NewSlot({ games }: { games: string[] }) {
	const navigate = useNavigate();
	const [open, setOpen] = useState(false);
	const [gameId, setGameId] = useState<string | null>(null);
	const create = useAction(createSlotBuildFn);

	const submit = async () => {
		if (!gameId) return;
		const result = await create.run({ gameId });
		if (!result?.ok) return;
		setOpen(false);
		await navigate({
			to: "/slot-builder/$buildId",
			params: { buildId: result.value.id },
		});
	};

	return (
		<Dialog
			open={open}
			onOpenChange={(next) => {
				if (create.pending) return;
				setOpen(next);
				if (!next) {
					setGameId(null);
					create.reset();
				}
			}}
		>
			<DialogTrigger asChild>
				<Button disabled={games.length === 0}>
					<Plus data-icon="inline-start" />
					New slot
				</Button>
			</DialogTrigger>
			<DialogContent>
				<DialogHeader>
					<DialogTitle>New slot</DialogTitle>
					<DialogDescription>
						The slot starts as the game's default: its own symbols, characters
						and win. You change it in the builder.
					</DialogDescription>
				</DialogHeader>
				<form
					onSubmit={(e) => {
						e.preventDefault();
						void submit();
					}}
				>
					<FieldGroup>
						<Field>
							<FieldLabel htmlFor="slot-build-game">Game</FieldLabel>
							<GamePicker
								id="slot-build-game"
								value={gameId}
								onChange={setGameId}
								disabled={create.pending}
								only={games}
								placeholder="Choose a game"
							/>
							<FieldDescription>
								Games whose slot can be built from their own art.
							</FieldDescription>
						</Field>
						<FormError error={create.error} />
					</FieldGroup>
					<DialogFooter className="mt-6">
						<Button type="submit" disabled={!gameId || create.pending}>
							{create.pending && <Spinner data-icon="inline-start" />}
							Open the builder
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
