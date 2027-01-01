// The place test of the Law: one command's numbers are the same from a short checkout path and from one
// 200 bytes longer, there with a longer PATH and TMPDIR and with more variables. Each place builds and
// measures for itself.
import { spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { build, compiler, copyCheckout, must, scratchFolder } from "./build.ts";
import { bench, type Counts, least, type Row, RUNS } from "./measure.ts";

/** It reads its PATH, its home and its config, and little else: 100 bytes more would show. */
const command = "tend-idle";
/** Instructions are counted with what the kernel did meanwhile: the least of 40 runs still moves by this much. */
const NOISE = 0.02;

type Seen = Counts & { instructions: number };

const read = async (): Promise<Seen> => {
  const dir = scratchFolder();
  const b = bench(dir, build(dir, compiler(dir)), [command]);
  const [c] = b.world().commands;
  const [rows, counted]: [Row[], Counts[]] = [[], []];
  for (let i = 0; i < RUNS; i++) {
    rows.push(await b.run(c!));
    counted.push(await b.counts(c!));
  }
  return { ...commonest(counted), instructions: least(rows).instructions! };
};

/**
 * What most runs counted: three in four agree to the byte. Now and then the runtime allocates a few
 * more or, one run in a hundred, 6 fewer, which a least would find in one place only.
 */
const commonest = (all: Counts[]): Counts => {
  const keys = all.map((c) => JSON.stringify(c));
  const times = (k: string) => keys.filter((x) => x === k).length;
  return JSON.parse(keys.reduce((a, k) => (times(k) > times(a) ? k : a))) as Counts;
};

export const samePlace = (ergo: string): boolean => {
  const top = scratchFolder();
  const temporary = join(top, "t".repeat(150));
  mkdirSync(temporary);
  const from = (folder: string, more: Record<string, string>): Seen => {
    const at = join(top, folder);
    copyCheckout(at);
    must(["git", "init", "-q"], at); // copyCheckout, there, asks git for the files.
    const r = spawnSync(process.execPath, [join(at, "bench/place.ts")], { cwd: at, env: { ...process.env, ERGO: ergo, ...more }, encoding: "utf8" });
    if (r.status !== 0) throw new Error(`the place test in ${folder.slice(0, 9)}: ${r.stderr}`);
    return JSON.parse(r.stdout) as Seen;
  };
  const short = from("s", {});
  const long = from("l".repeat(201), {
    PATH: `${process.env.PATH}:/nonexistent/${"p".repeat(200)}`,
    TMPDIR: temporary,
    RECLAIM_PLACE_ONE: "1".repeat(1000),
    RECLAIM_PLACE_TWO: "2".repeat(3000),
  });
  const same = short.allocations === long.allocations && short.allocated === long.allocated && Math.abs(long.instructions / short.instructions - 1) <= NOISE;
  console.log(`${same ? "place" : "PLACE"}: ${command}: ${JSON.stringify(short)} from a short path, ${JSON.stringify(long)} from a long one${same ? "" : ": not the same"}`);
  return same;
};

if (import.meta.main) console.log(JSON.stringify(await read()));
