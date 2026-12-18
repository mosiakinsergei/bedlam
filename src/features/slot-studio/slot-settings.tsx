import {
	Accordion,
	AccordionHeader,
	AccordionItem,
	AccordionPanel,
	AccordionTrigger,
} from "@ui-sdk/react/accordion";
import {
	Collapsible,
	CollapsiblePanel,
	CollapsibleTrigger,
} from "@ui-sdk/react/collapsible";
import {
	Field,
	FieldDescription,
	FieldError,
	FieldLabel,
} from "@ui-sdk/react/field";
import { Input } from "@ui-sdk/react/input";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@ui-sdk/react/select";
import {
	Slider,
	SliderControl,
	SliderIndicator,
	SliderThumb,
	SliderTrack,
} from "@ui-sdk/react/slider";
import { Switch, SwitchThumb } from "@ui-sdk/react/switch";
import { ChevronDown, Dices, Trash2, X } from "lucide-react";
import { type ReactNode, useState } from "react";
import { ChecksNote } from "#/components/error-note";
import { Button } from "#/components/ui/button";
import { showsWin, winAmountProblem } from "#/features/automation/win-limits";
import type { SlotLogo } from "#/render/built-slot";
import { ENUMS } from "#/render/built-slot/engine/spec";
import { HUD_ADVANCE, HUD_AT, HUD_LABELS } from "#/render/built-slot/hud";
import {
	type ElementKey,
	elementLabel,
	isChar,
	isHud,
} from "#/render/built-slot/placement";
import type { SceneSpec } from "#/render/built-slot/schema";
import { useBuiltSlot } from "./built-slot-store";
import { get, type Path, rangeOf, set } from "./spec-paths";

/**
 * The slot's settings as direct controls, so nothing needs a prompt: the
 * win, timing, reels, look and variation. Ranges come from the scene
 * schema. A slider shows its value in the preview while it moves and saves
 * one history step when it is let go; every other control saves at once.
 */
export function SlotSettings() {
	const store = useBuiltSlot();
	const built = store?.state?.built;
	if (!store || !built || !store.spec) return null;
	const { catalog } = built.game;
	const spec = store.spec;
	return (
		<Accordion
			aria-label="Slot settings"
			multiple
			defaultValue={["Win"]}
			// ui-sdk caps an accordion at 28rem; here it is the column.
			className="min-w-0 max-w-none"
		>
			<Group title="Win">
				<TextField
					path="win.title"
					label="Win title"
					max={28}
					placeholder="BIG WIN"
					nullable
				/>
				<NumberField path="win.amount" label="Amount" nullable />
				<MarketWinHint amount={spec.win.amount} />
				<div className="grid grid-cols-2 gap-3">
					<TextField path="money.text" label="Currency" max={8} />
					<SelectField
						path="money.position"
						label="Currency goes"
						options={ENUMS.moneyPosition}
						labels={{ before: "Before the amount", after: "After the amount" }}
					/>
					<SelectField
						path="money.thousands"
						label="Thousands"
						options={ENUMS.thousands}
						labels={{
							",": "1,000",
							".": "1.000",
							" ": "1 000",
							"'": "1'000",
							"": "1000",
						}}
					/>
					<SelectField
						path="money.decimal"
						label="Decimal"
						options={ENUMS.decimal}
						labels={{ ".": "0.50", ",": "0,50" }}
					/>
				</div>
				<SliderField path="money.decimals" label="Decimals" step={1} />
				<SwitchField
					path="money.space"
					label="Space between currency and amount"
				/>
				<SwitchField path="win.show" label="Show the win screen" />
			</Group>
			<Group title="Timing">
				<SliderField path="timing.intro" label="Intro" unit="s" />
				<SliderField path="reels.spinTime" label="Spin time" unit="s" />
				<SliderField path="reels.stagger" label="Reel stagger" unit="s" />
				<SliderField path="timing.hold" label="Hold after landing" unit="s" />
				<SliderField path="win.duration" label="Win duration" unit="s" />
				<SliderField path="win.countUp" label="Count-up" unit="s" />
				<SliderField path="timing.outro" label="Outro" unit="s" />
			</Group>
			<Group title="Reels">
				<SelectField
					path="reels.mode"
					label="Reels mode"
					options={ENUMS.mode}
				/>
				<SliderField path="reels.bounce" label="Landing bounce" />
				<SliderField path="symbols.fill" label="Symbol size in the cell" />
				<SwitchField
					path="symbols.stretch"
					label="Symbols fill the cell's shape"
				/>
				<SwitchField path="reels.markers" label="Reel markers" />
				<Weights spec={spec} />
			</Group>
			<Group title="Game UI">
				<GameUi spec={spec} />
			</Group>
			{(catalog.logos?.length ?? 0) > 1 && (
				<Group title="Logo">
					<LogoField logos={catalog.logos ?? []} />
				</Group>
			)}
			<Group title="Look">
				<SelectField
					path="background.file"
					label="Background"
					options={["", ...catalog.backgrounds.map((b) => b.id)]}
					labels={{ "": "Colour only" }}
					nullable
				/>
				<ColorField path="background.color" label="Background colour" />
				<SelectField
					path="background.ambient"
					label="Ambient effect"
					options={ENUMS.ambient}
				/>
				<SliderField path="background.dim" label="Background dim" />
				<SliderField path="background.blur" label="Background blur" />
				<SelectField
					path="frame.kind"
					label="Frame"
					options={ENUMS.frameKind}
				/>
				<SelectField
					path="frame.panel.style"
					label="Panel style"
					options={ENUMS.panelStyle}
				/>
				<SliderField path="frame.scale" label="Frame size" />
				<SelectField
					path="highlight.style"
					label="Win highlight"
					options={ENUMS.highlight}
				/>
				<ColorField path="highlight.color" label="Highlight colour" />
				<SliderField path="camera.zoom" label="Camera zoom" />
				<SliderField path="camera.punch" label="Camera punch on the win" />
				<SliderField path="camera.shake" label="Camera shake" />
				<SwitchField path="camera.focusWin" label="Camera follows the win" />
				<SliderField path="post.bloom" label="Bloom" />
			</Group>
			<Group title="Variation">
				<Seed spec={spec} />
			</Group>
		</Accordion>
	);
}

