// The process table and the busy mark against processes this script starts:
// what reclaim says of each pid is what ps says; a folder one works in and a
// file one holds open mark their item; and neither --yes nor --force nor an id
// removes an item in use, before the survey or since it. The home is generated
// and everything is removed at the end; only its own pids are signalled.
//
// Usage: bun parity/processes.ts [reclaim-binary]      PARITY_DIR as parity/survey.ts
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { planted, subject, tools } from "../scripts/programs.ts";

type Item = { id: string; rule: string; kind: string; paths: string[]; pid: number; comm: string; rss: number; cpuTicks: number; startTicks: number; path: string; busy: string; removable: boolean };
type Report = { plan: string; items: Item[] };
type Applied = { results: { id: string; outcome: string; detail: string }[] };

const bin = subject(process.argv[2]);
if (process.platform !== "darwin") {
  console.log("processes: not run: it compares with ps as macOS has it");
  process.exit(0);
}
const root = mkdtempSync(join(realpathSync(process.env.PARITY_DIR ?? tmpdir()), "reclaim-processes-"));
const home = join(root, "home");
const userTmp = join(root, "T");
const env = { PATH: tools, HOME: home, TMPDIR: userTmp, XDG_CONFIG_HOME: join(home, ".config"), XDG_STATE_HOME: join(root, "state") };
const reclaim = (...args: string[]) => {
  const r = spawnSync(bin, args, { cwd: root, encoding: "utf8", env, timeout: 60_000, maxBuffer: 1 << 28 });
  return { status: r.status, out: r.stdout, err: r.stderr };
};
const survey = (): Report => {
  const r = reclaim("survey", "--json", "--processes", "5000");
  if (r.status !== 0) throw new Error(`survey: exit ${r.status}: ${r.err}`);
  return JSON.parse(r.out);
};
let failed = false;
const check = (ok: boolean, what: string) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${what}`);
  failed ||= !ok;
};
const old = new Date(Date.now() - 20 * 86_400_000);
const big = (path: string) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, Buffer.alloc(56 << 20, path));
  utimesSync(path, old, old);
  utimesSync(dirname(path), old, old);
};
const mine: ChildProcess[] = [];
const start = (argv: string[], cwd = root) => {
  const p = spawn(argv[0]!, argv.slice(1), { cwd, stdio: "ignore" });
  mine.push(p);
  return p;
};
let orphan = 0;

try {
  const places = { cwd: join(home, ".gradle/caches"), file: join(home, ".cache/puppeteer"), free: join(home, "Library/Caches/node-gyp"), later: join(home, "Library/Developer/Xcode/DerivedData") };
  for (const p of Object.values(places)) big(join(p, "naïve file"));
  mkdirSync(join(root, "shared"));
  writeFileSync(join(root, "shared", ".keep"), "");
  mkdirSync(join(home, ".config/reclaim"), { recursive: true });
  writeFileSync(join(home, ".config/reclaim/config"), `tmp ${join(root, "shared")}\nunattended gradle\nunattended puppeteer\nunattended derived-data\n`);
  const owned = join(userTmp, ".1a-2b.bun-chrome");
  const lost = join(userTmp, ".3c-4d.bun-chrome");
  big(join(owned, "p"));
  big(join(lost, "p"));

  // What the table says of a process.
  const burner = start(["/bin/bash", "-c", "while :; do :; done", "a name with  spaces é"]);
  start(["/bin/sleep", "600"], places.cwd);
  start(["/bin/bash", "-c", 'exec 3<"$1"; exec sleep 600', "hold", join(places.file, "naïve file")]);
  // Two headless Chromes by their command lines: one is this script's, the other's parent is gone.
  start(["/bin/bash", "-c", 'exec -a "chrome --headless --user-data-dir=$1" sleep 600', "x", owned]);
  orphan = planted(Number(spawnSync("/bin/bash", ["-c", '(exec -a "chrome --headless --user-data-dir=$1" sleep 600) >/dev/null 2>&1 & echo $!', "x", lost], { encoding: "utf8" }).stdout.trim()));
  await Bun.sleep(2000);
  burner.kill("SIGSTOP");
  await Bun.sleep(200);
  const report = survey();
  const [rss, time, started] = ["rss", "time", "lstart"].map((f) => spawnSync("/bin/ps", ["-o", `${f}=`, "-p", String(burner.pid)], { encoding: "utf8", env: { LC_ALL: "C" } }).stdout.trim());
  const it = report.items.find((i) => i.pid === burner.pid);
  const seconds = (time ?? "").split(":").reduce((s, n) => s * 60 + Number(n), 0);
  check(it?.comm === "bash" && it.path.endsWith("a name with  spaces é"), `the table has the command line of a process: ${it?.path}`);
  check(Math.abs((it?.rss ?? 0) - Number(rss) * 1024) <= 64 * 1024, `its resident memory is ps's: ${it?.rss} against ${Number(rss) * 1024}`);
  check(seconds > 0.5 && Math.abs((it?.cpuTicks ?? 0) / 100 - seconds) <= 0.05, `its CPU time is ps's: ${(it?.cpuTicks ?? 0) / 100} s against ${seconds} s`);
  check(Math.abs((it?.startTicks ?? 0) / 100 - Date.parse(started ?? "") / 1000) < 1, "its start time is ps's");

  // The busy mark.
  const at = (r: Report, path: string) => r.items.find((i) => i.kind === "trees" && i.paths.includes(path));
  check(/works in/.test(at(report, places.cwd)?.busy ?? ""), `a folder a process works in is marked: ${at(report, places.cwd)?.busy.replaceAll(root, "<root>")}`);
  check(/has open/.test(at(report, places.file)?.busy ?? ""), `a file a process has open marks its folder: ${at(report, places.file)?.busy.replaceAll(root, "<root>")}`);
  check(at(report, places.free)?.busy === "", "a folder nobody holds is not marked");
  check(at(report, owned) === undefined && at(report, lost)?.busy === "" && JSON.stringify(at(report, lost)).includes(`pid ${orphan}`), "a browser profile is kept while its parent lives; one whose browser lost its parent is listed with that pid");

  // No flag removes what is in use.
  const first = at(report, places.cwd)!;
  const named = reclaim("apply", "--plan", report.plan, "--items", first.id, "--yes", "--stop-processes", "--json");
  check(named.status === 2 && named.out.includes("in use"), "an id does not remove an item in use");
  // Comes into use after the survey.
  start(["/bin/sleep", "600"], places.later);
  await Bun.sleep(300);
  for (const flag of ["--yes", "--force"]) {
    const r = reclaim("apply", "--plan", report.plan, flag, "--json");
    const a = JSON.parse(r.out) as Applied;
    const late = a.results.find((x) => x.id.startsWith("derived-data:"));
    check(!a.results.some((x) => x.id === first.id || x.id === at(report, places.file)!.id) && late?.outcome === "stale" && late.detail.includes("in use"), `${flag} takes no item in use, nor one that came into use since the survey`);
  }
  const running = () => spawnSync("/bin/ps", ["-o", "pid=", "-p", String(orphan)], { encoding: "utf8" }).stdout.trim() !== "";
  check(running() && existsSync(join(lost, "p")), "nor the browser nobody owns: the call did not say that processes may be stopped");
  const stops = JSON.parse(reclaim("apply", "--plan", report.plan, "--force", "--stop-processes", "--json").out) as Applied;
  check(stops.results.filter((x) => x.outcome === "removed").map((x) => x.id.split(":")[0]).join() === "bun-webview", "and --force --stop-processes takes that alone");
  for (const p of [places.cwd, places.file, places.later, owned]) check(existsSync(join(p, p === owned ? "p" : "naïve file")), `${p.slice(root.length + 1)} is still there`);
  check(!existsSync(places.free), "and what nobody held is gone (--force)");
  check(!existsSync(lost) && !running(), "the browser nobody owns was stopped, and its profile is gone");
  if (!running()) orphan = 0;
} finally {
  for (const p of mine) p.kill("SIGKILL");
  if (orphan > 1) process.kill(orphan, "SIGKILL");
  rmSync(root, { recursive: true, force: true });
}
if (failed) process.exit(1);
console.log("processes: ok");
