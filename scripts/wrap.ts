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

type Env = Record<string, string | undefined>;
type Way = { how: string; prefix: (env: Env) => string[] };
const OUTSIDE = "RECLAIM_OUTSIDE";
const ALONE = "the stand-ins alone: this host gives no pid namespace";

const linux = (): Way => {
  const [uid, gid] = [process.getuid!(), process.getgid!()];
  // setpriv gives the user back; env gives back what sudo sets itself.
  const back = (env: Env) => ["env", ...["PATH", "HOME", "TMPDIR"].flatMap((k) => (env[k] === undefined ? [] : [`${k}=${env[k]}`]))];
  // By name, not -E: the sudo of a newer Ubuntu ignores that. The values stay out of the command line, which every user can read.
  const keep = (env: Env) => `--preserve-env=${Object.keys(env).filter((k) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(k)).join(",")}`;
  const ways: Way[] = [
    { how: "a pid namespace (sudo unshare)", prefix: (env) => ["sudo", "-n", keep(env), "unshare", "--pid", "--fork", "--mount-proc", "--kill-child", "setpriv", "--reuid", `${uid}`, "--regid", `${gid}`, "--init-groups", ...back(env), ...first] },
    { how: "a pid namespace of a user namespace", prefix: () => ["unshare", "--user", "--map-current-user", "--pid", "--fork", "--mount-proc", "--kill-child", ...first] },
  ];
  // A way that loses the environment is none: what runs in it could not tell that it does, and would wrap itself again.
  const env = { ...process.env, [OUTSIDE]: "probe" };
  const works = (w: Way) => {
    const [tool, ...args] = w.prefix(env);
    return spawnSync(tool!, [...args, "sh", "-c", `[ "$${OUTSIDE}" = probe ]`], { stdio: "ignore", env }).status === 0;
  };
  return ways.find(works) ?? { how: ALONE, prefix: () => [] };
};

let known: Way | undefined;
const way = () =>
  (known ??= process.platform === "darwin" ? { how: "a sandbox that denies signals", prefix: () => ["/usr/bin/sandbox-exec", "-p", profile()] } : linux());

/** What the variable says: the process that made the wrap, its pid namespace, and how. */
const said = () => {
  const [pid = "", space = "", ...words] = (process.env[OUTSIDE] ?? "").split(" ");
  return { pid, space, how: words.join(" ") };
};

/** How this host wraps a command; inside a wrap, that wrap. */
export const how = () => (inWrap() ? said().how : way().how);
/** Whether it can. */
export const holds = () => way().how !== ALONE;

const spaceOf = () => (process.platform === "linux" ? readlinkSync("/proc/self/ns/pid") : "");

/** argv wrapped, and env with the variable by which what runs inside proves that it is (inWrap). */
export const wrapped = (argv: string[], env: Env = process.env) => {
  const all: Env = { ...env, [OUTSIDE]: `${process.pid} ${spaceOf()} ${way().how}` };
  return { argv: [...way().prefix(all), ...argv], env: all };
};

/** Whether this process is inside a wrap: the one that made it is out of a signal's reach. A variable that only says so does not do. */
export const inWrap = (): boolean => {
  const { pid, space, how } = said();
  if (!pid) return false;
  if (process.platform === "linux") return space !== spaceOf() || how === ALONE;
  try {
    process.kill(Number(pid), 0);
    return false;
  } catch (e) {
    return (e as { code?: string }).code === "EPERM";
  }
};

mkdirSync(tmpdir(), { recursive: true });