function Group({ title, children }: { title: string; children: ReactNode }) {
	return (
		<AccordionItem value={title}>
			<AccordionHeader>
				<AccordionTrigger>{title}</AccordionTrigger>
			</AccordionHeader>
			<AccordionPanel className="flex flex-col gap-3">
				{children}
			</AccordionPanel>
		</AccordionItem>
	);
}

/** Writes a value: previewed only, or saved as one history step. */
function useEdit() {
	const store = useBuiltSlot();
	return (path: Path, value: unknown, label: string, save = true) => {
		const base = store?.state?.built?.spec;
		if (!store || !base) return;
		const next = set(base, path, value);
		if (!save) return store.preview(next);
		void store.apply(next, { kind: "edit", summary: `Settings: ${label}` });
	};
}

function useValue(path: Path) {
	const store = useBuiltSlot();
	return store?.spec ? get(store.spec, path) : undefined;
}

const round = (v: number, step: number) => Math.round(v / step) * step;
const show = (v: number, step: number) =>
	step >= 1 ? String(Math.round(v)) : v.toFixed(step >= 0.1 ? 1 : 2);

function SliderField({
	path,
	label,
	unit,
	step,
	range,
}: {
	path: Path;
	label: string;
	unit?: string;
	step?: number;
	/** For paths the schema walk can't reach (inside the game UI list). */
	range?: { min: number; max: number };
}) {
	const edit = useEdit();
	const value = Number(useValue(path) ?? 0);
	const { min, max } = range ?? rangeOf(path);
	const s = step ?? (max - min > 4 ? 0.1 : 0.01);
	const one = (v: number | readonly number[]) =>
		round(typeof v === "number" ? v : v[0], s);
	return (
		<Field>
			<Slider
				min={min}
				max={max}
				step={s}
				value={value}
				onValueChange={(v) => edit(path, one(v), label, false)}
				onValueCommit={(v) =>
					edit(path, one(v), `${label} ${show(one(v), s)}${unit ?? ""}`)
				}
			>
				<div className="flex items-baseline justify-between gap-2 text-sm">
					<FieldLabel>{label}</FieldLabel>
					<span className="tabular-nums text-muted-foreground">
						{show(value, s)}
						{unit ? ` ${unit}` : ""}
					</span>
				</div>
				<SliderControl>
					<SliderTrack>
						<SliderIndicator />
						<SliderThumb />
					</SliderTrack>
				</SliderControl>
			</Slider>
		</Field>
	);
}

