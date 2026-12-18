import type { CopyLines, OfferInput } from "./static";

/**
 * Copy a reused campaign starts with when its brand or market changed: the
 * person writes it (owner, 2026-10-15: "put lorem ipsum for the copy so a
 * person wouldn't forget to update it"), and no file is made until they do.
 */
export const PLACEHOLDER_LINES: CopyLines = ["Lorem ipsum", "Dolor sit amet"];

export const PLACEHOLDER_OFFER: OfferInput = {
	intro: "Lorem ipsum",
	top: "Lorem",
	word: "",
	middle: "ipsum",
	bottom: "Dolor sit",
	spins: "",
};

const PLACEHOLDER = /\b(lorem|ipsum)\b/i;

/** A problem when any of the ad's words is still the placeholder. */
export function placeholderProblems(words: (string | null | undefined)[]) {
	return words.some((w) => w && PLACEHOLDER.test(w))
		? ["Write the copy: it still has the placeholder (lorem ipsum)."]
		: [];
}
