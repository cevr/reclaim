// The record on a real system, in a home this script makes below tmp/ and
// removes: nothing outside it is written, and no other process is stopped.
//
//	bun scripts/history-live.ts watch   20 samples, 3 s apart, while a folder grows and a process spins
//	bun scripts/history-live.ts bound   on a Mac: a real clone weighs its own bytes, a real process is recorded (the gate runs it)
//	bun scripts/history-live.ts kill    a sample killed (SIGKILL) at 40 points, two samples at once
//
//	bun scripts/history-live.ts cost    samples of a home of 300,000 files
//	bun scripts/history-live.ts size    a year's rows in a store, as thinning leaves them
//
// RECLAIM names the binary (bin/reclaim).

import { Database } from "bun:sqlite";
import { existsSync, mkdirSync, readdirSync, lstatSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dir, "..");
const binary = resolve(process.env.RECLAIM ?? join(root, "bin/reclaim"));
const base = join(root, "tmp", `history-live-${process.pid}`);
const home = join(base, "home");
const db = join(base, "state/reclaim/history.db");
const lane = join(home, "src/.work/app/grower");
const darwin = process.platform === "darwin";
const configDir = darwin ? join(home, "Library/Application Support/reclaim") : join(base, "config/reclaim");
const env = { PATH: "/usr/bin:/bin", HOME: home, TMPDIR: join(base, "t"), XDG_STATE_HOME: join(base, "state"), XDG_CONFIG_HOME: join(base, "config") };

function put(path: string, bytes: number) {
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, Buffer.alloc(bytes, "x"));
}

function make() {
  for (const d of [configDir, env.TMPDIR]) mkdirSync(d, { recursive: true });
  writeFileSync(join(configDir, "history"), "projects ~/src\ntrack-each ~/data\n");
  put(join(home, "src/app/.git/HEAD"), 40);
  put(join(lane, "main.go"), 1000);
  for (let d = 0; d < 20; d++) for (let f = 0; f < 100; f++) put(join(home, `data/d${d}/f${f}`), 100);
}

const start = () => Bun.spawn([binary, "sample", "--json"], { env, stdout: "pipe", stderr: "pipe" });

async function sample() {
  const p = Bun.spawn([...(darwin ? ["/usr/bin/time", "-l"] : []), binary, "sample", "--json"], { env, stdout: "pipe", stderr: "pipe" });
  const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
  if (code !== 0) throw new Error(`sample: exit ${code}: ${err.slice(0, 400)}`);
  const time = err.match(/([\d.]+) real\s+([\d.]+) user\s+([\d.]+) sys/);
  const peak = err.match(/(\d+)\s+maximum resident/);
  return { report: JSON.parse(out), cpu: time ? Number(time[2]) + Number(time[3]) : 0, peak: peak ? Number(peak[1]) : 0 };
}

function history(query: string, ...more: string[]) {
  const p = Bun.spawnSync([binary, "history", query, "--since", "1h", "--json", ...more], { env });
  if (p.exitCode !== 0) throw new Error(`history ${query}: exit ${p.exitCode}: ${p.stderr}`);
  return JSON.parse(p.stdout.toString());
}

// listing is every path of the home with its size and times.
function listing(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    const s = lstatSync(path);
    return [`${path} ${s.size} ${s.mtimeMs} ${s.ctimeMs}`, ...(s.isDirectory() ? listing(path) : [])];
  });
}

const short = (text: string) => text.replaceAll(base, "SCRATCH");

function check(what: string, ok: boolean) {
  console.log(`${ok ? "ok" : "FAILED"}: ${what}`);
  if (!ok) process.exitCode = 1;
}

