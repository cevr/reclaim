// Runs a command of the world many times and reads what the kernel counted for it.
import { spawn } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type Built, countsVariable, forget, must, owned } from "./build.ts";
import { type Command, type World, world } from "./world.ts";

export const RUNS = 40;
/** Runs of the counting build: allocations hardly vary. */
export const COUNTS = 10;

export type Row = Record<string, number>;
export type Counts = { allocations: number; allocated: number };

/** The least of each number: load adds to every one of them, and a run it missed is among 40. */
export const least = (rows: Row[]): Row => Object.fromEntries(Object.keys(rows[0]!).map((k) => [k, Math.min(...rows.map((r) => r[k]!))]));

export type Bench = {
  /** Makes the world again: a command's work follows how the disk laid its files out. */
  renew: (only?: string[]) => World;
  world: () => World;
  run: (c: Command, program?: string[], env?: Record<string, string>) => Promise<Row>;
  counts: (c: Command) => Promise<Counts>;
};

export const bench = (dir: string, built: Built, only?: string[]): Bench => {
  const [meter, output, place, counted] = [join(dir, "meter"), join(dir, "output"), join(dir, "world"), join(dir, "counted")];
  must(["cc", "-O2", "-Wall", "-o", meter, join(import.meta.dir, "meter.c")], dir);
  // What a run cannot do, whatever the build under test does: write or remove outside the scratch
  // folder, signal a process that it did not start, reach the network. ps is setuid: no sandbox runs it.
  const profile = join(dir, "closed.sb");
  writeFileSync(profile, `(version 1)\n(allow default)\n(deny network*)\n(allow process-exec (literal "/bin/ps") (with no-sandbox))\n(deny signal)\n(allow signal (target self))\n(allow signal (target same-sandbox))\n(deny file-write*)\n(allow file-write* (subpath ${JSON.stringify(place)}) (literal ${JSON.stringify(output)}) (literal ${JSON.stringify(counted)}) (literal "/dev/null"))\n`);

  let now: World | undefined;
  const renew = (some = only) => {
    rmSync(place, { recursive: true, force: true });
    mkdirSync(place);
    return (now = world(place, built.replay, some));
  };
  const run: Bench["run"] = async (c, program = [built.replay], env = {}) => {
    c.before();
    const p = owned(spawn("/usr/bin/sandbox-exec", ["-f", profile, meter, output, ...program, ...c.args], { cwd: now!.cwd, env: { ...now!.env(c), ...env }, stdio: ["ignore", "pipe", "pipe"] }));
    let [said, wrong] = ["", ""];
    p.stdout.setEncoding("utf8").on("data", (d: string) => (said += d));
    p.stderr.setEncoding("utf8").on("data", (d: string) => (wrong += d));
    const code = await new Promise<number | null>((done) => p.on("close", done));
    forget(p);
    const text = readFileSync(output, "utf8");
    if (code !== 0) throw new Error(`${c.name}: the meter: ${wrong}${text.slice(0, 500)}`);
    const { exit, ...row } = JSON.parse(said) as Row;
    if (exit !== 0) throw new Error(`${c.name}: exit ${exit}: ${text.slice(0, 2000)}`);
    c.holds(text);
    return row;
  };
  const counts = async (c: Command): Promise<Counts> => {
    await run(c, [built.counts], { [countsVariable]: counted });
    const [allocations, allocated] = readFileSync(counted, "utf8").split(" ").map(Number);
    return { allocations: allocations!, allocated: allocated! };
  };
  renew();
  return { renew, world: () => now!, run, counts };
};
