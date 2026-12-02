// Bundles the tests with esbuild (TypeScript, no Obsidian imports) and runs them with node:test.
import { build } from "esbuild";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

const out = mkdtempSync(join(tmpdir(), "related-reel-tests-"));
const tests = readdirSync("tests").filter((f) => f.endsWith(".test.ts")).map((f) => join("tests", f));
await build({ entryPoints: tests, bundle: true, alias: { obsidian: "./tests/obsidian-stub.ts" }, platform: "node", format: "esm", outdir: out, outExtension: { ".js": ".mjs" }, logLevel: "warning" });
const files = readdirSync(out).map((f) => join(out, f));
const r = spawnSync(process.execPath, ["--test", ...files], { stdio: "inherit" });
rmSync(out, { recursive: true, force: true });
process.exit(r.status ?? 1);
