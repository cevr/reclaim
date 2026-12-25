// The image cull against the skill's cull-transcript-images.ts: the same
// generated transcripts of Claude and Codex twice, one tree for each program,
// and then every file of the two trees compared byte for byte with its mode and
// its time, and the characters each says it took. A difference passes only when
// it is one of DIFFERENCES.md, and each must be seen.
//
// Usage: bun parity/cull.ts [--seeds 42,7] [--keep] [reclaim-binary]      PARITY_DIR, RECLAIM_SKILL
import { chmodSync, readFileSync, symlinkSync, utimesSync } from "node:fs";
import { join } from "node:path";
import { bytesOf, check, compare, DAY, eachSeed, inside, MiB, original, put, random, reclaim, snapshot, start, survey, type Allowed, type Applied } from "./tree.ts";

const script = original("cull-transcript-images.ts");
const HOUR = 3_600_000;

const ALLOWED: Allowed[] = [
  { name: "private-transcript", of: (p) => p.endsWith("/private.jsonl"), fields: ["mode"] },
  { name: "linked-transcript", of: (p) => p.endsWith("/linked.jsonl"), fields: ["kind", "hash", "mode"] },
  { name: "open-transcript", of: (p) => p.endsWith("/open.jsonl"), fields: ["hash"] },
  { name: "broken-utf8", of: (p) => p.endsWith("/bytes.jsonl"), fields: ["hash"] },
  { name: "proto-key", of: (p) => p.endsWith("/proto.jsonl"), fields: ["hash"] },
];

const plant = (home: string, seed: number, now: number) => {
  const next = random(seed);
  const int = (n: number) => Math.floor(next() * n);
  const pick = <T>(xs: T[]) => xs[int(xs.length)]!;
  const base64 = (n: number) => Buffer.from(Array.from({ length: n }, () => int(256))).toString("base64");
  const text = () => Array.from({ length: int(12) }, () => pick(["a", "é", "😀", "\\n", "\\u0041", "\\/", "/", "\\\"", "\\\\", "\\ud83d\\ude00", "\\uD800", "\\udc00x", "\\u001f", "\\u2028", "\u2028", "\u007f", "\\t", " ", "<", "\\b", "\\u0008", "\\ud800\\u0041", "base64"])).join("");
  const number = () => pick(["0", "-0", "-0.0", "1.0", "1.50", "1e3", "1E+2", "12345678901234567890", "9007199254740993", "0.000001", "0.0000001", "1e21", "123456789012345680000", "1e-7", "-1.5e-9", "5e-324", "1e999", "-1e999", "0.1", "100", `${int(1e9)}`, `${next()}`, `-${next() * 1e24}`, `${next()}e${int(600) - 300}`]);
  const gap = () => pick(["", "", "", " ", "\t", "  "]);
  const image = () =>
    pick([
      () => `{"type":"${pick(["image", "document"])}","source":{"type":"base64","media_type":"image/png","data":"${base64(int(60))}"}}`,
      () => `{${gap()}"file":{"base64":"${base64(1 + int(60))}","type":"image/png","n":${number()}},"type":"image"}`,
      () => `{"type":"input_image","image_url":"data:image/png;base64,${base64(int(60))}"}`,
      () => `{"type":"input_image","image_url":"https://example.com/;base64,"}`,
      () => `{"type":"image","source":{"type":"url","url":"base64"}}`,
      () => `{"type":"image","file":{"base64":""}}`,
      () => `{"type":"image","source":{"data":"x","type":"base64","type":"file"}}`,
      () => `{"type":"image","source":{"type":"base64","data":""}}`,
      () => `{"type":"image","source":null,"file":[]}`,
    ])();
  const value = (depth: number): string =>
    pick([
      number,
      () => `"${text()}"`,
      () => pick(["true", "false", "null"]),
      image,
      image,
      () => (depth > 3 ? "[]" : `[${gap()}${Array.from({ length: int(4) }, () => value(depth + 1)).join(`${gap()},${gap()}`)}]`),
      () => (depth > 3 ? "{}" : object(depth + 1)),
    ])();
  const object = (depth: number): string => `{${gap()}${Array.from({ length: int(6) }, () => `"${pick(["type", "b", "a", "10", "9", "01", "4294967294", "4294967295", "-1", "", "\\u0061", "é", text()])}"${gap()}:${gap()}${value(depth)}`).join(",")}${gap()}}`;
  const line = () =>
    pick([
      () => object(0),
      () => object(0),
      () => object(0),
      () => `{"message":{"content":[${image()},{"type":"text","text":"${text()}"}]}}`,
      () => `{"message":{"content":[${image()},{"type":"text","text":"${text()}"}]}}`,
      () => `${object(0)} trailing "base64"`,
      () => `{"type":"base64","data":"cut`,
      () => "",
      () => ` ${object(0)}\r`,
      () => `{"a":01,"b":[${image()}]}`,
      () => `{"a":"tab\there","b":[${image()}]}`,
    ])();
  const session = () => Array.from({ length: 1 + int(12) }, line).join("\n") + pick(["", "\n", "\n\n"]);
  const old = () => now - HOUR - 60_000 - int(40 * DAY);
  const claude = join(home, ".claude/projects");
  const codex = join(home, ".codex/sessions");
  const sure = (data = base64(300)) => `{"n":1.0,"content":[{"type":"image","source":{"type":"base64","data":"${data}"}}]}\n`;
  for (let i = 0; i < 120; i++) put(join(pick([claude, codex]), pick(["p", "a b", "é", "2026/12/25"]), `s${i}${pick([".jsonl", ".jsonl", ".jsonl", ".jsonl", ".json", ".jsonl.bak"])}`), session(), old());
  for (let i = 0; i < 12; i++) put(join(claude, "live", `s${i}.jsonl`), sure(), now - int(50) * 60_000);
  // An item is listed from 55 MB of images on.
  put(join(claude, "p", "big.jsonl"), sure("A".repeat(30 * MiB)) + sure("B".repeat(26 * MiB)), old());
  put(join(claude, "p", "private.jsonl"), sure(), old());
  chmodSync(join(claude, "p", "private.jsonl"), 0o600);
  put(join(claude, "p", "open.jsonl"), sure(), old());
  put(join(claude, "p", "proto.jsonl"), `{"__proto__":{"a":1},"c":${image()},${sure().trim().slice(1)}\n`, old());
  put(join(claude, "p", "bytes.jsonl"), Buffer.concat([Buffer.from([0x22, 0xff, 0x22, 0x0a]), Buffer.from(sure())]), old());
  put(join(home, "elsewhere.jsonl"), sure(), old());
  symlinkSync(join(home, "elsewhere.jsonl"), join(claude, "p", "linked.jsonl"));
};

