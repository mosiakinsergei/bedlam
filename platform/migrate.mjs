// Applies migrations/*.sql not yet in d1_migrations, in name order, each in
// a transaction. Runs before the server starts (see Dockerfile).
import { existsSync, readdirSync, readFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

const target = process.env.DATABASE_PATH ?? "/data/bedlam.sqlite";
mkdirSync(dirname(target), { recursive: true });
const fresh = !existsSync(target);
const db = new DatabaseSync(target);
db.exec("PRAGMA journal_mode = WAL");
db.exec("PRAGMA busy_timeout = 5000");
db.exec(`CREATE TABLE IF NOT EXISTS d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL)`);
const dir = new URL("../migrations/", import.meta.url);
const applied = new Set(db.prepare("SELECT name FROM d1_migrations").all().map((r) => r.name));
const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
if (!fresh && applied.size === 0) {
	console.log("migrate: database has no migration records; not touching it");
	process.exit(0);
}
let n = 0;
for (const f of files) {
	if (applied.has(f)) continue;
	const sql = readFileSync(new URL(f, dir), "utf8");
	db.exec("BEGIN");
	try {
		db.exec(sql);
		db.prepare("INSERT INTO d1_migrations (name) VALUES (?)").run(f);
		db.exec("COMMIT");
		n++;
		console.log(`migrate: applied ${f}`);
	} catch (error) {
		db.exec("ROLLBACK");
		console.error(`migrate: ${f} failed`, error);
		process.exit(1);
	}
}
console.log(`migrate: ${n} applied, ${files.length} known`);
db.close();
