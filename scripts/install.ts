// Installs reclaim for this user: builds the commit checked out here with the
// compiler at the pin of ergo-toolchain.json (ERGO names it, else it is built in
// a scratch folder), and puts it in place whole or not at all.
//
//   PREFIX/installs/ID/    one install: reclaim, built.json, and reclaim.previous,
//                          a link to the program it replaced
//   PREFIX/bin             a link to the install in use
//   ~/.local/bin/reclaim   a link to PREFIX/bin/reclaim
//
// The install in use changes with one rename, of the link PREFIX/bin, so its
// program, its record and its way back change together. A kill before the rename
// leaves the old install, one after it the new. The first install counts from
// when its command is there, which is made last.
//
// Usage: bun scripts/install.ts [--prefix DIR] [--bin DIR]
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, delimiter, join, resolve } from "node:path";
import { compiler, must, root } from "../bench/build.ts";

/** What an install was built from. `back` is the line that undoes it. */
export type Record = { reclaim: string; ergo: string; sha256: string; installed: string; back: string };

export const placesOf = (prefix: string, bin: string) => ({
  installs: join(prefix, "installs"),
  current: join(prefix, "bin"),
  program: join(prefix, "bin", "reclaim"),
  record: join(prefix, "bin", "built.json"),
  previous: join(prefix, "bin", "reclaim.previous"),
  bin,
  command: join(bin, "reclaim"),
});
export type Places = ReturnType<typeof placesOf>;

export const sha256 = (file: string) => createHash("sha256").update(readFileSync(file)).digest("hex");
const quoted = (path: string) => `'${path.replaceAll("'", "'\\''")}'`;
const at = (path: string) => lstatSync(path, { throwIfNoEntry: false });

/** Nothing is replaced that an install did not make. */
const refuseOthers = (p: Places) => {
  const command = at(p.command);
  if (command && !(command.isSymbolicLink() && readlinkSync(p.command) === p.program)) throw new Error(`${p.command} is not of this install: move it away, or name another folder with --bin`);
  const current = at(p.current);
  if (current && !current.isSymbolicLink()) throw new Error(`${p.current} is not of an install: name another folder with --prefix`);
};

/** An install that nothing leads to goes after this long: until then it may be one that another run is making. */
const unusedFor = 60 * 60_000;

/** Puts the program built in place, one change of the disk at a time: the law stops it after each. */
export function* placing(built: string, from: Pick<Record, "reclaim" | "ergo">, p: Places): Generator<string, Record> {
  refuseOthers(p);
  const old = at(p.current) ? basename(readlinkSync(p.current)) : undefined;
  const id = `${from.reclaim.slice(0, 12)}-${Date.now()}-${process.pid}`;
  const home = join(p.installs, id);
  const swap = `${p.current}.${id}`;
  // A rename over the link, not into the folder it leads to.
  const over = process.platform === "darwin" ? "mv -fh" : "mv -fT";
  const back = old ? `ln -sfn ${quoted(`installs/${old}`)} ${quoted(`${p.current}.back`)} && ${over} ${quoted(`${p.current}.back`)} ${quoted(p.current)}` : `rm ${quoted(p.command)}`;
  const record: Record = { ...from, sha256: sha256(built), installed: new Date().toISOString(), back };

  mkdirSync(p.bin, { recursive: true });
  mkdirSync(home, { recursive: true });
  yield "its folder";
  copyFileSync(built, join(home, "reclaim"));
  chmodSync(join(home, "reclaim"), 0o755);
  yield "its program";
  writeFileSync(join(home, "built.json"), `${JSON.stringify(record, null, 2)}\n`);
  yield "its record";
  if (old) symlinkSync(join("..", old, "reclaim"), join(home, "reclaim.previous"));
  yield "its way back";
  symlinkSync(join("installs", id), swap);
  yield "the new link";
  renameSync(swap, p.current);
  yield "the rename";
  if (!at(p.command)) symlinkSync(p.program, p.command);
  yield "the command";
  for (const name of readdirSync(p.installs)) {
    const one = join(p.installs, name);
    if (name === id || name === old || Date.now() - statSync(one).mtimeMs < unusedFor) continue;
    rmSync(one, { recursive: true, force: true });
    rmSync(`${p.current}.${name}`, { force: true });
    yield "an unused install removed";
  }
  return record;
}

