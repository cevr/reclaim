// The unattended run on real folders, in homes this script makes below tmp/ and
// removes: generated homes under generated configs, each path that goes foretold
// here from the config's own words and every other one the same byte for byte;
// configs that are refused; two tends at once; a tend killed (SIGKILL) at 20
// points; the idle run, which reads no folder of the home; and the install with
// stand-ins for launchctl and systemctl. No program of the host but git and the
// system's own few is reached.
//
// On a Mac with RECLAIM_GUARD, the shell script this run replaces is run beside
// it on a tree made alike, in a sandbox that lets it write nowhere else.
//
//	bun scripts/tend-live.ts [reclaim-binary]
import { createHash } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, realpathSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { programs } from "./programs.ts";

const bin = resolve(process.argv[2] ?? join(import.meta.dir, "..", "bin", "reclaim"));
const mac = process.platform === "darwin";
const [MINUTE, HOUR, DAY] = [60_000, 3_600_000, 86_400_000];
mkdirSync(join(import.meta.dir, "..", "tmp"), { recursive: true });
const base = realpathSync(mkdtempSync(join(import.meta.dir, "..", "tmp", "tend-")));

let failed = 0;
const check = (ok: boolean, what: string) => {
  if (!ok) (failed++, console.log(`FAIL ${what}`));
  return ok;
};

const random = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
};

type Place = { root: string; home: string; bins: string; env: Record<string, string> };

/** A stand-in for a program, checked to run before anything can look past it for the real one. */
const standIn = (bins: string, name: string, body: string) => {
  const path = join(bins, name);
  writeFileSync(path, `#!/bin/sh
[ "$1" = stand-in ] && exit 42
${body}
`);
  chmodSync(path, 0o755);
  if (spawnSync(path, ["stand-in"], { env: {} }).status !== 42) throw new Error(`the stand-in for ${name} does not run`);
};

const place = (name: string): Place => {
  const root = join(base, name);
  const home = join(root, "home");
  const bins = join(root, "bins");
  for (const d of [bins, join(home, "T"), join(home, ".config/reclaim")]) mkdirSync(d, { recursive: true });
  const p: Place = { root, home, bins, env: { PATH: `${bins}:${programs(root)}`, HOME: home, TMPDIR: join(home, "T"), XDG_CONFIG_HOME: join(home, ".config"), XDG_STATE_HOME: join(root, "state"), RAN: join(root, "ran") } };
  // Go's own clean: the 256 folders, and no other file. The tool gives it the owner's whole environment.
  standIn(bins, "go", `[ "$*" = "env GOCACHE" ] && echo "$HOME/Library/Caches/go-build" && exit 0
[ "$*" = "clean -cache" ] || exit 9
exec /bin/rm -rf "\${HOME:?}"/Library/Caches/go-build/[0-9a-f][0-9a-f]`);
  for (const n of ["work", "rift", "xcrun", "docker", "launchctl", "systemctl"]) standIn(bins, n, 'echo "${0##*/} $*" >> "$RAN"; exit 0');
  return p;
};

const put = (path: string, data: string | Uint8Array, at: number) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, data);
  utimesSync(path, at / 1000, at / 1000);
};

/** Each path below dir: its kind, mode, inode and text, and a file's time (a folder's moves with what goes from it). */
const listing = (dir: string, out = new Map<string, string>()) => {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    const s = lstatSync(path, { bigint: true });
    const text = s.isFile() ? `${s.mtimeNs} ${createHash("sha256").update(readFileSync(path)).digest("hex")}` : s.isSymbolicLink() ? readlinkSync(path) : "folder";
    out.set(path, `${s.mode} ${s.ino} ${text}`);
    if (s.isDirectory()) listing(path, out);
  }
  return out;
};

const git = (p: Place, dir: string, ...args: string[]) => {
  const r = spawnSync("/usr/bin/git", ["-c", "user.name=u", "-c", "user.email=u@example.com", "-c", "init.defaultBranch=main", "-C", dir, ...args], { encoding: "utf8", env: { PATH: "/usr/bin:/bin", HOME: p.home, GIT_CONFIG_NOSYSTEM: "1" } });
  if (r.status !== 0) throw new Error(`git ${args[0]}: ${r.stderr}`);
  return r.stdout.trim();
};

