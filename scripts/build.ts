// Builds bin/reclaim with the Ergo compiler named by ERGO, else the ergo on
// PATH. The compiler writes beside the binary, and the result is moved over
// it only when the build succeeded, so bin/reclaim is the old one or the new
// one, never part of one. Installs nothing.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, renameSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";

const root = join(import.meta.dir, "..");
const out = join(root, "bin", "reclaim");
const made = `${out}.${process.pid}.new`;

const stop = (why: string): never => {
  rmSync(made, { force: true });
  console.error(`reclaim: ${why}`);
  process.exit(1);
};

const named = process.env.ERGO || "ergo";
const ergo = named.includes("/") ? resolve(named) : Bun.which(named);
if (!ergo || !existsSync(ergo)) stop("no Ergo compiler: set ERGO, or put ergo on PATH (the pin is in ergo-toolchain.json)");

mkdirSync(join(root, "bin"), { recursive: true });
const built = spawnSync(ergo!, ["build", "./cmd/reclaim", "-o", made], { cwd: root, stdio: ["ignore", 2, 2], env: { ...process.env, ERGO_FALLBACK: "on" } });
if (built.error) stop(`cannot run ${ergo}: ${built.error.message}`);
if (built.status !== 0) stop(`ergo build failed (${built.signal ?? `exit ${built.status}`})`);
if (!existsSync(made)) stop("ergo build wrote no binary");
renameSync(made, out);
console.log("bin/reclaim");
