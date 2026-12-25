// Own bytes against the volume itself: a small APFS disk image holds a home
// whose scratch folders are real clones, clones written to since, hard links
// and plain files, and for each folder the bytes reclaim says removing it frees
// are the bytes the volume gains when reclaim removes it. A second file system
// is the only free-space count no other program on the Mac moves.
//
// Usage: bun parity/volume.ts [reclaim-binary]      PARITY_DIR as parity/survey.ts
import { spawnSync } from "node:child_process";
import { closeSync, fsyncSync, linkSync, mkdirSync, mkdtempSync, openSync, realpathSync, rmSync, statfsSync, statSync, symlinkSync, utimesSync, writeFileSync, writeSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { programs } from "../scripts/programs.ts";

const MiB = 1 << 20;
const bin = resolve(process.argv[2] ?? join(import.meta.dir, "..", "bin", "reclaim"));
if (process.platform !== "darwin") {
  console.log("volume: not run: it makes an APFS disk image");
  process.exit(0);
}
const root = mkdtempSync(join(realpathSync(process.env.PARITY_DIR ?? tmpdir()), "reclaim-volume-"));
const image = join(root, "disk.sparseimage");
const at = join(root, "disk");
const must = (argv: string[], env?: Record<string, string>) => {
  const r = spawnSync(argv[0]!, argv.slice(1), { encoding: "utf8", env: env ?? process.env, timeout: 120_000 });
  if (r.status !== 0) throw new Error(`${argv.slice(0, 3).join(" ")}: exit ${r.status}: ${r.stderr}${r.stdout.slice(0, 500)}`);
  return r.stdout;
};

let failed = false;
let mounted = false;
try {
  must(["hdiutil", "create", "-quiet", "-size", "2g", "-type", "SPARSE", "-fs", "APFS", "-volname", "reclaim-parity", image]);
  mkdirSync(at);
  must(["hdiutil", "attach", "-quiet", "-nobrowse", "-noautofsck", "-mountpoint", at, image]);
  mounted = true;
  const home = join(at, "home");
  const scratch = join(home, "scratch");
  const file = (path: string, mib: number) => {
    mkdirSync(dirname(path), { recursive: true });
    const fd = openSync(path, "w");
    const block = Buffer.alloc(MiB, path);
    for (let i = 0; i < mib; i++) writeSync(fd, block);
    writeSync(fd, "end");
    fsyncSync(fd);
    closeSync(fd);
  };
  const clone = (from: string, to: string) => {
    mkdirSync(dirname(to), { recursive: true });
    must(["cp", "-c", from, to]);
  };
  const overwrite = (path: string, from: number, mib: number) => {
    const fd = openSync(path, "r+");
    writeSync(fd, Buffer.alloc(mib * MiB, "new"), 0, mib * MiB, from * MiB);
    fsyncSync(fd);
    closeSync(fd);
  };
  mkdirSync(join(home, ".config", "reclaim"), { recursive: true });
  mkdirSync(join(home, "tmp"));
  writeFileSync(join(home, ".config", "reclaim", "config"), `scratch ~/scratch\ntmp ~/tmp\nnever ${join(home, "Link", "SCRATCH", "Kept \u00e9")}\n`);
  // The same folder, as this volume has it: another case, the accent as its own letter, and no link.
  symlinkSync(home, join(home, "Link"));
  file(join(scratch, "kept e\u0301", "f"), 5);

  // Each folder, in the order it is removed, and what removing it must free.
  file(join(home, "source", "a"), 40);
  file(join(home, "source", "b"), 30);
  const cases: [string, number, string][] = [
    ["plain", 25, "a plain file"],
    ["appended", 700, "a large file, which APFS gives more blocks than it needs"],
    ["clone", 0, "a clone whose original lies outside"],
    ["written", 12, "a clone with 12 MiB written since"],
    ["family", 20, "three clones of one file, all inside"],
    ["half", 0, "one of two clones, the other in the next folder"],
    ["other-half", 35, "the last clone of that file, once the first is gone"],
    ["linked", 15, "a file linked from outside, and one of its own"],
    ["pair", 10, "both links of one file"],
    // APFS stops counting a clone in its family once it is written to, so what
    // the two still share is nobody's: the one case where own bytes say too little.
    ["split", 8, "a file and its clone, 4 MiB written since, both inside (a lower bound)"],
  ];
  file(join(scratch, "plain", "f"), 25);
  file(join(scratch, "appended", "f"), 700);
  clone(join(home, "source", "a"), join(scratch, "clone", "a"));
  clone(join(home, "source", "b"), join(scratch, "written", "b"));
  overwrite(join(scratch, "written", "b"), 4, 12);
  file(join(scratch, "family", "1"), 20);
  clone(join(scratch, "family", "1"), join(scratch, "family", "2"));
  clone(join(scratch, "family", "1"), join(scratch, "family", "3"));
  file(join(scratch, "half", "1"), 35);
  clone(join(scratch, "half", "1"), join(scratch, "other-half", "2"));
  file(join(home, "source", "linked"), 22);
  file(join(scratch, "linked", "own"), 15);
  linkSync(join(home, "source", "linked"), join(scratch, "linked", "l"));
  file(join(scratch, "pair", "1"), 10);
  linkSync(join(scratch, "pair", "1"), join(scratch, "pair", "2"));
  file(join(scratch, "split", "1"), 18);
  clone(join(scratch, "split", "1"), join(scratch, "split", "2"));
  overwrite(join(scratch, "split", "2"), 2, 4);
  for (const [name] of cases) utimesSync(join(scratch, name), new Date(Date.now() - 86_400_000), new Date(Date.now() - 86_400_000));

  const env = { PATH: programs(root), HOME: home, TMPDIR: join(home, "tmp"), XDG_CONFIG_HOME: join(home, ".config"), XDG_STATE_HOME: join(root, "state") };
  const free = () => {
    must(["sync"]);
    const s = statfsSync(at);
    return s.bfree * s.bsize;
  };
  for (const [name, mib, what] of cases) {
    const survey = JSON.parse(must([bin, "survey", "--json"], env)) as { plan: string; items: { id: string; own: number; method: string }[] };
    const id = `scratch:${join(scratch, name)}`;
    const item = survey.items.find((i) => i.id === id);
    if (!item) throw new Error(`${id} is not listed`);
    const before = free();
    const applied = JSON.parse(must([bin, "apply", "--plan", survey.plan, "--items", id, "--yes", "--json"], env)) as { results: { outcome: string; own: number; detail: string }[] };
    // APFS gives the blocks of a removed file back a moment later.
    let gained = free() - before;
    for (let i = 0; i < 50 && gained < item.own - MiB / 2; i++) {
      await Bun.sleep(200);
      gained = free() - before;
    }
    const near = (a: number, b: number, slack: number) => Math.abs(a - b) <= slack;
    const ok = applied.results[0]?.outcome === "removed" && item.method === "exclusive" && (name === "split" ? gained >= item.own : near(gained, item.own, MiB / 2)) && near(item.own, mib * MiB, name === "appended" ? 32 * MiB : MiB / 2);
    failed ||= !ok;
    console.log(`${ok ? "ok  " : "FAIL"} ${what}: own ${item.own}, the volume gained ${gained}${ok ? "" : ` (${JSON.stringify(applied.results[0])})`}`);
  }
  const last = JSON.parse(must([bin, "survey", "--json"], env)) as { items: { id: string }[] };
  const guarded = statSync(join(scratch, "kept e\u0301", "f")).isFile() && !last.items.some((i) => /kept/i.test(i.id));
  console.log(`${guarded ? "ok  " : "FAIL"} a never line in another case, another Unicode form and through a link guards its folder`);
  failed ||= !guarded;
  if (!statSync(join(home, "source", "a")).isFile()) failed = true;
} finally {
  if (mounted) must(["hdiutil", "detach", "-quiet", "-force", at]);
  rmSync(root, { recursive: true, force: true });
}
if (failed) process.exit(1);
console.log("volume: ok, own bytes are what the volume gains");
