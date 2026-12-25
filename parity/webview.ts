// The leftovers of Bun's WebView against the skill's bun-webview-leftovers.ts:
// the same generated temp folder twice, each with processes of this script that
// stand for a Chrome (named as one, a sleep in truth): orphans, one with a
// parent, one with a window. Then what each program left and which processes it
// stopped are compared. Only processes started here are named in either tree.
//
// Usage: bun parity/webview.ts [--seeds 42,7] [--keep] [reclaim-binary]      PARITY_DIR, RECLAIM_SKILL
import { spawnSync } from "node:child_process";
import { mkdirSync, utimesSync } from "node:fs";
import { join } from "node:path";
import { bare, planted } from "../scripts/programs.ts";
import { bytesOf, check, compare, DAY, eachSeed, MiB, original, put, random, reclaim, snapshot, start, survey, wrapAlone, type Applied } from "./tree.ts";

const script = original("bun-webview-leftovers.ts");
const HOUR = 3_600_000;

const alive = (pid: number) => {
  const r = spawnSync("/bin/ps", ["-o", "stat=", "-p", String(pid)], { encoding: "utf8" });
  return r.status === 0 && !r.stdout.trim().startsWith("Z");
};

/** A sleep called argv, whose parent is gone when orphan. */
const chrome = (argv: string, orphan: boolean): number => {
  if (!orphan) return start(["/bin/bash", "-c", 'exec -a "$1" sleep 600', "as", argv]).pid!;
  const r = spawnSync("/bin/bash", ["-c", '(exec -a "$1" sleep 600) >/dev/null 2>&1 & echo $!', "as", argv], { encoding: "utf8" });
  return Number(r.stdout);
};

const plant = (tmp: string, seed: number, now: number): Map<string, number> => {
  const next = random(seed);
  const int = (n: number) => Math.floor(next() * n);
  const pick = <T>(xs: T[]) => xs[int(xs.length)]!;
  const pids = new Map<string, number>();
  const profile = (name: string, top: number, deep: number, size = 1 + int(60_000)) => {
    const dir = join(tmp, name);
    put(join(dir, "Default", "Cache", "data_0"), Buffer.alloc(size, name), deep);
    put(join(dir, "Local State"), "{}", top);
    for (const d of ["Default/Cache", "Default", "."]) utimesSync(join(dir, d), top / 1000, top / 1000);
  };
  const id = (i: number) => `.${(4096 + int(1 << 20)).toString(16)}-${i.toString(16)}.bun-chrome`;
  const old = () => now - HOUR - 60_000 - int(9 * DAY);
  const fresh = () => now - int(50) * 60_000;
  for (let i = 0; i < 25; i++) profile(id(i), pick([old, old, fresh])(), pick([old, fresh])());
  profile(".0a-99.bun-chrome", old(), old(), 52 * MiB);
  const run = (i: number, flags: string, orphan: boolean, at: number) => {
    const name = id(i);
    profile(name, at, at);
    pids.set(`${i}`, chrome(`chrome ${flags} --user-data-dir=${join(tmp, name).replace(/^\/private/, i % 2 ? "" : "/private")} --x`, orphan));
  };
  run(100, "--headless", true, fresh());
  run(101, "--headless=new", true, old());
  run(102, "--headless", false, old());
  run(103, "--window", true, old());
  for (const name of [".xyz-1.bun-chrome", "ab-1.bun-chrome", ".ab-1.bun-chrome2", ".AB-1.bun-chrome", ".ab.bun-chrome"]) profile(name, old(), old());
  put(join(tmp, ".ab-77.bun-chrome"), "a file", old());
  return pids;
};

wrapAlone();
await eachSeed("webview", async (root, seed) => {
  const now = Math.floor(Date.now() / 1000) * 1000;
  const [a, b] = [join(root, "a"), join(root, "b")];
  const mine: number[] = [];
  try {
    const [ours, theirs] = [a, b].map((h) => {
      mkdirSync(join(h, "T"), { recursive: true });
      const pids = plant(join(h, "T"), seed, now);
      mine.push(...pids.values());
      for (const name of ["100", "101"]) planted(pids.get(name)!);
      return pids;
    }) as [Map<string, number>, Map<string, number>];
    await Bun.sleep(300);
    const before = snapshot(join(a, "T"));
    const { plan, items } = survey(root, a, ["bun-webview"]);
    check(items.length === 1 && items[0]!.busy === "", `seed ${seed}: ${items.length} items ${items[0]?.busy}`);
    reclaim<Applied>(root, a, ["apply", "--plan", plan, "--dry-run", "--force"]);
    check(snapshot(join(a, "T")).size === before.size && [...ours.values()].every(alive), `seed ${seed}: the dry run acted`);
    // ps is setuid, which no sandbox runs: the script names the generated folder and gets no other.
    const told = spawnSync(process.execPath, [script, "--apply", "--tmp", join(b, "T")], { encoding: "utf8", timeout: 60_000, env: { PATH: `${bare}:/usr/bin:/bin`, HOME: b, TMPDIR: join(b, "T"), BUN_RUNTIME_TRANSPILER_CACHE_PATH: "0" } });
    if (told.status !== 0) throw new Error(told.stderr);
    const skill = JSON.parse(told.stdout) as { profiles: number; orphans: number; bytes: number; kept: number };
    const done = reclaim<Applied>(root, a, ["apply", "--plan", plan, "--yes", "--stop-processes", "--items", items[0]!.id]).results[0]!;
    check(done.outcome === "removed", `seed ${seed}: ${done.outcome}: ${done.detail}`);
    const left = snapshot(join(a, "T"));
    const same = compare(seed, left, snapshot(join(b, "T")), []);
    for (const [name, pid] of ours) check(alive(pid) === alive(theirs.get(name)!), `seed ${seed}: process ${name}: ${alive(pid)} here`);
    const stopped = [...ours.values()].filter((p) => !alive(p)).length;
    check(stopped === 2 && skill.orphans === 2, `seed ${seed}: ${stopped} and ${skill.orphans} stopped`);
    check(items[0]!.paths.length === skill.profiles, `seed ${seed}: ${items[0]!.paths.length} profiles against ${skill.profiles}`);
    check(done.own === skill.bytes && bytesOf(before) - bytesOf(left) === skill.bytes, `seed ${seed}: ${done.own} bytes told, ${skill.bytes} by the skill`);
    return `${skill.profiles} profiles removed alike and ${skill.kept} kept, ${stopped} orphans stopped, ${same} of ${left.size} paths left equal, no declared difference, ${done.own} bytes freed`;
  } finally {
    for (const pid of mine) if (pid > 1 && alive(pid)) process.kill(pid, "SIGTERM");
  }
});