await eachSeed("cull", async (root, seed) => {
  const now = Math.floor(Date.now() / 1000) * 1000;
  const [a, b] = [join(root, "a"), join(root, "b")];
  plant(a, seed, now);
  plant(b, seed, now);
  const nanos = join(a, ".claude/projects/p/private.jsonl");
  utimesSync(nanos, 1_700_000_000.123456, 1_700_000_000.123456);
  utimesSync(join(b, ".claude/projects/p/private.jsonl"), 1_700_000_000.123456, 1_700_000_000.123456);
  const before = snapshot(a);
  start(["/bin/bash", "-c", 'exec 3<"$1"; exec sleep 600', "hold", join(a, ".claude/projects/p/open.jsonl")]);
  await Bun.sleep(300);
  const { plan, items } = survey(root, a, ["inlined-images"]);
  check(items.length === 1, `seed ${seed}: one item of images, not ${items.length}`);
  const dry = reclaim<Applied>(root, a, ["apply", "--plan", plan, "--dry-run", "--yes", "--items", items[0]!.id]);
  check(dry.results[0]!.outcome === "would", `seed ${seed}: the dry run says ${dry.results[0]!.outcome}`);
  const still = snapshot(a);
  check([...before].every(([p, s]) => still.get(p)?.hash === s.hash && still.get(p)?.mtimeNs === s.mtimeNs) && still.size === before.size, `seed ${seed}: the dry run changed a file`);
  const told = inside(root, b, [process.execPath, script]);
  if (told.status !== 0) throw new Error(told.err);
  const theirs = JSON.parse(told.out) as { files: number; culled: number; liveSkipped: number; freedGB: number };
  const done = reclaim<Applied>(root, a, ["apply", "--plan", plan, "--yes", "--items", items[0]!.id]).results[0]!;
  const ours = snapshot(a);
  const same = compare(seed, ours, snapshot(b), ALLOWED);
  const changed = [...ours].filter(([p, s]) => before.get(p)?.hash !== s.hash).length;
  check(done.outcome === "removed", `seed ${seed}: ${done.outcome}: ${done.detail}`);
  // The skill took one held open and one it read through a link.
  check(done.files === changed && theirs.culled === changed + 2, `seed ${seed}: ${done.files} files of reclaim, ${changed} changed, ${theirs.culled} of the skill`);
  check(theirs.liveSkipped >= 12, `seed ${seed}: ${theirs.liveSkipped} live`);
  check(Math.abs(done.own / 1e9 - theirs.freedGB) <= 0.005001, `seed ${seed}: ${done.own} characters against ${theirs.freedGB} GB`);
  check(ours.get(".claude/projects/p/private.jsonl")!.mtimeNs === before.get(".claude/projects/p/private.jsonl")!.mtimeNs, `seed ${seed}: a time lost its nanoseconds`);
  check(bytesOf(before) - bytesOf(ours) === done.allocated, `seed ${seed}: ${done.allocated} bytes told, ${bytesOf(before) - bytesOf(ours)} freed`);
  check(readFileSync(join(a, ".claude/projects/p/big.jsonl")).length < 1000, `seed ${seed}: the big transcript kept its images`);
  return `${theirs.files} transcripts, ${changed} rewritten alike and ${theirs.liveSkipped} live left, ${same} of ${ours.size} paths equal, ${ALLOWED.length} declared differences, ${done.own} characters and ${done.allocated} bytes freed`;
});
