// The law of scripts/install.ts, in scratch folders only: the command leads to
// the installed program, the record says what it was built from, a second install
// keeps the first as .previous, the printed way back leads there again, and an
// install killed during the build or after any of its changes to the disk leaves
// the old install or the new one. The installs are of a scratch clone of this
// checkout, so that there is a second commit to install.
// Usage: [ERGO=<compiler>] bun scripts/install-law.ts
import { spawn, spawnSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { copyCheckout, must, root } from "../bench/build.ts";
import { pinned, placesOf, placing, sha256, type Places } from "./install.ts";

const [mode, ...rest] = process.argv.slice(2);

// An install that is killed after its change number n. One that makes fewer ends well.
if (mode === "--killed-after") {
  const [n, built, reclaim, prefix, bin] = rest as [string, string, string, string, string];
  const steps = placing(built, { reclaim, ergo: "e".repeat(40) }, placesOf(prefix, bin));
  for (let i = 1; !steps.next().done; i++) if (i === Number(n)) process.kill(process.pid, "SIGKILL");
  process.exit(0);
}
// The installed program runs, by its command. Loading programs.ts puts this process in the wrap.
if (mode === "--runs") {
  const { subject, tools } = await import("./programs.ts");
  const r = spawnSync(subject(rest[0]!), ["programs"], { encoding: "utf8", env: { HOME: "/nonexistent", PATH: tools } });
  process.exit(r.status === 0 && r.stdout.split("\n").includes("kill") ? 0 : 1);
}

const scratch = realpathSync(mkdtempSync(join(tmpdir(), "reclaim-install-law-")));
process.once("exit", () => rmSync(scratch, { recursive: true, force: true }));
let failed = false;
const check = (ok: boolean, what: string) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${what}`);
  failed ||= !ok;
};

/** All a user has of an install, read through the command; "none" without a command. */
const state = (p: Places): string => {
  if (!lstatSync(p.command, { throwIfNoEntry: false })) return "none";
  const { reclaim, sha256: sum, back } = JSON.parse(readFileSync(p.record, "utf8"));
  const whole = readlinkSync(p.command) === p.program && sha256(p.command) === sum && (lstatSync(realpathSync(p.command)).mode & 0o777) === 0o755;
  const previous = lstatSync(p.previous, { throwIfNoEntry: false }) ? realpathSync(p.previous) : "none";
  // The way back leads to the previous install and no other.
  const agrees = previous === "none" ? back.startsWith("rm ") : back.includes(`installs/${previous.split("/").at(-2)}'`) && sha256(previous).length === 64;
  return `${whole && agrees ? "whole" : "half"} ${reclaim} ${realpathSync(p.command)} ${previous}`;
};

const clone = join(scratch, "clone");
const git = (...args: string[]) => must(["git", "-c", "user.name=law", "-c", "user.email=law@localhost", "-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", ...args], clone).trim();
const temp = join(scratch, "temp");
mkdirSync(temp);
// One compiler for every install here: an install without ERGO makes its own by this same function.
const ergo = pinned(scratch);
const install = (p: string, bin: string) => ({ argv: [process.execPath, join(clone, "scripts/install.ts"), "--prefix", p, "--bin", bin], env: { ...process.env, ERGO: ergo, TMPDIR: temp } });
const installed = (prefix: string, bin: string) => {
  const { argv, env } = install(prefix, bin);
  const r = spawnSync(argv[0]!, argv.slice(1), { cwd: scratch, env, encoding: "utf8" });
  return { ok: r.status === 0, out: r.stdout, err: r.stderr, back: /^way back: (.*)$/m.exec(r.stdout)?.[1] ?? "exit 1" };
};
const must0 = (r: ReturnType<typeof installed>, what: string) => {
  check(r.ok, r.ok ? what : `${what}: ${r.err}`);
  if (!r.ok) process.exit(1);
};

must(["git", "clone", "-q", root, clone], scratch);
copyCheckout(clone);
git("add", "-A");
git("commit", "-q", "--allow-empty", "-m", "first");
const first = git("rev-parse", "HEAD");
const pin = JSON.parse(readFileSync(join(clone, "ergo-toolchain.json"), "utf8")).ergo as string;

// A blank and a quote: the way back is a line for a shell.
const prefix = join(scratch, "it's a prefix");
const bin = join(scratch, "a bin");
const p = placesOf(prefix, bin);

