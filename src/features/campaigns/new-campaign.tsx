import { getRouteApi, useNavigate } from "@tanstack/react-router";
import { type FormEvent, useEffect, useState } from "react";
import { GameThumb } from "#/components/game-thumb";
import { MarketFlag } from "#/components/market-flag";
import { Field, FieldDescription, FieldLabel } from "#/components/ui/field";
import { Input } from "#/components/ui/input";
import {
	Questionnaire,
	QuestionnaireActions,
	QuestionnaireChoice,
	QuestionnaireChoiceDescription,
	QuestionnaireChoices,
	QuestionnaireDescription,
	QuestionnaireError,
	QuestionnaireInput,
	QuestionnaireItem,
	QuestionnaireNext,
	QuestionnairePrevious,
	QuestionnaireProgress,
	QuestionnaireSkip,
	QuestionnaireSubmit,
	QuestionnaireTitle,
} from "#/components/ui/questionnaire";
import { FormError, PageHeader } from "#/features/admin/admin-ui";
import { CHANNELS } from "#/features/automation/formats";
import { RegulationInfo } from "#/features/compliance/regulation-info";
import { NO_RULES } from "#/features/compliance/rules";
import { type ActionFailure, postFile, useAction } from "#/lib/use-action";
import { createCampaignFn, getHeroChoicesFn } from "./campaigns.functions";
import { heroName } from "./hero-picker";
import type { getNewCampaignDataFn } from "./static.functions";
import { getSlotImagesFn } from "./static.functions";

const rootApi = getRouteApi("/_app");

type NewCampaignData = Awaited<ReturnType<typeof getNewCampaignDataFn>>;
type HeroChoice = Awaited<ReturnType<typeof getHeroChoicesFn>>[number];
type SlotImage = Awaited<ReturnType<typeof getSlotImagesFn>>[number];

const CHANNEL_TEXT: Record<
	(typeof CHANNELS)[number],
	{ label: string; description: string }
> = {
	osmm: {
		label: "OSMM",
		description: "Organic social: the brand's own channels, no paid offer.",
	},
	psmm: {
		label: "PSMM",
		description: "Paid social: ads that may carry the market's bonus offer.",
	},
};

/**
 * New campaign as a short questionnaire: what to make, the game, what leads
 * the art (static), the brand, the market and channel, the win amount
 * (video, where the market shows one) and anything the AI should know.
 */
