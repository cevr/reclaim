// The agent-file prune against the skill's prune-agent-files.ts: the same
// generated projects and scratchpads twice, --keep-since against --before, and
// then what each left compared path by path, with the bytes each freed.
//
// Usage: bun parity/prune.ts [--seeds 42,7] [--keep] [reclaim-binary]      PARITY_DIR, RECLAIM_SKILL
import { linkSync, mkdirSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { bytesOf, check, compare, DAY, eachSeed, inside, MiB, original, put, random, reclaim, snapshot, start, survey, type Allowed, type Applied } from "./tree.ts";

const script = original("prune-agent-files.ts");
const RULES = ["subagents", "tool-results", "scratchpads"];

const ALLOWED: Allowed[] = [
  { name: "open-spill", of: (p) => p.endsWith("tool-results/open.txt"), fields: ["only reclaim left it"] },
  { name: "checkout-in-scratchpad", of: (p) => p.includes("claude-501/p/checkout"), fields: ["only reclaim left it"] },
];

const plant = (home: string, seed: number, cutoff: number) => {
  const next = random(seed);
  const int = (n: number) => Math.floor(next() * n);
  const pick = <T>(xs: T[]) => xs[int(xs.length)]!;
  // At the second of the cutoff, one before it, and days on each side.
  const at = () => pick([cutoff, cutoff - 1000, cutoff - 1, cutoff + 1, cutoff - int(30 * DAY), cutoff - int(30 * DAY), cutoff + int(3 * DAY)]);
  const projects = join(home, ".claude/projects");
  const body = () => "x".repeat(int(9000));
  for (let i = 0; i < 160; i++) {
    const session = join(projects, pick(["-Users-u-app", "a b", "é", "subagents"]), `s${int(9)}`);
    put(pick([join(session, "subagents", `agent-${i}.jsonl`), join(session, "subagents", "deep", "er", `a${i}`), join(session, "tool-results", `r${i}.txt`), join(session, "tool-results", "subagents", `b${i}`), `${session}-${i}.jsonl`, join(session, `memory-${i}.md`), join(session, "subagents-not", `n${i}`)]), body(), at());
  }
  mkdirSync(join(projects, "a b", "empty", "subagents"), { recursive: true });
  for (const kind of ["subagents", "tool-results"]) put(join(projects, "p", "big", kind, "bulk"), Buffer.alloc(52 * MiB, kind), cutoff - DAY);
  put(join(projects, "p", "s", "tool-results", "open.txt"), body(), cutoff - DAY);
  put(join(home, "outside"), "stays", cutoff - DAY);
  linkSync(join(home, "outside"), join(projects, "p", "s", "subagents-hard"));
  const scratch = join(home, "shared");
  put(join(scratch, ".keep"), "", cutoff + DAY);
  for (let i = 0; i < 40; i++) {
    const dir = join(scratch, pick(["claude-501", "claude-501", "claude-0", "claude-x"]), pick(["p", "q r"]), `s${i}`);
    mkdirSync(dir, { recursive: true });
    const age = at();
    for (let k = int(4); k > 0; k--) put(join(dir, pick(["a", "b/c", "b/d/e"]), `f${k}`), body(), pick([age, age, cutoff - 9 * DAY]));
  }
  put(join(scratch, "claude-501", "p", "bulk", "f"), Buffer.alloc(52 * MiB, "s"), cutoff - DAY);
  put(join(scratch, "claude-501", "p", "checkout", ".git", "HEAD"), "ref: refs/heads/main\n", cutoff - DAY);
  put(join(scratch, "claude-501", "p", "checkout", "work.txt"), "w", cutoff - DAY);
  // A link made today keeps its scratchpad, and what it leads to is not read.
  put(join(scratch, "claude-501", "p", "linked", "old"), "o", cutoff - DAY);
  symlinkSync("../../../../outside", join(scratch, "claude-501", "p", "linked", "link"));
};

await eachSeed("prune", async (root, seed) => {
  const day = new Date(Date.now() - 4 * DAY).toISOString().slice(0, 10);
  const cutoff = Date.parse(day);
  const homes = [join(root, "a"), join(root, "b")] as const;
  for (const h of homes) {
    plant(h, seed, cutoff);
    put(join(h, ".config/reclaim/config"), "tmp ~/shared\n", cutoff);
  }
  const [a, b] = homes;
  start(["/bin/bash", "-c", 'exec 3<"$1"; exec sleep 600', "hold", join(a, ".claude/projects/p/s/tool-results/open.txt")]);
  await Bun.sleep(300);
  const before = snapshot(a);
  const { plan, items } = survey(root, a, RULES, ["--transcript-days", "1", "--keep-since", day]);
  check(items.length === 3, `seed ${seed}: ${items.map((i) => i.rule)}`);
  const ids = items.map((i) => i.id).join(",");
  reclaim<Applied>(root, a, ["apply", "--plan", plan, "--dry-run", "--yes", "--items", ids]);
  check(snapshot(a).size === before.size, `seed ${seed}: the dry run removed something`);
  const told = inside(root, b, [process.execPath, script, "--before", day, "--apply", "--scratch", join(b, "shared")]);
  if (told.status !== 0) throw new Error(told.err);
  const theirs = JSON.parse(told.out) as { files: number; scratchpads: number; freedGB: number; failed: number };
  const done = reclaim<Applied>(root, a, ["apply", "--plan", plan, "--yes", "--items", ids]).results;
  for (const r of done) check(r.outcome === "removed", `seed ${seed}: ${r.id}: ${r.outcome}: ${r.detail}`);
  const [ours, skills] = [snapshot(a), snapshot(b)];
  const same = compare(seed, ours, skills, ALLOWED);
  const files = done.filter((r) => r.rule !== "scratchpads").reduce((n, r) => n + r.files, 0);
  const pads = items.find((i) => i.rule === "scratchpads")!.paths.length;
  const [freed, gone] = [bytesOf(before) - bytesOf(ours), done.reduce((n, r) => n + r.own, 0)];
  // Each kept one more: the open spill and the checkout.
  check(files + 1 === theirs.files && pads + 1 === theirs.scratchpads && theirs.failed === 0, `seed ${seed}: ${files} files and ${pads} scratchpads against ${theirs.files} and ${theirs.scratchpads}`);
  check(freed === gone, `seed ${seed}: ${gone} bytes told, ${freed} freed`);
  check(Math.abs(freed / 1e9 - theirs.freedGB) <= 0.0051, `seed ${seed}: ${freed} against ${theirs.freedGB} GB`);
  return `${files} files and ${pads} scratchpads removed alike before ${day}, ${same} of ${ours.size} paths left equal, ${ALLOWED.length} declared differences, ${freed} bytes freed`;
});