const backdate = (dir: string, at: number) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (lstatSync(p).isDirectory()) backdate(p, at);
    else if (!lstatSync(p).isSymbolicLink()) utimesSync(p, at / 1000, at / 1000);
  }
  utimesSync(dir, at / 1000, at / 1000);
};

const goRule = mac ? "go-cache" : "go-build";
/** What a home holds that a rule may take, as this script foretells it. */
type Made = { goOld: string[]; goRoot: string; irOld: string[]; gocaches: string[]; temps: string[]; rows: string[]; stale: string[]; busy: string };

const make = (p: Place, seed: number, heavy: boolean): Made => {
  const next = random(seed);
  const pick = (n: number) => Math.floor(next() * n);
  const now = Date.now();
  const caches = join(p.home, mac ? "Library/Caches" : ".cache");
  const goRoot = join(caches, "go-build");
  const made: Made = { goOld: [], goRoot, irOld: [], gocaches: [], temps: [], rows: [], stale: [], busy: "" };
  for (let i = 0; i < 256; i++) mkdirSync(join(goRoot, i.toString(16).padStart(2, "0")), { recursive: true });
  put(join(goRoot, "README"), "a Go build cache\n", now - DAY);
  put(join(goRoot, "trim.txt"), "1", now - DAY);
  put(join(goRoot, "00/notes"), "no entry of go's", now - 9 * DAY);
  for (let i = 0; i < 40 + pick(40); i++) {
    const f = join(goRoot, pick(256).toString(16).padStart(2, "0"), `${i}-${pick(2) ? "a" : "d"}`);
    const old = pick(2) === 0;
    put(f, "x".repeat(1 + pick(9000)), now - (old ? 25 * MINUTE + pick(9 * DAY) : pick(10 * MINUTE)));
    if (old) made.goOld.push(f);
  }
  // A Mac's survey lists a whole cache from 50 MiB on.
  if (heavy) put(join(goRoot, "ff/big-d"), Buffer.alloc(51 << 20, "z"), now);
  for (let t = 0; t < 2; t++) {
    const work = join(caches, `ergo/toolchain/go${t}/views/v${pick(9)}/work`);
    put(join(work, `gocache-${t}/0a/x-d`), "x".repeat(5000), now);
    made.gocaches.push(join(work, `gocache-${t}`));
    for (let i = 0; i < 6; i++) {
      const old = pick(2) === 0;
      const f = join(work, `k${i % 2}/ir/p${pick(3)}/f${i}.go`);
      put(f, "x".repeat(1 + pick(9000)), now - (old ? 3 * DAY + pick(DAY) : pick(DAY)));
      if (old) made.irOld.push(f);
    }
    put(join(work, "k0/src/main.go"), "kept", now - 9 * DAY);
  }
  const temp = (name: string, file: string, at: number) => {
    const dir = join(p.home, "T", name);
    put(join(dir, file), "x".repeat(1 + pick(9000)), at);
    utimesSync(dir, at / 1000, at / 1000);
    return dir;
  };
  for (let i = 0; i < 6; i++) {
    const old = pick(2) === 0;
    const dir = temp(`${pick(2) ? "go-build" : "ergo-"}${i}`, "b/out.o", now - (old ? HOUR + pick(DAY) : pick(30 * MINUTE)));
    if (old) made.temps.push(dir);
  }
  temp("go-build-with-a-key", "id_rsa", now - DAY);
  temp("ergo-with-a-checkout", ".git/HEAD", now - DAY);
  temp("mine", "notes.md", now - 90 * DAY);
  made.busy = temp("go-build-in-use", "b/out.o", now - DAY);
  if (mac) mkdirSync(join(p.home, ".Trash"));
  put(join(p.home, ".ssh/id_ed25519"), "key", now - 90 * DAY);
  put(join(p.home, "Documents/a.txt"), "mine", now - 90 * DAY);
  if (mac && heavy) {
    put(join(p.home, "shared/left/big"), Buffer.alloc(51 << 20, "y"), now - 30 * DAY);
    utimesSync(join(p.home, "shared/left"), (now - 30 * DAY) / 1000, (now - 30 * DAY) / 1000);
    made.stale.push(join(p.home, "shared/left"));
  }
  // Clones: 0 finished, 1 with a change, 2 with a commit of its own, 3 written to lately, 4 with a key git ignores, 5 with a stash.
  for (let i = 0; i < 6; i++) {
    const dir = join(p.home, `rows/r${i}`);
    put(join(dir, "a.go"), `package a${seed}`, now);
    put(join(dir, ".gitignore"), ".env\nout/\n", now);
    put(join(dir, ".env.example"), "tracked", now);
    git(p, dir, "init", "-q");
    git(p, dir, "add", "-A");
    git(p, dir, "commit", "-q", "-m", "one");
    git(p, dir, "update-ref", "refs/remotes/origin/main", "HEAD");
    put(join(dir, "out/b"), "built", now);
    if (i === 1) put(join(dir, "new.go"), "new", now);
    if (i === 2) (put(join(dir, "a.go"), "more", now), git(p, dir, "commit", "-q", "-a", "-m", "two"));
    if (i === 4) put(join(dir, ".env"), "KEY", now);
    if (i === 5) (put(join(dir, "a.go"), "stashed", now), git(p, dir, "stash", "-q"));
    put(join(p.home, `rows/scratch-r${i}/log`), "log", now);
    for (const d of [dir, join(p.home, `rows/scratch-r${i}`)]) backdate(d, now - 5 * DAY);
    if (i === 3) utimesSync(join(p.home, "rows/scratch-r3/log"), now / 1000, now / 1000);
    if (i === 0) made.rows.push(dir, join(p.home, "rows/scratch-r0"));
  }
  return made;
};

