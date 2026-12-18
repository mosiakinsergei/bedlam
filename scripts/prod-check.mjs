// Production preflight. Run before every production deploy:
//
//   npm run prod:check                       # everything; must pass before deploy
//   npm run prod:check -- --allow-placeholders  # code checks only (config not filled yet)
//
// Fails (exit 1) on any problem. Does not contact Cloudflare or change any
// remote resource.
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const allowPlaceholders = process.argv.includes("--allow-placeholders");
const results = [];
const record = (ok, label, detail = "") => {
	results.push({ ok, label, detail });
	console.log(`${ok ? "✔" : "✖"} ${label}${detail ? ` — ${detail}` : ""}`);
};

// Strips line and block comments outside strings, then trailing commas.
function parseJsonc(text) {
	let out = "";
	let inString = false;
	for (let i = 0; i < text.length; i++) {
		const c = text[i];
		if (inString) {
			out += c;
			if (c === "\\") out += text[++i];
			else if (c === '"') inString = false;
		} else if (c === '"') {
			inString = true;
			out += c;
		} else if (c === "/" && text[i + 1] === "/") {
			while (i < text.length && text[i] !== "\n") i++;
			out += "\n";
		} else if (c === "/" && text[i + 1] === "*") {
			i = text.indexOf("*/", i + 2) + 1;
		} else out += c;
	}
	return JSON.parse(out.replace(/,(\s*[}\]])/g, "$1"));
}

function run(label, cmd, args) {
	try {
		execFileSync(cmd, args, { stdio: "pipe", encoding: "utf8", env: { ...process.env, CI: "1" } });
		record(true, label);
		return true;
	} catch (error) {
		const output = `${error.stdout ?? ""}${error.stderr ?? ""}`.trim().split("\n").slice(-15).join("\n");
		record(false, label, `\n${output}`);
		return false;
	}
}

function filesUnder(dir) {
	if (!existsSync(dir)) return [];
	return readdirSync(dir).flatMap((name) => {
		const path = join(dir, name);
		return statSync(path).isDirectory() ? filesUnder(path) : [path];
	});
}

// 1. Configuration --------------------------------------------------------
console.log("\nConfiguration (wrangler.jsonc)");
const config = parseJsonc(readFileSync("wrangler.jsonc", "utf8"));
const vars = config.vars ?? {};
const configCheck = (ok, label, detail) => {
	if (ok || !allowPlaceholders) record(ok, label, ok ? "" : detail);
	else console.log(`… ${label} — skipped (--allow-placeholders): ${detail}`);
};
record(config.workers_dev === false, "workers.dev entry point disabled");
// Preview URLs are on; the same Access application must cover them.
const audiences = (vars.ACCESS_AUD ?? "").split(",").map((a) => a.trim()).filter(Boolean);
// The hostname is attached in the Cloudflare dashboard, not via `routes`.
configCheck(
	/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(vars.ACCESS_TEAM_DOMAIN ?? ""),
	"ACCESS_TEAM_DOMAIN is a team domain",
	"expected https://<team>.cloudflareaccess.com",
);
configCheck(
	audiences.length > 0 && audiences.every((a) => /^[a-f0-9]{64}$/.test(a)),
	"ACCESS_AUD holds Access AUD tags",
	"copy the Application Audience (AUD) tag (64 hex characters); separate several with commas",
);
// ADMIN_EMAILS is intentionally a plain var in wrangler.jsonc.
const noRequiredSecrets = !(config.secrets?.required ?? []).length;
record(
	noRequiredSecrets,
	"No secrets.required declaration",
	noRequiredSecrets ? "" : "it stops wrangler loading DEV_IDENTITY_EMAIL from .dev.vars locally",
);
const db = (config.d1_databases ?? []).find((d) => d.binding === "DB");
configCheck(
	Boolean(db?.database_id) && !/^0{8}-/.test(db.database_id),
	"D1 database_id set",
	"replace with the id from `npx wrangler d1 create bedlam`",
);
record(Boolean((config.r2_buckets ?? []).find((b) => b.binding === "MEDIA")?.bucket_name), "R2 MEDIA bucket configured");
record(!vars.JIRA_BASE_URL || /^https:\/\//.test(vars.JIRA_BASE_URL), "JIRA_BASE_URL empty or https");

// 2. Code quality ---------------------------------------------------------
console.log("\nCode");
run("Unit tests (npm test)", "npm", ["test"]);
run("Typecheck (npm run typecheck)", "npm", ["run", "typecheck"]);
run("Lint/format (npm run check)", "npm", ["run", "check"]);
const built = run("Production build (npm run build)", "npm", ["run", "build"]);

// 3. Bundle safety --------------------------------------------------------
if (built) {
	console.log("\nBundle");
	const forbidden = ["ADMIN_EMAILS", "DEV_IDENTITY_EMAIL", "cf-access-jwt-assertion", "createRemoteJWKSet", "storage_orphans", "INSERT INTO", "cloudflare:workers"];
	const clientHits = filesUnder("dist/client")
		.filter((f) => /\.(js|html|css|json)$/.test(f))
		.flatMap((f) => {
			const text = readFileSync(f, "utf8");
			return forbidden.filter((p) => text.includes(p)).map((p) => `${p} in ${f}`);
		});
	record(clientHits.length === 0, "Client bundle has no server-only code or config", clientHits.join(", "));
	const serverHits = filesUnder("dist/server").filter((f) => f.endsWith(".js") && readFileSync(f, "utf8").includes("DEV_IDENTITY_EMAIL"));
	record(serverHits.length === 0, "Dev identity compiled out of the server bundle", serverHits.join(", "));
	const serverBytes = filesUnder("dist/server").filter((f) => f.endsWith(".js")).reduce((n, f) => n + statSync(f).size, 0);
	record(serverBytes < 10 * 1024 * 1024, "Server bundle under Workers size limit", `${(serverBytes / 1024 / 1024).toFixed(2)} MB uncompressed`);
	run("Wrangler deploy dry run (config + bundle validation)", "npx", ["wrangler", "deploy", "--dry-run"]);
}

// 4. Migrations on an empty database --------------------------------------
console.log("\nMigrations");
const scratch = mkdtempSync(join(tmpdir(), "bedlam-preflight-"));
run("All migrations apply to a fresh D1 database", "npx", ["wrangler", "d1", "migrations", "apply", "bedlam", "--local", "--persist-to", scratch]);

const failed = results.filter((r) => !r.ok);
console.log(failed.length === 0 ? "\nAll production checks passed." : `\n${failed.length} check(s) failed.`);
process.exit(failed.length === 0 ? 0 : 1);
