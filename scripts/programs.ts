// The PATH the scripts give the built program. On a Mac it holds the system
// programs reclaim runs on a home that has them and no other: /usr/bin has the
// real xcrun, which would start the host's CoreSimulator for a generated home.
import { existsSync, mkdirSync, symlinkSync } from "node:fs";
import { basename, join } from "node:path";

const used = ["/bin/sync", "/bin/df", "/bin/kill", "/bin/sleep"];

/** A folder below root of links to those programs; on Linux the system's own folders. Without git where a stand-in's place must be empty. */
export const programs = (root: string, git = true): string => {
  if (process.platform !== "darwin") return "/usr/bin:/bin:/usr/sbin:/sbin";
  const dir = join(root, git ? "programs" : "programs-no-git");
  mkdirSync(dir, { recursive: true });
  for (const p of git ? ["/usr/bin/git", ...used] : used) if (!existsSync(join(dir, basename(p)))) symlinkSync(p, join(dir, basename(p)));
  return dir;
};
