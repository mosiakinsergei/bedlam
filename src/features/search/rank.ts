import { rankItem, rankings } from "@tanstack/match-sorter-utils";
import {
	normalizeJiraKey,
	normalizeJiraPrefix,
	normalizeName,
} from "#/lib/normalize";
import type {
	SearchGroup,
	SearchGroupKey,
	SearchHit,
	SearchIndex,
} from "./types";

/**
 * Global search ranking. Tiers, highest first:
 *   exact Jira key → exact name/alias → Jira prefix → match-sorter rank
 *   (equal, starts-with, word-starts-with, contains, acronym, in-order chars)
 *   → small typo tolerance (one or two edits per word).
 * Group order follows each group's best hit, so an exact Jira query puts
 * Projects first while ordinary name queries keep Games first.
 */
const EXACT_JIRA = 1000;
const EXACT_NAME = 900;
const JIRA_PREFIX = 600;
const TYPO = 50;
const PER_GROUP = 6;
/** Games show a few more: a family ("big bass") easily has more than six. */
const GAMES_SHOWN = 8;

const GROUP_LABELS: Record<SearchGroupKey, string> = {
	games: "Games",
	providers: "Providers",
	projects: "Projects",
};
const GROUP_ORDER: SearchGroupKey[] = ["games", "providers", "projects"];

/** Optimal string alignment distance with an early exit above `max`. */
function editDistance(a: string, b: string, max: number): number {
	if (Math.abs(a.length - b.length) > max) return max + 1;
	const rows: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i]);
	for (let j = 1; j <= b.length; j++) rows[0][j] = j;
	for (let i = 1; i <= a.length; i++) {
		let rowMin = Number.POSITIVE_INFINITY;
		for (let j = 1; j <= b.length; j++) {
			const cost = a[i - 1] === b[j - 1] ? 0 : 1;
			let v = Math.min(
				rows[i - 1][j] + 1,
				rows[i][j - 1] + 1,
				rows[i - 1][j - 1] + cost,
			);
			if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
				v = Math.min(v, rows[i - 2][j - 2] + 1);
			}
			rows[i][j] = v;
			rowMin = Math.min(rowMin, v);
		}
		if (rowMin > max) return max + 1;
	}
	return rows[a.length][b.length];
}

const words = (s: string) =>
	normalizeName(s)
		.split(/[^\p{L}\p{N}]+/u)
		.filter(Boolean);

function typoScore(query: string, target: string): number {
	const q = words(query);
	const t = words(target);
	if (q.length === 0 || t.length === 0) return 0;
	let total = 0;
	for (const word of q) {
		const allowed = word.length >= 7 ? 2 : word.length >= 4 ? 1 : 0;
		let best = Number.POSITIVE_INFINITY;
		for (const candidate of t) {
			if (candidate.startsWith(word)) {
				best = 0;
				break;
			}
			best = Math.min(best, editDistance(word, candidate, allowed));
		}
		if (best > allowed) return 0;
		total += best;
	}
	return TYPO - total;
}

function textScore(query: string, values: readonly string[]): number {
	const nq = normalizeName(query);
	let best = 0;
	for (const value of values) {
		if (!value) continue;
		if (normalizeName(value) === nq) return EXACT_NAME;
		const info = rankItem(value, query, { threshold: rankings.MATCHES });
		if (info.passed) best = Math.max(best, info.rank * 100);
	}
	if (best > 0) return best;
	for (const value of values) best = Math.max(best, typoScore(query, value));
	return best;
}

function jiraScore(query: string, keys: readonly string[]): number {
	const exact = normalizeJiraKey(query);
	if (exact && keys.includes(exact)) return EXACT_JIRA;
	const prefix = normalizeJiraPrefix(query);
	if (prefix && prefix.length >= 4 && keys.some((k) => k.startsWith(prefix))) {
		return JIRA_PREFIX;
	}
	return 0;
}

export function searchLibrary(
	index: SearchIndex,
	rawQuery: string,
): SearchGroup[] {
	const query = rawQuery.trim().replace(/\s+/g, " ");
	if (!query) return [];
	const hits: Record<SearchGroupKey, SearchHit[]> = {
		games: [],
		providers: [],
		projects: [],
	};

	for (const item of index.games) {
		const score = textScore(query, [item.name, ...item.aliases]);
		if (score > 0) hits.games.push({ kind: "games", score, item });
	}
	for (const item of index.providers) {
		const score = textScore(query, [item.name, ...item.aliases]);
		if (score > 0) hits.providers.push({ kind: "providers", score, item });
	}
	for (const item of index.projects) {
		const score = Math.max(
			jiraScore(query, item.jiraKeys),
			textScore(query, [item.brandName]),
			// Game context helps, but ranks below direct project matches.
			Math.floor(textScore(query, [item.gameName]) / 2),
		);
		if (score > 0) hits.projects.push({ kind: "projects", score, item });
	}
	const nameOf = (h: SearchHit) =>
		h.kind === "projects" ? h.item.gameName : h.item.name;
	const groups: SearchGroup[] = [];
	for (const key of GROUP_ORDER) {
		const all = hits[key].sort(
			(a, b) => b.score - a.score || nameOf(a).localeCompare(nameOf(b)),
		);
		const list = all.slice(0, key === "games" ? GAMES_SHOWN : PER_GROUP);
		if (list.length > 0)
			groups.push({
				key,
				label: GROUP_LABELS[key],
				hits: list,
				total: all.length,
			});
	}
	return groups.sort(
		(a, b) =>
			b.hits[0].score - a.hits[0].score ||
			GROUP_ORDER.indexOf(a.key) - GROUP_ORDER.indexOf(b.key),
	);
}
