import { getRouteApi, Link } from "@tanstack/react-router";
import { Pencil, TriangleAlert } from "lucide-react";
import { useRef, useState } from "react";
import { Alert, AlertDescription, AlertTitle } from "#/components/ui/alert";
import { Badge } from "#/components/ui/badge";
import { Button } from "#/components/ui/button";
import {
	ConfirmAction,
	FormError,
	PageHeader,
} from "#/features/admin/admin-ui";
import { useAction } from "#/lib/use-action";
import { clearSlotRecipeFn, saveSlotRecipeFn } from "./manifest.functions";
import { SlotDialog } from "./manifest-dialogs";
import {
	ASSET_ROLE_LABELS,
	DEVICE_LABELS,
	type ManifestAsset,
	type ManifestBody,
	type ManifestMotion,
	type ManifestSegment,
	type ManifestSlot,
	USE_IN_LABELS,
} from "./schema";

const api = getRouteApi("/_app/games/$gameSlug_/manifest");

const secs = (t: number) => `${t.toFixed(2)} s`;

/** Image types a video model takes as a reference. */
const STILL_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);

/**
 * What the AI knows about a game, for admins: every file with its tags and
 * every video with its spins, as described when they were uploaded. It
 * follows the files by itself; nobody approves or edits it (owner,
 * 2026-10-15). Admins may adjust the slot recipe for videos.
 */
export function ManifestPage() {
	const page = api.useLoaderData();
	const { game } = page;
	const body = page.manifest?.body ?? null;
	const [editingSlot, setEditingSlot] = useState(false);
	const saveSlot = useAction(saveSlotRecipeFn, { success: "Slot adjusted" });
	const resetSlot = useAction(clearSlotRecipeFn, {
		success: "Back to automatic",
	});
	const assetsById = new Map(page.assets.map((a) => [a.id, a]));
	const motionById = new Map(page.motionFiles.map((m) => [m.id, m]));
	const described = new Set([
		...(body?.assets.map((a) => a.assetId) ?? []),
		...(body?.motion.map((m) => m.motionFileId) ?? []),
	]);
	const waiting = [
		...page.assets.filter((a) => !described.has(a.id)),
		...page.motionFiles.filter((m) => !described.has(m.id)),
	];

	return (
		<div className="flex flex-col gap-6 p-4 md:p-6">
			<PageHeader
				title={`What the AI knows about ${game.name}`}
				description="Built from the descriptions the AI writes as files are uploaded, and updated as files are added, described or removed. Campaigns always use the latest."
				actions={
					<Button variant="outline" size="sm" asChild>
						<Link to="/games/$gameSlug" params={{ gameSlug: game.slug }}>
							Back to game
						</Link>
					</Button>
				}
			/>
			<FormError error={saveSlot.error ?? resetSlot.error} />

			{!body ? (
				<p className="text-sm text-muted-foreground">
					Nothing yet: upload the game's images and the AI describes them.
				</p>
			) : (
				<>
					{page.manifest && (
						<p className="text-xs text-muted-foreground">
							Updated {page.manifest.updatedAt.slice(0, 16).replace("T", " ")}{" "}
							UTC
						</p>
					)}
					{waiting.length > 0 && (
						<Alert>
							<TriangleAlert />
							<AlertTitle>
								{waiting.length} file{waiting.length > 1 ? "s" : ""} not
								described yet
							</AlertTitle>
							<AlertDescription>
								{waiting.map((f) => f.filename).join(", ")}. The AI describes
								them from the game page; until then campaigns don't use{" "}
								{waiting.length > 1 ? "them" : "it"}.
							</AlertDescription>
						</Alert>
					)}
					<GameSection body={body} />
					<SlotSection
						slot={page.slot?.recipe ?? null}
						automatic={page.slot?.automatic ?? true}
						assets={body.assets}
						flatVideos={body.motion.filter((m) => m.crop).length}
						onEdit={() => setEditingSlot(true)}
						onReset={() => resetSlot.run({ id: game.id })}
					/>
					<AssetsSection assets={body.assets} library={assetsById} />
					<MotionSection motion={body.motion} library={motionById} />
				</>
			)}

			{body && editingSlot && (
				<SlotDialog
					slot={page.slot?.recipe ?? null}
					// Still images only: animated GIFs can't be model references.
					assets={body.assets
						.filter((a) =>
							STILL_TYPES.has(assetsById.get(a.assetId)?.mimeType ?? ""),
						)
						.map((a) => ({
							assetId: a.assetId,
							subject: a.subject,
							role: a.role,
							previewUrl: assetsById.get(a.assetId)?.previewUrl ?? null,
						}))}
					pending={saveSlot.pending}
					error={saveSlot.error}
					onClose={() => setEditingSlot(false)}
					onSave={async (recipe) => {
						const result = await saveSlot.run({
							gameId: game.id,
							revision: page.slot?.revision ?? 0,
							recipe,
						});
						if (result?.ok) setEditingSlot(false);
					}}
				/>
			)}
		</div>
	);
}

