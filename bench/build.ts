// Builds what the bench measures, in a scratch folder, from this checkout's sources:
//   ship    the binary as scripts/build.ts makes it: its size
//   replay  the same program, its two questions about processes answered by replay.go.txt: what runs
//   counts  the replay with one hook where the runtime exits: allocations, and nothing else
// ERGO names the compiler; without it the compiler at the pin of ergo-toolchain.json is built too.
import { spawn, spawnSync } from "node:child_process";
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

export const root = resolve(import.meta.dir, "..");

const folders: string[] = [];
const children = new Set<{ kill: () => unknown }>();
/** Ends child with this process, however that ends. */
export const owned = <T extends { kill: () => unknown }>(child: T): T => (children.add(child), child);
export const forget = (child: { kill: () => unknown }) => children.delete(child);
process.once("exit", () => {
  for (const c of children) c.kill();
  for (const f of folders) rmSync(f, { recursive: true, force: true });
});
for (const s of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.once(s, () => process.exit(1));

/** A folder removed at the end. Not under TMPDIR: its path has one length for every caller, and the numbers grow with it. */
export const scratchFolder = (): string => {
  const at = mkdtempSync("/private/tmp/reclaim-bench-");
  folders.push(at);
  return at;
};

export const must = (argv: string[], cwd: string, env: Record<string, string | undefined> = process.env): string => {
  const r = spawnSync(argv[0]!, argv.slice(1), { cwd, env, encoding: "utf8", maxBuffer: 1 << 28 });
  if (r.status !== 0) throw new Error(`${argv.slice(0, 4).join(" ")}: ${r.error?.message ?? `exit ${r.status ?? r.signal}`}: ${r.stderr}${r.stdout.slice(-2000)}`);
  return r.stdout;
};

/** The files git knows or would add, copied to at: a checkout without its .git and its build output. */
export const copyCheckout = (at: string) => {
  const files = must(["git", "ls-files", "-z", "-co", "--exclude-standard"], root).split("\0");
  for (const f of files) if (f && existsSync(join(root, f))) cpSync(join(root, f), join(at, f));
};

export type Compiler = { ergo: string; cache: string };
/** The compiler of ERGO, or the pinned one, built in dir. Its cache is new and in dir: what it holds elsewhere is of other versions. */
export const compiler = (dir: string): Compiler => {
  const cache = process.env.RECLAIM_BENCH_CACHE || join(dir, "cache");
  const named = process.env.ERGO;
  if (named) {
    const ergo = named.includes("/") ? resolve(named) : Bun.which(named);
    if (!ergo || !existsSync(ergo)) throw new Error(`ERGO is ${named}, which is no program`);
    return { ergo, cache };
  }
  const pin = JSON.parse(readFileSync(join(root, "ergo-toolchain.json"), "utf8")) as { go: string; ergo: string; repository: string };
  console.error(`bench: building the compiler at ${pin.ergo.slice(0, 10)}`);
  const source = join(dir, "ergo-source");
  mkdirSync(source);
  must(["git", "init", "-q"], source);
  must(["git", "fetch", "-q", "--depth", "1", pin.repository, pin.ergo], source);
  must(["git", "checkout", "-q", "FETCH_HEAD"], source);
  const ergo = join(dir, "ergo");
  must(["go", "build", "-p", "4", "-o", ergo, "./cmd/ergo"], source, { ...process.env, GOMAXPROCS: "4", GOTOOLCHAIN: pin.go });
  return { ergo, cache };
};

/** text with old, which it holds once, as new. */
const swap = (file: string, text: string, old: string, by: string) => {
  if (text.split(old).length !== 2) throw new Error(`${file} no longer holds ${JSON.stringify(old)} once: bench/build.ts must follow it`);
  return text.replace(old, () => by);
};

/** The file a counting build writes "ALLOCATIONS BYTES" to. */
export const countsVariable = "RECLAIM_BENCH_COUNTS";
const exit = "os.Exit(mainStatus(body))";
const hook = `package v1

import (
	"os"
	"runtime"
	"strconv"
)

func init() { runtime.MemProfileRate = 0 }

func benchCounts() {
	var now runtime.MemStats
	runtime.ReadMemStats(&now)
	_ = os.WriteFile(os.Getenv("${countsVariable}"), []byte(strconv.FormatUint(now.Mallocs, 10)+" "+strconv.FormatUint(now.TotalAlloc, 10)), 0o600)
}
`;

export type Built = { ship: string; replay: string; counts: string };
export const build = (dir: string, { ergo, cache }: Compiler, only: "all" | "size" = "all"): Built => {
  const temp = join(dir, "build-temp");
  mkdirSync(temp, { recursive: true });
  const { GOFLAGS: _, ...rest } = process.env;
  const env = { ...rest, ERGO_CACHE: cache, ERGO_FALLBACK: "on", GOMAXPROCS: "4", TMPDIR: temp };
  // A copy: the compiler may leave a hard link into its cache.
  const made = (cwd: string, name: string) => {
    must([ergo, "build", "./cmd/reclaim", "-o", join(temp, name)], cwd, env);
    copyFileSync(join(temp, name), join(dir, name));
    return join(dir, name);
  };
  const source = join(dir, "source");
  copyCheckout(source);
  const built = { ship: made(source, "ship"), replay: join(dir, "replay"), counts: join(dir, "counts") };
  if (only === "size") return built;

  const kernel = join(source, "darwin/kernel/kernel_darwin.go");
  let text = readFileSync(kernel, "utf8");
  text = swap(kernel, text, "func sysctl(mib []int32) []byte {", "func kernelSysctl(mib []int32) []byte {");
  text = swap(kernel, text, "func procInfo(call, pid, flavor, arg int, buf []byte) int {", "func kernelProcInfo(call, pid, flavor, arg int, buf []byte) int {");
  writeFileSync(kernel, text);
  copyFileSync(join(import.meta.dir, "replay.go.txt"), join(source, "darwin/kernel/replay_darwin.go"));
  made(source, "replay");

  const goText = join(dir, "go-text");
  must([ergo, "build", "--go-text", goText, "./cmd/reclaim", "-o", join(temp, "unused")], source, env);
  const file = join(goText, "ergo/runtime/v1/exit.go");
  writeFileSync(file, swap(file, readFileSync(file, "utf8"), exit, "status := mainStatus(body)\n\tbenchCounts()\n\tos.Exit(status)"));
  writeFileSync(join(goText, "ergo/runtime/v1/bench_counts.go"), hook);
  must([ergo, "go", "build", "-p", "4", "-mod=mod", "-trimpath", "-ldflags=-w", "-o", built.counts, "."], goText, env);
  return built;
};

/** An Ergo program that does nothing: the floor of every number. */
export const emptyErgo = (dir: string, { ergo, cache }: Compiler): string => {
  const at = join(dir, "floor");
  mkdirSync(join(at, "cmd/floor"), { recursive: true });
  writeFileSync(join(at, "ergo.mod"), "module floor\n");
  writeFileSync(join(at, "cmd/floor/main.ergo"), "func main() {\n}\n");
  must([ergo, "build", "./cmd/floor", "-o", join(at, "built")], at, { ...process.env, ERGO_CACHE: cache, GOMAXPROCS: "4" });
  copyFileSync(join(at, "built"), join(dir, "empty-ergo"));
  return join(dir, "empty-ergo");
};

/** Every core busy until stop is called, or this process ends. */
export const keepBusy = (processes: number) => {
  const busy = Array.from({ length: processes }, () => owned(spawn("/usr/bin/yes", { stdio: "ignore" })));
  return () => busy.forEach((b) => (b.kill(), forget(b)));
};
