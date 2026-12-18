import { Link } from "@tanstack/react-router";
import { Button as ExampleButton } from "@ui-sdk/react/button";
import { Field, FieldDescription, FieldLabel } from "@ui-sdk/react/field";
import { Textarea } from "@ui-sdk/react/textarea";
import {
	Toolbar,
	ToolbarButton,
	ToolbarSeparator,
} from "@ui-sdk/react/toolbar";
import {
	Info,
	Redo2,
	RotateCcw,
	SlidersHorizontal,
	Undo2,
	WandSparkles,
} from "lucide-react";
import { type FormEvent, useMemo, useState } from "react";
import { PendingButton } from "#/components/pending-button";
import { Badge } from "#/components/ui/badge";
import { Button } from "#/components/ui/button";
import { Spinner } from "#/components/ui/spinner";
import { ToggleGroup, ToggleGroupItem } from "#/components/ui/toggle-group";
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "#/components/ui/tooltip";
import { ctxFromCatalog, galleryGroups } from "#/render/built-slot/engine/spec";
import type { SceneSpec } from "#/render/built-slot/schema";
import { useBuiltSlot } from "./built-slot-store";
import { SLOT_METHOD_LABELS, type SlotMethod } from "./method";

/**
 * Step 4 of a campaign, after the hook: how the slot is made. "Built from
 * game art" animates the game's own symbols and look and is edited here;
 * "AI remake" has video models remake the gameplay moment. The game's
 * default is preselected; nothing is gated (trust the person, 2026-10-15).
 */
export function SlotMethodChoice() {
	const store = useBuiltSlot();
	if (!store?.state) return null;
	const { choice } = store.state;
	// Games the built slot can't render show only the AI remake, and why.
	if (!choice.offered.includes("built"))
		return (
			<div className="flex items-center gap-1 text-sm text-muted-foreground">
				{SLOT_METHOD_LABELS.ai}
				<Tooltip>
					<TooltipTrigger asChild>
						<Button
							variant="ghost"
							size="icon-sm"
							aria-label={`Why only ${SLOT_METHOD_LABELS.ai}`}
						>
							<Info />
						</Button>
					</TooltipTrigger>
					<TooltipContent className="max-w-xs">
						{choice.unavailableReason}
					</TooltipContent>
				</Tooltip>
			</div>
		);
	return (
		<ToggleGroup
			type="single"
			variant="outline"
			size="sm"
			value={store.method}
			onValueChange={(v) => v && void store.setMethod(v as SlotMethod)}
			aria-label="How the slot is made"
		>
			{choice.offered.map((method) => (
				<ToggleGroupItem key={method} value={method} className="px-3">
					{SLOT_METHOD_LABELS[method]}
				</ToggleGroupItem>
			))}
		</ToggleGroup>
	);
}

/**
 * The built slot in the campaign's Slot section: what the video shows (the
 * approved slot, or the game's default until someone approves one) and the
 * way into the slot builder, where it is set up (owner, 2026-10-25).
 */
export function BuiltSlotSummary({ campaignId }: { campaignId: string }) {
	const store = useBuiltSlot();
	const built = store?.state?.built;
	if (!store || !built || store.method !== "built") return null;
	const { approved, draftChanged, history } = built;
	const edited = history.length > 0 || approved !== null;
	return (
		<div className="flex flex-wrap items-center gap-3">
			<p className="min-w-0 flex-1 text-sm text-muted-foreground">
				{approved
					? `The video shows the slot approved by ${approved.by.split("@")[0]} on ${new Date(approved.at).toLocaleDateString()}.`
					: "Not approved yet: the video shows the game's default slot."}
				{approved && draftChanged ? " The builder has a newer draft." : ""}
			</p>
			<Button size="sm" variant={approved ? "outline" : "default"} asChild>
				<Link
					to="/campaigns/$campaignId/slot"
					params={{ campaignId }}
					search={{ version: store.state?.version }}
				>
					<SlidersHorizontal data-icon="inline-start" />
					{edited ? "Edit the slot" : "Build the slot"}
				</Link>
			</Button>
		</div>
	);
}

