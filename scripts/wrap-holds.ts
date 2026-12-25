// The wrap (wrap.ts) on two processes: a command inside it ends the one it
// started and cannot end the one started outside, which a command without the
// wrap then ends. The environment arrives inside, or the scripts there could not
// tell where they are. Where the host has no wrap it says so and proves nothing.
// Usage: bun scripts/wrap-holds.ts
import { spawn, spawnSync } from "node:child_process";
import { how, holds, wrapped } from "./wrap.ts";

if (!holds()) {
  console.log(`wrap: ${how()}`);
  process.exit(0);
}
const outside = spawn("/bin/sleep", ["60"], { stdio: "ignore" });
let ended = false;
const over = new Promise<void>((done) => outside.on("exit", () => ((ended = true), done())));
const tries = `/bin/sleep 60 & own=$!
kill -TERM $own || exit 3
wait $own 2>/dev/null
[ $? = 143 ] || exit 4
kill -TERM "$1" 2>/dev/null && [ "$2" = darwin ] && exit 5
[ "$RECLAIM_OUTSIDE" = "$3" ] || exit 6
exit 0`;
// A number may name a process of the namespace itself, so there only the sleep outside tells.
const w = wrapped(["/bin/sh", "-c", tries, "tries", String(outside.pid), process.platform]);
w.argv.push(w.env.RECLAIM_OUTSIDE!);
const r = spawnSync(w.argv[0]!, w.argv.slice(1), { encoding: "utf8", env: w.env });
await Bun.sleep(200);
const lived = !ended;
spawnSync("/bin/sh", ["-c", 'kill -TERM "$1"', "ends", String(outside.pid)]);
await Promise.race([over, Bun.sleep(5000)]);
const ok = r.status === 0 && lived && ended;
if (!ended) outside.kill("SIGKILL");
console.log(`${ok ? "ok  " : "FAIL"} ${how()}: its own process ended (exit ${r.status}), the one outside ${lived ? "lived" : "DIED"}, and ${ended ? "ended" : "did NOT end"} without the wrap`);
process.exit(ok ? 0 : 1);