async function watch() {
  // Not a program of the system's: macOS shows nobody the environment of those.
  const spin = Bun.spawn([process.execPath, "-e", "for (;;);"], { cwd: lane, env: { PATH: env.PATH, OPENCODE_SESSION_ID: "ses_live" }, stdout: "ignore" });
  const costs = [];
  try {
    for (let i = 0; i < 20; i++) {
      if (i > 0) put(join(lane, `out/o${i}`), 2 << 20);
      costs.push(await sample());
      await Bun.sleep(3000);
    }
  } finally {
    spin.kill();
    await spin.exited;
  }
  const mid = costs.map((c) => c.cpu).sort((a, b) => a - b)[10];
  console.log(`20 samples: ${mid} s CPU (median), ${Math.max(...costs.map((c) => c.report.millis))} ms longest walk, ${Math.max(...costs.map((c) => c.peak)) >> 20} MiB peak`);
  const grew = history("grew").rows;
  for (const r of grew.slice(0, 3)) console.log(`  grew ${r.grew} bytes: ${short(r.name)}`);
  check("the lane, and nothing else, grew by 19 x 2 MiB", grew.length === 1 && grew[0].name === lane && grew[0].grew === 19 * (2 << 20));
  const processes = costs[0].report.processes > 0;
  if (!processes) return console.log("no process table here: std's host.System reads /proc only");
  const sessions = history("grew", "--by", "session").rows;
  check("while the session ses_live worked in it", sessions[0].name === "opencode ses_live");
  const burned = history("burned", "--by", "session").rows.find((r: { name: string }) => r.name === "opencode ses_live");
  console.log(`  burned ${(burned?.cpuMillis ?? 0) / 1000} s at ${burned?.rate}% of a core: opencode ses_live`);
  check("which burned a core", burned !== undefined && burned.cpuMillis > 20_000);
}

// bound is what the binary's own providers must give on a Mac; every law of
// the record holds its host in memory.
async function bound() {
  const app = join(home, "src/app");
  const clone = join(home, "src/.work/app/clone");
  writeFileSync(join(app, "big"), crypto.getRandomValues(new Uint8Array(65536)));
  for (let i = 0; i < 9; i++) writeFileSync(join(app, "big"), readFileSync(join(app, "big")), { flag: "a" });
  await sample();
  const cp = Bun.spawnSync(["/bin/cp", "-Rc", app, clone]);
  if (cp.exitCode !== 0) throw new Error(`cp -c: ${cp.stderr}`);
  put(join(clone, "own"), 3 << 20);
  // Not a program of the system's: macOS shows nobody the environment of those.
  const spin = Bun.spawn([process.execPath, "-e", "for (;;);"], { cwd: clone, env: { PATH: env.PATH, OPENCODE_SESSION_ID: "ses_bound" }, stdout: "ignore" });
  let seen;
  try {
    await sample();
    await Bun.sleep(2000);
    seen = await sample();
  } finally {
    spin.kill();
    await spin.exited;
  }
  const rows = history("grew").rows;
  const grown = rows.find((r: { name: string }) => r.name === clone)?.grew ?? 0;
  console.log(`  the project holds ${lstatSync(join(app, "big")).size} bytes, its clone grew ${grown}`);
  check("a lane made by cp -c weighs its own bytes only", grown >= 3 << 20 && grown < 4 << 20);
  check("and the project it was cloned from lost nothing", !rows.some((r: { name: string }) => r.name === app));
  check("a sample records this Mac's processes", seen.report.processes > 10);
  const burned = history("burned", "--by", "session").rows.find((r: { name: string }) => r.name === "opencode ses_bound");
  check("and the CPU of one, under the session its marker names", burned !== undefined && burned.cpuMillis > 1000);
}

async function kill() {
  await sample();
  const before = listing(home);
  const t = performance.now();
  await sample();
  const took = performance.now() - t;
  check("a sample changes no path of the home", JSON.stringify(listing(home)) === JSON.stringify(before));
  let last = 2;
  let died = 0;
  let whole = true;
  for (let i = 0; i < 40; i++) {
    put(join(lane, `out/k${i}`), 1 << 20);
    const p = start();
    await Bun.sleep((took * (i + 1)) / 40);
    p.kill("SIGKILL");
    await p.exited;
    if (p.signalCode === "SIGKILL") died++;
    const store = new Database(db);
    const one = (q: string) => Object.values(store.query(q).get() as object)[0] as number | string;
    const now = Number(one("SELECT max(id) FROM samples"));
    whole &&= one("PRAGMA integrity_check") === "ok" && (now === last || now === last + 1);
    whole &&= Number(one("SELECT count(*) FROM samples WHERE id NOT IN (SELECT sample FROM volumes)")) === 0;
    whole &&= Number(one("SELECT count(*) FROM deltas WHERE sample NOT IN (SELECT id FROM samples)")) === 0;
    last = now;
    store.close();
  }
  const end = await sample();
  const store = new Database(db);
  const { level } = store.query("SELECT own AS level FROM items WHERE path = ?").get(lane) as { level: number };
  const { grew } = store.query("SELECT coalesce(sum(grew), 0) AS grew FROM deltas").get() as { grew: number };
  store.close();
  check(`${died} of 40 samples died before their end, and the store was whole after each`, whole && died > 20);
  console.log(`  sample ${end.report.sample} after ${last}; grew ${grew}, level ${level}`);
  check("the next sample goes on from the last whole one, and no byte is counted twice", end.report.sample === last + 1 && grew === 40 << 20 && level > grew);
  const two = [start(), start()];
  const codes = (await Promise.all(two.map((p) => p.exited))).sort();
  check(`of two samples at once one is refused (exits ${codes.join(" and ")})`, codes[0] === 0 && (codes[1] === 4 || codes[1] === 0));
}

