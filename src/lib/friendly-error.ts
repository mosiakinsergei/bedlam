/**
 * Turns the raw failures AI providers and the renderer hand back (status
 * codes, JSON issue lists, browser protocol noise) into a short, calm line a
 * designer can act on. The raw text stays available as technical details.
 * Matched on the message text so failures stored before this existed read
 * the same way.
 */
export interface FriendlyError {
	emoji: string;
	title: string;
	hint: string;
	/** The original message, for the technical details toggle. */
	raw: string;
}

type Rule = {
	test: RegExp;
	explain: (raw: string) => Omit<FriendlyError, "raw">;
};

const provider = (raw: string) =>
	/openrouter/i.test(raw) ? "OpenRouter" : /fal/i.test(raw) ? "fal.ai" : "AI";

const ADMINS = "let the Bedlam admins know";

// First match wins, so specific causes come before broad status codes.
const RULES: Rule[] = [
	{
		test: /TOP_UP|exhausted balance|insufficient (credits|balance|funds)|out of credits|\(402\)|answered 402|user is locked/i,
		explain: (raw) => ({
			emoji: "🥲",
			title: `The ${provider(raw)} account ran out of credits`,
			hint: "Nothing you did. Ping your manager to top up the account, then try again.",
		}),
	},
	{
		test: /content_policy_violation|input blocked|sensitive words|prohibited use|safety (filter|system)|moderation|flagged/i,
		explain: () => ({
			emoji: "🙈",
			title: "The AI's safety filter got shy about this one",
			hint: "Slot words like win, cash or bet sometimes trip it. Try again, or pick another model.",
		}),
	},
	{
		test: /image_too_small|dimensions are too small/i,
		explain: (raw) => {
			const size = raw.match(/minimum dimensions are (\d+)\s*x\s*(\d+)/i);
			return {
				emoji: "🔍",
				title: "A reference image is too tiny for this model",
				hint: `${size ? `It needs at least ${size[1]}×${size[2]} px. ` : ""}Upload a bigger version of the game's frame or symbols, or pick another model.`,
			};
		},
	},
	{
		test: /retired|deprecated|no longer (available|supported)/i,
		explain: () => ({
			emoji: "👻",
			title: "That model has been retired",
			hint: "Pick another model and try again.",
		}),
	},
	{
		test: /could not generate .*given inputs/i,
		explain: () => ({
			emoji: "🎲",
			title: "The model couldn't make anything from this",
			hint: "It happens now and then. Try again, or try another model or moment.",
		}),
	},
	{
		test: /\b429\b|rate.?limit|too many requests/i,
		explain: () => ({
			emoji: "⏳",
			title: "Too many requests at once",
			hint: "The AI service asked us to slow down. Give it a minute and try again.",
		}),
	},
	{
		test: /protocol error|session closed|target closed|browser (has )?disconnected|page has been closed|navigation timeout/i,
		explain: () => ({
			emoji: "🎬",
			title: "The renderer tripped over its own feet",
			hint: "A one-off hiccup. Render again.",
		}),
	},
	{
		test: /delayRender|render the React component|renderer took too long/i,
		explain: () => ({
			emoji: "🐌",
			title: "The renderer ran out of time",
			hint: "Usually a picture that loaded slowly. Render again.",
		}),
	},
	{
		test: /Durable Object reset|code was updated/i,
		explain: () => ({
			emoji: "🔄",
			title: "Bedlam was updated mid-render",
			hint: "Bad timing on our side. Render again.",
		}),
	},
	{
		test: /renderer didn.t become available|error proxying|container .*(not|isn.t) (running|ready)/i,
		explain: () => ({
			emoji: "🛠️",
			title: "The renderer was still waking up",
			hint: `Give it a minute and render again. If it keeps happening, ${ADMINS}.`,
		}),
	},
	{
		test: /unexpected end of JSON|is not valid JSON|unexpected token .* JSON/i,
		explain: () => ({
			emoji: "📦",
			title: "The answer came back garbled",
			hint: "Usually a one-off. Try again.",
		}),
	},
	{
		test: /\((50[0-4]|529)\)|answered 5\d\d|timed out|timeout|downstream service|service unavailable|overloaded/i,
		explain: (raw) => ({
			emoji: "😴",
			title: `${provider(raw) === "AI" ? "The service" : provider(raw)} is napping`,
			hint: "It's busy or down right now. Wait a few minutes and try again.",
		}),
	},
	{
		test: /invalid parameters|invalid_request|input_value_error|unprocessable|\(422\)|answered 422|\(400\)|answered 400/i,
		explain: () => ({
			emoji: "🧩",
			title: "This model didn't like the settings we sent",
			hint: `That's on our side, not yours. Try another model, and ${ADMINS}.`,
		}),
	},
	{
		test: /\((401|403)\)|answered 40[13]|unauthori[sz]ed|invalid api key/i,
		explain: (raw) => ({
			emoji: "🔑",
			title: `${provider(raw) === "AI" ? "The AI service" : provider(raw)} didn't accept Bedlam's key`,
			hint: "The key may have expired. Ping your manager.",
		}),
	},
	{
		test: /OPENROUTER_API_KEY|FAL_KEY/,
		explain: () => ({
			emoji: "🔌",
			title: "AI isn't hooked up yet",
			hint: `An admin needs to add the key. Please ${ADMINS}.`,
		}),
	},
	{
		test: /doesn't suit this game|didn't fit the manifest/i,
		explain: () => ({
			emoji: "🤖",
			title: "The AI's answer didn't suit this game, twice",
			hint: "Try again, or pick another model. It's the AI having an off day, not you.",
		}),
	},
	{
		test: /returned no (text|image)|unreadable image|without (a file|text)|came back empty/i,
		explain: () => ({
			emoji: "🤷",
			title: "The AI came back empty-handed",
			hint: "Try again. It usually works the second time.",
		}),
	},
	{
		test: /render worker couldn.t be reached/i,
		explain: () => ({
			emoji: "🛠️",
			title: "The renderer can't be reached",
			hint: `Try again in a few minutes. If it keeps happening, ${ADMINS}.`,
		}),
	},
	{
		test: /failed to fetch|networkerror|network error|load failed/i,
		explain: () => ({
			emoji: "📡",
			title: "Lost the connection",
			hint: "Check your internet and try again.",
		}),
	},
];

/** Raw machine output: JSON, status codes, stack-like or very long text. */
function looksTechnical(raw: string) {
	return (
		/[[{]\s*"|\(\d{3}\)|\b(Error|Exception):|\bat \w+ \(|undefined|null\b|`/.test(
			raw,
		) || raw.length > 240
	);
}

/** One short line for tight spots such as a file row: emoji and title. */
export function briefError(raw: string): string {
	const friendly = explainError(raw);
	return friendly ? `${friendly.emoji} ${friendly.title}` : raw.trim();
}

/** A friendly reading of a failure, or null when it's already plain. */
export function explainError(raw: string): FriendlyError | null {
	const text = raw.trim();
	if (!text) return null;
	for (const rule of RULES)
		if (rule.test.test(text)) return { ...rule.explain(text), raw: text };
	if (looksTechnical(text))
		return {
			emoji: "🫠",
			title: "Something went sideways",
			hint: `Try again. If it keeps happening, ${ADMINS}.`,
			raw: text,
		};
	return null;
}
