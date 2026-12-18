import { buildPlan } from "./built-slot/engine/plan";
import { resolveAnchor } from "./built-slot/engine/spec";
import {
	FPS,
	footageSeconds,
	hookSeconds,
	packshotSeconds,
	type RenderProps,
	WIN_COUNT_SECONDS,
} from "./types";

/**
 * Sound design for campaign videos (DEVELOPMENT_PLAN.md phase 7): one music
 * track and a set of effects made for the campaign's game, placed on the
 * video's own events. Every time comes from the props the video is drawn
 * from (the cuts, the built slot's plan, the footage's described events),
 * so a sound never lands where nothing happens. Big moments are layered (a
 * riser into a whoosh and a low impact; a title slam, a burst of coins and
 * a counting loop), and a world ambience runs under everything. The live
 * preview, a render and a sound added to a finished video all place them
 * with `soundCues`.
 */

/** The effects a campaign's sound has, each made once for its game. */
export const SFX_ROLES = [
	"ambience",
	"hook_action",
	"riser",
	"whoosh",
	"impact",
	"copy_in",
	"sparkle",
	"logo_in",
	"reel_spin",
	"reel_stop",
	"tumble",
	"burst",
	"win_small",
	"win_title",
	"win_build",
	"win_hit",
	"coins",
	"character",
] as const;
export type SfxRole = (typeof SFX_ROLES)[number];

/** What each effect is for, in the words the people and the brief read. */
export const SFX: Record<
	SfxRole,
	{ label: string; seconds: number; loop?: boolean; brief: string }
> = {
	ambience: {
		label: "World ambience",
		seconds: 10,
		loop: true,
		brief:
			"a seamless loop of the game world's own atmosphere under the whole ad (jungle insects and distant birds, a windy desert tomb, a busy saloon, deep space hum): textured and alive, never musical",
	},
	hook_action: {
		label: "Hook action",
		seconds: 4,
		brief:
			"exactly what the hook's character does, as real, physical foley in one continuous take (footsteps, cloth, a kick, stone cracking and crumbling, debris settling), punchy and close",
	},
	riser: {
		label: "Transition riser",
		seconds: 1,
		brief:
			"a short, tense riser that swells into a cut (reversed cymbal, rising air and grit, a themed texture building up), ending abruptly",
	},
	whoosh: {
		label: "Transition swoosh",
		seconds: 1,
		brief:
			"a fast, heavy swoosh past the camera for a cut, with air, grit and a little debris; themed",
	},
	impact: {
		label: "Impact",
		seconds: 1.5,
		brief:
			"a deep, weighty themed impact with a short rumbling tail (a stone slab dropping, a heavy drum hit, a metal slam) for cuts and slams",
	},
	copy_in: {
		label: "Copy coming in",
		seconds: 0.8,
		brief:
			"a short tactile hit as the on-screen text lands: a soft thump with a little sparkle; subtle",
	},
	sparkle: {
		label: "Sparkles",
		seconds: 1.5,
		brief: "a quick shimmer of sparkles and glints, themed (gold, magic, gems)",
	},
	logo_in: {
		label: "Logo reveal",
		seconds: 1.5,
		brief:
			"a confident themed slam with a bright shimmer tail as the game logo lands on the closing shot",
	},
	reel_spin: {
		label: "Reels spinning",
		seconds: 2,
		loop: true,
		brief:
			"the reels spinning: a seamless loop of fast mechanical ticking, rattling and whirring with real friction, themed to the game's world",
	},
	reel_stop: {
		label: "Reel stop / symbols landing",
		seconds: 0.5,
		brief:
			"one reel stopping or a column of symbols landing: a short, heavy, tight thunk made of what the symbols are (stone on stone, wood, metal, candy), with a tiny rattle",
	},
	tumble: {
		label: "Symbols falling",
		seconds: 1.2,
		brief:
			"symbols dropping into the grid from above and piling onto each other: a rush of falling material ending in clattering hits, made of what the symbols are (carved stone blocks, fruit, jewels)",
	},
	burst: {
		label: "Winners bursting",
		seconds: 1.2,
		brief:
			"the winning symbols shattering or popping out of the grid: a crunchy, satisfying burst of the symbols' material (stone crumbling to dust, candy popping, glass breaking)",
	},
	win_small: {
		label: "Winning combination",
		seconds: 1.5,
		brief:
			"the winning combination lighting up: a bright, rewarding chime with a punchy hit underneath, clearly a win",
	},
	win_title: {
		label: "Win phrase slam",
		seconds: 2,
		brief:
			"the big win phrase slamming onto the screen: a huge cinematic boom with a crash and a bright themed flourish",
	},
	win_build: {
		label: "Win count-up",
		seconds: 2,
		loop: true,
		brief:
			"the win amount counting up: a seamless loop of rapid rolling ticks and rising coin-counter chatter, energetic and gritty",
	},
	win_hit: {
		label: "Big win landing",
		seconds: 3,
		brief:
			"the win amount landing: a massive celebratory stinger with a hit, a short fanfare and a jackpot bell, unmistakably exciting, themed to the game",
	},
	coins: {
		label: "Coin shower",
		seconds: 3,
		brief:
			"a heavy shower of coins (or, where money must not show, gems) pouring out and clinking on each other, close and metallic",
	},
	character: {
		label: "Game character",
		seconds: 3,
		brief:
			"the game's own animated character or element doing its thing during the slot (a truck revving and beeping, a fish splashing with bubbles, a god's thunder): what that subject really sounds like",
	},
};

