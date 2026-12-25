// What the comparisons with the skill's three cleanup scripts share: a
// generator with a seed, what is below a folder, and the two programs run in a
// sandbox that lets neither read nor write outside the generated tree's parent,
// nor reach a network. Nothing here touches the home of whoever runs it.
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, realpathSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { ledger, subject, tools } from "../scripts/programs.ts";
import { noSignals } from "../scripts/wrap.ts";

export const MiB = 1 << 20;
export const DAY = 86_400_000;

/** mulberry32: a small generator with a seed, so a tree can be made again. */
export const random = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
};

export type Seen = { kind: string; mode: number; mtime: number; mtimeNs: bigint; hash: string; blocks: number; ino: bigint };

/** What p itself is. */
export const seenAt = (p: string): Seen => {
  const s = lstatSync(p, { bigint: true });
  const kind = s.isDirectory() ? "folder" : s.isSymbolicLink() ? "link" : "file";
  const hash = kind === "file" ? createHash("sha256").update(readFileSync(p)).digest("hex") : kind === "link" ? readlinkSync(p) : "";
  return { kind, mode: Number(s.mode & 0o7777n), mtime: Math.round(Number(s.mtimeNs / 1000n) / 1000), mtimeNs: s.mtimeNs, hash, blocks: kind === "folder" ? 0 : Number(s.blocks) * 512, ino: s.ino };
};

/** Every path below dir, named from it, with what it is, its mode, its time and its bytes. */
export const snapshot = (dir: string, from = dir, out = new Map<string, Seen>()) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const it = seenAt(p);
    out.set(relative(from, p), it);
    if (it.kind === "folder") snapshot(p, from, out);
  }
  return out;
};

export const bytesOf = (seen: Map<string, Seen>) => [...seen.values()].reduce((n, s) => n + s.blocks, 0);

export const put = (path: string, data: string | Uint8Array, at: number) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, data);
  utimesSync(path, at / 1000, at / 1000);
};

const args = process.argv.slice(2);
export const seeds = (args.includes("--seeds") ? args[args.indexOf("--seeds") + 1]! : "42,7").split(",").map(Number);
export const bin = subject(args.filter((a, i) => !a.startsWith("--") && args[i - 1] !== "--seeds")[0]);

/** The skill's script of that name; ends the comparison, saying why, where there is none. */
export const original = (name: string) => {
  const path = join(process.env.RECLAIM_SKILL ?? join(homedir(), ".claude", "skills", "reclaim"), "scripts", name);
  if (process.platform !== "darwin" || !existsSync(path)) {
    console.log(`${name}: not run: ${process.platform !== "darwin" ? "macOS only" : "the reclaim skill is not on this host (set RECLAIM_SKILL)"}`);
    process.exit(0);
  }
  return path;
};

const mine = new Set<ChildProcess>();
/** A process of this comparison: ended with it. */
export const start = (argv: string[], cwd = "/") => {
  const p = spawn(argv[0]!, argv.slice(1), { cwd, stdio: "ignore" });
  mine.add(p);
  p.on("exit", () => mine.delete(p));
  return p;
};

/** A scratch folder for each seed, gone at the end. */
export const eachSeed = async (name: string, run: (root: string, seed: number) => Promise<string>) => {
  for (const seed of seeds) {
    const root = mkdtempSync(join(realpathSync(process.env.PARITY_DIR ?? tmpdir()), `reclaim-${name}-${seed}-`));
    try {
      console.log(`${name}: seed ${seed}: ${await run(root, seed)}`);
    } finally {
      for (const p of mine) p.kill("SIGTERM");
      if (!args.includes("--keep")) rmSync(root, { recursive: true, force: true });
    }
  }
  if (failed) process.exit(1);
};

let failed = false;
export const check = (ok: boolean, what: string) => {
  if (!ok) {
    failed = true;
    console.log(`FAIL ${what}`);
  }
};

let boxed = true;
/** Leaves the wrap around the whole script as the only one: a sandbox of its own keeps the program from the processes planted for it to stop. */
export const wrapAlone = () => (boxed = false);

/** Runs argv where only root can be written, no network is there and HOME is home. */
export const inside = (root: string, home: string, argv: string[], extra: Record<string, string> = {}) => {
  const profile = join(root, "closed.sb");
  writeFileSync(profile, `(version 1)\n(allow default)\n(deny network*)\n(deny file-write*)\n(allow file-write* (subpath ${JSON.stringify(root)}) (subpath ${JSON.stringify(ledger)}) (literal "/dev/null"))\n${noSignals}`);
  const env = { PATH: "/usr/bin:/bin:/usr/sbin:/sbin", HOME: home, TMPDIR: join(home, "T"), XDG_CONFIG_HOME: join(home, ".config"), XDG_STATE_HOME: join(root, "state"), BUN_RUNTIME_TRANSPILER_CACHE_PATH: "0", LC_ALL: "en_US.UTF-8", ...extra };
  const r = spawnSync(boxed ? "/usr/bin/sandbox-exec" : argv[0]!, boxed ? ["-f", profile, ...argv] : argv.slice(1), { cwd: root, encoding: "utf8", env, timeout: 120_000, maxBuffer: 1 << 28 });
  return { status: r.status, out: r.stdout, err: r.stderr };
};

export type Item = { id: string; rule: string; kind: string; tier: string; paths: string[]; own: number; allocated: number; action: string; busy: string; removable: boolean };
export type Result = { id: string; rule: string; outcome: string; detail: string; expected: number; own: number; allocated: number; files: number; trashed: number; to: string[] };
export type Applied = { results: Result[]; volumes: { volume: string; before: number; after: number; gained: number }[] };

/** reclaim in home, as an agent calls it: the JSON it prints. */
export const reclaim = <T>(root: string, home: string, argv: string[], extra: Record<string, string> = {}): T => {
  const r = inside(root, home, [bin, ...argv, "--json"], { PATH: tools, ...extra });
  if (r.status !== 0) throw new Error(`reclaim ${argv.join(" ")}: exit ${r.status}: ${r.err}`);
  return JSON.parse(r.out) as T;
};

/** A plan of home and its items of the rules named. */
export const survey = (root: string, home: string, rules: string[], flags: string[] = [], extra: Record<string, string> = {}) => {
  const s = reclaim<{ plan: string; items: Item[] }>(root, home, ["survey", ...flags], extra);
  return { plan: s.plan, items: s.items.filter((i) => rules.includes(i.rule)) };
};

export type Allowed = { name: string; of: (path: string) => boolean; fields: string[] };

/** Compares what two programs left; a difference passes only as one of allowed, each of which must be seen. */
export const compare = (seed: number, ours: Map<string, Seen>, theirs: Map<string, Seen>, allowed: Allowed[]) => {
  const seen = new Set<string>();
  let same = 0;
  for (const p of new Set([...ours.keys(), ...theirs.keys()])) {
    const a = ours.get(p);
    const b = theirs.get(p);
    const wrong = !a || !b ? [a ? "only reclaim left it" : "only the skill left it"] : (["kind", "mode", "mtime", "hash"] as const).filter((f) => (f !== "mtime" || a.kind === "file") && a[f] !== b[f]).map(String);
    for (const field of wrong) {
      const known = allowed.find((d) => d.of(p) && d.fields.includes(field));
      if (known) seen.add(known.name);
      else check(false, `seed ${seed}: ${p}: ${field}`);
    }
    if (wrong.length === 0) same++;
  }
  for (const d of allowed) check(seen.has(d.name), `seed ${seed}: the declared difference ${d.name} was not seen`);
  return same;
};
