// The Trash and the tools' own commands, on real volumes and generated homes:
//  1. every item of the owner's own that reclaim moves ends in ~/.Trash as the
//     same file (its number, bytes, mode and times), beside what was there;
//  2. every item a tool owns is taken by one run of that tool with the
//     arguments and the folder the survey named, and nothing else of the home
//     changes; a tool that fails or is missing is said so. The tools are fakes
//     that write down their call: no real one is on the PATH;
//  3. an apply killed (SIGKILL) at 20 points leaves each path whole, in its
//     place or in the Trash;
//  4. an item on another volume (an APFS disk image) goes to that volume's own
//     Trash for this user, and without one stays, refused as no-trash.
//
// Usage: bun parity/trash.ts [--seeds 42,7] [--keep] [reclaim-binary]      PARITY_DIR
import { spawn, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { plant } from "./home.ts";
import { bin, check, DAY, eachSeed, inside, MiB, put, reclaim, snapshot, survey, type Applied, type Item, type Seen } from "./tree.ts";

if (process.platform !== "darwin") {
  console.log("trash: not run: macOS only");
  process.exit(0);
}

/** A folder of links to the few system programs reclaim itself runs, and of nothing that removes. */
const bare = (root: string) => {
  const dir = join(root, "bare");
  mkdirSync(dir, { recursive: true });
  for (const p of ["/bin/sync", "/bin/df", "/bin/kill", "/bin/sleep"]) if (!existsSync(join(dir, basename(p)))) symlinkSync(p, join(dir, basename(p)));
  return dir;
};

const same = (a: Map<string, Seen>, b: Map<string, Seen>) =>
  a.size === b.size && [...a].every(([p, s]) => { const t = b.get(p); return t !== undefined && t.ino === s.ino && t.hash === s.hash && t.mode === s.mode && t.mtimeNs === s.mtimeNs; });
/** What is at p itself and below it. */
const treeAt = (p: string) => new Map([...snapshot(dirname(p))].filter(([q]) => q === basename(p) || q.startsWith(`${basename(p)}/`)).map(([q, s]) => [q.slice(basename(p).length), s] as const));

const generated = (root: string, seed: number) => {
  const h = plant(join(root, "full"), seed);
  const path = [h.shims, "/usr/bin", "/bin", "/usr/sbin", "/sbin"].join(":");
  const git = { PATH: path, TMPDIR: h.userTmp, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" };
  put(join(h.home, ".Trash", "loose stuff"), "in the Trash since long", Date.now() - DAY);
  const all = reclaim<{ plan: string; items: Item[] }>(root, h.home, ["survey"], git);
  // Its one unreadable folder has had its say.
  for (const c of h.closed) chmodSync(c, 0o755);
  const names = (is: Item[]) => is.map((i) => i.id).join(",");

  // 2. The tools' own commands.
  const run = all.items.filter((i) => i.action.startsWith("run: ") && i.busy === "");
  const tools = [...new Set(run.map((i) => i.action.split(" ")[1]!))];
  const [fakes, log] = [join(root, "fakes"), join(root, "ran")];
  mkdirSync(fakes, { recursive: true });
  const fake = (exit: number) => {
    for (const t of tools) {
      writeFileSync(join(fakes, t), `#!/bin/sh\necho "$(/usr/bin/basename "$0") $* (in $(/bin/pwd))" >> '${log}'\necho 'out of the tool'\necho 'why it is so' >&2\nexit ${exit}\n`);
      chmodSync(join(fakes, t), 0o755);
    }
  };
  const before = snapshot(h.home);
  const apply = (is: Item[], path: string) => reclaim<Applied>(root, h.home, ["apply", "--plan", all.plan, "--yes", "--items", names(is)], { ...git, PATH: path });
  const missing = apply(run, bare(root)).results;
  for (const [i, r] of missing.entries()) check(r.outcome === "no-tool" && r.detail.startsWith(run[i]!.action.split(" ")[1]!), `seed ${seed}: ${r.id}: missing tool: ${r.outcome}: ${r.detail}`);
  check(!existsSync(log), `seed ${seed}: a tool ran that is missing`);
  fake(3);
  const failing = apply(run, `${fakes}:${bare(root)}`).results;
  for (const r of failing) check(r.outcome === "failed" && r.detail.includes("exited 3: out of the tool\nwhy it is so"), `seed ${seed}: ${r.id}: failing tool: ${r.outcome}: ${r.detail}`);
  rmSync(log);
  fake(0);
  const ran = apply(run, `${fakes}:${bare(root)}`);
  for (const r of ran.results) check(r.outcome === "ran" && r.own === 0, `seed ${seed}: ${r.id}: ${r.outcome}: ${r.detail}`);
  const want = run.map((i) => { const a = i.action.slice(5); return a.includes(" (in ") ? a : `${a} (in ${root})`; });
  check(readFileSync(log, "utf8").trim() === want.join("\n"), `seed ${seed}: the tools were called\n${readFileSync(log, "utf8")}not\n${want.join("\n")}`);
  check(same(before, snapshot(h.home)), `seed ${seed}: a tool's item was touched`);

  // 1. The owner's own things.
  const move = all.items.filter((i) => i.action.startsWith("move to the Trash"));
  const rules = [...new Set(move.map((i) => i.rule))].sort();
  check(rules.join() === "big-file,ignored-data,loose-folder,stale-temp", `seed ${seed}: rules moved: ${rules}`);
  for (const i of all.items) check(i.tier !== "user-data" || !i.removable || i.kind !== "trees" || /^(move to the Trash|run): /.test(i.action), `seed ${seed}: ${i.rule} is the owner's and would be unlinked: ${i.action}`);
  const was = new Map(move.flatMap((i) => i.paths).map((p) => [p, treeAt(p)] as const));
  const moved = apply(move, bare(root));
  let paths = 0;
  for (const [n, r] of moved.results.entries()) {
    const item = move[n]!;
    check(r.outcome === "trashed" && r.own === 0 && r.trashed === item.allocated && r.to.length === item.paths.length, `seed ${seed}: ${r.id}: ${r.outcome}: ${r.detail}`);
    for (const [i, p] of item.paths.entries()) {
      const to = r.to[i]!;
      check(!existsSync(p) && dirname(to) === join(h.home, ".Trash") && same(was.get(p)!, treeAt(to)), `seed ${seed}: ${p} is not whole at ${to}`);
      if (basename(p) === "loose stuff") check(/^loose stuff \d{1,2}\.\d\d\.\d\d [AP]M$/.test(basename(to)), `seed ${seed}: the name taken became ${basename(to)}`);
      else check(basename(to) === basename(p), `seed ${seed}: ${basename(p)} became ${basename(to)}`);
      paths++;
    }
  }
  check(readFileSync(join(h.home, ".Trash", "loose stuff"), "utf8") === "in the Trash since long", `seed ${seed}: what the Trash held changed`);
  const v = moved.volumes[0];
  check(moved.volumes.length === 1 && v!.before > 0 && v!.after > 0 && v!.gained === v!.after - v!.before, `seed ${seed}: volumes ${JSON.stringify(moved.volumes)}`);
  rmSync(join(root, "full"), { recursive: true });
  return `${move.length} items (${paths} paths, 4 rules) whole in the Trash; ${run.length} commands of ${tools.sort().join(", ")} run once as named, failing and missing said`;
};

const small = (home: string, tmp: string, n: number) => {
  mkdirSync(join(home, ".Trash"), { recursive: true });
  mkdirSync(join(home, ".config/reclaim"), { recursive: true });
  writeFileSync(join(home, ".config/reclaim/config"), `tmp ${tmp}\n`);
  const old = Date.now() - 20 * DAY;
  for (let i = 0; i < n; i++) {
    put(join(tmp, `t${i}`, "a"), Buffer.alloc(16_000, `${i}.`), old);
    put(join(tmp, `t${i}`, "b", "c"), `${i}`, old);
  }
};

const killed = async (root: string, seed: number) => {
  const home = join(root, "kill");
  const tmp = join(root, "kill-tmp");
  const n = 6000;
  small(home, tmp, n);
  const trash = join(home, ".Trash");
  const count = () => readdirSync(trash).length;
  const points: number[] = [];
  for (let round = 0; round < 20; round++) {
    const { plan, items } = survey(root, home, ["stale-temp"]);
    if (items.length !== 1) throw new Error(`kill round ${round}: ${items.length} items`);
    const from = count();
    const env = { PATH: "/usr/bin:/bin:/usr/sbin:/sbin", HOME: home, TMPDIR: join(home, "T"), XDG_CONFIG_HOME: join(home, ".config"), XDG_STATE_HOME: join(root, "state") };
    const p = spawn("/usr/bin/sandbox-exec", ["-f", join(root, "closed.sb"), bin, "apply", "--plan", plan, "--yes", "--items", items[0]!.id, "--json"], { cwd: root, env, stdio: "ignore" });
    const over = new Promise((done) => p.on("exit", done));
    const until = Date.now() + 30_000;
    while (count() < from + 1 + round * 4 && Date.now() < until && p.exitCode === null) await Bun.sleep(0);
    p.kill("SIGKILL");
    await over;
    const at = count();
    points.push(at - from);
    let whole = 0;
    const [there, gone] = [new Set(readdirSync(tmp)), new Set(readdirSync(trash))];
    for (let i = 0; i < n; i++) {
      const name = `t${i}`;
      const dir = join(there.has(name) ? tmp : trash, name);
      if (there.has(name) !== gone.has(name) && readFileSync(join(dir, "a")).equals(Buffer.alloc(16_000, `${i}.`)) && readFileSync(join(dir, "b", "c"), "utf8") === `${i}`) whole++;
    }
    check(whole === n && there.size + gone.size === n && at > from && at < n, `seed ${seed}: killed after ${at - from} moves: ${whole} of ${n} whole`);
  }
  return `killed at ${points.length} points (after ${Math.min(...points)} to ${Math.max(...points)} moves): ${n} folders whole each time`;
};

const elsewhere = (root: string, seed: number) => {
  const image = join(root, "disk.sparseimage");
  const at = join(root, "disk");
  const must = (argv: string[]) => {
    const r = spawnSync(argv[0]!, argv.slice(1), { encoding: "utf8", timeout: 120_000 });
    if (r.status !== 0) throw new Error(`${argv.slice(0, 2).join(" ")}: ${r.stderr}`);
  };
  mkdirSync(at);
  must(["hdiutil", "create", "-quiet", "-size", "300m", "-type", "SPARSE", "-fs", "APFS", "-volname", "reclaim-trash", image]);
  must(["hdiutil", "attach", "-quiet", "-nobrowse", "-noautofsck", "-mountpoint", at, image]);
  try {
    const home = join(root, "far");
    const tmp = join(at, "deep", "tmp");
    small(home, tmp, 1);
    put(join(tmp, "bulk"), Buffer.alloc(60 * MiB, "x"), Date.now() - 20 * DAY);
    const { plan, items } = survey(root, home, ["stale-temp"]);
    const before = snapshot(tmp);
    const apply = () => reclaim<Applied>(root, home, ["apply", "--plan", plan, "--yes", "--items", items[0]!.id]).results[0]!;
    if (existsSync(join(at, ".Trashes"))) throw new Error("the new volume has a Trash already");
    const none = apply();
    check(none.outcome === "no-trash" && same(before, snapshot(tmp)) && readdirSync(join(home, ".Trash")).length === 0 && !existsSync(join(at, ".Trashes")), `seed ${seed}: no Trash there: ${none.outcome}: ${none.detail}`);
    const own = join(at, ".Trashes", String(process.getuid!()));
    mkdirSync(own, { recursive: true });
    const done = apply();
    check(done.outcome === "trashed" && same(before, snapshot(own)) && readdirSync(tmp).length === 0 && readdirSync(join(home, ".Trash")).length === 0, `seed ${seed}: ${done.outcome}: ${done.detail}`);
    check(statSync(own).dev !== statSync(home).dev, "the image is no other volume");
    return `${done.to.length} paths of another volume whole in its own Trash, refused before it had one`;
  } finally {
    must(["hdiutil", "detach", "-quiet", "-force", at]);
  }
};

await eachSeed("trash", async (root, seed) => {
  inside(root, root, ["/usr/bin/true"]);
  const parts = [generated(root, seed), await killed(root, seed), elsewhere(root, seed)];
  return parts.join("; ");
});
