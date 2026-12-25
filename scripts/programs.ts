// How every script here gets the program it tests, and the only way: subject()
// gives a launcher in place of the binary. It is on no PATH but the one of the
// stand-ins below: before each run the launcher looks up, on the PATH it was
// given, each name `reclaim programs` prints, and refuses to run where one is
// not a stand-in of ours. So no test reaches the host's kill, launchctl, docker
// or package managers. A script that is not inside the wrap (wrap.ts) starts
// itself again in it.
import { spawn, spawnSync } from "node:child_process";
import { appendFileSync, chmodSync, constants, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { how, inWrap, wrapped } from "./wrap.ts";

if (!inWrap()) {
  if (process.env.RECLAIM_OUTSIDE) throw new Error("the wrap this script was started in does not hold: a signal reaches outside it");
  const w = wrapped([process.execPath, ...process.argv.slice(1)]);
  const p = spawn(w.argv[0]!, w.argv.slice(1), { stdio: "inherit", env: { ...process.env, ...w.env } });
  for (const s of ["SIGINT", "SIGTERM"] as const) process.on(s, () => p.kill(s));
  process.exit(await new Promise<number>((done) => p.on("close", (code) => done(code ?? 1)).on("error", (e) => (console.error(e.message), done(1)))));
}

/** Where the stand-ins are and write down what was asked of them. A sandbox of a script lets it be written. */
export const ledger = mkdtempSync(join(realpathSync(process.env.PARITY_DIR ?? tmpdir()), "reclaim-tools-"));
const book = (name: string) => join(ledger, name);
const lines = (name: string) => (existsSync(book(name)) ? readFileSync(book(name), "utf8").split("\n").filter(Boolean) : []);
for (const f of ["planted", "violations", "launches", "ran", "roots"]) writeFileSync(book(f), "");

const second = '[ "$1" = stand-in ] && exit 42';

/** Writes a stand-in for the program name in the folder dir, and runs it once before anything can look past it for the real one. */
export const standIn = (dir: string, name: string, body: string) => {
  mkdirSync(dir, { recursive: true });
  for (const at of new Set([dir, realpathSync(dir)])) if (!lines("roots").includes(at)) appendFileSync(book("roots"), `${at}\n`);
  const path = join(dir, name);
  writeFileSync(path, `#!/bin/sh\n${second}\n${body}\n`);
  chmodSync(path, 0o755);
  if (spawnSync(path, ["stand-in"], { env: {} }).status !== 42) throw new Error(`the stand-in for ${name} does not run`);
};

/** Names a process the calling script started for the program under test to stop: kill signals no other. */
export const planted = (pid: number) => {
  if (!(pid > 1)) throw new Error(`no process: ${pid}`);
  appendFileSync(book("planted"), `${pid}\n`);
  return pid;
};

const real = book("reclaim-under-test");
let names: string[] = [];

const refuses = (what: string) => `{ echo "${what}" >> '${ledger}/violations'; echo "stand-ins: ${what}" >&2; exit 97; }`;

/** What each name runs in place of the program. sync, df and sleep change nothing; git may read. */
const body = (name: string): string => {
  const wrote = `echo "${name} $*" >> '${ledger}/ran'`;
  if (name === "sync" || name === "df" || name === "sleep") return `exec /bin/${name} "$@"`;
  if (name === "kill")
    return `${wrote}
if [ $# = 2 ] && [ "$1" = -TERM ]; then
  while read -r pid; do [ "$pid" = "$2" ] && { kill -TERM "$2"; exit; }; done < '${ledger}/planted'
fi
${refuses("kill $*: not a planted process")}`;
  if (name === "pkill" || name === "killall") return refuses(`${name} $*`);
  if (name === "git")
    return `word() {
  while [ $# -gt 0 ]; do
    case $1 in -C | -c) shift 2 ;; -*) shift ;; *) echo "$1 $2"; return ;; esac
  done
}
case "$(word "$@") " in
"status "* | "rev-list "* | "check-ignore "* | "ls-files "* | "rev-parse "* | "log "* | "for-each-ref "* | "stash list "* | "worktree list "* | "branch --show-current ") exec /usr/bin/git "$@" ;;
esac
${refuses("git $*: it may only read")}`;
  return `${wrote}\nexit 1`;
};

/** The program at path, or the one the build made: what the scripts run in its place. */
export const subject = (path = join(import.meta.dir, "..", "bin", "reclaim")): string => {
  // A copy: a sandbox of a script may close the folder of the repository.
  copyFileSync(resolve(path), real, constants.COPYFILE_FICLONE);
  chmodSync(real, 0o755);
  const said = spawnSync(real, ["programs"], { encoding: "utf8", env: { HOME: ledger, PATH: "" } });
  names = said.stdout.split("\n").filter(Boolean);
  if (said.status !== 0 || !names.includes("kill")) throw new Error(`${path} does not say what it runs: ${said.stderr}`);
  for (const n of ["pkill", "killall"]) if (!names.includes(n)) names.push(n);
  for (const n of names) standIn(tools, n, body(n));
  for (const n of ["kill", "pkill", "killall", "sync", "df", "sleep"]) standIn(bare, n, body(n));
  writeFileSync(join(bare, "absent"), names.filter((n) => !existsSync(join(bare, n))).join("\n") + "\n");
  const launcher = book("reclaim");
  writeFileSync(
    launcher,
    `#!/bin/sh
set -f
IFS=:
for n in ${names.join(" ")}; do
  at= absent=
  for d in $PATH; do
    [ -x "$d/$n" ] && at=$d/$n && break
    [ -f "$d/absent" ] && while read -r a; do [ "$a" = "$n" ] && absent=1; done < "$d/absent"
  done
  [ -z "$at" ] && [ -n "$absent" ] && continue
  [ -z "$at" ] && ${refuses("$n: no stand-in on PATH")}
  ours=
  while read -r root; do [ "\${at%/*}" = "$root" ] && ours=1; done < '${ledger}/roots'
  [ -z "$ours" ] && ${refuses("$n: $at is outside the scratch folders")}
  { read -r a; read -r b; } < "$at"
  [ "$b" = '${second}' ] || ${refuses("$n: $at is no stand-in")}
done
echo "$PATH" >> '${ledger}/launches'
exec '${real}' "$@"
`,
  );
  chmodSync(launcher, 0o755);
  return launcher;
};

/** The file the launcher runs: what the program itself knows as its path. */
export const itself = () => real;
/** Every name the program under test may run, with pkill and killall. */
export const toolNames = () => names;

/** The PATH with a stand-in for every program. */
export const tools = join(ledger, "tools");
/** One without package managers, git and the like: none is found, as where they are not installed. */
export const bare = join(ledger, "bare");

/** What was refused so far. */
export const violations = () => lines("violations");
/** Takes back the refusals a step provoked on purpose. */
export const forgive = () => writeFileSync(book("violations"), "");

process.on("exit", (code) => {
  const [wrong, launches] = [violations(), lines("launches")];
  for (const w of wrong) console.log(`FAIL a program of the host was asked for: ${w}`);
  if (process.env.RECLAIM_AUDIT) appendFileSync(process.env.RECLAIM_AUDIT, `${JSON.stringify({ script: basename(process.argv[1]!), launches: launches.length, tools: names.length, violations: wrong, how: how() })}\n`);
  rmSync(ledger, { recursive: true, force: true });
  if (wrong.length > 0 && code === 0) process.exitCode = 1;
});