function EditButton({
	label,
	onClick,
}: {
	label: string;
	onClick: () => void;
}) {
	return (
		<Button variant="ghost" size="icon-sm" aria-label={label} onClick={onClick}>
			<Pencil />
		</Button>
	);
}

function GameSection({
	body,
	onEdit,
}: {
	body: ManifestBody;
	onEdit?: () => void;
}) {
	const { game, gaps } = body;
	return (
		<section aria-labelledby="manifest-game" className="flex flex-col gap-3">
			<div className="flex items-center gap-2">
				<h2 id="manifest-game" className="text-sm font-semibold">
					Game
				</h2>
				{onEdit && (
					<EditButton label="Edit game description" onClick={onEdit} />
				)}
			</div>
			<div className="grid gap-4 rounded-xl border p-4 md:grid-cols-[2fr_1fr]">
				<div className="flex flex-col gap-2 text-sm">
					<p>{game.description}</p>
					<p className="text-muted-foreground">
						<span className="font-medium text-foreground">Mechanic:</span>{" "}
						{game.mechanic}
					</p>
					{game.features.length > 0 && (
						<ul className="flex flex-wrap gap-1">
							{game.features.map((f) => (
								<li key={f}>
									<Badge variant="outline">{f}</Badge>
								</li>
							))}
						</ul>
					)}
				</div>
				<dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
					<dt className="text-muted-foreground">Theme</dt>
					<dd>{game.theme.join(", ")}</dd>
					{game.max_win_x !== undefined && (
						<>
							<dt className="text-muted-foreground">Max win</dt>
							<dd>{game.max_win_x.toLocaleString("en")}× bet</dd>
						</>
					)}
					{game.default_treatment && (
						<>
							<dt className="text-muted-foreground">Treatment</dt>
							<dd>{game.default_treatment}</dd>
						</>
					)}
				</dl>
			</div>
			{gaps.length > 0 && (
				<div className="flex flex-col gap-2 rounded-xl border p-4">
					<h3 className="text-sm font-semibold">Missing for the asset guide</h3>
					<ul className="flex flex-col gap-2 text-sm">
						{gaps.map((g) => (
							<li key={g.item} className="flex flex-wrap items-baseline gap-2">
								<Badge
									variant={g.level === "required" ? "destructive" : "secondary"}
								>
									{g.level === "required" ? "Required" : "Recommended"}
								</Badge>
								<span className="font-medium">{g.item}</span>
								<span className="text-muted-foreground">{g.note}</span>
							</li>
						))}
					</ul>
				</div>
			)}
		</section>
	);
}

/**
 * How this game's reels are made for videos, worked out from its assets
 * (or an admin's adjustment of that), and what is missing for a better slot.
 */
function SlotSection({
	slot,
	automatic,
	assets,
	flatVideos,
	onEdit,
	onReset,
}: {
	slot: ManifestSlot | null;
	automatic: boolean;
	assets: ManifestAsset[];
	/** Videos with a crop around their reels, offered as they are. */
	flatVideos: number;
	onEdit?: () => void;
	onReset?: () => void;
}) {
	const name = (id: string) =>
		assets.find((a) => a.assetId === id)?.subject ??
		"an asset no longer described";
	return (
		<section aria-labelledby="manifest-slot" className="flex flex-col gap-3">
			<div className="flex items-center gap-2">
				<h2 id="manifest-slot" className="text-sm font-semibold">
					Slot in videos
				</h2>
				{onEdit && (
					<EditButton label="Adjust the slot in videos" onClick={onEdit} />
				)}
				{onReset && !automatic && (
					<ConfirmAction
						trigger={
							<Button variant="ghost" size="sm">
								Back to automatic
							</Button>
						}
						title="Go back to the automatic slot?"
						description="The adjustments made to this game's slot in videos are dropped, and the slot is worked out from the described images again."
						confirmLabel="Drop adjustments"
						onConfirm={onReset}
					/>
				)}
			</div>
			<div className="flex flex-col gap-3 rounded-xl border p-4 text-sm">
				{!slot ? (
					<p className="text-muted-foreground">
						Worked out once the game's images are described.
					</p>
				) : (
					<>
						<p className="text-muted-foreground">
							{automatic
								? "Worked out from the game's assets. Every slot video model remakes the script's gameplay moment with these as references and the market's win amount."
								: "Adjusted by an admin; it replaces what is worked out from the game's assets."}
							{flatVideos > 0 &&
								` ${flatVideos} video${flatVideos > 1 ? "s have" : " has"} a crop around the reels, so ${flatVideos > 1 ? "they are" : "it is"} also offered as recorded.`}
						</p>
						<dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
							<dt className="text-muted-foreground">Frame</dt>
							<dd>
								{slot.frameAssetId
									? name(slot.frameAssetId)
									: "None: no frame with an empty, see-through window."}
							</dd>
							<dt className="text-muted-foreground">Symbols</dt>
							<dd>
								{slot.elementAssetIds.length
									? slot.elementAssetIds.map(name).join(", ")
									: "None: no still cut-out symbols."}
							</dd>
							<dt className="text-muted-foreground">Look</dt>
							<dd>{slot.look || "Not described"}</dd>
							<dt className="text-muted-foreground">Win banners</dt>
							<dd>
								{slot.winWords.length
									? slot.winWords.join(", ")
									: "None seen in the videos"}
							</dd>
						</dl>
						{(!slot.frameAssetId || slot.elementAssetIds.length === 0) && (
							<p className="rounded-md bg-muted px-2 py-1 text-xs">
								For a better slot, upload{" "}
								{[
									!slot.frameAssetId &&
										"an empty reel frame (a PNG whose window is see-through)",
									slot.elementAssetIds.length === 0 &&
										"the symbols as still PNG cut-outs",
								]
									.filter(Boolean)
									.join(" and ")}
								.
							</p>
						)}
					</>
				)}
			</div>
		</section>
	);
}

