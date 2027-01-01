// The Law of the bench: exits 1 when a measured number is worse than its limit in budgets.json, or when
// a number follows the place of the checkout or its caller's environment (place.ts). bench/README.md.
//
//   bun bench/check.ts                 the Law. ERGO names the compiler; without it the pinned one is built
//     --only=COMMAND,...               these commands alone, and no place test
//   bun bench/check.ts --set=16        measures 16 series, every second one beside 12 busy processes, and
//                                      tightens budgets.json to them; it raises no limit
//     --quiet                          beside none, on a Mac whose owner asks for quiet
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { cpus } from "node:os";
import { join } from "node:path";
import { build, compiler, keepBusy, scratchFolder } from "./build.ts";
import { type Bench, bench, COUNTS, type Counts, least, type Row, RUNS } from "./measure.ts";
import { samePlace } from "./place.ts";

const HELD = ["instructions", "peak", "allocations", "allocated"] as const;
type Held = (typeof HELD)[number];
type Budget = { measured: number; limit: number };
type Budgets = { machine: string; bytes: number; commands: Record<string, Record<Held, Budget>> };
type Reading = Record<Held, number>;

const file = join(import.meta.dir, "budgets.json");
const option = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const only = option("only")?.split(",");
const machine = `${cpus()[0]!.model}, ${cpus().length} cores`;
const LOAD = 12;
/** How often a command over its limit is measured again, each time in a new world; its best series counts. */
const AGAIN = 4;

/** What 40 runs of a command and 10 of its counting build read, after two that warm the files. */
const series = async (b: Bench, name: string): Promise<Reading> => {
  const c = b.world().commands.find((x) => x.name === name)!;
  const rows: Row[] = [];
  for (let i = -2; i < RUNS; i++) {
    const row = await b.run(c);
    if (i >= 0) rows.push(row);
  }
  const counted: Row[] = [];
  for (let i = 0; i < COUNTS; i++) counted.push(await b.counts(c));
  const { instructions, peak } = least(rows) as Reading;
  const { allocations, allocated } = least(counted) as Counts;
  return { instructions, peak, allocations, allocated };
};

const law = async (budgets: Budgets): Promise<boolean> => {
  const mine = budgets.machine === machine;
  const dir = scratchFolder();
  const made = compiler(dir);
  const built = build(dir, made, mine ? "all" : "size");
  let over = 0;
  const judge = (row: string, metric: string, value: number, limit: number | undefined) => {
    if (limit !== undefined && value <= limit) return;
    over++;
    console.log(limit === undefined ? `NO BUDGET ${row}: ${metric} ${value}` : `OVER BUDGET ${row}: ${metric} ${value}, limit ${limit} (+${((value / limit - 1) * 100).toFixed(2)}%)`);
  };
  judge("bin/reclaim", "bytes", statSync(built.ship).size, budgets.bytes);
  if (!mine) {
    console.log(`bench: this is ${machine} and the budgets are of ${budgets.machine}: the binary's size alone was held`);
    return over === 0;
  }
  if (!only && !samePlace(made.ergo)) over++;
  const b = bench(dir, built, only);
  for (const { name } of b.world().commands) {
    const budget = budgets.commands[name];
    const worse = (r: Reading) => budget !== undefined && HELD.some((m) => r[m] > budget[m].limit);
    let now = await series(b, name);
    let again = 0;
    for (; again < AGAIN && worse(now); again++) {
      b.renew([name]);
      now = least([now, await series(b, name)]) as Reading;
    }
    if (again > 0) b.renew();
    for (const m of HELD) judge(name, m, now[m], budget?.[m].limit);
    console.log(`${name}: ${HELD.map((m) => `${m} ${now[m]}${budget ? ` of ${budget[m].limit}` : ""}`).join(", ")}${again ? `, best of ${again + 1} series` : ""}`);
  }
  return over === 0;
};

const set = async (times: number, before: Budgets | undefined) => {
  if (before && before.machine !== machine) throw new Error(`the budgets are of ${before.machine}, this is ${machine}`);
  const dir = scratchFolder();
  const built = build(dir, compiler(dir));
  const b = bench(dir, built, only);
  const names = b.world().commands.map((c) => c.name);
  const seen: Record<string, Reading[]> = Object.fromEntries(names.map((n) => [n, []]));
  for (let i = 0; i < times; i++) {
    if (i > 0) b.renew();
    const loaded = i % 2 === 1 && !process.argv.includes("--quiet");
    const rest = loaded ? keepBusy(LOAD) : () => {};
    for (const name of names) {
      const r = await series(b, name);
      seen[name]!.push(r);
      console.log(`${i + 1}/${times}${loaded ? " loaded" : ""} ${name}: ${HELD.map((m) => r[m]).join(" ")}`);
    }
    rest();
  }
  const commands = { ...before?.commands };
  for (const [name, all] of Object.entries(seen))
    commands[name] = Object.fromEntries(
      HELD.map((m) => {
        const values = all.map((r) => r[m]).toSorted((x, y) => x - y);
        const [low, high] = [values[0]!, values.at(-1)!];
        const now = { measured: values[values.length >> 1]!, limit: 2 * high - low };
        const held = before?.commands[name]?.[m];
        return [m, held && held.limit <= now.limit ? held : now];
      }),
    ) as Record<Held, Budget>;
  const bytes = Math.min(statSync(built.ship).size, before?.bytes ?? Infinity);
  writeFileSync(file, `${JSON.stringify({ machine, bytes, commands }, null, 2)}\n`);
};

if (process.platform !== "darwin") {
  console.log("bench: not run: it reads macOS's process counters");
  process.exit(0);
}
const budgets = existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as Budgets) : undefined;
const times = option("set");
if (times !== undefined) await set(Number(times), budgets);
else if (!budgets) throw new Error("no budgets.json: --set=16 makes it");
else {
  const held = await law(budgets);
  console.log(held ? "bench: every number is within its budget" : "bench: FAILED");
  process.exitCode = held ? 0 : 1;
}
