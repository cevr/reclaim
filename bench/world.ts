// The measured commands and the homes they run in. Everything is made here, the same each time, below
// one folder: three homes, the shared temp folder and the user's own, and a stand-in for every program
// reclaim may run. Nothing of this Mac is read or removed.
import { chmodSync, mkdirSync, readdirSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { must } from "./build.ts";

const [MINUTE, DAY] = [60_000, 86_400_000];
const MiB = 1 << 20;

export type Command = {
  name: string;
  what: string;
  args: string[];
  home: string;
  before: () => void;
  /** Throws unless the output is that of a command that did its work. */
  holds: (output: string) => void;
};
export type World = { commands: Command[]; env: (c: Command) => Record<string, string>; cwd: string; tmp: string; shims: string };

type Report = { plan: string; items: { id: string; kind: string; category?: string }[]; problems: string[] };

const put = (path: string, data: string | Uint8Array, at?: number) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, data);
  if (at !== undefined) utimesSync(path, at / 1000, at / 1000);
};

/** Gives dir and all below it the time at, what is deepest first: writing in a folder moves its time. */
const backdate = (dir: string, at: number) => {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, e.name);
    if (e.isDirectory()) backdate(path, at);
    else utimesSync(path, at / 1000, at / 1000);
  }
  utimesSync(dir, at / 1000, at / 1000);
};

const eight = Buffer.alloc(8192, "x");
/** n files of 8 KiB, a hundred to a folder. */
const fill = (dir: string, n: number) => {
  for (let i = 0; i < n; i++) {
    const at = join(dir, `p${Math.floor(i / 100)}`);
    if (i % 100 === 0) mkdirSync(at, { recursive: true });
    writeFileSync(join(at, `f${i}.js`), eight);
  }
};

const expect = (ok: boolean, what: string) => {
  if (!ok) throw new Error(what);
};
const items = (output: string, least: number) => {
  const r = JSON.parse(output) as Report;
  const trees = r.items.filter((i) => i.kind !== "process");
  expect(trees.length >= least, `${trees.length} items, not ${least} or more`);
  // The table is the replay's: a name of this Mac here means that the program asked past it.
  expect(!/"pid":(?!1[0-7]\d\d\b)[1-9]/.test(output), "a process of this Mac was listed");
  return r;
};