type GalleryItem = {
	label: string;
	what: string;
	prompts: string[];
	patch: (spec: SceneSpec) => SceneSpec;
};

function useGallery() {
	const built = useBuiltSlot()?.state?.built;
	return useMemo(
		() =>
			built
				? (galleryGroups(ctxFromCatalog(built.game.catalog)) as {
						group: string;
						items: GalleryItem[];
					}[])
				: [],
		[built],
	);
}

/**
 * The AI prompt, the builder's main control (owner, 2026-12-10: "more
 * obvious", and say that almost anything about the slot can be changed
 * there). The examples are this game's own, one from each group of Effects
 * & options, so each is something the slot can do; picking one fills the
 * box, it doesn't send it.
 */
export function PromptBox({ view }: { view: () => unknown }) {
	const store = useBuiltSlot();
	const groups = useGallery();
	const [text, setText] = useState("");
	const examples = useMemo(
		() =>
			groups
				.map((g) => g.items.find((i) => i.prompts[0])?.prompts[0])
				.filter((p): p is string => Boolean(p))
				.slice(0, 4),
		[groups],
	);
	if (!store) return null;
	async function submit(event?: FormEvent) {
		event?.preventDefault();
		if (!text.trim() || !store || store.thinking) return;
		if (await store.prompt(text.trim(), view())) setText("");
	}
	return (
		<form
			onSubmit={submit}
			aria-labelledby="built-slot-prompt-title"
			className="flex flex-col gap-3 rounded-xl border-2 border-primary/50 bg-primary/5 p-4"
		>
			<div className="flex items-start gap-3">
				<span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
					<WandSparkles aria-hidden className="size-5" />
				</span>
				<div className="flex min-w-0 flex-col gap-0.5">
					<h2 id="built-slot-prompt-title" className="font-semibold">
						Change the slot with AI
					</h2>
					<p className="text-sm text-muted-foreground">
						Almost anything about the slot can be changed here, in your own
						words: the symbols and the winning combination, how many spins, the
						win and its amount, the timing, characters, effects, the background
						and the look.
					</p>
				</div>
			</div>
			<Field>
				<FieldLabel>What should change?</FieldLabel>
				<Textarea
					autoResize
					rows={4}
					value={text}
					onValueChange={setText}
					onKeyDown={(e) => {
						if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void submit();
					}}
					placeholder="Land five of the top symbol on the middle row, then a 2,500 big win with coins flying at the camera"
					disabled={store.thinking}
					className="max-h-64 min-h-28 w-full bg-background text-base"
				/>
				<FieldDescription>
					Each prompt is one step in the history, so it can be undone.
				</FieldDescription>
			</Field>
			{examples.length > 0 && (
				<div className="flex flex-col gap-1.5">
					<p className="text-xs font-medium text-muted-foreground">
						Ideas for this game
					</p>
					<ul className="flex flex-wrap gap-1.5">
						{examples.map((example) => (
							<li key={example} className="min-w-0">
								<ExampleButton
									disabled={store.thinking}
									onClick={() => setText(example)}
									title={example}
									className="block h-auto max-w-full truncate rounded-full bg-background px-3 py-1 text-left text-xs font-normal"
								>
									{example}
								</ExampleButton>
							</li>
						))}
					</ul>
				</div>
			)}
			<div className="flex items-center gap-3">
				<Button type="submit" disabled={!text.trim() || store.thinking}>
					{store.thinking ? (
						<Spinner />
					) : (
						<WandSparkles data-icon="inline-start" />
					)}
					{store.thinking ? "Working on it…" : "Apply to the slot"}
				</Button>
				<span className="text-xs text-muted-foreground">⌘ Enter</span>
			</div>
			<div aria-live="polite">
				{store.reply && (
					<div className="flex flex-col gap-1 rounded-lg border bg-background px-3 py-2 text-sm">
						<p>{store.reply.summary}</p>
						{store.reply.notSupported.length > 0 && (
							<div>
								<p className="font-medium">Couldn't do</p>
								<ul className="list-disc pl-5 text-muted-foreground">
									{store.reply.notSupported.map((line) => (
										<li key={line}>{line}</li>
									))}
								</ul>
							</div>
						)}
					</div>
				)}
			</div>
		</form>
	);
}