const HUGE = 1_000_000;
const config = (p: Place, lines: string[]) => writeFileSync(join(p.home, ".config/reclaim/config"), [...(mac ? [`tmp ${join(p.home, "shared")}`] : []), "clones 3 ~/rows", ...lines, ""].join("\n"));
/** The thresholds that make a volume of any size roomy, low or short. */
const levels: Record<string, string[]> = { roomy: ["tend trim under 1", "tend clear under 1"], low: [`tend trim under ${HUGE}`, "tend clear under 1"], short: [`tend trim under ${HUGE}`, `tend clear under ${HUGE}`] };

const tend = (p: Place, ...args: string[]) => {
  const r = spawnSync(bin, ["tend", ...args], { cwd: p.root, encoding: "utf8", env: p.env, timeout: 120_000 });
  return { status: r.status, out: r.stdout, err: r.stderr };
};

/** What the config's words take of made, by this script's own reading of them. */
const foretold = (made: Made, level: string, says: Record<string, string>) => {
  const takes = (rule: string, tier: string, usual: boolean) => {
    const w = says[rule] ?? (tier === "" ? undefined : says[tier]);
    return w === undefined ? usual : w === "always" || w === `under ${HUGE}`;
  };
  const gone: string[] = [];
  if (takes(goRule, "regenerable", level !== "roomy")) {
    if (level !== "short") gone.push(...made.goOld);
    else if (mac) gone.push(...readdirSync(made.goRoot).filter((n) => n.length === 2).map((n) => join(made.goRoot, n)));
    else gone.push(...readdirSync(made.goRoot).map((n) => join(made.goRoot, n)));
  }
  if (takes("ergo-cache", "regenerable", level !== "roomy")) gone.push(...made.irOld, ...(level === "short" ? made.gocaches : []));
  if (takes("build-temp", "regenerable", level === "short")) gone.push(...made.temps, ...(mac ? [] : [made.busy]));
  if (takes("row-clone", "costly", false)) gone.push(...made.rows);
  if (takes("stale-temp", "", false)) gone.push(...made.stale);
  return gone;
};

/** Says what differs from before less gone; the Trash may hold what went there. */
const differs = (p: Place, before: Map<string, string>, gone: string[]) => {
  const after = listing(p.home);
  const went = (path: string) => gone.some((g) => path === g || path.startsWith(g + "/"));
  const out: string[] = [];
  for (const [path, was] of before) if (went(path) ? after.has(path) : after.get(path) !== was) out.push(`${went(path) ? "stayed" : after.has(path) ? "changed" : "went"} ${path.slice(p.home.length)}`);
  for (const path of after.keys()) if (!before.has(path) && !path.startsWith(join(p.home, ".Trash"))) out.push(`new ${path.slice(p.home.length)}`);
  return out;
};

