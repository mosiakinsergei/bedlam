// DEMO DATA for local development only. Seeds the local D1 database and R2
// bucket with clearly labelled fixtures: overlapping market lists, different
// ranks for the same game, a single-market game, an unranked game, and an
// archived game. Never run against remote resources.
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const now = new Date().toISOString();
const by = "demo-seed@example.com";
const dir = mkdtempSync(join(tmpdir(), "bedlam-seed-"));
const q = (v) => (v === null ? "NULL" : typeof v === "number" ? String(v) : `'${String(v).replaceAll("'", "''")}'`);
const row = (table, obj) =>
	`INSERT INTO ${table} (${Object.keys(obj).join(", ")}) VALUES (${Object.values(obj).map(q).join(", ")});`;
const meta = { created_at: now, updated_at: now, updated_by: by };

const providers = [
	["p-prag", "pragmatic-play", "Pragmatic Play", ["PP", "Pragmatic"]],
	["p-pngo", "playn-go", "Play'n GO", ["PNG"]],
	["p-netent", "netent", "NetEnt", []],
];
const markets = [
	["m-uk", "uk", "United Kingdom"],
	["m-de", "de", "Germany"],
	["m-ca", "ca", "Canada"],
];
const brands = [
	["b-acme", "Acme Casino (demo)"],
	["b-luna", "Luna Bet (demo)"],
	["b-old", "Retired Brand (demo)", now],
];
const palette = ["#f59e0b", "#6366f1", "#ec4899", "#10b981", "#ef4444", "#0ea5e9", "#8b5cf6", "#14b8a6"];
const games = [
	["g-goo", "gates-of-olympus", "Gates of Olympus", "p-prag", ["GoO", "Olympus"]],
	["g-sb", "sweet-bonanza", "Sweet Bonanza", "p-prag", []],
	["g-bbb", "big-bass-bonanza", "Big Bass Bonanza", "p-prag", ["Big Bass"]],
	["g-bod", "book-of-dead", "Book of Dead", "p-pngo", []],
	["g-rr", "reactoonz", "Reactoonz", "p-pngo", []],
	["g-sb2", "starburst", "Starburst", "p-netent", []],
	["g-gon", "gonzos-quest", "Gonzo's Quest", "p-netent", ["Gonzo"]],
	["g-arc", "legacy-demo-slot", "Legacy Demo Slot (archived)", "p-netent", [], now],
];
// Overlapping lists; Gates of Olympus is #1 in UK, #3 in DE; Reactoonz is CA-only;
// Gonzo's Quest is unranked; the archived game appears in no list.
const rankings = {
	"m-uk": ["g-goo", "g-sb", "g-bod", "g-sb2", "g-bbb"],
	"m-de": ["g-bod", "g-sb2", "g-goo"],
	"m-ca": ["g-sb", "g-rr", "g-goo", "g-bbb"],
};

const sql = ["-- DEMO DATA (local only)", "DELETE FROM storage_orphans;"];
for (const t of ["project_jira_keys", "project_markets", "projects", "screencast_links", "assets", "market_games", "games", "brands", "markets", "providers"]) {
	sql.push(`DELETE FROM ${t};`);
}
for (const [id, slug, name, aliases] of providers) {
	sql.push(row("providers", { id, slug, name, normalized_name: name.toLowerCase(), aliases: JSON.stringify(aliases), ...meta }));
}
for (const [id, code, name] of markets) sql.push(row("markets", { id, code, name, ...meta }));
for (const [id, name, archived] of brands) {
	sql.push(row("brands", { id, name, normalized_name: name.toLowerCase(), archived_at: archived ?? null, ...meta }));
}
const icons = [];
games.forEach(([id, slug, name, provider, aliases, archived], i) => {
	// The first five games get a demo SVG icon; the rest exercise the fallback.
	const iconKey = i < 5 ? `icons/${id}/demo-${i}.svg` : null;
	if (iconKey) {
		const initials = name.split(/\s+/).map((w) => w[0]).slice(0, 2).join("");
		const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="12" fill="${palette[i]}"/><text x="32" y="41" font-family="sans-serif" font-size="24" font-weight="700" text-anchor="middle" fill="#fff">${initials}</text></svg>`;
		const file = join(dir, `${id}.svg`);
		writeFileSync(file, svg);
		icons.push([iconKey, file]);
	}
	sql.push(
		row("games", {
			id, slug, name, provider_id: provider, aliases: JSON.stringify(aliases),
			icon_key: iconKey, icon_content_type: iconKey ? "image/svg+xml" : null, archived_at: archived ?? null, ...meta,
		}),
	);
});
for (const [market, list] of Object.entries(rankings)) {
	list.forEach((game, i) => sql.push(row("market_games", { market_id: market, game_id: game, rank: i + 1 })));
}
const links = [
	["s1", "g-goo", "raw", "https://drive.google.com/drive/folders/demo-goo-raw", null, 1],
	["s2", "g-goo", "raw", "https://drive.google.com/drive/folders/demo-goo-raw-bonus", "Bonus round capture", 2],
	["s3", "g-goo", "edited", "https://drive.google.com/file/d/demo-goo-edit/view", "30s promo cut", 1],
	["s4", "g-bod", "raw", "https://drive.google.com/drive/folders/demo-bod-raw", null, 1],
];
for (const [id, game_id, kind, url, label, display_order] of links) {
	sql.push(row("screencast_links", { id, game_id, kind, url, label, display_order, ...meta }));
}
const projects = [
	["pr1", "g-goo", "b-acme", ["m-uk"], ["ADD-14590"]],
	["pr2", "g-goo", "b-acme", ["m-uk", "m-de"], ["ADD-14590", "ADD-14612"]],
	["pr3", "g-bod", "b-luna", ["m-de"], ["MKT-7"]],
];
for (const [id, game_id, brand_id, mk, jira] of projects) {
	sql.push(row("projects", { id, game_id, brand_id, air_url: `https://app.air.inc/a/demo-${id}`, drive_url: `https://drive.google.com/drive/folders/demo-${id}-source`, ...meta }));
	for (const m of mk) sql.push(row("project_markets", { project_id: id, market_id: m }));
	for (const k of jira) sql.push(row("project_jira_keys", { project_id: id, jira_key: k }));
}

const sqlFile = join(dir, "seed.sql");
writeFileSync(sqlFile, sql.join("\n"));
const wrangler = (args) => execFileSync("npx", ["wrangler", ...args], { stdio: "inherit" });
wrangler(["d1", "execute", "bedlam", "--local", "--file", sqlFile]);
for (const [key, file] of icons) {
	wrangler(["r2", "object", "put", `bedlam-media/${key}`, "--local", "--file", file, "--content-type", "image/svg+xml"]);
}
console.log("Seeded DEMO data into local D1/R2.");