/** One sound file as the render reads it. */
export interface RenderAudio {
	url: string;
	/** Its length as made; loops repeat at this period. */
	seconds: number;
}

/** The campaign's sound in a render; absent or null: a silent video. */
export interface RenderSound {
	music: RenderAudio | null;
	fx: Partial<Record<SfxRole, RenderAudio>>;
	/** The win title said in the game's voice (opt-in). */
	voice: RenderAudio | null;
}

/** One sound placed on the video: seconds from its start. */
export interface Cue {
	sound: "music" | "voice" | SfxRole;
	at: number;
	/** How long it may play; its own length when absent. */
	seconds?: number;
	volume: number;
	/** Seconds faded in after `at`. */
	fadeIn?: number;
	/** Seconds faded out before `seconds` ends. */
	fadeOut?: number;
	/** Repeats every `loopEvery` seconds until `seconds` (beds and loops). */
	loopEvery?: number;
}

/**
 * How loud each effect sits. Every file is matched to one loudness when it
 * is made (music -18, ambience -22, effects -17 dBFS on their active part,
 * src/server/ai/loudness.ts), so these are the mix itself: the music
 * carries, the ambience stays underneath, transitions are present but short
 * of the wins, and the big win is the loudest moment.
 */
const LEVEL: Record<SfxRole, number> = {
	ambience: 0.35,
	hook_action: 0.85,
	riser: 0.5,
	whoosh: 0.6,
	impact: 0.7,
	copy_in: 0.35,
	sparkle: 0.4,
	logo_in: 0.75,
	reel_spin: 0.45,
	reel_stop: 0.55,
	tumble: 0.7,
	burst: 0.75,
	win_small: 0.7,
	win_title: 0.95,
	win_build: 0.55,
	win_hit: 1,
	coins: 0.65,
	character: 0.75,
};
export const MUSIC_LEVEL = 0.75;

const frames = (seconds: number) => Math.round(seconds * FPS) / FPS;
/** The hook's head glows this long before the cut (SlotAd's GLOW_FRAMES). */
const GLOW_SECONDS = 22 / FPS;

/** The video's sections in seconds, as SlotAd cuts them. */
export function soundTimeline(props: RenderProps) {
	const hook = frames(hookSeconds(props));
	const game = frames(footageSeconds(props.footage));
	const pack = frames(packshotSeconds(props));
	return { cut1: hook, cut2: hook + game, total: hook + game + pack };
}

/** The win screen of the big win, in video seconds. */
export interface BigWin {
	/** It starts showing (the reels' last win, or the win screen). */
	at: number;
	/** The win phrase slams in; null without one. */
	title: number | null;
	/** The amount counts from `countFrom` to `land`. */
	countFrom: number;
	land: number;
	/** The win screen is over. */
	until: number;
	/** Coins fly out (a built slot's coin effect, or the popup's burst). */
	coins: number | null;
}

