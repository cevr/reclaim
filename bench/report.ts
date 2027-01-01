// Writes results.json: every command of the bench beside the floors (a C and an Ergo program that do
// nothing), beside the TypeScript original where it has the command, and beside the binary that ships
// on this Mac's own processes. The original is the reclaim skill's survey.ts, on Bun.
//   [ERGO=...] [RECLAIM_SKILL=FOLDER] bun bench/report.ts
import { existsSync, mkdirSync, readFileSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { cpus, homedir, release } from "node:os";
import { join } from "node:path";
import { build, compiler, emptyErgo, must, root, scratchFolder } from "./build.ts";
import { bench, COUNTS, least, type Row, RUNS } from "./measure.ts";

const dir = scratchFolder();
const made = compiler(dir);
const built = build(dir, made);
const b = bench(dir, built);
const { commands, shims, tmp } = b.world();
const rows: Record<string, Row> = {};

const times = async (n: number, run: () => Promise<Row>) => {
  await run();
  const seen: Row[] = [];
  for (let i = 0; i < n; i++) seen.push(await run());
  return least(seen);
};

writeFileSync(join(dir, "empty.c"), "int main(void) { return 0; }\n");
must(["cc", "-Os", "-o", join(dir, "empty-c"), join(dir, "empty.c")], dir);
const nothing = { ...commands[0]!, args: [], holds: () => {} };
for (const [name, path] of [["an empty C program", join(dir, "empty-c")], ["an empty Ergo program", emptyErgo(dir, made)]] as const)
  rows[name] = { bytes: statSync(path).size, ...(await times(RUNS, () => b.run(nothing, [path]))) };

const script = join(process.env.RECLAIM_SKILL ?? join(homedir(), ".claude/skills/reclaim"), "scripts/survey.ts");
// The original starts Bun for two parts of its survey: it finds the real one, before the stand-in.
const own = join(dir, "original-bun");
mkdirSync(own);
symlinkSync(process.execPath, join(own, "bun"));
for (const c of commands) {
  rows[c.name] = { ...(await times(RUNS, () => b.run(c))), ...least(await Array.fromAsync({ length: COUNTS }, () => b.counts(c))) };
}
// After every command has its own numbers: these runs leave a changed world.
for (const c of commands) {
  if (c.args[0] !== "survey") continue;
  rows[`${c.name}, this Mac's processes`] = await times(5, () => b.run({ ...c, holds: () => {} }, [built.ship]));
  if (!existsSync(script)) continue;
  const old = { ...c, args: ["--json"], holds: (out: string) => void JSON.parse(out.slice(out.indexOf("{"))).items.length };
  rows[`${c.name}, the TypeScript original`] = await times(5, () =>
    b.run(old, [process.execPath, "--preload", join(root, "parity/shared-tmp.ts"), script], { PARITY_TMP: tmp, PATH: `${own}:${shims}:/usr/bin:/bin:/usr/sbin:/sbin`, GIT_OPTIONAL_LOCKS: "0", BUN_RUNTIME_TRANSPILER_CACHE_PATH: "0" }),
  );
}
const pin = JSON.parse(readFileSync(join(root, "ergo-toolchain.json"), "utf8"));
const results = {
  machine: `${cpus()[0]!.model}, ${cpus().length} cores, Darwin ${release()}`,
  ergo: pin.ergo,
  go: pin.go,
  bun: Bun.version,
  bytes: { "bin/reclaim": statSync(built.ship).size, "Bun, for the original": statSync(process.execPath).size },
  rows,
};
writeFileSync(join(import.meta.dir, "results.json"), `${JSON.stringify(results, null, 2)}\n`);
console.table(rows);
