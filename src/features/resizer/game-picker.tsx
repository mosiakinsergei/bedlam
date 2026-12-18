import { getRouteApi } from "@tanstack/react-router";
import { Check, ChevronsUpDown, X } from "lucide-react";
import { useState } from "react";
import { GameThumb } from "#/components/game-thumb";
import { Button } from "#/components/ui/button";
import {
	Command,
	CommandEmpty,
	CommandGroup,
	CommandInput,
	CommandItem,
	CommandList,
} from "#/components/ui/command";
import {
	Popover,
	PopoverContent,
	PopoverTrigger,
} from "#/components/ui/popover";
import { cn } from "#/lib/utils";

const appApi = getRouteApi("/_app");

/**
 * A game from the library, searched by name. The Resizer's is optional and
 * needn't have any assets (it only names what the resize is for and offers
 * its logo); `only` narrows the list (the Slot builder's games with a built
 * slot) and `placeholder` says what an empty pick reads.
 */
export function GamePicker({
	id,
	value,
	onChange,
	disabled,
	only,
	placeholder = "No game",
}: {
	id: string;
	value: string | null;
	onChange: (gameId: string | null) => void;
	disabled?: boolean;
	/** Game ids to offer; everything when left out. */
	only?: string[];
	placeholder?: string;
}) {
	const library = appApi.useLoaderData().games;
	const games = only ? library.filter((g) => only.includes(g.id)) : library;
	const [open, setOpen] = useState(false);
	const picked = games.find((g) => g.id === value) ?? null;
	return (
		<div className="flex items-center gap-1">
			<Popover open={open} onOpenChange={setOpen}>
				<PopoverTrigger asChild>
					<Button
						id={id}
						variant="outline"
						role="combobox"
						aria-expanded={open}
						disabled={disabled}
						className="min-w-0 flex-1 justify-between font-normal"
					>
						{picked ? (
							<span className="flex min-w-0 items-center gap-2">
								<GameThumb
									name={picked.name}
									src={picked.iconUrl}
									className="size-5 rounded text-[10px]"
								/>
								<span className="truncate">{picked.name}</span>
							</span>
						) : (
							<span className="text-muted-foreground">{placeholder}</span>
						)}
						<ChevronsUpDown className="opacity-50" aria-hidden="true" />
					</Button>
				</PopoverTrigger>
				<PopoverContent className="w-72 p-0" align="start">
					<Command>
						<CommandInput placeholder="Search games" />
						<CommandList>
							<CommandEmpty>No games match.</CommandEmpty>
							<CommandGroup>
								{games.map((g) => (
									<CommandItem
										key={g.id}
										value={`${g.name} ${g.id}`}
										onSelect={() => {
											onChange(g.id);
											setOpen(false);
										}}
									>
										<GameThumb
											name={g.name}
											src={g.iconUrl}
											className="size-5 rounded text-[10px]"
										/>
										<span className="truncate">{g.name}</span>
										<Check
											className={cn(
												"ml-auto",
												g.id === value ? "opacity-100" : "opacity-0",
											)}
											aria-hidden="true"
										/>
									</CommandItem>
								))}
							</CommandGroup>
						</CommandList>
					</Command>
				</PopoverContent>
			</Popover>
			{picked && (
				<Button
					variant="ghost"
					size="icon"
					aria-label="No game"
					disabled={disabled}
					onClick={() => onChange(null)}
				>
					<X />
				</Button>
			)}
		</div>
	);
}