const configs = (seed: number) => {
  const next = random(seed * 7919);
  const any = <T>(xs: T[]) => xs[Math.floor(next() * xs.length)]!;
  let [taken, runs] = [0, 0];
  for (let i = 0; i < 7; i++) {
    const p = place(`home-${seed}-${i}`);
    const made = make(p, seed * 100 + i, true);
    // The first three are the default config at each level.
    const level = i < 3 ? ["roomy", "low", "short"][i]! : any(["roomy", "low", "short"]);
    const says: Record<string, string> = {};
    if (i >= 3) for (const rule of [goRule, "ergo-cache", "build-temp", "row-clone", "stale-temp", "regenerable", ...(mac ? ["costly"] : [])]) if (next() < 0.5) says[rule] = any(["never", "always", `under ${HUGE}`, "under 1"]);
    // On Linux the costly tier has rules for every other folder of a cache and of the temp folder, which none of these are.
    config(p, [...levels[level]!, ...Object.entries(says).map(([k, v]) => `tend ${k} ${v}`)]);
    const sleeper = spawn("/bin/sleep", ["300"], { cwd: made.busy, stdio: "ignore" });
    try {
      const before = listing(p.home);
      const gone = foretold(made, level, says);
      const what = `seed ${seed}, home ${i}, ${level}, ${JSON.stringify(says)}`;
      const dry = tend(p, "--dry-run", "--json", "--receipt", join(p.root, "dry.json"));
      check(dry.status === 0 && differs(p, before, []).length === 0 && !existsSync(join(p.root, "state/reclaim/tend/last.json")), `${what}: a dry run changes nothing: exit ${dry.status} ${dry.err} ${differs(p, before, []).slice(0, 5)}`);
      const r = tend(p, "--json");
      if (!check(r.status === 0, `${what}: exit ${r.status}: ${r.err}${r.out}`)) continue;
      const wrong = differs(p, before, gone);
      check(wrong.length === 0, `${what}: ${wrong.length} paths not as foretold: ${wrong.slice(0, 8).join(", ")}\n${r.out}`);
      const receipt = JSON.parse(r.out);
      const said = JSON.parse(readFileSync(join(p.root, "state/reclaim/tend/last.json"), "utf8"));
      check(JSON.stringify(receipt) === JSON.stringify(said) && receipt.failed === "", `${what}: the receipt left is the one said`);
      check(!gone.includes(made.stale[0] ?? "") || existsSync(join(p.home, ".Trash/left/big")), `${what}: the owner's own files are in the Trash`);
      const ids = (x: { applied: { results: { id: string }[] } }) => x.applied.results.map((it) => it.id).toString();
      check(ids(JSON.parse(readFileSync(join(p.root, "dry.json"), "utf8"))) === ids(receipt), `${what}: the dry run names the same items`);
      if (existsSync(p.env.RAN!)) check(false, `${what}: it ran ${readFileSync(p.env.RAN!, "utf8")}`);
      taken += gone.length;
      runs++;
    } finally {
      sleeper.kill("SIGTERM");
      rmSync(p.root, { recursive: true, force: true });
    }
  }
  console.log(`tend: seed ${seed}: ${runs} homes, ${taken} paths went as foretold, every other the same byte for byte`);
};

const refused = () => {
  const p = place("refused");
  make(p, 1, false);
  const bad = ["tend no-such-rule always", "tend go-build under -1", "tend go-build under 0", "tend user-data always", "tend * always", "tend user-data under 5", "tend trim under 5\ntend clear under 9", "tend trash always"];
  for (const line of bad) {
    config(p, [line]);
    const before = listing(p.home);
    const r = tend(p, "--json");
    check(r.status === 2 && JSON.parse(r.out).error === "BadConfig" && differs(p, before, []).length === 0 && !existsSync(join(p.root, "state")), `refused: ${line}: exit ${r.status} ${r.out}`);
  }
  rmSync(p.root, { recursive: true, force: true });
  console.log(`tend: ${bad.length} bad configs refused typed, nothing run`);
};

