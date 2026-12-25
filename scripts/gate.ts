// The gate, one step at a time: format, check, lint, laws, the binary, a survey
// and a dry run in a scratch home, every mutant row killed by a law, and on a
// Mac the comparisons with real clones, real processes and the reclaim skill.
// It stops at the first step that fails. With --fixture it also runs the steps
// that only Linux can. Usage: ERGO=<compiler> bun scripts/gate.ts [--fixture]
import { spawnSync } from "node:child_process";
import { join, resolve } from "node:path";

const root = join(import.meta.dir, "..");
const named = process.env.ERGO || "ergo";
const ergo = named.includes("/") ? resolve(named) : named;
// Functions of the packages darwin and moves call the module's own Go, which this
// compiler builds only by its text route (GAPS.md).
const env = { ...process.env, ERGO: ergo, ERGO_FALLBACK: "on", GOMAXPROCS: process.env.GOMAXPROCS ?? "4" };

/** The one list of what does not run on a Mac. Every law runs on both: each holds its host in memory. */
const linuxOnly = [
  {
    what: "scripts/fixture.ts",
    argv: ["bun", "scripts/fixture.ts", "bin/reclaim"],
    why: "it mounts a btrfs volume from a loop image and measures own bytes by extent map (FIEMAP); macOS has neither",
  },
];

/** What only a Mac can run; each says so itself elsewhere. Items of the skill are compared where the skill is. */
const macOnly: [string, string, string?][] = [
  ["own bytes", "parity/volume.ts"],
  ["processes", "parity/processes.ts"],
  ["the record", "scripts/history-live.ts", "bound"],
  ["the skill", "parity/survey.ts"],
  ["the Trash and the tools", "parity/trash.ts"],
  ["the image cull", "parity/cull.ts"],
  ["the agent files", "parity/prune.ts"],
  ["the WebView leftovers", "parity/webview.ts"],
];

const steps: [string, string[]][] = [
  ["format", [ergo, "fmt", "--check", "./..."]],
  ["check", [ergo, "check", "./..."]],
  ["lint", [ergo, "lint", "./..."]],
  ["laws", [ergo, "test", "./..."]],
  ["build", ["bun", "scripts/build.ts"]],
  ["smoke", ["bun", "scripts/smoke.ts"]],
  ["mutants", [ergo, "verify", "mutants", "."]],
];

const run = (name: string, argv: string[]) => {
  const from = Date.now();
  const r = spawnSync(argv[0], argv.slice(1), { cwd: root, encoding: "utf8", env, maxBuffer: 1 << 28 });
  const took = `${((Date.now() - from) / 1000).toFixed(1)}s`;
  if (r.status !== 0) {
    console.error(`${r.stdout ?? ""}${r.stderr ?? ""}`);
    console.error(`gate: ${name} failed (${r.error?.message ?? r.signal ?? `exit ${r.status}`}, ${took})`);
    process.exit(1);
  }
  const last = name === "laws" ? `${r.stdout.split("\n").filter((l) => /^(ok|cached) law /.test(l)).length} laws` : (r.stdout.trim().split("\n").at(-1) ?? "").slice(0, 120);
  console.log(`gate: ${name} ok (${took})${name === "laws" || name === "mutants" || name === "build" || macOnly.some(([n]) => n === name) ? `: ${last}` : ""}`);
};

for (const [name, argv] of steps) run(name, argv);
for (const [name, file, arg = "bin/reclaim"] of macOnly) {
  if (process.platform === "darwin") run(name, ["bun", file, arg]);
  else console.log(`gate: ${file} not run, macOS only`);
}
for (const s of linuxOnly) {
  if (process.platform !== "linux") console.log(`gate: ${s.what} not run, Linux only: ${s.why}`);
  else if (!process.argv.includes("--fixture")) console.log(`gate: ${s.what} not run: pass --fixture (it needs passwordless sudo and mkfs.btrfs)`);
  else run(s.what, s.argv);
}