/**
 * The gameplay's events in video seconds: when reels spin and stop, symbols
 * fall and burst, wins land and the big win shows.
 */
export interface GameplayEvents {
	spins: {
		from: number;
		to: number;
		stops: number[];
		tumble: boolean;
		/** The landed grid wins: the combination lights up. */
		win: number | null;
		/** Its winners burst out before the next drop. */
		burst: number | null;
	}[];
	big: BigWin | null;
	/** The game's own elements (characters) coming in. */
	characters: number[];
	/** The slot's own effects starting: flashes, sparkles. */
	flashes: number[];
	sparkles: number[];
}

const COIN = /coin|gem|money|cash|gold|jewel|diamond/i;
const SPARKLE = /sparkle|star|glitter|glint/i;

export function gameplayEvents(props: RenderProps): GameplayEvents {
	const { cut1 } = soundTimeline(props);
	const f = props.footage;
	const out: GameplayEvents = {
		spins: [],
		big: null,
		characters: [],
		flashes: [],
		sparkles: [],
	};
	if (f.built) {
		const spec = f.built.spec;
		const plan = buildPlan(spec);
		// The plan's anchor times (`times`), set after the plan is built.
		const times = (plan as unknown as { times: unknown }).times;
		const tumbling =
			spec.reels.mode === "tumble" || spec.reels.mode === "cluster";
		const cols = spec.grid.cols;
		for (const s of plan.spins) {
			const fall = tumbling || Boolean(s.fall) || s.respin;
			// Falling symbols land column by column over the drop's last moment.
			const stops = fall
				? Array.from(
						{ length: Math.min(cols, 4) },
						(_, c) => s.tLand - 0.05 - (Math.min(cols, 4) - 1 - c) * 0.09,
					)
				: Array.from({ length: cols }, (_, c) =>
						Math.max(
							s.t0 + 0.25,
							s.tLand - (cols - 1 - c) * spec.reels.stagger,
						),
					);
			const wins = s.win.size > 0;
			out.spins.push({
				from: cut1 + s.t0,
				to: cut1 + s.tLand,
				stops: stops.map((t) => cut1 + t),
				tumble: fall,
				win: wins ? cut1 + s.tLand + 0.05 : null,
				burst:
					s.burst && wins
						? cut1 + Math.max(s.tLand + 0.3, s.tHoldEnd - 0.3)
						: null,
			});
		}
		if (spec.win.show && plan.show) {
			// The engine's own show timing (engine.ts showTimes).
			const at = cut1 + plan.show.t0;
			const hasTitle = Boolean(spec.win.title || spec.win.titleArt);
			const plaque = hasTitle ? 0.05 + spec.look.pacing.plaque : 0.1;
			const countFrom = at + plaque + 0.12;
			const countUp = Math.min(
				spec.win.countUp,
				Math.max(0, plan.show.t1 - plan.show.t0 - plaque - 0.12),
			);
			out.big = {
				at,
				title: hasTitle ? at + 0.05 : null,
				countFrom,
				land: countFrom + countUp,
				until: cut1 + plan.show.t1,
				coins: null,
			};
		} else {
			// No win screen: the last winning spin is the big moment.
			const last = [...out.spins].reverse().find((s) => s.win !== null);
			if (last?.win)
				out.big = {
					at: last.win,
					title: null,
					countFrom: last.win,
					land: last.win,
					until: last.win + 1.5,
					coins: null,
				};
		}
		for (const e of spec.effects) {
			const t = resolveAnchor(e.start, times);
			if (typeof t !== "number") continue;
			const at = cut1 + t;
			const what = `${e.type} ${e.element ?? ""}`;
			if (COIN.test(what)) {
				if (out.big && (out.big.coins === null || at < out.big.coins))
					out.big.coins = at;
			} else if (e.type === "flash") out.flashes.push(at);
			else if (SPARKLE.test(what)) out.sparkles.push(at);
		}
		for (const c of spec.characters.slice(0, 3)) {
			const t = resolveAnchor(c.at, times);
			if (typeof t === "number" && t > 0.1) out.characters.push(cut1 + t);
		}
		return out;
	}
	// Footage, or an AI take remade from it: the described events, mapped on
	// to the take's own length when one plays.
	const span = Math.max(0.01, f.end - f.start);
	const takeSeconds = f.clip ? footageSeconds(f) : null;
	const at = (source: number) =>
		cut1 +
		(takeSeconds !== null
			? ((source - f.start) / span) * takeSeconds
			: (source - f.start) / f.playbackRate);
	const game = footageSeconds(f);
	const inside = (t: number) => t >= cut1 && t <= cut1 + game;
	let winStart: number | null = null;
	if (f.win) {
		const start = at(f.win.start);
		if (inside(start)) winStart = start;
	}
	const e = f.events;
	if (e) {
		const stops = e.reelStops.map(at).filter(inside);
		const from = Math.max(cut1, at(e.spinStart));
		const to = stops[stops.length - 1];
		if (stops.length && from < to)
			out.spins.push({
				from,
				to,
				stops,
				tumble: false,
				win: winStart !== null ? Math.min(winStart, to + 0.1) : null,
				burst: null,
			});
	}
	if (!out.spins.length && !e) {
		// Nothing described: a short spin bed as the slot comes in.
		const to = Math.min(
			cut1 + 1.6,
			winStart !== null ? winStart - 0.2 : cut1 + game,
		);
		if (to - cut1 > 0.6)
			out.spins.push({
				from: cut1 + 0.25,
				to,
				stops: [to],
				tumble: false,
				win: winStart !== null ? Math.max(to + 0.05, winStart - 0.1) : null,
				burst: null,
			});
	}
	if (winStart !== null) {
		// The template's own popup counts up, then lands (SlotAd's WinPopup); a
		// take shows its own win, which lands as it starts.
		const countUp = f.clip ? 0 : WIN_COUNT_SECONDS;
		out.big = {
			at: winStart,
			title: null,
			countFrom: winStart,
			land: winStart + countUp,
			until: cut1 + game,
			coins: winStart + countUp,
		};
	}
	return out;
}

