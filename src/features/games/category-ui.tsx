import { Dices, PlayingCards } from "lucide-react";
import { Badge } from "#/components/ui/badge";
import { ToggleGroup, ToggleGroupItem } from "#/components/ui/toggle-group";
import {
	GAME_CATEGORIES,
	GAME_CATEGORY_LABELS,
	type GameCategory,
} from "./categories";

const ICONS = { slot: Dices, live: PlayingCards } as const;

/** Icon + text, so the slot/live distinction never relies on color alone. */
export function CategoryBadge({
	category,
	className,
}: {
	category: GameCategory;
	className?: string;
}) {
	const Icon = ICONS[category];
	return (
		<Badge
			variant={category === "live" ? "default" : "outline"}
			className={className}
		>
			<Icon aria-hidden="true" />
			{GAME_CATEGORY_LABELS[category]}
		</Badge>
	);
}

/** Required single choice used by the admin game forms. */
export function CategoryPicker({
	id,
	value,
	onChange,
}: {
	id?: string;
	value: GameCategory;
	onChange: (value: GameCategory) => void;
}) {
	return (
		<ToggleGroup
			id={id}
			type="single"
			variant="outline"
			value={value}
			// Radix emits "" when the active item is pressed again; keep a value.
			onValueChange={(next) => next && onChange(next as GameCategory)}
			aria-label="Game category"
		>
			{GAME_CATEGORIES.map((c) => {
				const Icon = ICONS[c];
				return (
					<ToggleGroupItem key={c} value={c} className="px-3">
						<Icon aria-hidden="true" />
						{GAME_CATEGORY_LABELS[c]}
					</ToggleGroupItem>
				);
			})}
		</ToggleGroup>
	);
}
