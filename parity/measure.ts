// Time and peak memory of a survey of a generated home of 200,000 files: the
// reclaim skill's survey.ts against reclaim, by turns, with the machine's load
// before each run. What it prints is the table of MEASURE.md.
//
// Usage: bun parity/measure.ts [reclaim-binary] [--files N] [--runs N]
//   PARITY_DIR, RECLAIM_SKILL   as parity/survey.ts
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { homedir, loadavg, tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { bare, itself, standIn, subject, tools } from "../scripts/programs.ts";

const args = process.argv.slice(2);
const flag = (name: string, otherwise: number) => {
  const i = args.indexOf(name);
  return i < 0 ? otherwise : Number(args.splice(i, 2)[1]);
};
const files = flag("--files", 200_000);
const runs = flag("--runs", 3);
const bin = subject(args[0]);
const script = join(process.env.RECLAIM_SKILL ?? join(homedir(), ".claude", "skills", "reclaim"), "scripts", "survey.ts");
if (process.platform !== "darwin" || !existsSync(script)) {
  console.log("measure: not run: it needs macOS and the reclaim skill");
  process.exit(0);
}
const root = mkdtempSync(join(realpathSync(process.env.PARITY_DIR ?? tmpdir()), "reclaim-measure-"));
try {
  const home = join(root, "home");
  const [tmp, userTmp, shims] = [join(root, "tmp"), join(root, "T"), join(root, "shims")];
  for (const d of [tmp, userTmp, shims, join(home, ".config", "reclaim"), join(home, "Developer")]) mkdirSync(d, { recursive: true });
  writeFileSync(join(home, ".config", "reclaim", "config"), `tmp ${tmp}\n`);
  for (const name of ["docker", "pnpm", "xcrun"]) standIn(shims, name, "exit 1");
  symlinkSync(process.execPath, join(shims, "bun"));
  const old = new Date(Date.now() - 40.5 * 86_400_000);
  const body = Buffer.alloc(8192, "x");
  // Files of 8 KiB, a hundred to a folder.
  const fill = (dir: string, n: number) => {
    for (let i = 0; i < n; i++) {
      const at = join(dir, `p${Math.floor(i / 100)}`);
      if (i % 100 === 0) mkdirSync(at, { recursive: true });
      writeFileSync(join(at, `f${i}.js`), body);
    }
  };
  const projects = 16;
  for (let p = 0; p < projects; p++) {
    const repo = join(home, "Developer", `project${p}`);
    mkdirSync(repo);
    spawnSync("/usr/bin/git", ["init", "-q", repo], { env: { PATH: "/usr/bin:/bin", HOME: home, GIT_CONFIG_GLOBAL: "/dev/null" } });
    writeFileSync(join(repo, ".gitignore"), "node_modules\ndist\n");
    fill(join(repo, "node_modules"), Math.floor((files * 0.7) / projects));
    fill(join(repo, "dist"), Math.floor((files * 0.1) / projects));
    utimesSync(join(repo, ".gitignore"), old, old);
  }
  fill(join(home, ".npm", "_cacache"), Math.floor(files * 0.1));
  fill(join(home, ".gradle", "caches"), Math.floor(files * 0.1));

  const env = { PATH: `${shims}:${tools}`, HOME: home, TMPDIR: userTmp, XDG_CONFIG_HOME: join(home, ".config"), XDG_STATE_HOME: join(root, "state"), GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null", PARITY_TMP: tmp };
  const time = (argv: string[], env: Record<string, string>) => {
    const load = loadavg()[0]!;
    const from = performance.now();
    const r = spawnSync("/usr/bin/time", ["-l", ...argv], { env, cwd: root, encoding: "utf8", maxBuffer: 1 << 28, timeout: 300_000 });
    const seconds = (performance.now() - from) / 1000;
    if (r.status !== 0) throw new Error(`${argv[0]}: exit ${r.status}: ${r.stderr.slice(0, 800)}`);
    const peak = Number(/(\d+)\s+maximum resident set size/.exec(r.stderr)![1]) / (1 << 20);
    const cpu = /([\d.]+) real\s+([\d.]+) user\s+([\d.]+) sys/.exec(r.stderr)!;
    const items = (JSON.parse(r.stdout).items as { kind?: string }[]).filter((i) => i.kind !== "process").length;
    return { load, seconds, peak, cpu: Number(cpu[2]) + Number(cpu[3]), items };
  };
  const count = Number(spawnSync("/bin/sh", ["-c", 'find "$1" -type f | wc -l', "x", home], { encoding: "utf8" }).stdout);
  console.log(`files ${count}, projects ${projects}, binary ${statSync(itself()).size} bytes\n`);
  console.log("| Run | Who | Seconds | CPU seconds | Peak MiB | Items | Load before |\n| --- | --- | --- | --- | --- | --- | --- |");
  for (let i = 0; i <= runs; i++) {
    for (const [who, argv] of [
      ["the skill", [process.execPath, "--preload", join(import.meta.dir, "shared-tmp.ts"), script, "--json"]],
      ["reclaim", [bin, "survey", "--json"]],
    ] as const) {
      const t = time([...argv], who === "reclaim" ? env : { ...env, PATH: [shims, bare, "/usr/bin", "/bin", "/usr/sbin", "/sbin"].join(delimiter) });
      console.log(`| ${i === 0 ? "first, not counted" : i} | ${who} | ${t.seconds.toFixed(2)} | ${t.cpu.toFixed(2)} | ${t.peak.toFixed(0)} | ${t.items} | ${t.load.toFixed(1)} |`);
    }
  }
} finally {
  rmSync(root, { recursive: true, force: true });
}