type LibraryAsset = ReturnType<typeof api.useLoaderData>["assets"][number];
type LibraryMotion = ReturnType<
	typeof api.useLoaderData
>["motionFiles"][number];

function AssetsSection({
	assets,
	library,
	onEdit,
}: {
	assets: ManifestAsset[];
	library: Map<string, LibraryAsset>;
	onEdit?: (index: number) => void;
}) {
	return (
		<section aria-labelledby="manifest-assets" className="flex flex-col gap-3">
			<h2 id="manifest-assets" className="text-sm font-semibold">
				Static assets{" "}
				<span className="font-normal text-muted-foreground">
					{assets.length}
				</span>
			</h2>
			<ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
				{assets.map((a, index) => {
					const file = library.get(a.assetId);
					return (
						<li
							key={a.assetId}
							className="flex flex-col overflow-hidden rounded-xl border"
						>
							<div className="flex aspect-video items-center justify-center overflow-hidden bg-[repeating-conic-gradient(var(--muted)_0_25%,transparent_0_50%)] bg-[length:16px_16px]">
								{file?.previewUrl ? (
									<img
										src={file.previewUrl}
										alt={a.subject}
										loading="lazy"
										className="size-full object-contain p-3"
									/>
								) : (
									<span className="text-xs text-muted-foreground">
										{file ? "No preview" : "Not in the library any more"}
									</span>
								)}
							</div>
							<div className="flex flex-1 flex-col gap-2 border-t p-3 text-sm">
								<div className="flex items-start gap-2">
									<div className="min-w-0 flex-1">
										<p className="truncate font-medium">{a.subject}</p>
										<p className="truncate text-xs text-muted-foreground">
											{a.file}
										</p>
									</div>
									{onEdit && (
										<EditButton
											label={`Edit ${a.subject}`}
											onClick={() => onEdit(index)}
										/>
									)}
								</div>
								<div className="flex flex-wrap gap-1">
									<Badge>{ASSET_ROLE_LABELS[a.role]}</Badge>
									{[a.tier, a.pose, a.framing].filter(Boolean).map((t) => (
										<Badge key={t} variant="secondary">
											{t?.replace("_", " ")}
										</Badge>
									))}
									{a.value !== undefined && (
										<Badge variant="secondary">{a.value}×</Badge>
									)}
									<Badge variant="outline">
										{a.alpha ? "Alpha" : "No alpha"}
									</Badge>
								</div>
								<p>{a.description}</p>
								<dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
									<dt className="text-muted-foreground">Use in</dt>
									<dd>
										{a.use_in.length > 0
											? a.use_in.map((u) => USE_IN_LABELS[u]).join(", ")
											: "Not used in ads"}
									</dd>
									<dt className="text-muted-foreground">Palette</dt>
									<dd>{a.palette.join(", ")}</dd>
									{a.can_do.length > 0 && (
										<>
											<dt className="text-muted-foreground">Can do</dt>
											<dd>{a.can_do.join("; ")}</dd>
										</>
									)}
									{a.must_not.length > 0 && (
										<>
											<dt className="text-muted-foreground">Must not</dt>
											<dd>{a.must_not.join("; ")}</dd>
										</>
									)}
								</dl>
								{a.notes && (
									<p className="rounded-md bg-muted px-2 py-1 text-xs">
										{a.notes}
									</p>
								)}
							</div>
						</li>
					);
				})}
			</ul>
		</section>
	);
}

