// The apply acceptance on a real file system: a btrfs volume made in a loop
// image under a new temp folder (mounting it needs passwordless sudo)
// holding a sample home with a reflink clone pair; runs the reclaim binary
// given as argv[2] against it only (HOME, TMPDIR and the XDG folders all
// point inside), then unmounts and removes the folder. Nothing outside it
// is touched. Usage: bun scripts/fixture.ts <reclaim-binary>
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync, appendFileSync, existsSync, rmSync, mkdtempSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { tmpdir } from "node:os";

const bin = process.argv[2];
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

mkdirSync(MNT, { recursive: true });
must(sh("truncate", ["-s", "1G", IMG]), "truncate");
must(sh("mkfs.btrfs", ["-q", "-f", IMG]), "mkfs");
must(sh("sudo", ["-n", "mount", "-o", "loop", IMG, MNT]), "mount");
try {
  must(sh("sudo", ["-n", "chown", `${process.getuid!()}:${process.getgid!()}`, MNT]), "chown");
  const home = `${MNT}/home`;
  const env = { HOME: home, TMPDIR: `${MNT}/tmp`, XDG_CONFIG_HOME: `${MNT}/config`, XDG_STATE_HOME: `${MNT}/state` };
  for (const d of [`${home}/.cache/go-build/00`, `${home}/.cache/gopls`, `${home}/.npm/_cacache`, `${MNT}/tmp`, `${MNT}/config/reclaim`]) mkdirSync(d, { recursive: true });
  writeFileSync(`${home}/.cache/go-build/00/a`, randomBytes(8 << 20));
  must(sh("cp", ["--reflink=always", `${home}/.cache/go-build/00/a`, `${home}/.cache/go-build/00/b`]), "reflink");
  writeFileSync(`${home}/.cache/go-build/00/c`, randomBytes(1 << 20));
  writeFileSync(`${home}/.cache/gopls/index`, randomBytes(2 << 20));
  writeFileSync(`${home}/.npm/_cacache/blob`, randomBytes(1 << 20));
  writeFileSync(`${MNT}/config/reclaim/config`, "unattended go-build\nunattended npm\nnever ~/.cache/gopls\n");

  const survey = sh(bin, ["survey", "--json", "--processes", "1"], env);
  check(survey.code === 0, `survey exits 0 (got ${survey.code} ${survey.err.trim()})`);
  const report = JSON.parse(survey.out || "{}");
  const plan: string = report.plan ?? "";
  const ids: string[] = (report.items ?? []).map((i: { iD?: string; id?: string }) => i.iD ?? i.id);
  checks.push(`info plan ${plan}, items ${JSON.stringify(ids)}, refused ${JSON.stringify(report.refused)}`);
  check((report.refused ?? []).some((r: string) => r.includes(".cache/gopls")), "the configured never-touch ~/.cache/gopls is refused by the survey");

  const before = sh(bin, ["apply", "--plan", plan, "--json"], env);
  check(before.code === 2 && before.out.includes("NeedsConsent"), `apply with no consent flag fails NeedsConsent, exit 2 (got ${before.code})`);
  const unknown = sh(bin, ["apply", "--plan", "p0123", "--yes", "--json"], env);
  check(unknown.code === 3 && unknown.out.includes("NoPlan"), `an unknown plan id fails NoPlan, exit 3 (got ${unknown.code})`);
  const forcedNever = sh(bin, ["apply", "--plan", plan, "--yes", "--force", "--items", `gopls:${home}/.cache/gopls`, "--json"], env);
  check(forcedNever.code === 2 && /Unknown|Refused/.test(forcedNever.out) && existsSync(`${home}/.cache/gopls/index`), `--yes --force naming the never-touch gopls cache is refused (exit ${forcedNever.code}: ${forcedNever.out.trim()}) and it stays`);

  appendFileSync(`${home}/.npm/_cacache/blob`, randomBytes(64 << 10));
  const f0 = free();
  const applied = sh(bin, ["apply", "--plan", plan, "--yes", "--json"], env);
  const f1 = free();
  check(applied.code === 0, `apply --yes exits 0 (got ${applied.code} ${applied.err.trim()})`);
  const receipt = JSON.parse(applied.out || "{}");
  checks.push(`info receipt ${JSON.stringify(receipt)}`);
  const results: { iD?: string; id?: string; outcome: string; detail: string; expected: number; freed: number; measured: boolean; rule: string }[] = receipt.results ?? [];
  const go = results.find((r) => r.rule === "go-build");
  const npm = results.find((r) => r.rule === "npm");
  check(!!go && go.outcome === "removed" && !existsSync(`${home}/.cache/go-build`), "go-build (unattended) is removed");
  check(!!npm && npm.outcome === "stale" && existsSync(`${home}/.npm/_cacache/blob`), `npm, written since the survey, is skipped as stale and stays (${npm?.detail})`);
  check(existsSync(`${home}/.cache/gopls/index`), "gopls (never-touch) stays");
  check(!!go && go.measured && go.freed === receipt.freed, "the receipt's freed bytes are go-build's measured volume gain");
  const gained = f1 - f0;
  check(Math.abs(gained - receipt.freed) <= 64 << 10, `the volume gained ${gained} bytes; the receipt says ${receipt.freed} (within one 64 KiB metadata node)`);
  check(!!go && go.expected <= go.freed && go.freed >= 9 << 20, `go-build expected ${go?.expected} (exclusive bytes; the clone pair shares 8 MiB) and freed ${go?.freed} (the pair once plus the 1 MiB file)`);
  const again = sh(bin, ["apply", "--plan", plan, "--yes", "--json"], env);
  check(again.code === 0 && JSON.parse(again.out).results.every((r: { outcome: string }) => r.outcome === "stale"), "applying the same plan again removes nothing: every item is stale (idempotent)");
  const fresh = JSON.parse(sh(bin, ["survey", "--json", "--processes", "1"], env).out || "{}");
  const forced = sh(bin, ["apply", "--plan", fresh.plan, "--force", "--json"], env);
  check(forced.code === 0 && !existsSync(`${home}/.npm/_cacache`) && existsSync(`${home}/.cache/gopls/index`), `a new survey and --force removes npm and still not the never-touch gopls (exit ${forced.code})`);
} finally {
  sh("sudo", ["-n", "umount", MNT]);
  rmSync(ROOT, { recursive: true, force: true });
}
console.log(checks.join("\n"));
console.log(failed === 0 ? "FIXTURE PASS" : `FIXTURE FAIL (${failed})`);
process.exit(failed === 0 ? 0 : 1);