/** A slight level change per repeat, so repeated hits never sound copied. */
const vary = (n: number) => 1 - ((n * 37) % 5) * 0.06;

/** Every sound of the video, placed. Sounds the campaign hasn't got are left out. */
export function soundCues(props: RenderProps): Cue[] {
	const sound = props.sound;
	if (!sound) return [];
	const { cut1, cut2, total } = soundTimeline(props);
	const events = gameplayEvents(props);
	const cues: Cue[] = [];
	const fx = (role: SfxRole, at: number, extra: Partial<Cue> = {}) => {
		if (!sound.fx[role] || at >= total || at < -0.5) return;
		const loop = SFX[role].loop && extra.seconds !== undefined;
		cues.push({
			sound: role,
			at: Math.max(0, at),
			volume: LEVEL[role],
			...(loop && { loopEvery: sound.fx[role]?.seconds }),
			...extra,
		});
	};
	if (sound.music)
		cues.push({
			sound: "music",
			at: 0,
			seconds: total,
			volume: MUSIC_LEVEL,
			fadeOut: 0.8,
		});
	// The world under everything.
	fx("ambience", 0, { seconds: total, fadeIn: 0.4, fadeOut: 1 });

	// The hook: the character's action, the opening copy.
	fx("hook_action", 0, { seconds: cut1, fadeOut: 0.25 });
	fx("copy_in", props.offer ? 0.05 : 14 / FPS);
	// Into the slot: the head glows (a riser), the dive's flash (a swoosh and
	// a low impact as the slot lands).
	const glow = Math.min(GLOW_SECONDS, cut1);
	fx("riser", cut1 - glow, { seconds: glow + 0.05, fadeOut: 0.05 });
	fx("whoosh", cut1 - 0.3);
	fx("impact", cut1, { volume: LEVEL.impact * 0.7 });

	for (const [n, spin] of events.spins.entries()) {
		const length = spin.to - spin.from;
		if (spin.tumble) fx("tumble", Math.max(spin.from, spin.to - 0.9));
		else if (length > 0.2)
			fx("reel_spin", spin.from, { seconds: length, fadeOut: 0.08 });
		for (const [c, t] of spin.stops.entries())
			fx("reel_stop", t, { volume: LEVEL.reel_stop * vary(n * 7 + c) });
		if (spin.win !== null) fx("win_small", spin.win);
		if (spin.burst !== null) fx("burst", spin.burst);
	}
	for (const t of events.characters) {
		fx("character", t);
		fx("whoosh", t - 0.2, { volume: LEVEL.whoosh * 0.5 });
	}
	for (const t of events.flashes)
		fx("impact", t, { volume: LEVEL.impact * 0.6 });
	for (const t of events.sparkles) fx("sparkle", t);

	const big = events.big;
	if (big) {
		if (big.title !== null) {
			fx("riser", big.title - 0.6, { seconds: 0.6, volume: LEVEL.riser * 0.8 });
			fx("win_title", big.title);
		}
		const count = big.land - big.countFrom;
		if (count > 0.3) {
			// The amount counts up (a loop), then lands with the stinger.
			fx("win_build", big.countFrom, { seconds: count, fadeOut: 0.05 });
			fx("win_hit", big.land);
		} else if (big.title === null) fx("win_hit", big.at);
		const coins = big.coins ?? (big.title !== null ? big.countFrom : big.land);
		fx("coins", coins, {
			seconds: Math.max(1.5, Math.min(3, big.until - coins + 0.5)),
			fadeOut: 0.4,
		});
		if (sound.voice)
			cues.push({
				sound: "voice",
				at: (big.title ?? big.at) + 0.15,
				volume: 1,
			});
	}
	// Into the closing shot: the win's light floods the frame (a riser and a
	// swoosh), the logo slams in.
	fx("riser", cut2 - 0.5, { seconds: 0.5, volume: LEVEL.riser * 0.7 });
	fx("whoosh", cut2 - 0.3);
	fx("logo_in", cut2);
	if (!props.offer) fx("copy_in", cut2 + 10 / FPS);
	return cues.filter((c) => c.at < total).sort((a, b) => a.at - b.at);
}

