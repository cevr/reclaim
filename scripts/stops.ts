// What the built binary stops, on real processes this script starts: a process
// goes when its own id is named with --yes --stop-processes and the config lets
// processes be stopped, and nothing else goes: not one more process, not what the
// tool runs below, not this script or what runs it. Each is refused by its name.
// It names no process it did not start.
//
// Usage: bun scripts/stops.ts [reclaim-binary]
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { planted, subject, tools } from "./programs.ts";

type Item = { id: string; kind: string; pid: number; removable: boolean; why: string };
type Report = { plan: string; items: Item[] };
type Done = { id: string; outcome: string; detail: string };

const bin = subject(process.argv[2]);
const root = mkdtempSync(join(realpathSync(tmpdir()), "reclaim-stops-"));
const home = join(root, "home");
mkdirSync(join(home, ".config/reclaim"), { recursive: true });
mkdirSync(join(home, "T"));
const config = (text: string) => writeFileSync(join(home, ".config/reclaim/config"), `tmp ${join(home, "T")}\n${text}`);
const env = { PATH: tools, HOME: home, TMPDIR: join(home, "T"), XDG_CONFIG_HOME: join(home, ".config"), XDG_STATE_HOME: join(root, "state") };

let failed = false;
const check = (ok: boolean, what: string) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${what}`);
  failed ||= !ok;
};
const run = (...args: string[]) => {
  const r = spawnSync(bin, args, { cwd: root, encoding: "utf8", env, timeout: 60_000, maxBuffer: 1 << 28 });
  return { status: r.status, out: r.stdout, err: r.stderr };
};
const survey = (...args: string[]): Report => {
  const r = run("survey", "--json", ...args);
  if (r.status !== 0) throw new Error(`survey ${args.join(" ")}: exit ${r.status}: ${r.err}`);
  return JSON.parse(r.out);
};
const ps = (field: string, pid: number) => spawnSync("/bin/ps", ["-o", `${field}=`, "-p", String(pid)], { encoding: "utf8" }).stdout.trim();
const alive = (pid: number) => !/^(Z|$)/.test(ps("stat", pid));
const processes = (r: Report) => r.items.filter((i) => i.kind === "process");

const sleeper = () => spawn("/bin/sleep", ["600"], { stdio: "ignore" });
const [target, bystander] = [sleeper(), sleeper()];
// A shell that is no parent of the survey, and the parent of the apply that names it.
const shell = spawn("/bin/sh", ["-c", 'read -r id plan; "$1" apply --plan "$plan" --yes --stop-processes --items "$id" --json; echo "exit $?"; read -r end', "parent", bin], { cwd: root, env, stdio: ["pipe", "pipe", "inherit"] });
const above: number[] = [];
for (let at = process.pid; at > 0; at = Number(ps("ppid", at))) above.push(at);

try {
  config("processes stop\n");
  await Bun.sleep(300);
  // The number asked for.
  check(processes(survey("--processes", "0")).length === 0, "--processes 0 lists no process");
  check(processes(survey("--processes", "2")).length === 2, "--processes 2 lists two");
  check(processes(survey()).length > 2, "with no number the usual ones are listed");
  for (const n of ["-1", "x", "1.5", ""]) check(run("survey", "--processes", n).status === 2, `--processes '${n}' is refused`);

  const report = survey("--processes", "100000");
  const of = (pid: number) => processes(report).find((i) => i.pid === pid);
  const [one, two, over] = [of(target.pid!), of(bystander.pid!), of(shell.pid!)];
  check(one?.removable === true && two?.removable === true && over?.removable === true, "the three processes started here are listed, and may be stopped");
  const mine = above.map(of).filter((i) => i !== undefined);
  check(mine.length > 0 && mine.every((i) => !i.removable), `the ${mine.length} processes the tool runs below are listed as never stopped`);

  // The call must say so, each time.
  const apply = (...args: string[]) => run("apply", "--plan", report.plan, "--json", ...args);
  const unsaid = apply("--yes", "--items", one!.id);
  check(unsaid.status === 2 && JSON.parse(unsaid.out).error === "NeedsConsent" && unsaid.out.includes("--stop-processes"), "an id with --yes and the config's line is refused: --stop-processes is not there");
  for (const flag of ["--yes", "--force"]) {
    const all = apply(flag, "--stop-processes");
    check(all.status === 0 && !(JSON.parse(all.out).results as Done[]).some((r) => r.id.startsWith("proc:")), `${flag} --stop-processes without an id takes no process`);
  }
  const self = apply("--yes", "--stop-processes", "--items", of(process.pid)!.id);
  check(self.status === 2 && JSON.parse(self.out).error === "NotRemovable", "this script, which runs the tool, is refused");
  config("");
  const silent = survey("--processes", "100000");
  const denied = run("apply", "--plan", silent.plan, "--yes", "--stop-processes", "--json", "--items", one!.id);
  check(denied.status === 2 && JSON.parse(denied.out).error === "NotRemovable", "the flag alone is refused: the config has no line that lets processes be stopped");
  config("processes stop\n");
  check([target, bystander, shell].every((p) => alive(p.pid!)), "all of them live so far");

  // Its parent since the survey: no list says so, the stopper sees it.
  let said = "";
  const over2 = new Promise<void>((done) => shell.stdout.setEncoding("utf8").on("data", (d: string) => (said += d).includes("exit ") && done()));
  shell.stdin.write(`${over!.id} ${report.plan}\n`);
  await over2;
  const told = JSON.parse(said.slice(0, said.lastIndexOf("exit "))).results as Done[];
  check(told.length === 1 && told[0]!.outcome === "spared" && told[0]!.detail.includes("reclaim runs below it"), `a parent of the tool is spared when it is named: ${told[0]?.outcome}: ${told[0]?.detail}`);

  planted(target.pid!);
  const gone = new Promise((done) => target.on("exit", done));
  const done = JSON.parse(apply("--yes", "--stop-processes", "--items", one!.id).out).results as Done[];
  check(done.length === 1 && done[0]!.outcome === "removed", `the one named is stopped: ${done[0]?.outcome}: ${done[0]?.detail}`);
  await Promise.race([gone, Bun.sleep(5000)]);
  check(!alive(target.pid!), "and is dead");
  check(alive(bystander.pid!) && alive(shell.pid!) && above.every(alive), `the other one, the parent and the ${above.length} processes above this script live`);
  const again = JSON.parse(apply("--yes", "--stop-processes", "--items", one!.id).out).results as Done[];
  check(again[0]!.outcome === "stale", "asked again, it is stale");
} finally {
  for (const p of [target, bystander, shell]) p.kill("SIGKILL");
  rmSync(root, { recursive: true, force: true });
}
if (failed) process.exit(1);
console.log("stops: ok");