const together = async () => {
  const p = place("together");
  const made = make(p, 2, false);
  config(p, [...levels.low!, "tend row-clone always"]);
  // The first tend waits in git for as long as the file hold is there.
  writeFileSync(join(p.root, "hold"), "");
  standIn(p.bins, "git", `: > "${p.root}/asked"
while [ -e "${p.root}/hold" ]; do /bin/sleep 0.05; done
exec /usr/bin/git "$@"`);
  const first = spawn(bin, ["tend", "--json"], { cwd: p.root, env: p.env, stdio: "ignore" });
  const ended = new Promise<number | null>((done) => first.on("exit", (code) => done(code)));
  for (let i = 0; i < 400 && !existsSync(join(p.root, "asked")); i++) await Bun.sleep(25);
  const before = listing(p.home);
  const second = tend(p, "--json");
  check(second.status === 3 && JSON.parse(second.out).error === "TendRunning" && differs(p, before, []).length === 0, `together: the second: exit ${second.status} ${second.out}`);
  rmSync(join(p.root, "hold"));
  const code = await ended;
  const wrong = differs(p, before, foretold(made, "low", { "row-clone": "always" }));
  check(code === 0 && wrong.length === 0, `together: the first: exit ${code}: ${wrong.slice(0, 5)}`);
  rmSync(p.root, { recursive: true, force: true });
  console.log("tend: two at once: one runs, the other refuses typed");
};

const killed = async () => {
  let took = 0;
  let cut = 0;
  for (let i = 0; i <= 20; i++) {
    const p = place(`killed-${i}`);
    const made = make(p, 3, false);
    const says = { "row-clone": "always", "build-temp": "always" };
    config(p, [...levels.low!, ...Object.entries(says).map(([k, v]) => `tend ${k} ${v}`)]);
    const sleeper = spawn("/bin/sleep", ["300"], { cwd: made.busy, stdio: "ignore" });
    const before = listing(p.home);
    const gone = foretold(made, "low", says);
    const from = performance.now();
    if (i > 0) {
      const one = spawn(bin, ["tend"], { cwd: p.root, env: p.env, stdio: "ignore" });
      const ended = new Promise<string | null>((done) => one.on("exit", (_, signal) => done(signal)));
      setTimeout(() => one.kill("SIGKILL"), (took * i) / 21);
      if ((await ended) === "SIGKILL") cut++;
      const early = differs(p, before, gone).filter((l) => !l.startsWith("stayed"));
      check(early.length === 0, `killed at ${i}: ${early.slice(0, 5)}`);
    }
    const r = tend(p);
    if (i === 0) took = performance.now() - from;
    // A clone cut half away is a clone no more: git cannot answer for it, so it stays for its owner.
    const half = i > 0 && !existsSync(join(made.rows[0]!, ".git/HEAD"));
    const wrong = differs(p, before, gone).filter((l) => !(half && l.startsWith("stayed /rows/")));
    check(r.status === 0 && wrong.length === 0, `the tend after a kill at ${i}: exit ${r.status} ${r.err}: ${wrong.slice(0, 5)}`);
    sleeper.kill("SIGTERM");
    rmSync(p.root, { recursive: true, force: true });
  }
  check(cut >= 12, `killed: only ${cut} of 20 were cut`);
  console.log(`tend: killed at 20 points of ${took.toFixed(0)} ms (${cut} before its end): the next one runs and ends the work`);
};

const idle = () => {
  const p = place("idle");
  make(p, 4, false);
  config(p, levels.roomy!);
  const before = listing(p.home);
  const spent: [number, number][] = [];
  for (let i = 0; i < 20; i++) {
    const from = performance.now();
    const r = Bun.spawnSync([bin, "tend"], { cwd: p.root, env: p.env });
    spent.push([performance.now() - from, Number(r.resourceUsage!.cpuTime.total) / 1000]);
    check(r.exitCode === 0 && r.stdout.toString().includes("nothing to take"), `idle: exit ${r.exitCode} ${r.stderr}`);
  }
  check(differs(p, before, []).length === 0, "idle: the home is as it was");
  const median = (k: 0 | 1) => spent.map((s) => s[k]).toSorted((a, b) => a - b)[10]!.toFixed(1);
  let proof = "";
  if (mac) {
    // A read of any folder below the home ends the program, as the run under pressure shows.
    const profile = join(p.root, "no-folders.sb");
    writeFileSync(profile, `(version 1)
(allow default)
(deny file-read-data (with send-signal SIGKILL) (require-all (subpath ${JSON.stringify(p.home)}) (vnode-type DIRECTORY)))
`);
    const closed = () => spawnSync("/usr/bin/sandbox-exec", ["-f", profile, bin, "tend"], { cwd: p.root, encoding: "utf8", env: p.env });
    const quiet = closed();
    check(quiet.status === 0, `idle: with no folder to read: ${quiet.status} ${quiet.signal} ${quiet.stderr}`);
    config(p, levels.low!);
    const loud = closed();
    check(loud.status !== 0, "idle: the guard that ends a tend at its first folder does not end one that surveys");
    proof = ", no folder of the home read";
  }
  rmSync(p.root, { recursive: true, force: true });
  console.log(`tend: idle: ${median(0)} ms, ${median(1)} ms of processor (median of 20)${proof}`);
};