/** Makes the world in dir, which must not exist. program is run once, for the plan that apply takes. */
export const world = (dir: string, program: string, only?: string[]): World => {
  const wants = (...names: string[]) => !only || names.some((n) => only.includes(n));
  const now = Date.now();
  // Half a day off, so that no item crosses a day while the bench runs.
  const old = now - 40.5 * DAY;
  const [shims, tmp] = [join(dir, "shims"), join(dir, "shared-tmp")];
  for (const d of [shims, tmp]) mkdirSync(d, { recursive: true });

  const standIn = (name: string, body: string) => {
    put(join(shims, name), `#!/bin/sh\n${body}\n`);
    chmodSync(join(shims, name), 0o755);
  };
  const git = must(["/usr/bin/xcrun", "-f", "git"], "/").trim();
  for (const name of must([program, "programs"], "/", { HOME: dir, PATH: "" }).split("\n").filter(Boolean)) standIn(name, "exit 1");
  for (const name of ["kill", "pkill", "killall"]) standIn(name, "exit 97");
  standIn("sync", "exit 0");
  standIn("df", 'echo "Filesystem 1024-blocks Used Available Capacity Mounted on"\necho "/dev/disk3s5 971350180 700000000 $(cat "${0%/*}/free") 73% /System/Volumes/Data"');
  // It may read, and writes no refreshed index: the next run finds the clone as this one did.
  standIn("git", `case " $* " in *" status "* | *" rev-list "* | *" check-ignore "* | *" ls-files "* | *" rev-parse "* | *" log "* | *" for-each-ref "* | *" stash list"* | *" worktree list"* | *" branch --show-current"*) GIT_OPTIONAL_LOCKS=0 exec '${git}' "$@" ;; esac\nexit 97`);
  standIn("go", '[ "$*" = "env GOCACHE" ] && echo "$HOME/Library/Caches/go-build" && exit 0\nexit 9');

  const home = (name: string, config: string[]) => {
    const at = join(dir, name);
    for (const d of ["T", "Developer", ".Trash"]) mkdirSync(join(at, d), { recursive: true });
    put(join(at, ".config/reclaim/config"), [`tmp ${tmp}`, ...config, ""].join("\n"));
    put(join(at, ".ssh/id_ed25519"), "no key", old);
    return at;
  };
  const run = (cwd: string, ...args: string[]) => must([git, "-c", "user.name=u", "-c", "user.email=u@example.com", "-c", "init.defaultBranch=main", ...args], cwd, { PATH: "/usr/bin:/bin", HOME: dir, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null", GIT_AUTHOR_DATE: "2026-01-01T00:00:00Z", GIT_COMMITTER_DATE: "2026-01-01T00:00:00Z" });
  const repo = (at: string, files: number) => {
    for (let i = 0; i < files; i++) put(join(at, `src/d${i % 5}/f${i}.ts`), `export const n${i} = ${i};\n`.repeat(40));
    put(join(at, ".gitignore"), "node_modules\ndist\nout\n");
    run(at, "init", "-q");
    run(at, "add", "-A");
    run(at, "commit", "-q", "-m", "one");
    run(at, "update-ref", "refs/remotes/origin/main", "HEAD");
  };

  // A small home: two projects, three caches a rule lists, a few temp entries.
  const small = home("home-s", []);
  if (wants("survey-small")) {
    for (const c of ["Library/Caches/Homebrew/bottle", ".npm/_cacache/blob", ".gradle/caches/jar"]) put(join(small, c), Buffer.alloc(51 * MiB, "c"), old);
    for (let i = 0; i < 2; i++) repo(join(small, `Developer/app${i}`), 40);
    for (let i = 0; i < 5; i++) put(join(small, `T/entry${i}/log`), "left", old);
    backdate(join(small, "Developer"), old);
  }

  // A home of clones: 8 finished git clones, each with build output that is a clone (APFS) of one
  // folder, and 8 projects whose node_modules are clones of one install.
  const clones = home("home-c", ["clones 7 ~/rows"]);
  if (wants("survey-clones", "apply-dry-run")) {
    const [install, output] = [join(dir, "install"), join(dir, "output")];
    fill(install, 1000);
    put(join(install, "large.node"), Buffer.alloc(51 * MiB, "n"));
    fill(output, 50);
    repo(join(dir, "origin"), 100);
    const copy = (from: string, to: string) => must(["/bin/cp", "-cR", from, to], "/");
    for (let i = 0; i < 8; i++) {
      const at = join(clones, `rows/r${10 + i}`);
      mkdirSync(dirname(at), { recursive: true });
      copy(join(dir, "origin"), at);
      copy(output, join(at, "out"));
      put(join(clones, `rows/scratch-r${10 + i}/log`), "log");
    }
    for (let i = 0; i < 8; i++) {
      const at = join(clones, `Developer/app${i}`);
      repo(at, 40);
      copy(install, join(at, "node_modules"));
      // One in four has a write of its own, so not all of its bytes are shared.
      if (i % 4 === 0) put(join(at, "node_modules/own"), Buffer.alloc(60 * MiB, "o"));
    }
    backdate(join(clones, "rows"), old);
    backdate(join(clones, "Developer"), old);
    for (const d of [install, output, join(dir, "origin")]) rmSync(d, { recursive: true });
  }

  // 100,000 files, as MEASURE.md's home has them: 8 projects, an npm and a Gradle cache.
  const large = home("home-l", []);
  if (wants("survey-100k")) {
    for (let p = 0; p < 8; p++) {
      const at = join(large, `Developer/project${p}`);
      repo(at, 10);
      fill(join(at, "node_modules"), 8750);
      fill(join(at, "dist"), 1250);
    }
    fill(join(large, ".npm/_cacache"), 10_000);
    fill(join(large, ".gradle/caches"), 10_000);
    backdate(join(large, "Developer"), old);
  }

  // What a tend takes with no line of config: Go's cache trimmed of what it has not used for 20 minutes.
  const tended = home("home-t", []);
  const cache = join(tended, "Library/Caches/go-build");
  const entry = Buffer.alloc(4096, "e");
  const refill = () => {
    const at = Date.now();
    rmSync(cache, { recursive: true, force: true });
    for (let i = 0; i < 256; i++) mkdirSync(join(cache, i.toString(16).padStart(2, "0")), { recursive: true });
    put(join(cache, "README"), "This directory holds cached build artifacts from the Go build system.\n", at - DAY);
    put(join(cache, "trim.txt"), "1", at - DAY);
    for (let i = 0; i < 1024; i++) put(join(cache, (i % 256).toString(16).padStart(2, "0"), `${1000 + i}-${i % 3 ? "d" : "a"}`), entry, i % 2 ? at - 300 * MINUTE : at);
  };

  const state = join(dir, "state");
  /** No plan of an earlier run, and what df will say is free, in GiB. */
  const fresh = (free = 200) => {
    rmSync(state, { recursive: true, force: true });
    writeFileSync(join(shims, "free"), String(free * MiB));
  };
  const env = (c: Command): Record<string, string> => ({
    PATH: `${shims}:/usr/bin:/bin`,
    HOME: c.home,
    TMPDIR: join(c.home, "T"),
    XDG_CONFIG_HOME: join(c.home, ".config"),
    XDG_STATE_HOME: c.name === "apply-dry-run" ? join(dir, "saved") : state,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: "/dev/null",
    TZ: "UTC",
    // With a processor for each core, Go's idle threads and its collector do work that depends on what else runs.
    GOMAXPROCS: "1",
  });
  const survey = (name: string, what: string, at: string, least: number): Command => ({ name, what, args: ["survey", "--json"], home: at, before: () => fresh(), holds: (out) => void items(out, least) });
  const commands: Command[] = [
    { name: "start", what: "reclaim programs: starts, prints a list, reads no folder", args: ["programs"], home: small, before: () => fresh(), holds: (out) => expect(out.includes("launchctl"), "no list") },
    survey("survey-small", "survey --json, a small home", small, 3),
    survey("survey-clones", "survey --json, 8 git clones and 8 projects of APFS clones", clones, 10),
    survey("survey-100k", "survey --json, 100,000 files", large, 10),
    { name: "tend-idle", what: "tend with 200 GiB free", args: ["tend", "--json"], home: tended, before: () => fresh(), holds: (out) => expect(JSON.parse(out).pressure === "roomy", out) },
    {
      name: "tend",
      what: "tend with 20 GiB free: trims 512 of a Go cache's 1,024 entries",
      args: ["tend", "--json"],
      home: tended,
      before: () => (fresh(20), refill()),
      holds: (out) => {
        const left = readdirSync(cache, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).length;
        expect(JSON.parse(out).pressure === "low" && left === 514, `${left} files left: ${out}`);
      },
    },
  ];
  if (wants("apply-dry-run")) {
    const apply: Command = { name: "apply-dry-run", what: "apply --force --dry-run of the plan of the home of clones", args: [], home: clones, before: () => fresh(), holds: (out) => expect(JSON.parse(out).results.some((r: { outcome: string }) => r.outcome === "would"), out) };
    fresh();
    const plan = items(must([program, "survey", "--json"], dir, env(apply)), 10).plan;
    apply.args = ["apply", "--plan", plan, "--force", "--dry-run", "--json"];
    commands.splice(4, 0, apply);
  }
  return { commands: commands.filter((c) => wants(c.name)), env, cwd: dir, tmp, shims };
};