const KIND_LABEL = {
	default: "Default",
	prompt: "Prompt",
	edit: "Edit",
	option: "Option",
	place: "Moved",
	discard: "Discarded",
} as const;

/** Undo, redo and back to the game's default, under the preview. */
export function HistoryBar() {
	const store = useBuiltSlot();
	const built = store?.state?.built;
	if (!store || !built) return null;
	const { history, historyIndex } = built;
	return (
		<div className="flex flex-wrap items-center gap-2">
			<Toolbar aria-label="History">
				<ToolbarButton
					disabled={historyIndex < 0 || store.saving}
					onClick={() => void store.goTo(historyIndex - 1)}
				>
					<Undo2 aria-hidden className="size-4" /> Undo
				</ToolbarButton>
				<ToolbarButton
					disabled={historyIndex >= history.length - 1 || store.saving}
					onClick={() => void store.goTo(historyIndex + 1)}
				>
					<Redo2 aria-hidden className="size-4" /> Redo
				</ToolbarButton>
				<ToolbarSeparator />
				<ToolbarButton
					disabled={historyIndex < 0 || store.saving}
					onClick={() => void store.goTo(-1)}
				>
					<RotateCcw aria-hidden className="size-4" /> Back to the default
				</ToolbarButton>
			</Toolbar>
			{store.saving && <Spinner aria-label="Saving" />}
		</div>
	);
}

/** Every step so far; a click goes back (or forward) to it. */
export function HistoryList() {
	const store = useBuiltSlot();
	const built = store?.state?.built;
	if (!store || !built) return null;
	const { history, historyIndex } = built;
	if (history.length === 0)
		return (
			<p className="text-sm text-muted-foreground">
				Nothing has changed yet: this is the game's default slot. Every prompt
				and edit shows here as a step you can go back to.
			</p>
		);
	return (
		<ol className="flex flex-col gap-1 text-sm">
			{history.map((h, i) => (
				<li key={`${h.at}-${h.kind}`}>
					<button
						type="button"
						onClick={() => void store.goTo(i)}
						className="flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring aria-current:bg-muted"
						aria-current={i === historyIndex ? "step" : undefined}
					>
						<Badge variant="outline" className="shrink-0">
							{KIND_LABEL[h.kind]}
						</Badge>
						<span className="min-w-0 truncate">
							{h.prompt ?? h.summary ?? "Changed in the preview"}
						</span>
					</button>
				</li>
			))}
		</ol>
	);
}