/** The shell job this replaces, on a tree made alike, at both of its levels: what goes is the same but for what is declared here. */
const guard = async (script: string) => {
  const text = readFileSync(script, "utf8");
  for (const seed of [42, 7])
    for (const [free, level] of [[20, "low"], [8, "short"]] as const) {
      const both: { p: Place; made: Made; gone: string[]; ran: string }[] = [];
      for (const who of ["guard", "tend"]) {
        const p = place(`${who}-${seed}-${level}`);
        const made = make(p, seed, true);
        config(p, []);
        // Both read the free space from this df: -g in GiB for the shell, -Pk in KiB for tend.
        standIn(p.bins, "df", `f=${free}\n[ "$1" = -g ] || f=$((f * 1048576))\nprintf 'Filesystem blocks Used Available Capacity Mounted on\\n/dev/made 900 1 %s 9%% /\\n' $f`);
        // The folders whose workspaces it collects are the owner's: the script says which.
        for (const m of text.matchAll(/"\$HOME\/(Developer\/[^"]+)"/g)) mkdirSync(join(p.home, m[1]!), { recursive: true });
        const sleeper = spawn("/bin/sleep", ["300"], { cwd: made.busy, stdio: "ignore" });
        const before = listing(p.home);
        if (who === "tend") {
          const r = tend(p);
          check(r.status === 0, `guard: tend: exit ${r.status} ${r.err}`);
        } else {
          const profile = join(p.root, "closed.sb");
          writeFileSync(profile, `(version 1)\n(allow default)\n(deny network*)\n(deny file-write*)\n(allow file-write* (subpath ${JSON.stringify(p.root)}) (literal "/dev/null"))\n`);
          const job = spawn("/usr/bin/sandbox-exec", ["-f", profile, "/bin/sh", script], { cwd: p.root, env: { ...p.env, PATH: `${p.bins}:/usr/bin:/bin` }, detached: true, stdio: ["ignore", "pipe", "ignore"] });
          await new Promise<void>((done) => {
            let said = "";
            job.stdout.setEncoding("utf8").on("data", (d: string) => (said += d).includes("free now") && done());
            job.on("exit", () => done());
          });
          if (job.exitCode === null) process.kill(-job.pid!, "SIGKILL");
        }
        sleeper.kill("SIGTERM");
        const after = listing(p.home);
        const gone = [...before.keys()].filter((f) => !after.has(f)).map((f) => f.slice(p.home.length + 1));
        check([...before].every(([f, was]) => !after.has(f) || after.get(f) === was), `guard: ${who}, seed ${seed}, ${level}: nothing changed in place`);
        both.push({ p, made, gone, ran: existsSync(p.env.RAN!) ? readFileSync(p.env.RAN!, "utf8") : "" });
      }
      const [shell, ours] = both as [(typeof both)[0], (typeof both)[0]];
      const only = (a: string[], b: string[]) => a.filter((f) => !b.includes(f)).toSorted();
      const [kept, more] = [only(shell.gone, ours.gone), only(ours.gone, shell.gone)];
      const old = ours.made.irOld.map((f) => f.slice(ours.p.home.length + 1)).toSorted();
      const protects = ["T/go-build-with-a-key", "T/ergo-with-a-checkout", "T/go-build-in-use"];
      // Declared: the shell takes every old file of the cache, tend go's entries alone; the shell takes a temp folder that
      // holds a key, a checkout or a process, tend none of them; under the second level tend still trims the copies by
      // age; and the workspaces' trash is the owner's own, taken only when the config names it.
      const keptRight = level === "low" ? kept.toString() === "Library/Caches/go-build/00/notes" : protects.every((d) => kept.includes(d)) && kept.every((f) => protects.some((d) => f === d || f.startsWith(d + "/")));
      check(keptRight, `guard: seed ${seed}, ${level}: only the shell took ${kept.slice(0, 8)}`);
      check(more.toString() === (level === "low" ? "" : old.toString()), `guard: seed ${seed}, ${level}: only tend took ${more.slice(0, 8)}`);
      check(ours.ran === "" && (shell.ran === "") === (level === "low"), `guard: work: ${shell.ran} ${ours.ran}`);
      console.log(`tend: beside the shell guard: seed ${seed}, ${free} GiB free: ${shell.gone.length - kept.length} paths gone in both, ${kept.length} the shell's alone and ${more.length} tend's alone, each declared`);
      for (const { p } of both) rmSync(p.root, { recursive: true, force: true });
    }
};

