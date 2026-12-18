// Records synchronous calls on the main thread that take longer than a
// second (process starts and file-system calls), with where they came from,
// so a stall on Cloudflare names its cause. Imported before everything else.
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
export const slowCalls = [];

function wrap(target, name, label) {
	const original = target[name];
	if (typeof original !== "function") return;
	target[name] = function traced(...args) {
		const started = performance.now();
		try {
			return original.apply(this, args);
		} finally {
			const ms = performance.now() - started;
			if (ms > 1000) {
				const what = String(args[0]).slice(0, 80);
				const where = (new Error().stack ?? "")
					.split("\n")
					.slice(2, 6)
					.map((line) => line.trim().replace(/^at /, "").slice(0, 90))
					.join(" < ");
				slowCalls.push(`${label}.${name}(${what}) ${Math.round(ms)} ms at ${where}`);
				if (slowCalls.length > 20) slowCalls.shift();
			}
		}
	};
}

const childProcess = require("node:child_process");
for (const name of ["spawn", "spawnSync", "execSync", "execFileSync", "exec", "execFile", "fork"])
	wrap(childProcess, name, "child_process");
const fs = require("node:fs");
for (const name of Object.keys(fs).filter((n) => n.endsWith("Sync"))) wrap(fs, name, "fs");
const os = require("node:os");
for (const name of ["hostname", "userInfo", "networkInterfaces", "cpus", "homedir"]) wrap(os, name, "os");
