// The differential: "reclaim survey --json" against the reclaim skill's own
// "survey.ts --json" on the same generated home, for seeds 42 and 7, item by
// item: tier, category, paths, the bytes removal frees, the bytes by du, the
// idle days and whether something holds it. A difference passes only when it is
// one of DIFFERENCES below, each of which DIFFERENCES.md explains and each of
// which must be seen, so the list cannot go stale. reclaim runs in a sandbox
// that kills it when it reads the contents of anything in /Users or the real
// /private/tmp, and the home is listed before and after it.
//
// Usage: bun parity/survey.ts [--seeds 42,7] [--keep] [reclaim-binary]
//   RECLAIM_SKILL   the skill's folder (~/.claude/skills/reclaim)
//   PARITY_DIR      where the homes are made (the system temp folder)
import { spawn, type ChildProcess } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { bare, subject, tools } from "../scripts/programs.ts";
import { noSignals } from "../scripts/wrap.ts";
import { listing, plant, type Home } from "./home.ts";

type Mine = { id: string; rule: string; kind: string; paths: string[]; tier: string; category: string; what: string; own: number; allocated: number; idleDays: number; busy: string };
type Theirs = { tier: string; category: string; what: string; paths: string[]; bytes: number; duBytes?: number; idleDays?: number; busy?: string };
type Row = { key: string; tier: string; category: string; paths: string[]; own: number; du: number; idle: number; busy: boolean };

const args = process.argv.slice(2);
const seeds = (args.includes("--seeds") ? args[args.indexOf("--seeds") + 1]! : "42,7").split(",").map(Number);
const bin = subject(args.filter((a, i) => !a.startsWith("--") && args[i - 1] !== "--seeds")[0]);
const skill = process.env.RECLAIM_SKILL ?? join(homedir(), ".claude", "skills", "reclaim");
const script = join(skill, "scripts", "survey.ts");
if (process.platform !== "darwin") {
  console.log("parity: not run: APFS clones, ps and lsof as macOS has them");
  process.exit(0);
}
if (!existsSync(script)) {
  console.log("parity: not run: the reclaim skill is not on this host (set RECLAIM_SKILL)");
  process.exit(0);
}

/** What differs on purpose: a rule for the row's key and its fields, one per line of DIFFERENCES.md. */
const DIFFERENCES: { name: string; of: (key: string) => boolean; fields: string[] }[] = [
  { name: "unreadable-folder", of: (k) => k.includes("/.gradle/caches"), fields: ["only reclaim lists it"] },
  { name: "linked-root", of: (k) => k.includes("turbo"), fields: ["only reclaim lists it"] },
  { name: "open-file-is-busy", of: (k) => k.includes("open file/dist"), fields: ["busy"] },
  { name: "quoted-git-name", of: (k) => k.includes("café/dist"), fields: ["only reclaim lists it"] },
  { name: "clones-inside-a-du-item", of: (k) => k.includes("twins/dist"), fields: ["own"] },
  { name: "secret-in-node-modules", of: (k) => k.includes("secret/node_modules"), fields: ["only the skill lists it"] },
  { name: "files-linked-from-outside", of: (k) => k.includes("linked/node_modules"), fields: ["own"] },
  { name: "open-code-sign-clone", of: (k) => k.includes(".code_sign_clone"), fields: ["busy"] },
  { name: "checkout-in-stale-temp", of: (k) => k.startsWith("stale temp|user-data"), fields: ["paths", "own", "du"] },
];

const tierNames: Record<string, string> = { A: "regenerable", B: "costly", C: "user-data" };
const collator = (a: string, b: string) => (a < b ? -1 : 1);

/** The one thing both name alike: the category, the tier, the first path, and for items of one folder the first words of what it is. */
const keyOf = (tier: string, category: string, paths: string[], what: string) => {
  const first = [...paths].sort(collator)[0] ?? "";
  if (category === "agent leftovers" || paths.length === 0) return `${category}|${tier}|${what.split(" ").slice(0, 3).join(" ")}`;
  if (category === "stale temp" && tier === "user-data") return `${category}|${tier}`;
  return `${category}|${tier}|${first}`;
};

