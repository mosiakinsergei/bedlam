import type { GameCategory } from "#/features/games/categories";
import { iconUrlFor } from "#/features/games/types";
import type { SearchIndex } from "#/features/search/types";
import { parseAliases } from "./util.server";

/** Builds the compact search projection; archived games are excluded. */
export async function getSearchProjection(
	db: D1Database,
): Promise<SearchIndex> {
	const [games, providers, projects, projectMarkets, jira] = await db.batch([
		db.prepare(
			`SELECT g.id, g.slug, g.name, g.aliases, g.icon_key, g.category, p.name AS provider_name
			FROM games g JOIN providers p ON p.id = g.provider_id WHERE g.archived_at IS NULL`,
		),
		db.prepare("SELECT id, slug, name, aliases FROM providers"),
		db.prepare(
			`SELECT pr.id, g.slug AS game_slug, g.name AS game_name, b.name AS brand_name
			FROM projects pr JOIN games g ON g.id = pr.game_id AND g.archived_at IS NULL
			JOIN brands b ON b.id = pr.brand_id`,
		),
		db.prepare(
			"SELECT pm.project_id, m.code FROM project_markets pm JOIN markets m ON m.id = pm.market_id ORDER BY m.code",
		),
		db.prepare("SELECT project_id, jira_key FROM project_jira_keys"),
	]);

	const marketsBy = new Map<string, string[]>();
	for (const r of projectMarkets.results as {
		project_id: string;
		code: string;
	}[]) {
		marketsBy.set(r.project_id, [
			...(marketsBy.get(r.project_id) ?? []),
			r.code,
		]);
	}
	const jiraBy = new Map<string, string[]>();
	for (const r of jira.results as { project_id: string; jira_key: string }[]) {
		jiraBy.set(r.project_id, [...(jiraBy.get(r.project_id) ?? []), r.jira_key]);
	}
	return {
		games: (
			games.results as {
				id: string;
				slug: string;
				name: string;
				aliases: string;
				icon_key: string | null;
				category: GameCategory;
				provider_name: string;
			}[]
		).map((g) => ({
			id: g.id,
			slug: g.slug,
			name: g.name,
			aliases: parseAliases(g.aliases),
			providerName: g.provider_name,
			category: g.category,
			iconUrl: iconUrlFor(g.id, g.icon_key),
		})),
		providers: (
			providers.results as {
				id: string;
				slug: string;
				name: string;
				aliases: string;
			}[]
		).map((p) => ({
			id: p.id,
			slug: p.slug,
			name: p.name,
			aliases: parseAliases(p.aliases),
		})),
		projects: (
			projects.results as {
				id: string;
				game_slug: string;
				game_name: string;
				brand_name: string;
			}[]
		).map((p) => ({
			id: p.id,
			gameSlug: p.game_slug,
			gameName: p.game_name,
			brandName: p.brand_name,
			marketCodes: marketsBy.get(p.id) ?? [],
			jiraKeys: jiraBy.get(p.id) ?? [],
		})),
	};
}