function MotionSection({
	motion,
	library,
	onEdit,
}: {
	motion: ManifestMotion[];
	library: Map<string, LibraryMotion>;
	onEdit?: (motion: number, index: number) => void;
}) {
	return (
		<section aria-labelledby="manifest-motion" className="flex flex-col gap-3">
			<h2 id="manifest-motion" className="text-sm font-semibold">
				Motion files{" "}
				<span className="font-normal text-muted-foreground">
					{motion.length}
				</span>
			</h2>
			<ul className="flex flex-col gap-4">
				{motion.map((m, mi) => (
					<MotionCard
						key={m.motionFileId}
						entry={m}
						file={library.get(m.motionFileId)}
						onEdit={onEdit ? (si) => onEdit(mi, si) : undefined}
					/>
				))}
			</ul>
		</section>
	);
}

function MotionCard({
	entry,
	file,
	onEdit,
}: {
	entry: ManifestMotion;
	file: LibraryMotion | undefined;
	onEdit?: (segment: number) => void;
}) {
	const video = useRef<HTMLVideoElement>(null);
	const seek = (t: number) => {
		if (!video.current) return;
		video.current.currentTime = t;
		video.current.pause();
	};
	const portrait = entry.height > entry.width;
	return (
		<li className="grid gap-4 rounded-xl border p-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
			<div className="flex items-center justify-center rounded-lg bg-black">
				{file?.playUrl ? (
					// biome-ignore lint/a11y/useMediaCaption: gameplay footage has no speech.
					<video
						ref={video}
						src={file.playUrl}
						controls
						preload="metadata"
						className={
							portrait ? "max-h-[28rem] w-auto" : "aspect-video w-full"
						}
					/>
				) : (
					<p className="p-6 text-xs text-white/70">
						{file
							? "This format can't play in the browser."
							: "Not in the library any more"}
					</p>
				)}
			</div>
			<div className="flex min-w-0 flex-col gap-3 text-sm">
				<div>
					<p className="truncate font-medium">{entry.file}</p>
					<p className="text-xs text-muted-foreground">
						{DEVICE_LABELS[entry.device]} · {entry.width}×{entry.height} ·{" "}
						{entry.fps} fps · {secs(entry.duration)}
					</p>
				</div>
				{entry.cautions.length > 0 && (
					<ul className="flex flex-col gap-1 rounded-md bg-muted px-3 py-2 text-xs">
						{entry.cautions.map((c) => (
							<li key={c}>{c}</li>
						))}
					</ul>
				)}
				{entry.segments.map((s, si) => (
					<SegmentView
						// biome-ignore lint/suspicious/noArrayIndexKey: segments have no id; order is stable.
						key={si}
						index={si}
						segment={s}
						seek={file?.playUrl ? seek : undefined}
						onEdit={onEdit ? () => onEdit(si) : undefined}
					/>
				))}
			</div>
		</li>
	);
}

function SegmentView({
	index,
	segment: s,
	seek,
	onEdit,
}: {
	index: number;
	segment: ManifestSegment;
	seek?: (t: number) => void;
	onEdit?: () => void;
}) {
	const marks: [string, number][] = [
		["Spin starts", s.events.spin_start],
		...s.events.reel_stops.map(
			(t, i) => [`Reel ${i + 1} stops`, t] as [string, number],
		),
		["Still grid", s.events.still_grid[0]],
		...(s.win
			? ([
					["Win starts", s.win.start],
					["Count ends", s.win.count_end],
				] as [string, number][])
			: []),
	];
	return (
		<div className="flex flex-col gap-2 rounded-lg border p-3">
			<div className="flex items-center gap-2">
				<p className="font-medium">
					Spin {index + 1}{" "}
					<span className="font-normal text-muted-foreground">
						{secs(s.start)} – {secs(s.end)} · quality {s.quality}/5
					</span>
				</p>
				{onEdit && (
					<span className="ml-auto">
						<EditButton label={`Edit spin ${index + 1}`} onClick={onEdit} />
					</span>
				)}
			</div>
			<ul className="flex flex-wrap gap-1" aria-label="Jump to an event">
				{marks.map(([label, t]) => (
					<li key={label}>
						<Button
							variant="outline"
							size="sm"
							disabled={!seek}
							onClick={() => seek?.(t)}
						>
							{label}{" "}
							<span className="text-muted-foreground tabular-nums">
								{t.toFixed(2)}
							</span>
						</Button>
					</li>
				))}
			</ul>
			{s.win && (
				<p className="text-xs text-muted-foreground">
					Recorded win: {s.win.amount.toLocaleString("en")} {s.win.unit} on a{" "}
					{s.win.bet.toLocaleString("en")} {s.win.unit} bet (
					{Math.round(s.win.amount / s.win.bet).toLocaleString("en")}×).
				</p>
			)}
			{s.notes && <p className="text-xs">{s.notes}</p>}
		</div>
	);
}
