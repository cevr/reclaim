// Runs the built binary in a scratch home and proves that a survey and a dry
// run change nothing: every path, size, mode, time and byte of the home is the
// same before and after. HOME, TMPDIR and the XDG folders all point into a new
// folder under tmp/ here (or under the folder given), removed at the end, so
// the real home is never read. It prints how
// the host measured each tree. Usage: bun scripts/smoke.ts [reclaim-binary [folder]]
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { programs } from "./programs.ts";

type Item = { id: string; kind: string; method: string; own: number; allocated: number };
type Result = { id: string; outcome: string };

const bin = resolve(process.argv[2] ?? join(import.meta.dir, "..", "bin", "reclaim"));
const under = resolve(process.argv[3] ?? join(import.meta.dir, "..", "tmp"));
mkdirSync(under, { recursive: true });
const root = realpathSync(mkdtempSync(join(under, "smoke-")));
const home = join(root, "home");
const env = {
  // The system's own programs only: another would be asked for its store, which is not here.
  PATH: programs(root),
  HOME: home,
  TMPDIR: join(home, "tmp"),
  XDG_CONFIG_HOME: join(home, ".config"),
  XDG_CACHE_HOME: join(home, ".cache"),
  XDG_DATA_HOME: join(home, ".local", "share"),
  XDG_STATE_HOME: join(root, "state"),
};

const put = (path: string, text: string) => {
  mkdirSync(dirname(join(home, path)), { recursive: true });
  writeFileSync(join(home, path), text);
};

/** One line for each path below dir: its kind, size, mode, times, link target and digest. */
const listing = (dir: string): string[] =>
  readdirSync(dir)
    .toSorted()
    .flatMap((name) => {
      const path = join(dir, name);
      const s = lstatSync(path, { bigint: true });
      const holds = s.isFile() ? createHash("sha256").update(readFileSync(path)).digest("hex") : s.isSymbolicLink() ? readlinkSync(path) : "";
      const line = `${path} ${s.mode} ${s.size} ${s.ino} ${s.mtimeNs} ${s.ctimeNs} ${holds}`;
      return s.isDirectory() ? [line, ...listing(path)] : [line];
    });

const run = (...args: string[]) => {
  const r = spawnSync(bin, args, { cwd: root, encoding: "utf8", env, timeout: 60_000 });
  if (r.status !== 0) throw new Error(`reclaim ${args.join(" ")}: exit ${r.status}: ${r.error?.message ?? r.stderr}`);
  return JSON.parse(r.stdout);
};

const mac = process.platform === "darwin";
let failed = false;
const check = (ok: boolean, what: string) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${what}`);
  failed ||= !ok;
};

try {
  // A Mac lists what frees 50 MiB or more, and config lines whatever they free.
  put(".cache/go-build/00/entry-a", "a".repeat(mac ? 55 << 20 : 40_000));
  put(".cache/go-build/README", "This directory holds cached build artifacts from the Go build system.\n");
  put(".npm/_cacache/content-v2/blob", "b".repeat(90_000));
  put(".cache/some tool/café", "c".repeat(9_000));
  put(".Trash/old/file", "d");
  put("Developer/app/.git/HEAD", "ref: refs/heads/main\n");
  put(".ssh/id_ed25519", "not a key");
  put("tmp/left/over", "e".repeat(5_000));
  put("scratch/session/log", "f".repeat(5_000));
  symlinkSync(join(home, "Developer"), join(home, "scratch", "link"));
  // On a Mac both folders are read: the scratch line is in one, the temp folder in the other.
  put(".config/reclaim/config", "scratch ~/scratch\nunattended go-build\n");
  mkdirSync(join(home, "shared"));
  if (mac) put("Library/Application Support/reclaim/config", "tmp ~/shared\nnever ~/.cache/some tool\n");

  const before = listing(home).join("\n");
  const survey = run("survey", "--json", "--processes", "0");
  check(listing(home).join("\n") === before, "the survey changed nothing");
  const trees = (survey.items as Item[]).filter((i) => i.kind !== "process");
  check(trees.some((i) => i.id === `${mac ? "go-cache" : "go-build"}:${home}/.cache/go-build`), `the survey listed ${trees.length} trees, the go cache one of them`);
  check(trees.some((i) => i.id === `scratch:${home}/scratch/session`), "the config was read: its scratch folder is listed");
  check(trees.every((i) => !/Developer|\.ssh/.test(i.id.replaceAll(home, "~"))), "no checkout and no key is listed");
  const applied = run("apply", "--plan", survey.plan, "--force", "--dry-run", "--json");
  check((applied.results as Result[]).length > 0 && (applied.results as Result[]).every((r) => r.outcome === "would"), `the dry run would remove ${applied.results.length} items`);
  check(listing(home).join("\n") === before, "the dry run changed nothing");
  for (const p of survey.problems) console.log(`info problem: ${p}`);
  for (const r of survey.refused.slice(0, 3)) console.log(`info refused: ${String(r).replaceAll(home, "~")}`);
  for (const i of trees) console.log(`info ${i.method} own=${i.own} allocated=${i.allocated} ${i.id.replaceAll(home, "~")}`);
} finally {
  rmSync(root, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