const run = async (argv: string[], env: Record<string, string>, cwd: string): Promise<string> => {
  const child = spawn(argv[0]!, argv.slice(1), { env, cwd, stdio: ["ignore", "pipe", "pipe"] });
  const limit = setTimeout(() => child.kill("SIGKILL"), 300_000);
  let out = "";
  let err = "";
  child.stdout.on("data", (d) => (out += d));
  child.stderr.on("data", (d) => (err += d));
  const [code, signal] = await new Promise<[number | null, string | null]>((done) => child.on("close", (c, s) => done([c, s])));
  clearTimeout(limit);
  if (code !== 0) throw new Error(`${argv.slice(0, 4).join(" ")}: exit ${code ?? signal}: ${err.slice(-2000)}`);
  return out;
};

let failed = false;
const seen = new Set<string>();

const compare = async (h: Home, seed: number) => {
  const env = {
    PATH: `${h.shims}:${tools}`,
    HOME: h.home,
    TMPDIR: h.userTmp,
    XDG_CONFIG_HOME: join(h.home, ".config"),
    XDG_STATE_HOME: join(h.root, "state"),
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: "/dev/null",
    LC_ALL: "en_US.UTF-8",
  };
  const mine = join(h.root, "reclaim");
  copyFileSync(bin, mine);
  chmodSync(mine, 0o755);
  // CoreFoundation reads one file of the real home in every program: the text encoding.
  const profile = join(h.root, "closed.sb");
  writeFileSync(profile, '(version 1)\n(allow default)\n(deny file-read-data (subpath "/Users") (subpath "/private/tmp") (with send-signal SIGKILL))\n(allow file-read-data (regex #"^/Users/[^/]+/\\.CFUserTextEncoding$"))\n(deny network*)\n' + noSignals);

  const before = listing(h.root);
  const report = JSON.parse(await run(["/usr/bin/sandbox-exec", "-f", profile, mine, "survey", "--json"], env, h.root)) as { items: Record<string, unknown>[]; refused: unknown[]; problems: string[]; freeBytes: number; totalBytes: number };
  const after = listing(h.root);
  const changed = [...after].filter(([p, s]) => before.get(p) !== s && !p.startsWith(join(h.root, "state"))).map(([p]) => p);
  const gone = [...before.keys()].filter((p) => !after.has(p));
  if (changed.length + gone.length > 0) {
    failed = true;
    console.log(`FAIL seed ${seed}: the survey changed ${[...changed, ...gone].slice(0, 5).join(", ")}`);
  }
  // The skill finds bun on its PATH, for its own scripts. Its own runs must not
  // change the home either: `git status` writes the index it refreshed, and Bun
  // keeps a cache of what it compiled.
  symlinkSync(process.execPath, join(h.shims, "bun"));
  const theirs = JSON.parse(await run([process.execPath, "--preload", join(import.meta.dir, "shared-tmp.ts"), script, "--json"], { ...env, PATH: [h.shims, bare, "/usr/bin", "/bin", "/usr/sbin", "/sbin"].join(delimiter), PARITY_TMP: h.tmp, GIT_OPTIONAL_LOCKS: "0", BUN_RUNTIME_TRANSPILER_CACHE_PATH: "0" }, h.root)) as { items: Theirs[]; freeBytes: number; sizeBytes: number };

  const ours = new Map<string, Row>();
  for (const raw of report.items as unknown as Mine[]) {
    if (raw.kind !== "trees") continue;
    const paths = [...raw.paths].sort(collator);
    const key = keyOf(raw.tier, raw.category, paths, raw.what);
    ours.set(key, { key, tier: raw.tier, category: raw.category, paths, own: raw.own, du: raw.allocated, idle: raw.idleDays, busy: raw.busy !== "" });
  }
  const skills = new Map<string, Row>();
  for (const t of theirs.items) {
    const paths = [...t.paths].sort(collator);
    const key = keyOf(tierNames[t.tier]!, t.category, paths, t.what);
    skills.set(key, { key, tier: tierNames[t.tier]!, category: t.category, paths, own: Math.round(t.bytes), du: Math.round(t.duBytes ?? t.bytes), idle: t.idleDays ?? -1, busy: t.busy !== undefined });
  }

  let agree = 0;
  let declared = 0;
  const show = (s: string) => s.replaceAll(h.root, "<root>");
  const differ = (key: string, field: string, detail: string) => {
    const known = DIFFERENCES.find((d) => d.of(key) && d.fields.includes(field));
    if (known) {
      seen.add(known.name);
      declared++;
    } else {
      failed = true;
      console.log(`FAIL seed ${seed}: ${show(key)}: ${field} ${show(detail)}`);
    }
    return true;
  };
  for (const key of new Set([...ours.keys(), ...skills.keys()])) {
    const a = ours.get(key);
    const b = skills.get(key);
    if (!a || !b) {
      differ(key, a ? "only reclaim lists it" : "only the skill lists it", JSON.stringify(a ?? b));
      continue;
    }
    // The skill reads what its image counter prints, gigabytes with two decimals.
    const loose = key.startsWith("agent leftovers|regenerable|Images");
    const near = (x: number, y: number) => (loose ? Math.abs(x - y) <= 5_000_000 : x === y);
    const wrong = [
      a.paths.join("\n") !== b.paths.join("\n") && differ(key, "paths", `${a.paths.length} against ${b.paths.length}`),
      !near(a.own, b.own) && differ(key, "own", `${a.own} against ${b.own}`),
      !near(a.du, b.du) && differ(key, "du", `${a.du} against ${b.du}`),
      a.idle !== b.idle && differ(key, "idle", `${a.idle} against ${b.idle}`),
      a.busy !== b.busy && differ(key, "busy", `${a.busy} against ${b.busy}`),
    ].some(Boolean);
    if (!wrong) agree++;
  }
  if (report.freeBytes !== theirs.freeBytes || report.totalBytes !== theirs.sizeBytes) differ("volume", "free and total bytes", `${report.freeBytes} ${report.totalBytes}`);
  const categories = new Set([...skills.values()].map((r) => r.category));
  console.log(`parity: seed ${seed}: ${ours.size} items of reclaim, ${skills.size} of the skill, ${agree} agree in every field, ${declared} declared differences; ${categories.size} categories; ${before.size} paths unchanged`);
};

