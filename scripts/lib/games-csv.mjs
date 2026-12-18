// Pure helpers for importing games-lists/master-games-by-market.csv.
// Kept free of I/O so the mapping rules are unit-tested (test/games-csv.test.ts).

/** CSV market columns → Bedlam markets. Codes appear in URLs and badges. */
export const MARKETS = [
	{ column: "Sweden rank", code: "se", name: "Sweden" },
	{ column: "Denmark rank", code: "dk", name: "Denmark" },
	{ column: "Ontario rank", code: "ca-on", name: "Ontario" },
	{ column: "New Jersey rank", code: "us-nj", name: "New Jersey" },
	{ column: "Spain rank", code: "es", name: "Spain" },
	{ column: "Greece rank", code: "gr", name: "Greece" },
	{ column: "Romania rank", code: "ro", name: "Romania" },
	{ column: "Mexico rank", code: "mx", name: "Mexico" },
	{ column: "Chile rank", code: "cl", name: "Chile" },
];

/**
 * A game has exactly one provider. These resolve source rows that list several
 * provider/studio values or are known to be wrong. Admins can reassign any
 * provider later in Manage → Games.
 */
export const OVERRIDES = {
	"40 Super Hot": { provider: "Amusnet" },
	"Shining Crown": { provider: "Amusnet" },
	"Area Link Phoenix Firestorm": { provider: "Games Global" },
	"Auto Roulette 1": { provider: "Evolution" },
	"Auto Roulette 2": { provider: "Evolution" },
	"Blue Wizard": { provider: "Playtech" },
	"Break the Sweet Bank": { provider: "NetEnt" },
	"Eruption Blaze CASHINGO": { provider: "Games Global" },
	"Fruit Party": { provider: "Novomatic" },
	"Gold Blitz Ultimate": { provider: "Games Global" },
	"Greek Roulette": { provider: "Pragmatic Play" },
	Mines: { provider: "Spribe" },
	"Ruleta en Español": { provider: "Evolution" },
	"Sugar Rush 1000": { provider: "Pragmatic Play" },
	"Sweet Bonanza 1000": { provider: "Pragmatic Play" },
	// Source fields are reversed and misspelled ("fire smapede").
	"Wild streak gaming": { name: "Fire Stampede", provider: "Wild Streak Gaming" },
};

export function parseCsv(text) {
	const input = text.replace(/^﻿/, "");
	const records = [];
	let field = "";
	let record = [];
	let quoted = false;
	for (let i = 0; i < input.length; i++) {
		const c = input[i];
		if (quoted) {
			if (c === '"' && input[i + 1] === '"') {
				field += '"';
				i++;
			} else if (c === '"') quoted = false;
			else field += c;
		} else if (c === '"') quoted = true;
		else if (c === ",") {
			record.push(field);
			field = "";
		} else if (c === "\n" || c === "\r") {
			if (c === "\r" && input[i + 1] === "\n") i++;
			record.push(field);
			records.push(record);
			record = [];
			field = "";
		} else field += c;
	}
	if (field !== "" || record.length > 0) {
		record.push(field);
		records.push(record);
	}
	const [header, ...rows] = records.filter((r) => r.some((v) => v.trim() !== ""));
	return rows.map((r) => Object.fromEntries(header.map((h, i) => [h.trim(), (r[i] ?? "").trim()])));
}

/** Source Category values → Bedlam game categories. */
export const CATEGORY_MAP = { Casino: "slot", "Live Casino": "live" };

export const normalizeName = (s) => s.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();

