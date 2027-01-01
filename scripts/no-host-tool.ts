// That no script of this repository lets the binary run a program of the host:
// the launcher of programs.ts, by which alone they run it, refuses a PATH that
// holds one, for each name the binary may run; no script finds the binary any
// other way; and with the gate's audit, each script that ran is held to what it
// wrote down. Usage: bun scripts/no-host-tool.ts [reclaim-binary] [audit script...]
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { bare, forgive, standIn, subject, toolNames, tools, violations } from "./programs.ts";

const [binary, audit, ...expected] = process.argv.slice(2);
const bin = subject(binary);
let failed = false;
const check = (ok: boolean, what: string) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${what}`);
  failed ||= !ok;
};
const repo = join(import.meta.dir, "..");
const root = realpathSync(mkdtempSync(join(tmpdir(), "reclaim-no-host-tool-")));
const launch = (path: string) => spawnSync(bin, ["programs"], { encoding: "utf8", env: { HOME: root, PATH: path } });

try {
  const names = toolNames();
  const good = [tools, bare].map(launch);
  check(good.every((r) => r.status === 0) && names.length > 12, `with a stand-in for each it runs: ${names.join(", ")}`);
  const whole = launch("/usr/bin:/bin:/usr/sbin:/sbin");
  check(whole.status === 97, `with the system's folders it does not: ${whole.stderr.trim()}`);
  // One name at a time: the host's program first on PATH, by a link, and none at all.
  const wrong = names.filter((n) => {
    const dir = join(root, n);
    standIn(dir, "other", "exit 1");
    symlinkSync("/bin/kill", join(dir, n));
    const linked = launch(`${dir}:${tools}`);
    return linked.status !== 97 || !linked.stderr.includes(`${n}: `);
  });
  check(wrong.length === 0, `a link to a program of the host is refused by its name, for each of the ${names.length}${wrong.length ? `: not ${wrong}` : ""}`);
  const empty = join(root, "empty");
  standIn(empty, "other", "exit 1");
  check(launch(empty).status === 97, "a PATH that lacks a stand-in is refused");
  forgive();
  const calls: [string, string[]][] = [["kill", ["-TERM", "999999999"]], ["kill", ["-9", "999999999"]], ["pkill", ["nonexistent"]], ["killall", ["nonexistent"]], ["git", ["-C", root, "worktree", "remove", "x"]], ["git", ["-c", "a=b", "gc"]]];
  const stopped = calls.filter(([n, args]) => spawnSync(join(tools, n), args).status === 97).length;
  check(stopped === calls.length && violations().length === calls.length, "a signal to a process that was not planted, pkill, killall and a git that writes are each refused and written down");
  forgive();

  // The binary is found in one place. install.ts puts it in its folder and never runs it.
  const own = ["programs.ts", "build.ts", "gate.ts", "install.ts"];
  for (const dir of ["scripts", "parity"])
    for (const f of readdirSync(join(repo, dir)).filter((f) => f.endsWith(".ts") && !own.includes(f))) {
      const text = readFileSync(join(repo, dir, f), "utf8");
      if (/"bin",\s*"reclaim"|bin\/reclaim/.test(text.replace(/^\s*\/\/.*$/gm, ""))) check(false, `${dir}/${f} names the binary itself: subject() gives it`);
    }
  if (audit) {
    const seen = (existsSync(audit) ? readFileSync(audit, "utf8") : "").split("\n").filter(Boolean).map((l) => JSON.parse(l) as { script: string; launches: number; tools: number; violations: string[]; how: string });
    for (const s of expected) {
      const its = seen.filter((l) => l.script === s);
      const n = its.reduce((k, l) => k + l.launches, 0);
      check(its.length > 0 && its.every((l) => l.violations.length === 0), `${s}: ${n} runs of the binary, each on a PATH where all ${its[0]?.tools ?? 0} names are stand-ins, in ${its[0]?.how ?? "nothing"}${its.flatMap((l) => l.violations).map((v) => `; ${v}`).join("")}`);
    }
  }
} finally {
  rmSync(root, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
