import { Sparkles } from "lucide-react";
import type { ReactNode } from "react";
import {
	Field,
	FieldDescription,
	FieldLabel,
	FieldLegend,
	FieldSet,
} from "#/components/ui/field";
import { Switch } from "#/components/ui/switch";
import { FormError } from "#/features/admin/admin-ui";
import { useAction } from "#/lib/use-action";
import { cn } from "#/lib/utils";
import { setGameLogoFn } from "./static.functions";

export interface GameLogoChoice {
	assetId: string;
	label: string;
	previewUrl: string;
}

/**
 * The game logo the campaign shows in every format, static and video, out of
 * the game's logos. Automatic: the widest for YouTube, the squarest elsewhere.
 * With `onShownChange`, the logo can be switched off in that editor: the game
 * logo is optional everywhere (owner, 2026-11-05).
 */
export function GameLogoPicker({
	campaignId,
	choices,
	value,
	shown = true,
	onShownChange,
	children,
}: {
	campaignId: string;
	choices: GameLogoChoice[];
	value: string | null;
	/** Whether this editor shows the game logo. */
	shown?: boolean;
	onShownChange?: (on: boolean) => void;
	/** The editor's size and position controls, under the choices. */
	children?: ReactNode;
}) {
	const save = useAction(setGameLogoFn, { success: "Game logo changed" });
	const pick = (assetId: string | null) =>
		void save.run({ id: campaignId, assetId });
	const tile =
		"flex aspect-[3/2] items-center justify-center overflow-hidden rounded-md border p-1.5 outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60";
	return (
		<FieldSet>
			<FieldLegend variant="label">Game logo</FieldLegend>
			{onShownChange && choices.length > 0 && (
				<Field orientation="horizontal">
					<Switch
						id={`game-logo-shown-${campaignId}`}
						checked={shown}
						onCheckedChange={onShownChange}
					/>
					<FieldLabel htmlFor={`game-logo-shown-${campaignId}`}>
						Show the game logo
					</FieldLabel>
				</Field>
			)}
			{choices.length > 0 && !shown ? (
				<FieldDescription>
					No game logo on the ads. Switch it on to pick one.
				</FieldDescription>
			) : choices.length === 0 ? (
				<FieldDescription>
					No logo of this game is described yet. Upload one under Add content.
				</FieldDescription>
			) : (
				<>
					<div className="grid grid-cols-3 gap-2">
						<button
							type="button"
							aria-pressed={value === null}
							disabled={save.pending}
							onClick={() => pick(null)}
							className={cn(
								tile,
								"flex-col gap-1 text-xs text-muted-foreground",
								value === null && "ring-2 ring-primary",
							)}
						>
							<Sparkles className="size-4" />
							Automatic
						</button>
						{choices.map((logo) => (
							<button
								key={logo.assetId}
								type="button"
								aria-pressed={value === logo.assetId}
								aria-label={`Game logo: ${logo.label}`}
								title={logo.label}
								disabled={save.pending}
								onClick={() => pick(logo.assetId)}
								className={cn(
									tile,
									"bg-[repeating-conic-gradient(var(--muted)_0_25%,transparent_0_50%)] bg-[length:12px_12px]",
									value === logo.assetId && "ring-2 ring-primary",
								)}
							>
								<img
									src={logo.previewUrl}
									alt=""
									loading="lazy"
									className="size-full object-contain"
								/>
							</button>
						))}
					</div>
					<FieldDescription>
						Shown in every format, in the static ads and the videos.
					</FieldDescription>
					<FormError error={save.error} />
				</>
			)}
			{children}
		</FieldSet>
	);
}
