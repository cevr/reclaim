// Takes a disk image away and says who is in the way. A forced detach unmounts
// the volume whatever has a file or a folder of it open; what stops it (exit
// 16) is a process that has one of the image's disks open. By then the volume
// is unmounted, so the disks are what lsof is asked about, not the mount point.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";

const run = (argv: string[]) => spawnSync(argv[0]!, argv.slice(1), { encoding: "utf8", timeout: 120_000 });

/** The disks `hdiutil attach` says it made, the image's own first. */
export const disksOf = (attached: string) => [...new Set(attached.match(/^\/dev\/disk\d+(s\d+)*/gm) ?? [])];

/** The processes that have one of the disks open, by pid and program. lsof sees this user's only. */
const holders = (disks: string[]) => {
  const nodes = disks.flatMap((d) => [d, d.replace("/disk", "/rdisk")]).filter((d) => existsSync(d));
  if (nodes.length === 0) return [];
  const pids = [...new Set(run(["lsof", "-w", "-t", ...nodes]).stdout.split("\n").filter(Boolean))];
  return pids.map((pid) => ({ pid, program: run(["ps", "-o", "comm=", "-p", pid]).stdout.trim() })).filter((h) => h.program);
};

const ofSystem = (program: string) => /^\/(System|usr\/libexec|usr\/sbin|sbin)\//.test(program);

/** What another user's process could be: those of the system that handle disks. */
const others = () =>
  run(["ps", "-axo", "user=,pid=,comm="]).stdout.split("\n").map((l) => l.trim()).filter((l) => /\/(fsck\w*|apfsd|diskarbitrationd|diskimages\w*|diskmanagementd|storagekitd|mds\w*|newfs\w*)$/.test(l)).join("; ");

/**
 * Ends when the image is gone. It waits, for 30 seconds at most and saying for
 * whom, only while each holder is a program of macOS; any other holder, or
 * none that can be named, is an error.
 */
export const detach = async (disks: string[]) => {
  const said = new Set<string>();
  for (const end = Date.now() + 30_000; ; await Bun.sleep(500)) {
    const r = run(["hdiutil", "detach", "-force", disks[0]!]);
    if (r.status === 0) return;
    const held = holders(disks);
    const names = held.map((h) => `${h.program} (pid ${h.pid})`).join(", ");
    // One that was named can end between the detach and the look at it: then once more.
    if ((held.length === 0 && said.size === 0) || !held.every((h) => ofSystem(h.program)) || Date.now() > end) {
      const who = names ? `held by ${names}` : `no process of this user holds it; of the system, these run: ${others()}`;
      throw new Error(`hdiutil detach ${disks.join(" ")}: exit ${r.status}: ${who}: ${r.stderr.trim()}`);
    }
    if (names && !said.has(names)) console.log(`waiting for ${names} to let go of the disk image`);
    if (names) said.add(names);
  }
};
