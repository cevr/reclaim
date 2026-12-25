// The apply acceptance on a real file system: a btrfs volume made in a loop
// image under a new temp folder (mounting it needs passwordless sudo)
// holding a sample home with a reflink clone pair; runs the reclaim binary
// given as argv[2] against it only (HOME, TMPDIR and the XDG folders all
// point inside), then unmounts and removes the folder. Nothing outside it
// is touched. Linux only: scripts/gate.ts says why.
// Usage: bun scripts/fixture.ts <reclaim-binary>
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync, appendFileSync, existsSync, rmSync, mkdtempSync, symlinkSync, utimesSync, readdirSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { tmpdir } from "node:os";
import { subject, tools } from "./programs.ts";

const bin = subject(process.argv[2]);
const ROOT = mkdtempSync(`${tmpdir()}/reclaim-fixture-`);
const IMG = `${ROOT}/vol.img`;
const MNT = `${ROOT}/mnt`;
const sh = (cmd: string, args: string[], env?: Record<string, string>) => {
  const r = spawnSync(cmd, args, { encoding: "utf8", env: env ? { ...process.env, ...env } : process.env });
  return { code: r.status ?? -1, out: r.stdout ?? "", err: r.stderr ?? "" };
};
const must = (r: { code: number; out: string; err: string }, what: string) => {
  if (r.code !== 0) throw new Error(`${what}: exit ${r.code}: ${r.err}`);
  return r;
};
const free = () => {
  must(sh("sync", ["-f", MNT]), "sync");
  const [f, s] = must(sh("stat", ["-f", "-c", "%f %S", MNT]), "stat").out.trim().split(" ").map(Number);
  return f * s;
};
const checks: string[] = [];
let failed = 0;
const check = (ok: boolean, what: string) => {
  checks.push(`${ok ? "ok  " : "FAIL"} ${what}`);
  if (!ok) failed++;
};
// goCache makes dir look as Go makes its build cache: README and 00 to ff.
const goCache = (dir: string) => {
  for (let i = 0; i < 256; i++) mkdirSync(`${dir}/${i.toString(16).padStart(2, "0")}`, { recursive: true });
  writeFileSync(`${dir}/README`, "This directory holds cached build artifacts from the Go build system.\n");
};
type Done = { id: string; rule: string; outcome: string; detail: string; expected: number; own: number; allocated: number; files: number };
type Applied = { results: Done[]; byRule: { rule: string; items: number; expected: number; removed: number }[]; expected: number; removed: number; volumes: { volume: string; gained: number; removed: number; allocated: number; mark: { _tag: string; by?: number } }[] };

