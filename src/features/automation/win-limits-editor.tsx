import { type FormEvent, useId, useState } from "react";
import { Button } from "#/components/ui/button";
import { Field, FieldLabel } from "#/components/ui/field";
import { Input } from "#/components/ui/input";
import { Switch } from "#/components/ui/switch";
import { FormError } from "#/features/admin/admin-ui";
import { useAction } from "#/lib/use-action";
import { saveWinLimitFn } from "./compliance.functions";
import { CHANNEL_LABELS, CHANNELS, type Channel } from "./formats";
import { describeWinLimit, type WinLimit } from "./win-limits";

/** The largest win each channel may show on screen in one market. */
export function WinLimits({
	marketId,
	limits,
}: {
	marketId: string;
	limits: WinLimit[];
}) {
	return (
		<div className="flex flex-col gap-3">
			<h3 className="text-sm font-semibold">Win amount on screen</h3>
			<p className="text-sm text-muted-foreground">
				Campaigns must use an amount inside this range. Without a win, the
				gameplay ends before the win and no amount appears.
			</p>
			<div className="flex flex-col gap-2">
				{CHANNELS.map((channel) => {
					const limit = limits.find((l) => l.channel === channel) ?? null;
					return (
						<WinLimitRow
							key={`${channel}-${limit?.revision ?? 0}`}
							marketId={marketId}
							channel={channel}
							limit={limit}
						/>
					);
				})}
			</div>
		</div>
	);
}

const numberOrNull = (v: string) => (v.trim() === "" ? null : Number(v));

function WinLimitRow({
	marketId,
	channel,
	limit,
}: {
	marketId: string;
	channel: Channel;
	limit: WinLimit | null;
}) {
	const id = useId();
	const [shows, setShows] = useState(limit?.showsWin ?? true);
	const [min, setMin] = useState(limit?.min?.toString() ?? "");
	const [max, setMax] = useState(limit?.max?.toString() ?? "");
	const save = useAction(saveWinLimitFn, { success: "Win limit saved" });
	const changed =
		shows !== (limit?.showsWin ?? true) ||
		min !== (limit?.min?.toString() ?? "") ||
		max !== (limit?.max?.toString() ?? "");

	function submit(event: FormEvent) {
		event.preventDefault();
		save.run({
			marketId,
			channel,
			showsWin: shows,
			min: shows ? numberOrNull(min) : null,
			max: shows ? numberOrNull(max) : null,
			revision: limit?.revision ?? null,
		});
	}

	return (
		<form
			onSubmit={submit}
			className="flex flex-wrap items-end gap-3 rounded-lg border p-3"
		>
			<div className="flex min-w-36 flex-col gap-1">
				<span className="text-sm font-medium">{CHANNEL_LABELS[channel]}</span>
				<span className="text-xs text-muted-foreground">
					{describeWinLimit(limit)}
				</span>
			</div>
			<Field orientation="horizontal" className="w-auto">
				<Switch id={`${id}-shows`} checked={shows} onCheckedChange={setShows} />
				<FieldLabel htmlFor={`${id}-shows`}>Show a win</FieldLabel>
			</Field>
			{shows && (
				<>
					<Field className="w-28">
						<FieldLabel htmlFor={`${id}-min`}>Minimum</FieldLabel>
						<Input
							id={`${id}-min`}
							inputMode="numeric"
							placeholder="None"
							value={min}
							onChange={(e) => setMin(e.target.value)}
						/>
					</Field>
					<Field className="w-28">
						<FieldLabel htmlFor={`${id}-max`}>Maximum</FieldLabel>
						<Input
							id={`${id}-max`}
							inputMode="numeric"
							placeholder="None"
							value={max}
							onChange={(e) => setMax(e.target.value)}
						/>
					</Field>
				</>
			)}
			<Button
				type="submit"
				size="sm"
				variant="outline"
				disabled={!changed || save.pending}
			>
				Save
			</Button>
			<FormError error={save.error} />
		</form>
	);
}
