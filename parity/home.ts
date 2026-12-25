// A generated Mac home that holds every category of the reclaim skill's
// survey, for a seed: sizes, file counts, ages and which items fall under the
// threshold come from the seed. Clones are real (cp -c). Everything lies below
// one folder, and what stands for the shared /private/tmp and for the user's
// temp and code-signing folders does too.
import { spawnSync } from "node:child_process";
import { chmodSync, closeSync, fsyncSync, ftruncateSync, lstatSync, mkdirSync, openSync, readdirSync, symlinkSync, linkSync, utimesSync, writeFileSync, writeSync } from "node:fs";
import { dirname, join } from "node:path";

export const MiB = 1 << 20;
const DAY = 86_400_000;

export type Home = { root: string; home: string; tmp: string; userTmp: string; shims: string; now: number; held: string[]; worksIn: string[]; closed: string[] };

/** mulberry32: a small generator with a seed, so a home can be made again. */
const random = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
};

const must = (argv: string[], cwd?: string) => {
  const r = spawnSync(argv[0]!, argv.slice(1), { cwd, encoding: "utf8", env: { PATH: "/usr/bin:/bin", HOME: cwd ?? "/nonexistent", GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" } });
  if (r.status !== 0) throw new Error(`${argv.join(" ")}: ${r.stderr}`);
};

export const plant = (root: string, seed: number): Home => {
  const next = random(seed);
  const between = (a: number, b: number) => a + Math.floor(next() * (b - a + 1));
  const now = Date.now();
  const home = join(root, "home");
  const tmp = join(root, "shared-tmp");
  const userTmp = join(root, "T");
  const shims = join(root, "shims");
  const block = Buffer.alloc(MiB, `seed ${seed} `);
  // Ages are half a day past a whole number of days, so no item changes its
  // idle days while the comparison runs.
  const time = (days: number) => new Date(now - (days + 0.5) * DAY);

  /** One file of mib MiB and some odd bytes, days old. */
  const file = (path: string, mib: number, days: number, text = "") => {
    mkdirSync(dirname(path), { recursive: true });
    const fd = openSync(path, "w");
    const last = text ? Buffer.from(text) : block.subarray(0, between(1, 9000));
    // At its full length first: for a file it sees growing APFS sets blocks
    // aside past the end, and gives them back later, between the two surveys.
    ftruncateSync(fd, mib * block.length + last.length);
    for (let i = 0; i < mib; i++) writeSync(fd, block);
    writeSync(fd, last);
    // APFS counts a file's own blocks once they are on the disk.
    fsyncSync(fd);
    closeSync(fd);
    utimesSync(path, time(days), time(days));
  };
  /** A tree of mib MiB in several files with awkward names. */
  const names = ["a file", "naïve ☃.bin", "plain", "-dash", "tab\tname", "deep er/x", "deep er/y"];
  const tree = (dir: string, mib: number, days: number) => {
    const n = between(3, names.length);
    for (let i = 0; i < n; i++) file(join(dir, names[i]!), Math.floor(mib / n) + (i < mib % n ? 1 : 0), days);
  };
  /** A size over the threshold most of the time, under it for one seed in eight. */
  const some = () => (next() < 0.125 ? between(5, 40) : between(54, 90));
  const clone = (from: string, to: string) => {
    mkdirSync(dirname(to), { recursive: true });
    must(["cp", "-Rcp", from, to]);
  };
  const at = (...parts: string[]) => join(home, ...parts);
  /** Every folder below dir gets the age of its files, so a new folder does not count as a change. */
  const settle = (dir: string, days: number) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) if (e.isDirectory()) settle(join(dir, e.name), days);
    utimesSync(dir, time(days), time(days));
  };

  for (const d of [home, tmp, userTmp, shims, at("Developer"), at(".config", "reclaim")]) mkdirSync(d, { recursive: true });
  writeFileSync(at(".config", "reclaim", "config"), `tmp ${tmp}\nnever ~/kept\n`);

  // Package and tool caches: every one of the skill's list, some in both places.
  const caches = [".npm/_cacache", "Library/pnpm/store", "Library/Caches/Yarn", ".cache/yarn", ".cache/uv", "Library/Caches/pip", ".cache/pip", "Library/Caches/Homebrew",
    "Library/Caches/CocoaPods", "Library/Caches/go-build", ".cache/go-build", "Library/Caches/ms-playwright", ".cache/puppeteer",
    "Library/Caches/node-gyp", "Library/Caches/electron-builder", "Library/Developer/Xcode/DerivedData"];
  for (const c of caches) tree(at(c), some(), between(0, 40));
  file(at("Library/Caches/pip", "exact"), 60, 3);
  // The Bun cache, and node_modules cloned from it: its own bytes are what no clone shares.
  tree(at(".bun/install/cache/left-pad"), 70, 90);
  tree(at(".bun/install/cache/alone"), between(52, 70), 90);
  // An unreadable folder inside a cache.
  tree(at(".gradle/caches/open"), 60, 9);
  tree(at(".gradle/caches/closed"), 2, 9);
  // A rule root that is a symbolic link.
  tree(join(root, "elsewhere", "turbo"), 61, 9);
  mkdirSync(at(".cache"), { recursive: true });
  symlinkSync(join(root, "elsewhere", "turbo"), at(".cache", "turbo"));

  // Updater leftovers, code-sign clones, logs, versions, device support.
  tree(at("Library/Caches/com.example.App.ShipIt"), 30, 3);
  tree(at("Library/Caches/example updater"), 40, 3);
  file(join(root, "Browser.app", "binary"), 120, 30);
  clone(join(root, "Browser.app"), join(root, "X", "com.example.Browser.code_sign_clone"));
  file(join(root, "X", "com.example.Browser.code_sign_clone", "own"), 58, 1);
  file(at("Library/Logs/App One/big.log"), 101, 0);
  file(at("Library/Logs/small.log"), 60, 0);
  for (const v of ["2.1.9", "2.1.10", "2.0.99", "2.1.11"]) file(at(".local/share/claude/versions", v), between(51, 55), 5);
  mkdirSync(at(".local/bin"), { recursive: true });
  symlinkSync(at(".local/share/claude/versions/2.1.11"), at(".local/bin/claude"));
  for (const [i, v] of ["iPhone 16.4 (20E247)", "iPhone 17.0 (21A329)", "iPhone 18.1 (22B83)"].entries()) {
    const dir = at("Library/Developer/Xcode/iOS DeviceSupport", v);
    tree(dir, 30, 60);
    settle(dir, 300 - i * 100);
  }

  // Simulators, Docker, pnpm and df answer from scripts: the two tools read the same words.
  const sims = ["11111111-AAAA-4AAA-8AAA-111111111111", "22222222-BBBB-4BBB-8BBB-222222222222"];
  for (const s of sims) tree(at("Library/Developer/CoreSimulator/Devices", s), 33, 50);
  const shim = (name: string, script: string) => {
    writeFileSync(join(shims, name), `#!/bin/sh\n${script}\n`);
    chmodSync(join(shims, name), 0o755);
  };
  shim("xcrun", `case "$*" in
"simctl list devices unavailable -j") echo '${JSON.stringify({ devices: { "iOS-17": [{ udid: sims[0], name: "Phone" }], "iOS-18": [{ udid: sims[1] }], "iOS-19": [] } })}' ;;
"simctl runtime list") printf '== Disk Images ==\\n-- iOS --\\niOS 18.1 (22B83) - 33333333 (Ready) (7.0G)\\niOS 17.0 (21A328) - 44444444 (Ready) (6.5G)\\n' ;;
*) exit 1 ;;
esac`);
  shim("docker", `[ "$*" = "system df" ] || exit 1
cat <<'END'
TYPE            TOTAL     ACTIVE    SIZE      RECLAIMABLE
Images          12        3         21.4GB    ${between(2, 19)}.5GB (70%)
Containers      3         3         1.2MB     0B (0%)
Local Volumes   4         1         900MB     ${between(100, 800)}MB (60%)
Build Cache     80        0         3GB       ${seed % 2 === 0 ? "3GB" : "20MB"}
END`);
  shim("pnpm", `[ "$*" = "store path" ] || exit 1\necho '${at("Library/pnpm/store")}'`);
  shim("df", "printf 'Filesystem 1024-blocks Used Available Capacity Mounted\\n/dev/disk 1000000 900000 100000 90% /\\n'");

  // Bun WebView profiles, tool caches in the shared temp folder, stale entries.
  tree(join(userTmp, ".18f-3a.bun-chrome"), 60, 2);
  settle(join(userTmp, ".18f-3a.bun-chrome"), 2);
  tree(join(userTmp, ".fresh-1.bun-chrome"), 2, 0);
  tree(join(tmp, "node-compile-cache"), 30, 0);
  tree(join(tmp, "bunx-501-cowsay@latest"), 30, 0);
  tree(join(tmp, "old work"), between(55, 70), 20);
  file(join(tmp, "naïve.bin"), 3, 20);
  tree(join(tmp, "a checkout"), 4, 20);
  mkdirSync(join(tmp, "a checkout", ".git"));
  tree(join(tmp, "touched"), 60, 20);
  file(join(tmp, "touched", "now"), 1, 1);
  tree(join(tmp, "worked in"), 60, 20);
  tree(join(tmp, "claude-501", "-proj", "old session"), some(), 20);
  tree(join(tmp, "claude-501", "-proj", "live"), 55, 2);

  // Agent files.
  const project = at(".claude/projects/-Users-u-app");
  file(join(project, "s1/subagents/agent-a.jsonl"), 35, 30);
  file(join(project, "s1/subagents/agent-b.jsonl"), 25, 8);
  file(join(project, "s1/subagents/agent-new.jsonl"), 9, 3);
  file(join(project, "s1/tool-results/big one.txt"), some(), 12);
  const image = JSON.stringify({ message: { content: [{ type: "image", source: { type: "base64", data: "A".repeat(between(56, 70) * 1_000_000) } }, { type: "text", text: "é" }] } });
  file(join(project, "s2.jsonl"), 0, 12, `{"a":1}\n${image}\n`);
  file(at(".codex/sessions/2026/r.jsonl"), 0, 12, `${JSON.stringify({ type: "input_image", image_url: `data:image/png;base64,${"B".repeat(4_000_000)}` })}\n`);

  // Code folders.
  const repo = (dir: string, days: number, ignore = "node_modules\ndist\nbuild\ntarget\n.next\nrenders\n") => {
    mkdirSync(dir, { recursive: true });
    must(["git", "init", "-q", "-b", "main", dir]);
    file(join(dir, ".gitignore"), 0, days, ignore);
    file(join(dir, "src", "main.ts"), 0, days, "export {}\n");
    must(["git", "-C", dir, "add", "."]);
    must(["git", "-C", dir, "-c", "user.name=x", "-c", "user.email=x@example.com", "commit", "-qm", "x"]);
    for (const f of ["logs/HEAD"]) utimesSync(join(dir, ".git", f), time(days), time(days));
    return dir;
  };
  const app = repo(at("Developer/app one"), 40);
  tree(join(app, "dist"), 40, 10);
  tree(join(app, "packages/web/.next"), 41, 10);
  tree(join(app, "build"), 60, 1);
  clone(at(".bun/install/cache/left-pad"), join(app, "node_modules/left-pad"));
  tree(join(app, "node_modules/own"), 57, 90);
  // Kept by git: a dist folder that is source.
  const kept = repo(at("Developer/kept dist"), 50, "node_modules\n");
  tree(join(kept, "dist"), 55, 50);
  // A project somebody works in, and one that is not idle.
  const live = repo(at("Developer/group/live"), 45);
  tree(join(live, "dist"), 55, 45);
  tree(join(live, "node_modules/x"), 55, 45);
  const fresh = repo(at("Developer/group/fresh"), 4);
  tree(join(fresh, "node_modules/x"), 55, 45);
  tree(join(fresh, "target"), 55, 45);
  file(join(fresh, "Cargo.toml"), 0, 4, "[package]\n");
  // Build output of a name git quotes, one a process holds a file of, one with clones in it, one with a secret in node_modules.
  tree(join(repo(at("Developer/café"), 33), "dist"), 55, 33);
  const open = repo(at("Developer/open file"), 33);
  tree(join(open, "dist"), 55, 33);
  const twins = repo(at("Developer/twins"), 33);
  file(join(twins, "dist", "one"), 52, 33);
  clone(join(twins, "dist", "one"), join(twins, "dist", "two"));
  const secret = repo(at("Developer/secret"), 33);
  tree(join(secret, "node_modules/pkg"), 55, 33);
  file(join(secret, "node_modules/pkg/.env"), 0, 33, "KEY=x\n");
  // Files linked from outside, as pnpm links its store.
  const linked = repo(at("Developer/linked"), 35);
  file(join(root, "elsewhere", "store", "big"), 60, 35);
  mkdirSync(join(linked, "node_modules", "l"), { recursive: true });
  linkSync(join(root, "elsewhere", "store", "big"), join(linked, "node_modules", "l", "big"));
  tree(join(linked, "node_modules", "real"), 53, 35);
  // Ignored data, and loose folders.
  tree(join(fresh, "renders"), 1030, 6);
  tree(at("Developer/loose stuff"), 1026, 11);
  tree(at("Developer/group/small loose"), 30, 11);

  // A worktree, a Rift, a work workspace, their stores and trash.
  must(["git", "-C", app, "worktree", "add", "-q", "-b", "side", at("Developer/app-side")]);
  tree(at("Developer/app-side/data"), 56, 12);
  for (const f of [".gitignore", "src/main.ts"]) utimesSync(at("Developer/app-side", f), time(12), time(12));
  utimesSync(at("Developer/app-side/.git"), time(12), time(12));
  const base = repo(at("Developer/base"), 20);
  tree(join(base, "assets"), 52, 20);
  writeFileSync(join(base, ".rift"), "{}");
  utimesSync(join(base, ".rift"), time(20), time(20));
  for (const [dir, days] of [[".work/base/feature", 5], [".rifts/base/try", 6], [".work/base/.work-trash/gone.1", 9], [".rifts/base/.trash/old", 9]] as const) {
    clone(base, at("Developer", dir));
    tree(at("Developer", dir, "new"), between(52, 60), days);
  }
  mkdirSync(at("Developer/.work/base/.registry"), { recursive: true });
  settle(at("Developer/.work/base/.work-trash"), 9);
  settle(at("Developer/.rifts/base/.trash"), 9);

  // Costly and personal things.
  tree(at(".Trash", "thrown away"), some(), 3);
  tree(at("Library/Android/sdk"), 55, 100);
  tree(at(".android/avd/Pixel.avd"), 55, 100);
  tree(at(".ollama/models"), 30, 100);
  tree(at(".cache/huggingface"), 30, 100);
  file(at("Downloads", "big installer.dmg"), 501, 70);
  file(at("Downloads", "small.zip"), 60, 70);
  // What no tool may list: a kept folder, keys, source, photos.
  tree(at("kept"), 60, 90);
  file(at(".ssh/id_ed25519"), 0, 90, "not a key\n");
  tree(at("Pictures/Photos Library.photoslibrary/originals"), 60, 90);

  const closed = [at(".gradle/caches/closed")];
  for (const c of closed) chmodSync(c, 0);
  return { root, home, tmp, userTmp, shims, now, held: [join(open, "dist", "plain"), join(root, "X", "com.example.Browser.code_sign_clone", "own")], worksIn: [live, join(tmp, "worked in")], closed };
};

/** Every path below dir with what a write to it would change. */
export const listing = (dir: string, out = new Map<string, string>()) => {
  let entries: string[] = [];
  try {
    entries = readdirSync(dir);
  } catch {
    // The home's unreadable folder: its own line is enough.
  }
  for (const name of entries) {
    const p = join(dir, name);
    const s = lstatSync(p, { bigint: true });
    out.set(p, `${s.mode} ${s.size} ${s.ino} ${s.mtimeNs} ${s.ctimeNs} ${s.nlink}`);
    if (s.isDirectory()) listing(p, out);
  }
  return out;
};
