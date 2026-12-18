// Start-up step on Railway: loads the live Cloudflare D1 database into the
// SQLite file when the file is missing, or again when D1_REIMPORT_ID changes
// (set a new value at cutover for the latest data). Needs CF_API_TOKEN,
// CF_ACCOUNT_ID and CF_D1_DATABASE_ID; without them it does nothing.
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";

const { CF_API_TOKEN: token, CF_ACCOUNT_ID: account, CF_D1_DATABASE_ID: dbId } = process.env;
const target = process.env.DATABASE_PATH ?? "/data/bedlam.sqlite";
const marker = `${target}.import-id`;
const wanted = process.env.D1_REIMPORT_ID ?? "1";
if (!token || !account || !dbId) process.exit(0);
if (existsSync(target) && existsSync(marker) && readFileSync(marker, "utf8").trim() === wanted) process.exit(0);
if (existsSync(target) && !existsSync(marker)) {
	console.log("import: database exists without an import marker; not replacing it");
	process.exit(0);
}

const url = `https://api.cloudflare.com/client/v4/accounts/${account}/d1/database/${dbId}/export`;
const post = async (body) => {
	const res = await fetch(url, {
		method: "POST",
		headers: { Authorization: `Bearer ${token}`, "content-type": "application/json" },
		body: JSON.stringify(body),
	});
	return (await res.json()).result;
};
let r = await post({ output_format: "polling" });
const bookmark = r.at_bookmark;
for (let i = 0; i < 120 && !r?.result?.signed_url; i++) {
	await new Promise((s) => setTimeout(s, 3000));
	r = await post({ output_format: "polling", current_bookmark: bookmark });
}
if (!r?.result?.signed_url) throw new Error("import: D1 export did not finish");
const sql = await (await fetch(r.result.signed_url)).text();
const dump = "/tmp/d1-export.sql";
writeFileSync(dump, sql);
const temp = `${target}.importing`;
for (const f of [temp, `${temp}-wal`, `${temp}-shm`]) rmSync(f, { force: true });
const run = spawnSync(process.execPath, [new URL("./import-d1.mjs", import.meta.url).pathname, dump, temp], { stdio: "inherit" });
if (run.status !== 0) throw new Error("import: loading the export failed");
for (const f of [target, `${target}-wal`, `${target}-shm`]) rmSync(f, { force: true });
renameSync(temp, target);
writeFileSync(marker, wanted);
console.log(`import: loaded D1 export at bookmark ${bookmark} (${(sql.length / 1e6).toFixed(1)} MB)`);
