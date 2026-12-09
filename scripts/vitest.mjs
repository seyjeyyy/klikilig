// Runs Vitest from the real-cased working directory. On Windows, starting from a path whose
// casing differs from disk (e.g. "c:\users\…" vs "C:\Users\…") makes Node load two copies of
// Vitest, and every suite fails with "Cannot read properties of undefined (reading 'config')".
import { spawnSync } from "node:child_process";
import { realpathSync } from "node:fs";
import { join } from "node:path";

const cwd = realpathSync.native(process.cwd());
const bin = join(cwd, "node_modules", "vitest", "vitest.mjs");
const result = spawnSync(process.execPath, [bin, ...process.argv.slice(2)], { cwd, stdio: "inherit" });
process.exit(result.status ?? 1);