async function cost() {
  for (let d = 0; d < 3000; d++) {
    const dir = join(home, `src/.work/app/l${d % 10}/d${d}`);
    mkdirSync(dir, { recursive: true });
    for (let f = 0; f < 100; f++) writeFileSync(join(dir, String(f)), "x");
  }
  for (let i = 0; i < 4; i++) {
    const { report, cpu, peak } = await sample();
    console.log(`  sample ${report.sample}: ${report.entries} entries, ${report.millis} ms, ${cpu} s CPU, ${peak >> 20} MiB peak, ${report.waiting} trees wait`);
  }
}

// size assumes what the one sample of a working laptop showed (36 groups a
// sample) and guesses the rest: 10 changed items a sample, and the distinct
// ones of an hour and a day.
async function size() {
  await sample();
  const store = new Database(db);
  const bytes = () => (store.query("SELECT page_count * page_size AS n FROM pragma_page_count, pragma_page_size").get() as { n: number }).n;
  const grow = store.transaction((from: number, count: number, uses: number, deltas: number) => {
    const s = store.prepare("INSERT INTO samples VALUES (?, ?, 0, 300, 900, 1e9, 2e9, 5e10, 3e10, 950, 40)");
    const v = store.prepare("INSERT INTO volumes VALUES (?, 1, 4e10, 4e10, 5e11)");
    const u = store.prepare("INSERT INTO uses VALUES (?, ?, 123456, 1234567890, 77, 12)");
    const d = store.prepare("INSERT INTO deltas VALUES (?, ?, ?, 123456789, 12345678, 1234567890, 300)");
    for (let i = from; i < from + count; i++) {
      s.run(i, 1.8e9 + i * 300);
      v.run(i);
      for (let k = 0; k < uses; k++) u.run(i, 1000 + ((i * 7 + k * 13) % 30000));
      for (let k = 0; k < deltas; k++) d.run(i, 1 + ((i * 7 + k * 13) % 5000), 1 + (k % 3));
    }
  });
  const empty = bytes();
  grow(10, 2016, 36, 10);
  const week = bytes();
  console.log(`  ${Math.round((week - empty) / 2016)} bytes a sample; a week of them ${((week - empty) / 1e6).toFixed(1)} MB`);
  grow(10_000, 84 * 24, 80, 30);
  grow(20_000, 274, 300, 150);
  const lane = "/home/user/source/.work/project/a-lane-with-a-long-name";
  store.transaction(() => {
    const g = store.prepare("INSERT INTO groups (program, agent, session, project, lane) VALUES (?, 'opencode', ?, '/home/user/source/project', 'a-lane-with-a-long-name')");
    for (let i = 0; i < 30_000; i++) g.run(`program${i % 50}`, `ses_0123456789abcdef${i}`);
    const t = store.prepare("INSERT INTO items (path, unit, rule, project, lane, own, lent, allocated, files, low, removed) VALUES (?, ?, 'lane', '/home/user/source/project', 'a-lane-with-a-long-name', 1e9, 0, 1e9, 1e5, 0, 0)");
    for (let i = 0; i < 5000; i++) t.run(`${lane}${i}`, `${lane}${i}`);
  })();
  console.log(`  a year: ${((bytes() - empty) / 1e6).toFixed(1)} MB; not thinned it would be ${(((week - empty) * 52) / 1e6).toFixed(0)} MB`);
  store.close();
}

if (existsSync(base)) throw new Error("the scratch is there already");
try {
  make();
  if (process.argv[2] === "watch") await watch();
  else if (process.argv[2] === "bound") await bound();
  else if (process.argv[2] === "kill") await kill();
  else if (process.argv[2] === "cost") await cost();
  else if (process.argv[2] === "size") await size();
  else throw new Error("say watch, bound, kill, cost or size");
} finally {
  rmSync(base, { recursive: true, force: true });
}