/** Most sounds playing at once. */
export const MAX_SOUNDS_AT_ONCE = 16;
/**
 * The editor's player's audio tags: one more mounted at a time crashes the
 * preview. A tag is taken as its sound mounts but freed only after the
 * frame is drawn, so a seek briefly holds the sounds left and the sounds
 * reached together: twice the most at once.
 */
export const PLAYER_AUDIO_TAGS = MAX_SOUNDS_AT_ONCE * 2;

/** One file playing on the video, in frames: its cue's window and this play's. */
export interface SoundPlay {
	cue: Cue;
	file: RenderAudio;
	/** The cue's start and end (fades are measured on these). */
	from: number;
	until: number;
	/** This play: the cue itself, or one repeat of a loop. */
	start: number;
	stop: number;
}

/**
 * Every file of the video's sound as it plays. A one-shot (a reel stop, a
 * hit) ends with its file instead of holding a player audio tag until the
 * video ends, and no more than MAX_SOUNDS_AT_ONCE ever play together: a
 * sound that would be one too many is left out rather than crash the
 * preview.
 */
export function soundPlays(props: RenderProps): SoundPlay[] {
	const sound = props.sound;
	if (!sound) return [];
	return playsFor(sound, soundCues(props), soundTimeline(props).total);
}

/** How loud an effect sits in the mix (see LEVEL). */
export const sfxLevel = (role: SfxRole) => LEVEL[role];

/**
 * The plays of any list of cues over a video `seconds` long: what
 * `soundPlays` does for the slot video, for other compositions too.
 */