export const slugify = (s) =>
	s
		.normalize("NFKD")
		.replace(/[̀-ͯ]/g, "")
		.toLowerCase()
		.replace(/['’]/g, "")
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "")
		.slice(0, 80);

export function buildImport(csvText) {
	const rows = parseCsv(csvText);
	const games = [];
	const problems = [];
	rows.forEach((row, index) => {
		const source = row.Game;
		const override = OVERRIDES[source] ?? {};
		const name = override.name ?? source;
		const provider = override.provider ?? row["Provider (source values)"];
		if (!name || !provider) problems.push(`Row ${index + 2}: missing game or provider`);
		if (/[|/,]/.test(provider)) problems.push(`${name}: unresolved multi-valued provider "${provider}"`);
		const ranks = {};
		for (const m of MARKETS) {
			const raw = row[m.column];
			if (!raw) continue;
			if (!/^\d+$/.test(raw) || Number(raw) < 1) problems.push(`${name}: invalid ${m.name} rank "${raw}"`);
			ranks[m.code] = Number(raw);
		}
		const category = CATEGORY_MAP[row.Category];
		if (!category) problems.push(`${name}: unknown category "${row.Category}"`);
		const providerUrl = row["Provider page URL"] || null;
		if (providerUrl && !providerUrl.startsWith("https://")) problems.push(`${name}: provider page must be https`);
		games.push({ name, slug: slugify(name), provider, category, ranks, providerUrl, order: index });
	});

	const slugs = new Map();
	for (const g of games) {
		if (slugs.has(g.slug)) problems.push(`Duplicate slug ${g.slug}: ${slugs.get(g.slug)} / ${g.name}`);
		slugs.set(g.slug, g.name);
	}
	if (problems.length > 0) throw new Error(`CSV problems:\n${problems.join("\n")}`);

	// Order by source position; shared positions keep CSV order. Saving the
	// ordered list assigns contiguous ranks 1..n, as the data model requires.
	const rankings = {};
	for (const m of MARKETS) {
		rankings[m.code] = games
			.filter((g) => g.ranks[m.code] !== undefined)
			.sort((a, b) => a.ranks[m.code] - b.ranks[m.code] || a.order - b.order)
			.map((g) => g.name);
	}
	const providers = [...new Set(games.map((g) => g.provider))].sort((a, b) => a.localeCompare(b));
	return { games, providers, rankings };
}

const q = (v) => (v === null ? "NULL" : typeof v === "number" ? String(v) : `'${String(v).replaceAll("'", "''")}'`);

/**
 * Idempotent SQL: inserts missing providers, markets and games (existing
 * records, matched by normalized name / code / slug, are left as admins edited
 * them) and replaces the complete top list of each imported market.
 */
export function importSql(plan, { editor = "csv-import", now = new Date().toISOString() } = {}) {
	const sql = [];
	const meta = `${q(now)}, ${q(now)}, ${q(editor)}`;
	for (const name of plan.providers) {
		sql.push(
			`INSERT INTO providers (id, slug, name, normalized_name, aliases, created_at, updated_at, updated_by) VALUES (${q(crypto.randomUUID())}, ${q(slugify(name))}, ${q(name)}, ${q(normalizeName(name))}, '[]', ${meta}) ON CONFLICT DO NOTHING`,
		);
	}
	for (const m of MARKETS) {
		sql.push(
			`INSERT INTO markets (id, code, name, created_at, updated_at, updated_by) VALUES (${q(crypto.randomUUID())}, ${q(m.code)}, ${q(m.name)}, ${meta}) ON CONFLICT DO NOTHING`,
		);
	}
	for (const g of plan.games) {
		sql.push(
			// Existing games keep admin edits; only rows last written by this
			// import get their category refreshed (backfill for older imports).
			`INSERT INTO games (id, slug, name, provider_id, category, aliases, provider_url, created_at, updated_at, updated_by) SELECT ${q(crypto.randomUUID())}, ${q(g.slug)}, ${q(g.name)}, p.id, ${q(g.category)}, '[]', ${q(g.providerUrl)}, ${meta} FROM providers p WHERE p.normalized_name = ${q(normalizeName(g.provider))} ON CONFLICT (slug) DO UPDATE SET category = excluded.category, revision = games.revision + 1, updated_at = excluded.updated_at WHERE games.updated_by = excluded.updated_by AND games.category <> excluded.category`,
		);
	}
	const bySlug = new Map(plan.games.map((g) => [g.name, g.slug]));
	for (const m of MARKETS) {
		const market = `(SELECT id FROM markets WHERE code = ${q(m.code)})`;
		sql.push(`DELETE FROM market_games WHERE market_id = ${market}`);
		plan.rankings[m.code].forEach((name, i) => {
			sql.push(
				`INSERT INTO market_games (market_id, game_id, rank) VALUES (${market}, (SELECT id FROM games WHERE slug = ${q(bySlug.get(name))}), ${i + 1})`,
			);
		});
		sql.push(
			`UPDATE markets SET ranking_revision = ranking_revision + 1, updated_at = ${q(now)}, updated_by = ${q(editor)} WHERE code = ${q(m.code)}`,
		);
	}
	// Abort the whole import if it ranked an archived game.
	sql.push(
		"INSERT INTO write_guards (ok) SELECT CASE WHEN EXISTS (SELECT 1 FROM market_games mg JOIN games g ON g.id = mg.game_id WHERE g.archived_at IS NOT NULL) THEN 0 ELSE 1 END",
		"DELETE FROM write_guards",
	);
	return sql;
}