function SwitchField({ path, label }: { path: Path; label: string }) {
	const edit = useEdit();
	const value = Boolean(useValue(path));
	return (
		<Field className="flex-row items-center justify-between gap-3">
			<FieldLabel className="font-normal">{label}</FieldLabel>
			<Switch
				checked={value}
				onCheckedChange={(on) =>
					edit(path, on, `${label} ${on ? "on" : "off"}`)
				}
			>
				<SwitchThumb />
			</Switch>
		</Field>
	);
}

/**
 * Which of the game's logos the slot shows (header, top or side, and the
 * emblem over the win title). The catalog's own logo is the default, so
 * picking it stores null.
 */
function LogoField({ logos }: { logos: SlotLogo[] }) {
	const edit = useEdit();
	const raw = useValue("logo.file");
	const fallback = logos.find((l) => l.isDefault)?.id ?? null;
	const current =
		typeof raw === "string" && logos.some((l) => l.id === raw) ? raw : fallback;
	return (
		<fieldset className="grid grid-cols-2 gap-2">
			<legend className="sr-only">Game logo</legend>
			{logos.map((l) => {
				const on = l.id === current;
				const size = l.width && l.height ? `${l.width}×${l.height}` : null;
				return (
					<button
						key={l.id}
						type="button"
						aria-pressed={on}
						onClick={() =>
							on ||
							edit("logo.file", l.isDefault ? null : l.id, `Logo ${l.label}`)
						}
						className="flex flex-col overflow-hidden rounded-md border text-left outline-none hover:border-foreground/30 focus-visible:ring-2 focus-visible:ring-ring aria-pressed:border-primary aria-pressed:ring-1 aria-pressed:ring-primary"
					>
						<span className="bg-checker flex aspect-[3/2] items-center justify-center p-2">
							<img
								src={l.preview}
								alt=""
								loading="lazy"
								className="max-h-full max-w-full object-contain"
							/>
						</span>
						<span className="flex flex-col px-2 py-1.5 text-xs">
							<span className="truncate">{l.label}</span>
							<span className="text-muted-foreground">
								{[size, l.isDefault ? "Default" : null]
									.filter(Boolean)
									.join(" · ")}
							</span>
						</span>
					</button>
				);
			})}
		</fieldset>
	);
}

function SelectField({
	path,
	label,
	options,
	labels = {},
	nullable = false,
}: {
	path: Path;
	label: string;
	options: readonly string[];
	labels?: Record<string, string>;
	/** "" stands for null. */
	nullable?: boolean;
}) {
	const edit = useEdit();
	const raw = useValue(path);
	// The empty choice travels as a token, so it is never mistaken for "nothing picked".
	const NONE = "__none__";
	const value = raw === null || raw === "" ? NONE : String(raw);
	const name = (o: string) =>
		labels[o] ?? (o.split("/").pop() ?? o).replace(/\.(png|jpe?g|webp)$/i, "");
	const items = options.map((o) => ({ value: o || NONE, label: name(o) }));
	return (
		<Field>
			<FieldLabel>{label}</FieldLabel>
			<Select
				items={items}
				value={value}
				onValueChange={(v) => {
					if (typeof v !== "string") return;
					const next = v === NONE ? (nullable ? null : "") : v;
					edit(path, next, `${label} ${name(v === NONE ? "" : v)}`);
				}}
			>
				<SelectTrigger className="w-full justify-between">
					<SelectValue />
				</SelectTrigger>
				<SelectContent className="w-max min-w-40! max-w-80">
					{items.map((item) => (
						<SelectItem key={item.value} value={item.value}>
							{item.label}
						</SelectItem>
					))}
				</SelectContent>
			</Select>
		</Field>
	);
}

/** A text box that saves when it loses focus or on Enter. */
function TextField({
	path,
	label,
	max,
	placeholder,
	nullable = false,
}: {
	path: Path;
	label: string;
	max: number;
	placeholder?: string;
	nullable?: boolean;
}) {
	const edit = useEdit();
	const value = (useValue(path) as string | null) ?? "";
	const [draft, setDraft] = useState<string | null>(null);
	const commit = () => {
		if (draft === null || draft === value) return setDraft(null);
		const next = draft.trim() === "" && nullable ? null : draft;
		edit(path, next, `${label} "${draft}"`);
		setDraft(null);
	};
	return (
		<Field>
			<FieldLabel>{label}</FieldLabel>
			<Input
				value={draft ?? value}
				maxLength={max}
				placeholder={placeholder}
				onValueChange={setDraft}
				onBlur={commit}
				onKeyDown={(e) => e.key === "Enter" && commit()}
			/>
		</Field>
	);
}