/** A workspace tool's own trash goes by the tool, and only once the config names its rule. */
const workspaces = () => {
  const p = place("workspaces");
  put(join(p.home, "Developer/.work/app/.work-trash/w/big"), Buffer.alloc(51 << 20, "w"), Date.now() - 9 * DAY);
  put(join(p.home, "Developer/.work/app/.registry"), "{}", Date.now());
  put(join(p.home, "Developer/app/.git/HEAD"), "ref: refs/heads/main\n", Date.now());
  for (const [lines, want] of [[["tend regenerable never"], ""], [["tend regenerable never", "tend work-trash always"], "work gc -older 24h\n"]] as const) {
    config(p, [...levels.short!, ...lines]);
    const before = listing(p.home);
    const r = tend(p, "--json");
    const ran = existsSync(p.env.RAN!) ? readFileSync(p.env.RAN!, "utf8") : "";
    check(r.status === 0 && ran === want && differs(p, before, []).length === 0, `workspaces: ${lines}: exit ${r.status}, ran ${ran} ${r.out}`);
  }
  rmSync(p.root, { recursive: true, force: true });
  console.log("tend: a workspace tool's trash goes by the tool's own command, once the config names it");
};

const installs = () => {
  const p = place("installs");
  config(p, ["tend every 300"]);
  const before = listing(p.home);
  const log = join(p.root, "state/reclaim/tend/tend.log");
  const status = () => JSON.parse(tend(p, "--status", "--json").out);
  // The stand-ins say yes to everything: that the files are not there is what it says.
  check(status().installed === false && status().lastRun === 0, "status before");
  const on = tend(p, "--install", "--json");
  check(on.status === 0 && JSON.parse(on.out).installed === true && JSON.parse(on.out).every === 300, `install: ${on.status} ${on.err}`);
  const files = mac ? ["Library/LaunchAgents/com.github.cevr.reclaim.tend.plist"] : [".config/systemd/user/reclaim-tend.service", ".config/systemd/user/reclaim-tend.timer"];
  const text = files.map((f) => readFileSync(join(p.home, f), "utf8")).join("");
  check([bin, log, p.env.PATH!, mac ? "<integer>300</integer>" : "OnUnitInactiveSec=300"].every((w) => text.includes(w)), "the files name the binary, the log, PATH and the seconds");
  if (mac) check(spawnSync("/usr/bin/plutil", ["-lint", join(p.home, files[0]!)]).status === 0, "the agent's file is a property list");
  writeFileSync(log, "x".repeat((1 << 20) + 1));
  check(tend(p).status === 0 && !existsSync(log) && lstatSync(log + ".1").size === (1 << 20) + 1, "a log past 1 MiB is set aside");
  check(status().lastRun > 0 && status().receipt.endsWith("tend/last.json"), "status after a run");
  check(tend(p, "--uninstall").status === 0 && status().installed === false && files.every((f) => !existsSync(join(p.home, f))), "uninstall");
  const left = differs(p, before, []).filter((l) => l.startsWith("changed") || l.startsWith("went"));
  check(left.length === 0, `installs: ${left}`);
  const ran = readFileSync(p.env.RAN!, "utf8");
  check(mac ? /launchctl bootstrap gui\/\d+ /.test(ran) && ran.includes("launchctl bootout gui/") : ran.includes("systemctl --user enable --now reclaim-tend.timer"), `it asked: ${ran}`);
  rmSync(p.root, { recursive: true, force: true });
  console.log("tend: installed, its log set aside, and gone again, with stand-ins for the system's own");
};

try {
  for (const seed of [42, 7]) configs(seed);
  refused();
  await together();
  await killed();
  idle();
  installs();
  if (mac) workspaces();
  if (mac && process.env.RECLAIM_GUARD) await guard(resolve(process.env.RECLAIM_GUARD));
  else console.log("tend: beside the shell guard: not run: macOS, with RECLAIM_GUARD naming the script");
} finally {
  rmSync(base, { recursive: true, force: true });
}
if (failed > 0) process.exit(1);
console.log("tend: ok");
process.exit(0);