/** Effects & options: each item can be tried on this game, then kept or dropped. */
export function Gallery() {
	const store = useBuiltSlot();
	const built = store?.state?.built;
	const [trying, setTrying] = useState<string | null>(null);
	const groups = useGallery();
	if (!store || !built) return null;
	const base = built.spec;
	function tryItem(item: GalleryItem) {
		if (!store) return;
		try {
			store.preview(item.patch(structuredClone(base)));
			setTrying(item.label);
		} catch {
			setTrying(null);
		}
	}
	function end(keep: boolean) {
		if (!store) return;
		if (keep && store.spec)
			return store
				.apply(store.spec, {
					kind: "option",
					summary: `Applied from Effects & options: ${trying}`,
				})
				.finally(() => setTrying(null));
		store.preview(null);
		setTrying(null);
	}
	return (
		<div className="flex flex-col gap-4">
			<p className="text-sm text-muted-foreground">
				Try one on the preview, then keep it or drop it.
			</p>
			{trying && (
				<div
					role="status"
					className="sticky top-2 z-10 flex flex-wrap items-center gap-2 rounded-lg border bg-background px-3 py-2 text-sm shadow-sm"
				>
					<span className="min-w-0 flex-1 truncate">Trying: {trying}</span>
					<PendingButton variant="default" size="sm" onClick={() => end(true)}>
						Keep
					</PendingButton>
					<Button size="sm" variant="outline" onClick={() => end(false)}>
						Drop
					</Button>
				</div>
			)}
			{groups.map((g) => (
				<section
					key={g.group}
					aria-label={g.group}
					className="flex flex-col gap-2"
				>
					<h3 className="text-sm font-medium">{g.group}</h3>
					<ul className="grid gap-2 sm:grid-cols-2">
						{g.items.map((item) => (
							<li
								key={item.label}
								className="flex items-start justify-between gap-2 rounded-lg border px-3 py-2"
							>
								<div className="min-w-0">
									<p className="truncate text-sm font-medium">{item.label}</p>
									<p className="line-clamp-2 text-xs text-muted-foreground">
										{item.prompts[0] ?? item.what}
									</p>
								</div>
								<Button
									size="sm"
									variant="outline"
									onClick={() => tryItem(item)}
									aria-label={`Try ${item.label}`}
								>
									Try
								</Button>
							</li>
						))}
					</ul>
				</section>
			))}
		</div>
	);
}

/**
 * Characters and poses: every still and animation of the game's characters,
 * grouped by character; Try puts the pose on the first character (keeping
 * where and how it enters).
 */
export function Poses() {
	const store = useBuiltSlot();
	const built = store?.state?.built;
	if (!store || !built) return null;
	const { catalog } = built.game;
	const poses = [
		...catalog.characters.map((c) => ({ id: c.id, animated: false })),
		...(catalog.animated ?? [])
			.filter((a) => a.kind === "character")
			.map((a) => ({ id: a.id, animated: true })),
	];
	if (poses.length === 0)
		return (
			<p className="text-sm text-muted-foreground">
				This game has no character art in the library.
			</p>
		);
	const byCharacter = new Map<string, typeof poses>();
	for (const p of poses) {
		const name = (p.id.split("/").pop() ?? p.id)
			.replace(/\.(png|gif|frames)$/i, "")
			.split("-")[0];
		byCharacter.set(name, [...(byCharacter.get(name) ?? []), p]);
	}
	const current = (store.spec ?? built.spec).characters[0]?.id ?? null;
	function pick(id: string) {
		if (!store || !built) return;
		const next = structuredClone(built.spec);
		if (next.characters.length)
			next.characters[0] = { ...next.characters[0], id };
		else
			next.characters = [
				{
					id,
					at: "win",
					side: "right",
					x: null,
					y: null,
					anchor: "bottom",
					height: 0.9,
					layer: "over-reels",
					flip: false,
					enter: "slide",
					exit: "none",
					until: null,
					formats: {},
				},
			];
		void store.apply(next, {
			kind: "option",
			summary: `Pose: ${id.split("/").pop()}`,
		});
	}
	return (
		<div className="flex flex-col gap-3">
			<p className="text-sm text-muted-foreground">
				Pick a pose for the slot's character. Move and size it on the preview.
			</p>
			{[...byCharacter].map(([name, list]) => (
				<section key={name} aria-label={name} className="flex flex-col gap-1">
					<h3 className="text-sm font-medium capitalize">{name}</h3>
					<ul className="flex flex-wrap gap-2">
						{list.map((p) => (
							<li key={p.id}>
								<Button
									size="sm"
									variant={p.id === current ? "secondary" : "outline"}
									onClick={() => pick(p.id)}
									aria-pressed={p.id === current}
								>
									{(p.id.split("/").pop() ?? p.id).replace(/\.(png|gif)$/i, "")}
									{p.animated && (
										<Badge variant="outline" className="ml-1">
											animated
										</Badge>
									)}
								</Button>
							</li>
						))}
					</ul>
				</section>
			))}
		</div>
	);
}