const under = realpathSync(process.env.PARITY_DIR ?? tmpdir());
mkdirSync(under, { recursive: true });
for (const seed of seeds) {
  const root = mkdtempSync(join(under, `reclaim-parity-${seed}-`));
  const mine: ChildProcess[] = [];
  let home: Home | undefined;
  try {
    home = plant(root, seed);
    for (const f of home.held) mine.push(spawn("/bin/bash", ["-c", 'exec 3<"$1"; exec sleep 900', "hold", f], { cwd: root, stdio: "ignore" }));
    for (const d of home.worksIn) mine.push(spawn("/bin/sleep", ["900"], { cwd: d, stdio: "ignore" }));
    // A Turborepo at work, as its command line says.
    mine.push(spawn("/bin/bash", ["-c", 'exec -a "turbo run build" sleep 900'], { cwd: root, stdio: "ignore" }));
    await Bun.sleep(500);
    await compare(home, seed);
  } finally {
    for (const p of mine) p.kill("SIGTERM");
    for (const c of home?.closed ?? []) chmodSync(c, 0o755);
    if (!args.includes("--keep")) rmSync(root, { recursive: true, force: true });
    else console.log(`parity: kept ${root}`);
  }
}
for (const d of DIFFERENCES)
  if (!seen.has(d.name)) {
    failed = true;
    console.log(`FAIL the declared difference ${d.name} was not seen: drop it from DIFFERENCES`);
  }
if (failed) process.exit(1);
console.log(`parity: ok, ${DIFFERENCES.length} declared differences, each seen`);