/** The compiler ERGO names, or the pinned one built in scratch. Its Go cache is there too: a cleaner may empty the host's during a build. */
export const pinned = (scratch: string): string => {
  const before = process.env.GOCACHE;
  process.env.GOCACHE = join(scratch, "go-build");
  try {
    return compiler(scratch).ergo;
  } finally {
    if (before === undefined) delete process.env.GOCACHE;
    else process.env.GOCACHE = before;
  }
};

/** The record of the install in use, when its program is still the one it was made with. */
const inUse = (p: Places): Record | undefined => {
  if (!existsSync(p.record) || !existsSync(p.program)) return undefined;
  const record = JSON.parse(readFileSync(p.record, "utf8")) as Record;
  return sha256(p.program) === record.sha256 ? record : undefined;
};

const install = (p: Places): { record: Record; fresh: boolean } => {
  refuseOthers(p);
  const reclaim = must(["git", "rev-parse", "HEAD"], root).trim();
  const pin = (JSON.parse(must(["git", "show", `${reclaim}:ergo-toolchain.json`], root)) as { ergo: string }).ergo;
  if (must(["git", "status", "--porcelain"], root)) console.error(`install: the changes not committed here are left out: this installs ${reclaim.slice(0, 12)}`);
  const now = inUse(p);
  if (now && now.reclaim === reclaim && now.ergo === pin) {
    if (!at(p.command)) {
      mkdirSync(p.bin, { recursive: true });
      symlinkSync(p.program, p.command);
    }
    return { record: now, fresh: false };
  }

  const scratch = mkdtempSync(join(tmpdir(), "reclaim-install-"));
  process.once("exit", () => rmSync(scratch, { recursive: true, force: true }));
  // The commit's own files, so that what is recorded is what was built.
  const source = join(scratch, "source");
  mkdirSync(source);
  must(["git", "archive", "-o", join(scratch, "source.tar"), reclaim], root);
  must(["tar", "-xf", join(scratch, "source.tar"), "-C", source], scratch);
  const ergo = pinned(scratch);
  const said = must([ergo, "version"], scratch).split("\n")[0]!;
  if (!said.includes(`-${pin.slice(0, 12)}`) || said.includes("+dirty")) throw new Error(`the compiler says "${said}", and the pin is ${pin}: set ERGO to one built at the pin, or leave it out and it is built here`);
  must([process.execPath, "scripts/build.ts"], source, { ...process.env, ERGO: ergo, GOMAXPROCS: process.env.GOMAXPROCS ?? "4" });

  const steps = placing(join(source, "bin", "reclaim"), { reclaim, ergo: pin }, p);
  for (;;) {
    const step = steps.next();
    if (step.done) return { record: step.value, fresh: true };
  }
};

if (import.meta.main) {
  try {
    let prefix = join(homedir(), ".local", "share", "reclaim");
    let bin = join(homedir(), ".local", "bin");
    const args = process.argv.slice(2);
    while (args.length) {
      const [flag, value] = [args.shift(), args.shift()];
      if (!value || (flag !== "--prefix" && flag !== "--bin")) throw new Error("usage: bun scripts/install.ts [--prefix DIR] [--bin DIR]");
      if (flag === "--prefix") prefix = resolve(value);
      else bin = resolve(value);
    }
    const p = placesOf(prefix, bin);
    const { record, fresh } = install(p);
    console.log(`${fresh ? "installed" : "already installed"}: ${p.command}, reclaim ${record.reclaim.slice(0, 12)} built with ergo ${record.ergo.slice(0, 12)} (${p.record})`);
    console.log(`way back: ${record.back}`);
    if (!(process.env.PATH ?? "").split(delimiter).includes(bin)) console.error(`install: ${bin} is not on PATH`);
  } catch (e) {
    console.error(`install: ${(e as Error).message}`);
    process.exit(1);
  }
}
