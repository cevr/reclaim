// The gate, one step at a time: format, check, lint, laws, the binary, a survey
// and a dry run in a scratch home, every mutant row killed by a law, and on a
// Mac the comparisons with real clones, real processes and the reclaim skill.
// It stops at the first step that fails. With --fixture it also runs the steps
// that only Linux can. Usage: ERGO=<compiler> bun scripts/gate.ts [--fixture]
import { spawn } from "node:child_process";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { how, wrapped } from "./wrap.ts";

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
const macOnly: [string, string][] = [
  ["own bytes", "parity/volume.ts"],
  ["processes", "parity/processes.ts"],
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
  ["the wrap", ["bun", "scripts/wrap-holds.ts"]],
  ["smoke", ["bun", "scripts/smoke.ts"]],
  ["what it stops", ["bun", "scripts/stops.ts", "bin/reclaim"]],
  ["the unattended run", ["bun", "scripts/tend-live.ts", "bin/reclaim"]],
  ["the install", ["bun", "scripts/install-law.ts"]],
  ["mutants", [ergo, "verify", "mutants", "."]],
];

const audits = mkdtempSync(join(realpathSync(tmpdir()), "reclaim-gate-"));
const audit = join(audits, "audit");
process.on("exit", () => rmSync(audits, { recursive: true, force: true }));
/** What runs the binary, by the name of its script: each in the wrap, each held to its audit at the end. */
const audited: string[] = [];
const own = ["scripts/build.ts", "scripts/wrap-holds.ts", "scripts/install-law.ts"];

/** No step waits longer: one that does fails here, by name, before a CI job's own limit hides which it was. */
const limit = 20 * 60_000;

/** Runs argv in a process group of its own, which ends with it: a program a step leaves behind holds nothing open. */
const ended = (argv: string[]) =>
  new Promise<{ status: number | null; why: string; stdout: string; stderr: string }>((done) => {
    const said = { stdout: "", stderr: "" };
    const runs = argv[0] === "bun" && !own.includes(argv[1]!);
    if (runs) audited.push(basename(argv[1]!));
    const w = runs ? wrapped(argv, { ...env, RECLAIM_AUDIT: audit }) : { argv, env };
    const p = spawn(w.argv[0]!, w.argv.slice(1), { cwd: root, env: w.env, detached: true, stdio: ["ignore", "pipe", "pipe"] });
    const stop = () => {
      try {
        if (p.pid) process.kill(-p.pid, "SIGKILL");
      } catch {} // The group is gone.
    };
    const quit = () => (stop(), process.exit(1));
    process.on("SIGINT", quit).on("SIGTERM", quit);
    const timer = setTimeout(() => (stop(), done({ status: null, why: `still running after ${limit / 60_000} minutes`, ...said })), limit);
    for (const s of ["stdout", "stderr"] as const) p[s].setEncoding("utf8").on("data", (d: string) => (said[s] += d));
    p.on("exit", stop);
    p.on("error", (e) => (clearTimeout(timer), done({ status: null, why: e.message, ...said })));
    p.on("close", (code, signal) => {
      clearTimeout(timer);
      process.off("SIGINT", quit).off("SIGTERM", quit);
      done({ status: code, why: signal ?? `exit ${code}`, ...said });
    });
  });

const run = async (name: string, argv: string[]) => {
  const from = Date.now();
  const r = await ended(argv);
  const took = `${((Date.now() - from) / 1000).toFixed(1)}s`;
  if (r.status !== 0) {
    console.error(`${r.stdout}${r.stderr}`);
    console.error(`gate: ${name} failed (${r.why}, ${took})`);
    process.exit(1);
  }
  const last = name === "laws" ? `${r.stdout.split("\n").filter((l) => /^(ok|cached) law /.test(l)).length} laws` : (r.stdout.trim().split("\n").at(-1) ?? "").slice(0, 120);
  console.log(`gate: ${name} ok (${took})${name === "laws" || name === "mutants" || name === "build" || name === "the wrap" || macOnly.some(([n]) => n === name) ? `: ${last}` : ""}`);
};

console.log(`gate: each step that runs the binary runs in ${how()}`);
for (const [name, argv] of steps) await run(name, argv);
for (const [name, file] of macOnly) {
  if (process.platform === "darwin") await run(name, ["bun", file, "bin/reclaim"]);
  else console.log(`gate: ${file} not run, macOS only`);
}
for (const s of linuxOnly) {
  if (process.platform !== "linux") console.log(`gate: ${s.what} not run, Linux only: ${s.why}`);
  else if (!process.argv.includes("--fixture")) console.log(`gate: ${s.what} not run: pass --fixture (it needs passwordless sudo and mkfs.btrfs)`);
  else await run(s.what, s.argv);
}
await run("no host tool", ["bun", "scripts/no-host-tool.ts", "bin/reclaim", audit, ...audited]);