const one = installed(prefix, bin);
must0(one, "an install into an empty prefix");
const old = state(p);
const record = JSON.parse(readFileSync(p.record, "utf8"));
check(old.startsWith(`whole ${first} `) && old.endsWith(" none"), "the command leads to the installed program, which has nothing before it");
check(record.reclaim === first && record.ergo === pin, "its record names the commit of reclaim and the compiler at the pin");
check(spawnSync(process.execPath, [import.meta.path, "--runs", p.command], { stdio: ["ignore", "ignore", "inherit"] }).status === 0, "the installed program runs");
const again = installed(prefix, bin);
check(again.ok && state(p) === old && again.back === one.back, "the same commit again changes nothing");

git("commit", "-q", "--allow-empty", "-m", "second");
const second = git("rev-parse", "HEAD");

// Killed with its children while it builds: the scratch source is there, the program is not.
{
  const { argv, env } = install(prefix, bin);
  const child = spawn(argv[0]!, argv.slice(1), { cwd: scratch, env, detached: true, stdio: "ignore" });
  const ended = new Promise<string | null>((done) => child.on("close", (_, signal) => done(signal)));
  const building = () => readdirSync(temp).some((d) => existsSync(join(temp, d, "source/scripts/build.ts")));
  const until = Date.now() + 60_000;
  while (!building() && child.exitCode === null && Date.now() < until) await Bun.sleep(1);
  if (child.exitCode === null) process.kill(-child.pid!, "SIGKILL");
  check((await ended) === "SIGKILL" && state(p) === old, "killed while it builds, it leaves the old install");
}

must0(installed(prefix, bin), "a second install, after the killed one");
const both = state(p);
check(both.startsWith(`whole ${second} `) && both.split(" /")[2] === old.split(" /")[1]!.replace(/ none$/, ""), "the install it replaces is kept as .previous");
const line = JSON.parse(readFileSync(p.record, "utf8")).back as string;
check(spawnSync("sh", ["-c", line]).status === 0 && state(p) === old, "the printed way back leads to the first install again");
check(spawnSync("sh", ["-c", one.back]).status === 0 && state(p) === "none", "the way back of a first install takes the command away");
must0(installed(prefix, bin), "an install after the way back");

// Every change of the disk is a point to be killed at, over an install and over none.
const program = join(scratch, "a-program");
for (const over of ["an install", "none"]) {
  const points: string[] = [];
  const bad: string[] = [];
  for (let n = 1; ; n++) {
    const dir = join(scratch, `killed-${over === "none" ? "none" : "over"}-${n}`);
    const q = placesOf(join(dir, "prefix"), join(dir, "bin"));
    const place = (reclaim: string, kill: number) => {
      writeFileSync(program, `program ${reclaim}`);
      return spawnSync(process.execPath, [import.meta.path, "--killed-after", `${kill}`, program, reclaim, join(dir, "prefix"), join(dir, "bin")], { encoding: "utf8" });
    };
    if (over !== "none") {
      place("a".repeat(40), 0);
      place("b".repeat(40), 0);
    }
    const before = state(q);
    const r = place("c".repeat(40), n);
    const after = state(q);
    const isNew = after.startsWith(`whole ${"c".repeat(40)} `) && (before === "none" || after.endsWith(` ${before.split(" ")[2]}`));
    if (r.signal !== "SIGKILL") {
      if (r.status !== 0 || !isNew) bad.push(`not killed: ${r.stderr}${after}`);
      break;
    }
    points.push(after === before ? "old" : isNew ? "new" : "half");
    if (points.at(-1) === "half") bad.push(`after change ${n}: ${after}`);
    // What the killed one left is in nobody's way.
    if (place("d".repeat(40), 0).status !== 0 || !state(q).startsWith(`whole ${"d".repeat(40)} `)) bad.push(`after change ${n} the next install fails`);
  }
  check(!bad.length && points.includes("old") && points.includes("new"), `killed at each of ${points.length} points over ${over}, it leaves: ${points.join(" ")}${bad.map((b) => `; ${b}`).join("")}`);
}

// A file the install did not make stays.
const other = placesOf(join(scratch, "other"), join(scratch, "other-bin"));
mkdirSync(other.bin);
writeFileSync(other.command, "mine");
const refused = installed(join(scratch, "other"), other.bin);
check(!refused.ok && refused.err.includes("is not of this install") && readFileSync(other.command, "utf8") === "mine" && !existsSync(other.installs), "a command of another origin is refused and stays");

if (failed) process.exit(1);
console.log("an install is whole or not at all, and has its way back");
process.exit(0);