mkdirSync(MNT, { recursive: true });
must(sh("truncate", ["-s", "1G", IMG]), "truncate");
must(sh("mkfs.btrfs", ["-q", "-f", IMG]), "mkfs");
must(sh("sudo", ["-n", "mount", "-o", "loop", IMG, MNT]), "mount");
try {
  must(sh("sudo", ["-n", "chown", `${process.getuid!()}:${process.getgid!()}`, MNT]), "chown");
  const home = `${MNT}/home`;
  const work = `${MNT}/work`;
  const env = { PATH: tools, HOME: home, TMPDIR: `${MNT}/tmp`, XDG_CONFIG_HOME: `${MNT}/config`, XDG_STATE_HOME: `${MNT}/state` };
  for (const d of [`${home}/.cache`, `${home}/.cache/gopls`, `${home}/.npm/_cacache`, `${home}/.bun/install/cache/sdk@2.0.0@@@1/lib/credentials`, `${MNT}/data/shaders`, `${work}/other`, `${MNT}/tmp`, `${MNT}/config/reclaim`]) mkdirSync(d, { recursive: true });
  goCache(`${home}/.cache/go-build`);
  writeFileSync(`${home}/.cache/go-build/00/a-d`, randomBytes(8 << 20));
  must(sh("cp", ["--reflink=always", `${home}/.cache/go-build/00/a-d`, `${home}/.cache/go-build/00/b-d`]), "reflink");
  writeFileSync(`${home}/.cache/go-build/01/c-d`, randomBytes(1 << 20));
  writeFileSync(`${home}/.cache/gopls/index`, randomBytes(2 << 20));
  writeFileSync(`${home}/.npm/_cacache/blob`, randomBytes(1 << 20));
  writeFileSync(`${home}/.bun/install/cache/sdk@2.0.0@@@1/lib/credentials/index.js`, randomBytes(256 << 10));
  writeFileSync(`${MNT}/data/shaders/blob`, randomBytes(256 << 10));
  symlinkSync(`${MNT}/data/shaders`, `${home}/.cache/mesa_shader_cache`);
  // a lane's Go cache inside a never tree, named by a cache line: one entry
  // last used ten days ago, one now
  goCache(`${work}/gocache`);
  writeFileSync(`${work}/gocache/02/old-d`, randomBytes(1 << 20));
  const tenDays = Date.now() / 1000 - 10 * 86400;
  utimesSync(`${work}/gocache/02/old-d`, tenDays, tenDays);
  writeFileSync(`${work}/gocache/03/new-d`, randomBytes(1 << 20));
  writeFileSync(`${work}/other/data`, randomBytes(64 << 10));
  writeFileSync(
    `${MNT}/config/reclaim/config`,
    `unattended go-build\nunattended npm\nunattended bun\nnever ~/.cache/gopls\nnever ${MNT}/data\nnever ${work}\ncache go-build ${work}/gocache\n`,
  );

  const survey = sh(bin, ["survey", "--json", "--processes", "1"], env);
  check(survey.code === 0, `survey exits 0 (got ${survey.code} ${survey.err.trim()})`);
  const report = JSON.parse(survey.out || "{}");
  const plan: string = report.plan ?? "";
  const ids: string[] = (report.items ?? []).map((i: { id: string }) => i.id);
  checks.push(`info plan ${plan}, items ${JSON.stringify(ids)}, refused ${JSON.stringify(report.refused)}, notCaches ${JSON.stringify(report.notCaches)}`);
  const refused: string[] = report.refused ?? [];
  check(refused.some((r) => r.includes(".cache/gopls")), "the configured never-touch ~/.cache/gopls is refused by the survey");
  check(refused.some((r) => r.includes(".cache/mesa_shader_cache") && r.includes(`${MNT}/data/shaders`)), "the shaders root, a link into the never tree, is refused naming the link and its target");
  check(ids.includes(`bun:${home}/.bun/install/cache`), "the bun cache, whose package ships lib/credentials/ code, is listed");
  const trim5 = `go-build:${work}/gocache:trim-5d`;
  check(ids.includes(`go-build:${work}/gocache`) && ids.includes(trim5) && !ids.includes(`go-build:${work}/gocache:trim-14d`), "the cache line's Go cache is listed inside its never tree, with a 5-day trim and no 14-day one");
  check(!ids.some((i) => i.includes(`${work}/other`)), "nothing else of the never tree is listed");

  const before = sh(bin, ["apply", "--plan", plan, "--json"], env);
  check(before.code === 2 && before.out.includes("NeedsConsent"), `apply with no consent flag fails NeedsConsent, exit 2 (got ${before.code})`);
  const unknown = sh(bin, ["apply", "--plan", "p0123", "--yes", "--json"], env);
  check(unknown.code === 3 && unknown.out.includes("NoPlan"), `an unknown plan id fails NoPlan, exit 3 (got ${unknown.code})`);
  const forcedNever = sh(bin, ["apply", "--plan", plan, "--yes", "--force", "--items", `gopls:${home}/.cache/gopls`, "--json"], env);
  check(forcedNever.code === 2 && /Unknown|Refused/.test(forcedNever.out) && existsSync(`${home}/.cache/gopls/index`), `--yes --force naming the never-touch gopls cache is refused (exit ${forcedNever.code}: ${forcedNever.out.trim()}) and it stays`);

  const dry: Applied = JSON.parse(sh(bin, ["apply", "--plan", plan, "--yes", "--dry-run", "--json"], env).out || "{}");
  const would = (dry.results ?? []).filter((r) => r.outcome === "would");
  check(would.length >= 3 && dry.expected === would.reduce((s, r) => s + r.expected, 0) && (dry.byRule ?? []).length >= 2 && dry.removed === 0, `a dry run expects ${dry.expected} bytes, the sum of the ${would.length} items it would remove, rule by rule`);

  const trimmed: Applied = JSON.parse(sh(bin, ["apply", "--plan", plan, "--yes", "--items", trim5, "--json"], env).out || "{}");
  const t = trimmed.results?.[0];
  check(!!t && t.outcome === "removed" && t.files === 1 && !existsSync(`${work}/gocache/02/old-d`) && existsSync(`${work}/gocache/03/new-d`) && existsSync(`${work}/gocache/README`), `the 5-day trim removes the entry unused for ten days only (${JSON.stringify(t)})`);

  appendFileSync(`${home}/.npm/_cacache/blob`, randomBytes(64 << 10));
  const f0 = free();
  const applied = sh(bin, ["apply", "--plan", plan, "--yes", "--json"], env);
  const f1 = free();
  check(applied.code === 0, `apply --yes exits 0 (got ${applied.code} ${applied.err.trim()})`);
  const receipt: Applied = JSON.parse(applied.out || "{}");
  checks.push(`info receipt ${JSON.stringify(receipt)}`);
  const go = (receipt.results ?? []).find((r) => r.id === `go-build:${home}/.cache/go-build`);
  const lane = (receipt.results ?? []).find((r) => r.id === `go-build:${work}/gocache`);
  const npm = (receipt.results ?? []).find((r) => r.rule === "npm");
  const bun = (receipt.results ?? []).find((r) => r.rule === "bun");
  check(!!go && go.outcome === "removed" && existsSync(`${home}/.cache/go-build`) && !existsSync(`${home}/.cache/go-build/00`), "go-build (unattended) is emptied and its folder kept");
  check(!!go && go.own === go.expected && go.allocated >= 9 << 20 && go.own < go.allocated, `go-build's receipt is measured from the item: own ${go?.own} (the clone pair shares 8 MiB) of ${go?.allocated} allocated`);
  check(!!lane && lane.outcome === "stale", "the lane cache, trimmed since the survey, is skipped as stale");
  check(!!bun && bun.outcome === "removed", "the bun cache is emptied");
  check(!!npm && npm.outcome === "stale" && existsSync(`${home}/.npm/_cacache/blob`), `npm, written since the survey, is skipped as stale and stays (${npm?.detail})`);
  check(existsSync(`${home}/.cache/gopls/index`) && existsSync(`${MNT}/data/shaders/blob`) && existsSync(`${work}/other/data`), "gopls, the shaders target and the rest of the never tree stay");
  const gained = f1 - f0;
  const v = receipt.volumes?.[0];
  check(receipt.volumes?.length === 1 && Math.abs(gained - v.gained) <= 64 << 10, `the volume gained ${gained} bytes; the receipt reads ${v?.gained} once for the apply (within one 64 KiB metadata node)`);
  check(!!v && /accounted/i.test(v.mark._tag) && v.removed === receipt.removed, `on a quiet volume the gain is accounted for by the ${receipt.removed} bytes removed (${JSON.stringify(v?.mark)})`);
  const again = sh(bin, ["apply", "--plan", plan, "--yes", "--json"], env);
  check(again.code === 0 && (JSON.parse(again.out || "{}").results ?? [1]).every((r: { outcome: string }) => r.outcome === "stale"), "applying the same plan again removes nothing: every item is stale (idempotent)");
  const fresh = JSON.parse(sh(bin, ["survey", "--json", "--processes", "1"], env).out || "{}");
  const forced = sh(bin, ["apply", "--plan", fresh.plan, "--force", "--json"], env);
  check(forced.code === 0 && readdirSync(`${home}/.npm/_cacache`).length === 0 && existsSync(`${home}/.cache/gopls/index`), `a new survey and --force empties npm and still not the never-touch gopls (exit ${forced.code})`);
} finally {
  sh("sudo", ["-n", "umount", MNT]);
  rmSync(ROOT, { recursive: true, force: true });
}
console.log(checks.join("\n"));
console.log(failed === 0 ? "FIXTURE PASS" : `FIXTURE FAIL (${failed})`);
process.exit(failed === 0 ? 0 : 1);
