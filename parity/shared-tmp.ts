// A Bun preload for the reclaim skill's own survey.ts, which reads the shared
// /private/tmp whatever its environment says: its one line that names that
// folder names PARITY_TMP instead, so a comparison reads nothing outside the
// generated home. Every other byte of the script runs as it is.
import { plugin } from "bun";
import { readFileSync } from "node:fs";

const line = "const TMP = existsSync('/private/tmp') ? '/private/tmp' : '/tmp';";

plugin({
  name: "shared-tmp",
  setup(build) {
    build.onLoad({ filter: /\/scripts\/survey\.ts$/ }, ({ path }) => {
      const text = readFileSync(path, "utf8");
      if (text.split(line).length !== 2) throw new Error("the skill's survey.ts no longer has its one TMP line");
      return { contents: text.replace(line, `const TMP = ${JSON.stringify(process.env.PARITY_TMP)};`), loader: "ts" };
    });
  },
});