export function NewCampaign({
	data,
	initialGame,
}: {
	data: NewCampaignData;
	initialGame?: string;
}) {
	const { games } = rootApi.useLoaderData();
	const navigate = useNavigate();
	const create = useAction(createCampaignFn);
	const [kind, setKind] = useState<"static" | "video" | "">("");
	const [gameId, setGameId] = useState(
		games.find((g) => g.slug === initialGame)?.id ?? "",
	);
	const [filter, setFilter] = useState("");
	const [focus, setFocus] = useState<"character" | "slot" | "">("");
	const [brandId, setBrandId] = useState("");
	const [marketId, setMarketId] = useState("");
	// OSMM or PSMM, or later (owner, 2026-10-22): the same visuals often
	// serve both, so it is picked in the campaign or before files are made.
	const [channel, setChannel] = useState<(typeof CHANNELS)[number] | "later">(
		"later",
	);
	// Win rules until a channel is chosen are OSMM's, as the editors preview.
	const ruleChannel = channel === "later" ? "osmm" : channel;
	const limit =
		data.winLimits.find(
			(l) => l.marketId === marketId && l.channel === ruleChannel,
		) ?? null;
	const [brief, setBrief] = useState("");
	// The person's own art (owner, 2026-10-15): the opening still and the
	// static art, instead of the AI's.
	const [ownArt, setOwnArt] = useState<"yes" | "no" | "">("");
	const [artFile, setArtFile] = useState<File | null>(null);
	const [uploading, setUploading] = useState(false);
	const [artError, setArtError] = useState<ActionFailure | null>(null);
	const withArt = ownArt === "yes";
	// The game's characters, to pick the one that leads ("": the AI chooses).
	const [heroes, setHeroes] = useState<HeroChoice[]>([]);
	const [heroId, setHeroId] = useState("");
	// The game's slot images, for slot-led static art (first one preselected).
	const [slotImages, setSlotImages] = useState<SlotImage[]>([]);
	const [slotId, setSlotId] = useState("");
	useEffect(() => {
		setHeroId("");
		setHeroes([]);
		setSlotId("");
		setSlotImages([]);
		if (!gameId) return;
		let live = true;
		void getHeroChoicesFn({ data: { gameId } })
			.then((list) => live && setHeroes(list))
			.catch(() => live && setHeroes([]));
		void getSlotImagesFn({ data: { gameId } })
			.then((list) => {
				if (!live) return;
				setSlotImages(list);
				setSlotId(list[0]?.assetId ?? "");
			})
			.catch(() => live && setSlotImages([]));
		return () => {
			live = false;
		};
	}, [gameId]);
	const slotLed = kind === "static" && !withArt && focus === "slot";
	// Own static art needs no character pick; a video's script still does.
	// A live casino game's video is made in acts, with no leading character.
	const liveVideo =
		kind === "video" && games.find((g) => g.id === gameId)?.category === "live";
	const askHero =
		heroes.length > 0 &&
		((kind === "video" && !liveVideo) || (kind === "static" && !withArt));

	// The win amount isn't asked: it starts inside the market's rule and is
	// set beside the slot, where it shows (owner, 2026-10-28).
	const chooseMarket = (id: string) => setMarketId(id);
	const market = data.markets.find((m) => m.id === marketId);
	// The brand's markets come first; one market is preselected. Every market
	// stays selectable, since brands enter new markets.
	const brandRow = data.brands.find((b) => b.id === brandId);
	const brandName = brandRow?.name ?? null;
	const brandMarketIds = brandRow?.marketIds ?? [];
	const brandMarkets = data.markets.filter((m) =>
		brandMarketIds.includes(m.id),
	);
	const otherMarkets = data.markets.filter(
		(m) => !brandMarketIds.includes(m.id),
	);
	const chooseBrand = (id: string) => {
		setBrandId(id);
		const ids = data.brands.find((b) => b.id === id)?.marketIds ?? [];
		if (ids.length === 1) chooseMarket(ids[0]);
	};
	const marketChoice = (m: (typeof data.markets)[number]) => (
		<QuestionnaireChoice
			key={m.id}
			value={m.id}
			checked={marketId === m.id}
			onChange={() => chooseMarket(m.id)}
		>
			<span className="flex items-center gap-2 font-medium">
				<MarketFlag code={m.code} />
				{m.name}
			</span>
			<QuestionnaireChoiceDescription>
				{brandMarketIds.includes(m.id) && brandName
					? `${brandName}'s market · `
					: ""}
				{m.code.toUpperCase()}
				{m.language ? ` · ${m.language}` : " · no language set"}
			</QuestionnaireChoiceDescription>
		</QuestionnaireChoice>
	);

	const items = [
		{ name: "kind", required: true },
		{ name: "game", required: true },
		{ name: "art", required: true },
		...(kind === "static" && !withArt
			? [{ name: "focus", required: true }]
			: []),
		...(slotLed && slotImages.length ? [{ name: "slot", required: true }] : []),
		...(askHero ? [{ name: "hero", required: false }] : []),
		{ name: "brand", required: true },
		{ name: "market", required: true },
		{ name: "channel", required: false },
		{ name: "brief", required: false },
	];

	const needle = filter.trim().toLowerCase();
	const shownGames = (
		needle ? games.filter((g) => g.name.toLowerCase().includes(needle)) : games
	).slice(0, 60);
	const picked = games.find((g) => g.id === gameId);
	if (picked && !shownGames.includes(picked)) shownGames.unshift(picked);

	async function submit(event: FormEvent) {
		event.preventDefault();
		if (!kind || !gameId || !brandId || !marketId) return;
		const input = {
			gameId,
			brandId,
			marketId,
			channel: channel === "later" ? undefined : channel,
			brief,
			startsWith: kind,
			focus: kind === "static" ? focus || "character" : undefined,
			heroAssetId: askHero && heroId ? heroId : undefined,
			slotAssetId: slotLed && slotId ? slotId : undefined,
		};
		let id: string | null = null;
		if (withArt) {
			setArtError(null);
			if (!artFile) {
				setArtError({
					code: "validation",
					message: "Choose the art file, or answer No to have the AI make it.",
				});
				return;
			}
			// The art is checked (and extended to 2:3) before the campaign is made.
			setUploading(true);
			const result = await postFile("/api/campaigns/own-art", artFile, {
				campaign: JSON.stringify(input),
			});
			setUploading(false);
			if (!result.ok) {
				setArtError({ code: result.code, message: result.message });
				return;
			}
			id = (result.value as { id: string }).id;
		} else {
			const result = await create.run(input);
			if (result?.ok) id = result.value.id;
		}
		if (id)
			await navigate({
				to: "/campaigns/$campaignId",
				params: { campaignId: id },
			});
	}

	return (
		<div className="flex max-w-2xl flex-col gap-6">
			<PageHeader
				title="New campaign"
				description="A few questions, then the AI gets to work."
			/>
			<FormError error={artError ?? create.error} />
			<Questionnaire items={items} onSubmit={submit}>
				<QuestionnaireProgress />

				<QuestionnaireItem name="kind" required>
					<QuestionnaireTitle>What are you making?</QuestionnaireTitle>
					<QuestionnaireDescription>
						Either can be added to the other later.
					</QuestionnaireDescription>
					<QuestionnaireChoices>
						<QuestionnaireChoice
							value="static"
							checked={kind === "static"}
							onChange={() => setKind("static")}
						>
							<span className="font-medium">Static ads</span>
							<QuestionnaireChoiceDescription>
								Images in every format of the channel, with the brand's logo,
								copy and disclaimer.
							</QuestionnaireChoiceDescription>
						</QuestionnaireChoice>
						<QuestionnaireChoice
							value="video"
							checked={kind === "video"}
							onChange={() => setKind("video")}
						>
							<span className="font-medium">Video</span>
							<QuestionnaireChoiceDescription>
								A hook, the slot in action and a packshot, in every format of
								the channel.
							</QuestionnaireChoiceDescription>
						</QuestionnaireChoice>
					</QuestionnaireChoices>
					<QuestionnaireError />
				</QuestionnaireItem>

				<QuestionnaireItem name="game" required>
					<QuestionnaireTitle>Which game?</QuestionnaireTitle>
					<Input
						value={filter}
						onChange={(e) => setFilter(e.target.value)}
						onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
						placeholder="Filter by game name"
						aria-label="Filter games"
						autoComplete="off"
					/>
					{/* The list scrolls in its own box; the grid inside keeps every
					row at its full height. */}
					<div className="max-h-96 overflow-y-auto p-1">
						<QuestionnaireChoices className="sm:grid-cols-2">
							{shownGames.map((g) => (
								<QuestionnaireChoice
									key={g.id}
									value={g.id}
									checked={gameId === g.id}
									onChange={() => setGameId(g.id)}
									className="min-w-0 items-center"
								>
									<span className="flex min-w-0 items-center gap-3">
										<GameThumb
											name={g.name}
											src={g.iconUrl}
											className="size-9 rounded-md text-xs"
										/>
										<span className="min-w-0 flex-1">
											<span className="block truncate font-medium">
												{g.name}
											</span>
											<span className="block truncate text-muted-foreground">
												{g.providerName}
											</span>
										</span>
									</span>
								</QuestionnaireChoice>
							))}
						</QuestionnaireChoices>
					</div>
					{shownGames.length === 0 && (
						<p className="text-sm text-muted-foreground">No games match.</p>
					)}
					<QuestionnaireError />
				</QuestionnaireItem>

				<QuestionnaireItem name="art" required invalid={withArt && !artFile}>
					<QuestionnaireTitle>
						Do you already have the static art?
					</QuestionnaireTitle>
					<QuestionnaireDescription>
						{kind === "static"
							? "Your art becomes the ad's art; the AI writes the copy."
							: "Your art becomes the opening shot the video animates, and the script is written around it."}
					</QuestionnaireDescription>
					<QuestionnaireChoices>
						<QuestionnaireChoice
							value="no"
							checked={ownArt === "no"}
							onChange={() => setOwnArt("no")}
						>
							<span className="font-medium">No</span>
							<QuestionnaireChoiceDescription>
								The AI makes it from the game's assets.
							</QuestionnaireChoiceDescription>
						</QuestionnaireChoice>
						<QuestionnaireChoice
							value="yes"
							checked={ownArt === "yes"}
							onChange={() => setOwnArt("yes")}
						>
							<span className="font-medium">Yes, I'll upload it</span>
							<QuestionnaireChoiceDescription>
								PNG, JPEG or WebP. Art that isn't 2:3 is extended to 2:3.
							</QuestionnaireChoiceDescription>
						</QuestionnaireChoice>
					</QuestionnaireChoices>
					{withArt && (
						<Field data-invalid={!artFile || undefined}>
							<FieldLabel htmlFor="own-art">The art</FieldLabel>
							<Input
								id="own-art"
								type="file"
								accept="image/png,image/jpeg,image/webp"
								aria-invalid={!artFile || undefined}
								onChange={(e) => setArtFile(e.target.files?.[0] ?? null)}
							/>
							<FieldDescription>
								Upload only the art, not the finished banner: no copy, logos,
								offers or disclaimers. The ad adds those itself.
							</FieldDescription>
						</Field>
					)}
					<QuestionnaireError />
				</QuestionnaireItem>

				{kind === "static" && !withArt && (
					<QuestionnaireItem name="focus" required>
						<QuestionnaireTitle>What leads the ad?</QuestionnaireTitle>
						<QuestionnaireChoices>
							<QuestionnaireChoice
								value="character"
								checked={focus === "character"}
								onChange={() => setFocus("character")}
							>
								<span className="font-medium">The character</span>
								<QuestionnaireChoiceDescription>
									The game's hero as key art in its own world.
								</QuestionnaireChoiceDescription>
							</QuestionnaireChoice>
							<QuestionnaireChoice
								value="slot"
								disabled={slotImages.length === 0}
								checked={focus === "slot"}
								onChange={() => setFocus("slot")}
							>
								<span className="font-medium">The slot</span>
								<QuestionnaireChoiceDescription>
									{slotImages.length
										? "The real slot from the game's screenshots, beautified with effects and its world."
										: "This game has no screenshot of its slot yet."}
								</QuestionnaireChoiceDescription>
							</QuestionnaireChoice>
						</QuestionnaireChoices>
						<QuestionnaireError />
					</QuestionnaireItem>
				)}

				{slotLed && slotImages.length > 0 && (
					<QuestionnaireItem name="slot" required>
						<QuestionnaireTitle>Which slot image?</QuestionnaireTitle>
						<QuestionnaireDescription>
							The AI keeps its reels and symbols, removes the game's buttons and
							bars, and builds the art around it.
						</QuestionnaireDescription>
						<QuestionnaireChoices className="grid-cols-1 sm:grid-cols-2">
							{slotImages.map((image) => (
								<QuestionnaireChoice
									key={image.assetId}
									value={image.assetId}
									checked={slotId === image.assetId}
									onChange={() => setSlotId(image.assetId)}
								>
									<span className="flex aspect-video w-full items-center justify-center overflow-hidden rounded-md bg-muted">
										<img
											src={image.previewUrl}
											alt=""
											loading="lazy"
											className="size-full object-contain"
										/>
									</span>
									<span className="text-sm">{heroName(image.subject)}</span>
								</QuestionnaireChoice>
							))}
						</QuestionnaireChoices>
						<QuestionnaireError />
					</QuestionnaireItem>
				)}

				{askHero && (
					<QuestionnaireItem name="hero">
						<QuestionnaireTitle>
							{slotLed ? "A character beside the slot?" : "Who leads the ad?"}
						</QuestionnaireTitle>
						<QuestionnaireDescription>
							{slotLed
								? "Optional: the game's character next to the slot."
								: "The character the art and the video's opening are built on."}
						</QuestionnaireDescription>
						<QuestionnaireChoices className="grid-cols-2 sm:grid-cols-4">
							<QuestionnaireChoice
								value=""
								checked={heroId === ""}
								onChange={() => setHeroId("")}
							>
								<span className="font-medium">
									{slotLed ? "Just the slot" : "Let the AI choose"}
								</span>
								<QuestionnaireChoiceDescription>
									{slotLed ? "No character." : "From the game's characters."}
								</QuestionnaireChoiceDescription>
							</QuestionnaireChoice>
							{heroes.map((h) => (
								<QuestionnaireChoice
									key={h.assetId}
									value={h.assetId}
									checked={heroId === h.assetId}
									onChange={() => setHeroId(h.assetId)}
								>
									<span className="flex aspect-square w-full items-center justify-center overflow-hidden rounded-md bg-[repeating-conic-gradient(var(--muted)_0_25%,transparent_0_50%)] bg-[length:12px_12px]">
										<img
											src={h.previewUrl}
											alt=""
											loading="lazy"
											className="size-full object-contain p-1"
										/>
									</span>
									<span className="text-sm">{heroName(h.subject)}</span>
								</QuestionnaireChoice>
							))}
						</QuestionnaireChoices>
					</QuestionnaireItem>
				)}

				<QuestionnaireItem name="brand" required>
					<QuestionnaireTitle>Which brand?</QuestionnaireTitle>
					<QuestionnaireChoices className="sm:grid-cols-2">
						{data.brands.map((b) => (
							<QuestionnaireChoice
								key={b.id}
								value={b.id}
								checked={brandId === b.id}
								onChange={() => chooseBrand(b.id)}
								className="min-w-0 items-center"
							>
								<span className="flex min-w-0 items-center gap-3">
									<span className="flex h-9 w-20 shrink-0 items-center justify-center rounded-md bg-neutral-900 p-1">
										{b.logoUrl ? (
											<img
												src={b.logoUrl}
												alt=""
												className="max-h-full max-w-full object-contain"
											/>
										) : (
											<span className="text-xs text-white">{b.name}</span>
										)}
									</span>
									<span className="min-w-0 truncate font-medium">{b.name}</span>
								</span>
							</QuestionnaireChoice>
						))}
					</QuestionnaireChoices>
					<QuestionnaireError />
				</QuestionnaireItem>

				<QuestionnaireItem name="market" required>
					<QuestionnaireTitle>Which market?</QuestionnaireTitle>
					<QuestionnaireDescription>
						It sets the language, the disclaimer and the market's rules.
					</QuestionnaireDescription>
					<QuestionnaireChoices className="sm:grid-cols-2">
						{[...brandMarkets, ...otherMarkets].map(marketChoice)}
					</QuestionnaireChoices>
					<QuestionnaireError />
				</QuestionnaireItem>

				<QuestionnaireItem name="channel">
					<QuestionnaireTitle className="flex items-center gap-1">
						OSMM or PSMM?
						{market && (
							<RegulationInfo
								market={market.name}
								channel={channel === "later" ? null : channel}
								rules={
									data.marketRules.find((r) => r.marketId === market.id) ??
									NO_RULES
								}
								winLimit={limit}
							/>
						)}
					</QuestionnaireTitle>
					<QuestionnaireDescription>
						It only decides the text layout (copy, or the welcome offer) and the
						disclaimer. The same art and motion can make both, so you can choose
						in the campaign or before making the files.
					</QuestionnaireDescription>
					<QuestionnaireChoices>
						<QuestionnaireChoice
							value="later"
							checked={channel === "later"}
							onChange={() => setChannel("later")}
						>
							<span className="font-medium">Decide later</span>
							<QuestionnaireChoiceDescription>
								The AI writes both the copy and the welcome offer; previews show
								OSMM until you choose.
							</QuestionnaireChoiceDescription>
						</QuestionnaireChoice>
						{CHANNELS.map((c) => (
							<QuestionnaireChoice
								key={c}
								value={c}
								checked={channel === c}
								onChange={() => setChannel(c)}
							>
								<span className="font-medium">{CHANNEL_TEXT[c].label}</span>
								<QuestionnaireChoiceDescription>
									{CHANNEL_TEXT[c].description}
								</QuestionnaireChoiceDescription>
							</QuestionnaireChoice>
						))}
					</QuestionnaireChoices>
					<QuestionnaireError />
				</QuestionnaireItem>

				<QuestionnaireItem name="brief">
					<QuestionnaireTitle>Anything the AI should know?</QuestionnaireTitle>
					<QuestionnaireDescription>
						A seasonal angle, a feature to push, exact copy, words to avoid.
						Optional.
					</QuestionnaireDescription>
					<QuestionnaireInput
						aria-label="Notes for the AI"
						placeholder="For example: Halloween, push the free spins"
						value={brief}
						maxLength={2000}
						onChange={(e) => setBrief(e.target.value)}
					/>
				</QuestionnaireItem>

				<QuestionnaireActions>
					<QuestionnairePrevious>Back</QuestionnairePrevious>
					<QuestionnaireSkip />
					<QuestionnaireNext />
					<QuestionnaireSubmit disabled={create.pending || uploading}>
						{uploading
							? "Preparing your art…"
							: create.pending
								? "Creating…"
								: "Create campaign"}
					</QuestionnaireSubmit>
				</QuestionnaireActions>
			</Questionnaire>
		</div>
	);
}
