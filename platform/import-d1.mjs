// Loads a D1 SQL export (wrangler d1 export / the D1 export API) into the
// SQLite file the Node runtime uses. Usage: node platform/import-d1.mjs dump.sql [db]
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

const [dump, target = process.env.DATABASE_PATH ?? "/data/bedlam.sqlite"] = process.argv.slice(2);
if (!dump) throw new Error("usage: import-d1.mjs dump.sql [db]");
if (existsSync(target) && process.env.FORCE !== "true")
	throw new Error(`${target} exists; set FORCE=true to load into it anyway`);
const db = new DatabaseSync(target);
db.exec("PRAGMA foreign_keys = OFF");
db.exec("PRAGMA journal_mode = WAL");
const sql = readFileSync(dump, "utf8").replace(/^PRAGMA defer_foreign_keys\s*=\s*\w+;\s*$/gim, "");
db.exec("BEGIN");
db.exec(sql);
db.exec("COMMIT");
const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all();
let rows = 0;
for (const { name } of tables) rows += Number(db.prepare(`SELECT COUNT(*) AS n FROM "${name}"`).get().n);
// Production applied migrations after 0039 by hand, without recording them:
// everything in migrations/ at the time of the export counts as applied.
const dir = new URL("../migrations/", import.meta.url);
db.exec(`CREATE TABLE IF NOT EXISTS d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL)`);
const mark = db.prepare("INSERT OR IGNORE INTO d1_migrations (name) VALUES (?)");
for (const f of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) mark.run(f);
const fk = db.prepare("PRAGMA foreign_key_check").all();
console.log(`imported ${tables.length} tables, ${rows} rows into ${target}; foreign key problems: ${fk.length}`);
db.close();
