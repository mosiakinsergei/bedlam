import { CircleAlert, Sparkles, Square } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "#/components/ui/button";
import { Spinner } from "#/components/ui/spinner";
import { briefError } from "#/lib/friendly-error";
import { describeError } from "#/lib/use-action";
import type { BackfillGame } from "./describe";
import {
	backfillAssetFn,
	backfillGameFn,
	backfillStatusFn,
} from "./describe.functions";

/** Parallel model calls; a few at a time keeps within rate limits. */
const CONCURRENCY = 4;

/**
 * One run that describes every undescribed image of every game with static
 * assets, writes missing game profiles and rebuilds each game's manifest.
 * Answers are saved as they are; anyone can correct a card later. It runs
 * from this page, so it stops when the page closes and picks up where it
 * left off on the next run.
 */
export function ManifestBackfill() {
	const [games, setGames] = useState<BackfillGame[] | null>(null);
	const [loadError, setLoadError] = useState<string | null>(null);
	const [running, setRunning] = useState(false);
	const [progress, setProgress] = useState({ done: 0, total: 0, game: "" });
	const [errors, setErrors] = useState<string[]>([]);
	const stop = useRef(false);

	const load = useCallback(async () => {
		try {
			setGames(await backfillStatusFn());
			setLoadError(null);
		} catch (cause) {
			setLoadError(describeError(cause));
		}
	}, []);
	useEffect(() => {
		void load();
	}, [load]);

	async function run() {
		if (!games) return;
		const todo = games.filter((g) => g.pending.length > 0 || !g.hasProfile);
		const total = todo.reduce((n, g) => n + g.pending.length + 1, 0);
		stop.current = false;
		setErrors([]);
		setRunning(true);
		let done = 0;
		const failed = (what: string, message: string) =>
			setErrors((list) => [...list, `${what}: ${briefError(message)}`]);
		for (const game of todo) {
			if (stop.current) break;
			setProgress({ done, total, game: game.name });
			let next = 0;
			await Promise.all(
				Array.from(
					{ length: Math.min(CONCURRENCY, game.pending.length) },
					async () => {
						while (next < game.pending.length && !stop.current) {
							const assetId = game.pending[next++];
							try {
								const result = await backfillAssetFn({ data: { assetId } });
								if (!result.ok) failed(game.name, result.message);
							} catch (cause) {
								failed(game.name, describeError(cause));
							}
							setProgress({ done: ++done, total, game: game.name });
						}
					},
				),
			);
			if (stop.current) break;
			try {
				const result = await backfillGameFn({ data: { gameId: game.id } });
				if (!result.ok)
					failed(
						`${game.name} profile`,
						[result.message, ...(result.details ?? [])].join(" "),
					);
			} catch (cause) {
				failed(`${game.name} profile`, describeError(cause));
			}
			setProgress({ done: ++done, total, game: game.name });
		}
		setRunning(false);
		await load();
	}

	const totals = games?.reduce(
		(t, g) => ({
			assets: t.assets + g.assets,
			described: t.described + g.described,
			profiles: t.profiles + (g.hasProfile ? 1 : 0),
		}),
		{ assets: 0, described: 0, profiles: 0 },
	);
	const remaining =
		games?.filter((g) => g.pending.length > 0 || !g.hasProfile).length ?? 0;

	return (
		<section aria-labelledby="backfill-heading" className="flex flex-col gap-3">
			<h2 id="backfill-heading" className="text-sm font-semibold">
				Asset descriptions
			</h2>
			<div className="flex flex-col gap-3 rounded-xl border p-4 text-sm">
				{loadError && <p className="text-destructive">{loadError}</p>}
				{!games && !loadError && <Spinner aria-label="Loading" />}
				{games && totals && (
					<>
						<p>
							{totals.described} of {totals.assets} images described across{" "}
							{games.length} games; {totals.profiles} games have a profile.
						</p>
						<p className="text-xs text-muted-foreground">
							Describes every image that has no description yet, writes missing
							game profiles and rebuilds each game's manifest. Answers are saved
							as they are. Keep this page open while it runs; a later run picks
							up where this one stopped.
						</p>
						<div className="flex flex-wrap items-center gap-2">
							{running ? (
								<Button
									variant="outline"
									onClick={() => {
										stop.current = true;
									}}
								>
									<Square data-icon="inline-start" />
									Stop
								</Button>
							) : (
								<Button disabled={remaining === 0} onClick={run}>
									<Sparkles data-icon="inline-start" />
									{remaining === 0
										? "Everything is described"
										: `Describe ${remaining} game${remaining === 1 ? "" : "s"}`}
								</Button>
							)}
							{running && (
								<span
									className="flex items-center gap-2 text-muted-foreground"
									aria-live="polite"
								>
									<Spinner aria-hidden="true" />
									{progress.done} of {progress.total} · {progress.game}
								</span>
							)}
						</div>
						{errors.length > 0 && (
							<ul className="flex max-h-48 flex-col gap-1 overflow-y-auto text-xs text-destructive">
								{errors.map((e, i) => (
									// biome-ignore lint/suspicious/noArrayIndexKey: messages repeat.
									<li key={i}>
										<CircleAlert
											className="mr-1 inline size-3.5 align-[-2px]"
											aria-hidden="true"
										/>
										{e}
									</li>
								))}
							</ul>
						)}
					</>
				)}
			</div>
		</section>
	);
}