/**
 * The market's win rule under the amount: a hint, and a warning when the
 * amount is outside it. Never a block (owner, 2026-10-28).
 */
function MarketWinHint({ amount }: { amount: number | null }) {
	const win = useBuiltSlot()?.state?.win;
	if (!win) return null;
	const where = `${win.market} ${win.channel.toUpperCase()}`;
	const problem = !showsWin(win.rule)
		? amount !== null
			? `${where} shows no win on screen; this amount would.`
			: null
		: amount !== null
			? winAmountProblem(win.rule, amount, where)
			: null;
	return problem ? (
		<ChecksNote boxed={false} items={[problem]} />
	) : (
		<p className="-mt-1 text-xs text-muted-foreground">
			{where}: {win.allowed}
			{win.currency && showsWin(win.rule) ? ` ${win.currency}` : ""}.
		</p>
	);
}

function NumberField({
	path,
	label,
	nullable = false,
	range,
}: {
	path: Path;
	label: string;
	nullable?: boolean;
	range?: { min: number; max: number };
}) {
	const edit = useEdit();
	const value = useValue(path) as number | null;
	const { min, max } = range ?? rangeOf(path);
	const [draft, setDraft] = useState<string | null>(null);
	const commit = () => {
		if (draft === null) return;
		setDraft(null);
		const n = Number(draft.replace(/[\s,']/g, ""));
		if (draft.trim() === "" && nullable)
			return edit(path, null, `${label} automatic`);
		if (!Number.isFinite(n)) return;
		const next = Math.min(max, Math.max(min, n));
		if (next !== value) edit(path, next, `${label} ${next}`);
	};
	return (
		<Field>
			<FieldLabel>{label}</FieldLabel>
			<Input
				inputMode="decimal"
				value={draft ?? (value === null ? "" : String(value))}
				placeholder={nullable ? "Automatic" : undefined}
				onValueChange={setDraft}
				onBlur={commit}
				onKeyDown={(e) => e.key === "Enter" && commit()}
			/>
		</Field>
	);
}

function ColorField({ path, label }: { path: Path; label: string }) {
	const edit = useEdit();
	const value = String(useValue(path) ?? "#000000");
	return (
		<label className="flex items-center justify-between gap-3 text-sm">
			{label}
			<input
				type="color"
				value={value}
				// The picker previews while it moves; leaving it saves.
				onInput={(e) => edit(path, e.currentTarget.value, label, false)}
				onChange={(e) =>
					edit(path, e.currentTarget.value, `${label} ${e.currentTarget.value}`)
				}
				className="h-8 w-12 cursor-pointer rounded-md border bg-transparent p-0.5"
			/>
		</label>
	);
}

/** Each symbol's weight on the reels: how often it shows up while spinning. */
function Weights({ spec }: { spec: SceneSpec }) {
	const edit = useEdit();
	const { min, max } = rangeOf("symbols.pool.weight");
	const pool = spec.symbols.pool;
	const write = (i: number, weight: number, save: boolean) => {
		const next = pool.map((p, j) => (j === i ? { ...p, weight } : p));
		const name = pool[i].id.split("/").pop() ?? pool[i].id;
		edit("symbols.pool", next, `${name} weight ${weight}`, save);
	};
	return (
		<Collapsible>
			<CollapsibleTrigger
				render={
					<Button variant="ghost" size="sm" className="-ml-2 self-start" />
				}
			>
				Symbols and weights ({pool.length})
				<ChevronDown data-icon="inline-end" />
			</CollapsibleTrigger>
			<CollapsiblePanel className="flex flex-col gap-2 pt-1">
				{pool.map((p, i) => {
					const name = (p.id.split("/").pop() ?? p.id).replace(
						/\.(png|webp|gif)$/i,
						"",
					);
					return (
						<div key={p.id} className="flex items-center gap-3">
							<span className="w-24 shrink-0 truncate text-sm" title={name}>
								{name}
							</span>
							<Slider
								className="min-w-0 flex-1"
								min={min}
								max={max === 1 ? 100 : max}
								step={1}
								value={p.weight}
								onValueChange={(v) => write(i, Number(v), false)}
								onValueCommit={(v) => write(i, Number(v), true)}
							>
								<SliderControl>
									<SliderTrack>
										<SliderIndicator />
										<SliderThumb aria-label={`${name} weight`} />
									</SliderTrack>
								</SliderControl>
							</Slider>
							<span className="w-8 text-right text-sm tabular-nums text-muted-foreground">
								{Math.round(p.weight)}
							</span>
						</div>
					);
				})}
			</CollapsiblePanel>
		</Collapsible>
	);
}

function Seed({ spec }: { spec: SceneSpec }) {
	const edit = useEdit();
	const { max } = rangeOf("seed");
	return (
		<div className="flex flex-col gap-2">
			<NumberField path="seed" label="Seed" />
			<Button
				variant="outline"
				size="sm"
				className="self-start"
				onClick={() => {
					let next = spec.seed;
					while (next === spec.seed) next = 1 + Math.floor(Math.random() * max);
					edit("seed", next, `New variation (seed ${next})`);
				}}
			>
				<Dices data-icon="inline-start" /> New variation
			</Button>
			<p className="text-xs text-muted-foreground">
				The seed picks the symbols that aren't set by a rule, the coins and the
				particles.
			</p>
		</div>
	);
}

const AT_LABELS: Record<(typeof HUD_AT)[number], string> = {
	above: "Above the reels",
	below: "Below the reels",
	left: "Left of the reels",
	right: "Right of the reels",
	"top-left": "Top left",
	"top-right": "Top right",
};
const ADVANCE_LABELS: Record<(typeof HUD_ADVANCE)[number], string> = {
	cascade: "Each cascade",
	spin: "Each spin",
	win: "Each win",
};

/**
 * The game's own UI (jackpots, multiplier ladder, ways, meters, pots, the
 * win-screen frame): each on or off, where it sits, and its values. On by
 * default as the game's list has it (owner, 2026-10-25); move and size them
 * on the preview.
 */
function GameUi({ spec }: { spec: SceneSpec }) {
	if (spec.hud.length === 0)
		return (
			<p className="text-sm text-muted-foreground">
				No game UI is listed for this game yet.
			</p>
		);
	return (
		<div className="flex flex-col gap-4">
			{spec.hud.map((el, i) => (
				<section
					key={el.id}
					aria-label={HUD_LABELS[el.kind]}
					className="flex flex-col gap-3 rounded-md border p-3"
				>
					<HudFields el={el} index={i} />
				</section>
			))}
		</div>
	);
}

/** One game-UI element's switch, place and values. */
function HudFields({
	el,
	index,
}: {
	el: SceneSpec["hud"][number];
	index: number;
}) {
	const at = `hud.${index}`;
	return (
		<>
			<SwitchField path={`${at}.on`} label={HUD_LABELS[el.kind]} />
			{el.on && (
				<>
					{el.kind !== "winFrame" && (
						<SelectField
							path={`${at}.at`}
							label="Where"
							options={HUD_AT}
							labels={AT_LABELS}
						/>
					)}
					{el.kind === "jackpots" &&
						el.items.map((item, j) => (
							<div
								key={`${el.id}-${j.toString()}`}
								className="grid grid-cols-2 gap-2"
							>
								<TextField
									path={`${at}.items.${j}.label`}
									label="Label"
									max={14}
								/>
								<NumberField
									path={`${at}.items.${j}.value`}
									label={`${item.label} amount`}
									nullable
									range={{ min: 0, max: 1e9 }}
								/>
							</div>
						))}
					{el.kind === "jackpots" && (
						<SelectField
							path={`${at}.layout`}
							label="Plates"
							options={["row", "stack"]}
							labels={{
								row: "Side by side",
								stack: "One above the other",
							}}
						/>
					)}
					{el.kind === "multiplier" && (
						<Steps path={`${at}.steps`} steps={el.steps} />
					)}
					{el.kind === "ways" && (
						<>
							<NumberField
								path={`${at}.value`}
								label="Ways"
								range={{ min: 1, max: 1e6 }}
							/>
							<SwitchField
								path={`${at}.grows`}
								label="Count each spin's rows (Megaways, splits)"
							/>
						</>
					)}
					{el.kind === "meter" && (
						<>
							<TextField path={`${at}.label`} label="Label" max={20} />
							<SliderField
								path={`${at}.segments`}
								label="Segments"
								step={1}
								range={{ min: 2, max: 12 }}
							/>
							<SliderField
								path={`${at}.start`}
								label="Filled at the start"
								step={1}
								range={{ min: 0, max: el.segments }}
							/>
						</>
					)}
					{el.kind === "pots" &&
						el.items.map((_, j) => (
							<TextField
								key={`${el.id}-${j.toString()}`}
								path={`${at}.items.${j}.label`}
								label={`Pot ${j + 1}`}
								max={16}
							/>
						))}
					{"advance" in el && (
						<SelectField
							path={`${at}.advance`}
							label="Moves on"
							options={HUD_ADVANCE}
							labels={ADVANCE_LABELS}
						/>
					)}
				</>
			)}
		</>
	);
}

/** A multiplier ladder's steps as one line: "1, 2, 3, 5". */
function Steps({ path, steps }: { path: Path; steps: number[] }) {
	const edit = useEdit();
	const shown = steps.join(", ");
	const [draft, setDraft] = useState<string | null>(null);
	const [error, setError] = useState<string | null>(null);
	const commit = () => {
		if (draft === null || draft === shown) return setDraft(null);
		const next = draft
			.split(/[,\s]+/)
			.filter(Boolean)
			.map((v) => Number(v.replace(/^x/i, "")));
		if (
			next.length < 2 ||
			next.length > 10 ||
			next.some((n) => !Number.isFinite(n) || n < 1 || n > 1000)
		) {
			setError("Enter 2 to 10 multipliers from 1 to 1000, like 1, 2, 3, 5.");
			return;
		}
		setError(null);
		setDraft(null);
		edit(path, next, `Multiplier steps ${next.join(", ")}`);
	};
	return (
		<Field invalid={error !== null}>
			<FieldLabel>Steps</FieldLabel>
			<Input
				value={draft ?? shown}
				onValueChange={(v) => {
					setDraft(v);
					setError(null);
				}}
				onBlur={commit}
				onKeyDown={(e) => e.key === "Enter" && commit()}
			/>
			<FieldDescription>
				Multipliers in order, like 1, 2, 3, 5.
			</FieldDescription>
			{error && <FieldError>{error}</FieldError>}
		</Field>
	);
}

const LAYER_LABELS = {
	"behind-reels": "Behind the reels",
	"over-reels": "Over the reels",
	"over-win": "Over the win screen",
};

/**
 * The settings of the part selected on the preview (owner, 2026-11-10:
 * what can be clicked and dragged is edited where it is, not hunted for in
 * the lists below): the win title's text and lettering, the plaque and
 * amount, the logo, a character's pose and layer, a game-UI element.
 */
export function ElementSettings({
	selected,
	onClose,
}: {
	selected: ElementKey | null;
	onClose: () => void;
}) {
	const store = useBuiltSlot();
	const built = store?.state?.built;
	if (!store || !built || !store.spec) return null;
	const spec = store.spec;
	const { catalog } = built.game;
	const charIndex =
		selected && isChar(selected) ? Number(selected.slice(5)) : -1;
	const hudIndex = selected && isHud(selected) ? Number(selected.slice(4)) : -1;
	const character = spec.characters[charIndex];
	const hud = spec.hud[hudIndex];
	if (!selected || (charIndex >= 0 && !character) || (hudIndex >= 0 && !hud))
		return (
			<p className="rounded-lg border border-dashed p-3 text-sm text-muted-foreground">
				Click a part of the slot in the preview to edit it here: the win title,
				the plaque and amount, the logo, a character, the counters or the game's
				own UI. Go to the win on the timeline to reach the win screen.
			</p>
		);
	const poses = [
		...catalog.characters.map((c) => c.id),
		...(catalog.animated ?? [])
			.filter((a) => a.kind === "character")
			.map((a) => a.id),
	];
	const poseName = (id: string) =>
		(id.split("/").pop() ?? id).replace(/\.(png|gif|frames)$/i, "");
	const title = spec.look.title;
	return (
		<section
			aria-label={`${elementLabel(spec, selected)} settings`}
			className="flex flex-col gap-3 rounded-lg border p-3"
		>
			<div className="-my-1 flex items-center justify-between gap-2">
				<h2 className="text-sm font-medium">{elementLabel(spec, selected)}</h2>
				<Button
					size="icon-sm"
					variant="ghost"
					aria-label="Deselect"
					onClick={onClose}
				>
					<X />
				</Button>
			</div>
			{selected === "title" && (
				<>
					<TextField
						path="win.title"
						label="Text"
						max={28}
						placeholder="BIG WIN"
						nullable
					/>
					<SelectField
						path="look.title.font"
						label="Lettering"
						options={ENUMS.font}
					/>
					<SliderField path="look.title.size" label="Size" />
					<div className="grid grid-cols-2 gap-x-4 gap-y-2">
						<ColorField path="look.title.fill.0" label="Colour" />
						{title.fill.length > 1 && (
							<ColorField
								path={`look.title.fill.${title.fill.length - 1}`}
								label="Colour, bottom"
							/>
						)}
						{title.outlines.length > 0 && (
							<ColorField path="look.title.outlines.0.color" label="Outline" />
						)}
						<ColorField path="look.title.extrude.color" label="Depth" />
					</div>
					<SliderField path="look.title.arc" label="Arc" />
					<SliderField path="look.title.tilt" label="Tilt" step={1} />
					<SwitchField path="look.title.stack" label="One word per line" />
					<SwitchField path="look.title.shine" label="Glare sweep" />
					<SliderField
						path="look.pacing.title"
						label="Comes in over"
						unit="s"
					/>
				</>
			)}
			{selected === "plaque" && (
				<>
					<NumberField path="win.amount" label="Amount" nullable />
					<MarketWinHint amount={spec.win.amount} />
					<TextField path="money.text" label="Currency" max={8} />
					<SelectField
						path="look.plaque.shape"
						label="Plaque"
						options={ENUMS.plaque}
					/>
					<SliderField path="look.plaque.size" label="Plaque size" />
					<div className="grid grid-cols-2 gap-x-4 gap-y-2">
						<ColorField path="look.plaque.fill.0" label="Plaque" />
						<ColorField path="look.plaque.outline" label="Outline" />
						<ColorField path="look.plaque.amount.fill.0" label="Amount" />
						<ColorField
							path="look.plaque.amount.outline"
							label="Amount outline"
						/>
					</div>
					<SliderField path="win.countUp" label="Count-up" unit="s" />
				</>
			)}
			{selected === "logo" && (
				<>
					<SwitchField path="logo.show" label="Show the game logo" />
					{(catalog.logos?.length ?? 0) > 1 && (
						<LogoField logos={catalog.logos ?? []} />
					)}
				</>
			)}
			{selected === "header" && (
				<SwitchField
					path="look.layout.portrait.header"
					label="Characters above the reels (tall formats)"
				/>
			)}
			{selected === "counter" && (
				<>
					{spec.respin && (
						<>
							<TextField
								path="respin.counterText"
								label="Respins label"
								max={16}
							/>
							<TextField path="respin.totalText" label="Total label" max={16} />
							<SwitchField path="respin.counter" label="Respins counter" />
							<SwitchField path="respin.plates" label="Jackpot plates" />
						</>
					)}
					<p className="text-sm text-muted-foreground">
						A spin's small win amount is set on that spin; jackpots, ladders and
						meters are under Game UI below.
					</p>
				</>
			)}
			{character && (
				<>
					{poses.length > 1 && (
						<SelectField
							path={`characters.${charIndex}.id`}
							label="Pose"
							options={poses}
							labels={Object.fromEntries(poses.map((id) => [id, poseName(id)]))}
						/>
					)}
					<SelectField
						path={`characters.${charIndex}.layer`}
						label="Stands"
						options={ENUMS.charLayer}
						labels={LAYER_LABELS}
					/>
					<SwitchField path={`characters.${charIndex}.flip`} label="Mirrored" />
					<Button
						size="sm"
						variant="outline"
						className="self-start"
						onClick={() => {
							const next = structuredClone(built.spec);
							next.characters.splice(charIndex, 1);
							onClose();
							void store.apply(next, {
								kind: "edit",
								summary: `Removed ${elementLabel(spec, selected)}`,
							});
						}}
					>
						<Trash2 data-icon="inline-start" />
						Remove from the slot
					</Button>
				</>
			)}
			{hud && <HudFields el={hud} index={hudIndex} />}
		</section>
	);
}