export function playsFor(
	sound: RenderSound,
	cues: Cue[],
	seconds: number,
): SoundPlay[] {
	if (cues.length === 0) return [];
	const end = Math.round(seconds * FPS);
	const plays: SoundPlay[] = [];
	for (const cue of cues) {
		const file =
			cue.sound === "music"
				? sound.music
				: cue.sound === "voice"
					? sound.voice
					: (sound.fx[cue.sound] ?? null);
		if (!file) continue;
		const from = Math.round(cue.at * FPS);
		const length = Math.max(
			1,
			cue.seconds !== undefined
				? Math.round(cue.seconds * FPS)
				: Math.ceil(file.seconds * FPS),
		);
		const until = Math.min(end, from + length);
		if (until <= from) continue;
		// A loop (the spin bed) repeats its file until the cue ends.
		const period =
			cue.loopEvery && cue.seconds !== undefined
				? Math.max(1, Math.round(cue.loopEvery * FPS))
				: null;
		if (period)
			for (let start = from; start < until; start += period)
				plays.push({
					cue,
					file,
					from,
					until,
					start,
					stop: Math.min(until, start + period),
				});
		else plays.push({ cue, file, from, until, start: from, stop: until });
	}
	plays.sort((a, b) => a.start - b.start);
	const kept: SoundPlay[] = [];
	for (const play of plays) {
		const playing = kept.filter((k) => k.stop > play.start).length;
		if (playing < MAX_SOUNDS_AT_ONCE) kept.push(play);
	}
	return kept;
}

/**
 * How loud a play is at a frame of the video (0-1 and above): its cue's
 * level, its fades, and the music dipping while the voice says the win
 * title. The renderer and the After Effects export both read it.
 */
export function playLevels(plays: SoundPlay[]) {
	const voiceAt = plays.find((p) => p.cue.sound === "voice")?.cue.at ?? null;
	const ramp = (x: number, a: number, b: number) =>
		b <= a ? (x >= b ? 1 : 0) : Math.min(1, Math.max(0, (x - a) / (b - a)));
	return ({ cue, from, until }: SoundPlay, frame: number) => {
		let v = cue.volume;
		const fadeIn = Math.round((cue.fadeIn ?? 0) * FPS);
		const fade = Math.round((cue.fadeOut ?? 0) * FPS);
		if (fadeIn > 0) v *= ramp(frame, from, from + fadeIn);
		if (fade > 0) v *= 1 - ramp(frame, until - fade, until);
		if (cue.sound === "music" && voiceAt !== null) {
			// Down a little under the voice, back up after it.
			const t = frame / FPS - voiceAt;
			const dip = ramp(t, -0.15, 0) * (1 - ramp(t, 1.3, 1.8));
			v *= 1 - 0.45 * dip;
		}
		return v;
	};
}

/**
 * The music's sections for the composition plan, in seconds: the hook, the
 * slot building to the win, the win, the closing shot. Sections shorter than
 * the model's 3-second minimum join their neighbour.
 */
export function musicSections(timeline: {
	cut1: number;
	cut2: number;
	total: number;
	win: number | null;
}) {
	const { cut1, cut2, total, win } = timeline;
	const raw: { name: MusicSection; seconds: number }[] = [
		{ name: "intro" as const, seconds: cut1 },
		...(win !== null && win > cut1 && win < cut2
			? [
					{ name: "build" as const, seconds: win - cut1 },
					{ name: "win" as const, seconds: cut2 - win },
				]
			: [{ name: "build" as const, seconds: cut2 - cut1 }]),
		{ name: "outro" as const, seconds: total - cut2 },
	].filter((s) => s.seconds > 0.01);
	const out: typeof raw = [];
	for (const s of raw) {
		const last = out[out.length - 1];
		if (last && (last.seconds < MIN_SECTION || s.seconds < MIN_SECTION))
			// The shorter one joins the longer one's character.
			out[out.length - 1] = {
				name: last.seconds >= s.seconds ? last.name : s.name,
				seconds: last.seconds + s.seconds,
			};
		else out.push({ ...s });
	}
	// A first section still too short joins the next.
	if (out.length > 1 && out[0].seconds < MIN_SECTION) {
		out[1] = { ...out[1], seconds: out[1].seconds + out[0].seconds };
		out.shift();
	}
	return out;
}
export type MusicSection = "intro" | "build" | "win" | "outro";
const MIN_SECTION = 3;

/** The moment the music peaks: the big win, in video seconds. */
export function winMoment(props: RenderProps) {
	return gameplayEvents(props).big?.at ?? null;
}
