// Runs a command so that no signal of it reaches a process outside: a step of
// the gate runs a program that stops processes, and a mistake in one must cost
// the host nothing. macOS: a sandbox profile that denies every signal but to
// processes of the same sandbox. Linux: a pid namespace, which names no process
// outside; where the host gives none, the stand-ins of programs.ts are what is
// left, and `how` says so.
import { spawnSync } from "node:child_process";
import { mkdirSync, readlinkSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const repo = realpathSync(join(import.meta.dir, ".."));

/** The rules on signals, which each narrower profile of a script repeats: a nested sandbox does not keep the outer one's. */
export const noSignals = "(deny signal)\n(allow signal (target self))\n(allow signal (target children))\n(allow signal (target same-sandbox))\n";

/** Also closes the network, and writes outside the repository and the temp folder. ps is setuid: no sandbox runs it, and it signals nothing. */
const profile = () => {
  const writable = [repo, realpathSync(tmpdir()), "/dev", ...(process.env.PARITY_DIR ? [realpathSync(process.env.PARITY_DIR)] : [])];
  return `(version 1)
(allow default)
(deny network*)
(allow network* (local unix) (remote unix))
${noSignals}(deny file-write*)
(allow file-write* ${writable.map((d) => `(subpath ${JSON.stringify(d)})`).join(" ")})
(allow process-exec (literal "/bin/ps") (literal "/usr/bin/sandbox-exec") (with no-sandbox))
`;
};

/** The first process of a pid namespace collects the ones whose parent is gone: a shell that waits does. */
const first = ["sh", "-c", '"$@"; exit $?', "wrap"];

const linux = (): { how: string; prefix: string[] } => {
  const [uid, gid] = [process.getuid!(), process.getgid!()];
  // setpriv gives the user back; env gives back what sudo sets itself.
  const back = ["env", ...["PATH", "HOME", "TMPDIR"].flatMap((k) => (process.env[k] === undefined ? [] : [`${k}=${process.env[k]}`]))];
  const ways = [
    { how: "a pid namespace (sudo unshare)", prefix: ["sudo", "-n", "-E", "unshare", "--pid", "--fork", "--mount-proc", "--kill-child", "setpriv", "--reuid", `${uid}`, "--regid", `${gid}`, "--init-groups", ...back, ...first] },
    { how: "a pid namespace of a user namespace", prefix: ["unshare", "--user", "--map-current-user", "--pid", "--fork", "--mount-proc", "--kill-child", ...first] },
  ];
  return ways.find((w) => spawnSync(w.prefix[0]!, [...w.prefix.slice(1), "true"], { stdio: "ignore" }).status === 0) ?? { how: "the stand-ins alone: this host gives no pid namespace", prefix: [] };
};

let known: { how: string; prefix: string[] } | undefined;
const way = () =>
  (known ??= process.platform === "darwin" ? { how: "a sandbox that denies signals", prefix: ["/usr/bin/sandbox-exec", "-p", profile()] } : linux());

/** How this host wraps a command. */
export const how = () => way().how;
/** Whether it can. */
export const holds = () => way().prefix.length > 0;

const spaceOf = () => (process.platform === "linux" ? readlinkSync("/proc/self/ns/pid") : "");
const OUTSIDE = "RECLAIM_OUTSIDE";

/** argv wrapped, and the variable by which what runs inside proves that it is (inWrap). */
export const wrapped = (argv: string[]) => ({ argv: [...way().prefix, ...argv], env: { [OUTSIDE]: `${process.pid} ${spaceOf()} ${way().prefix.length === 0 ? "alone" : ""}` } });

/** Whether this process is inside a wrap: the one that made it is out of a signal's reach. A variable that only says so does not do. */
export const inWrap = (): boolean => {
  const [pid, space, alone] = (process.env[OUTSIDE] ?? "").split(" ");
  if (!pid) return false;
  if (process.platform === "linux") return space !== spaceOf() || alone === "alone";
  try {
    process.kill(Number(pid), 0);
    return false;
  } catch (e) {
    return (e as { code?: string }).code === "EPERM";
  }
};

mkdirSync(tmpdir(), { recursive: true });
