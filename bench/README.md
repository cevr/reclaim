# The bench

`bun bench/check.ts` is the Law: it exits 1 when reclaim uses more than `budgets.json` allows, and
prints the row that is over. It needs macOS, whose kernel counts a process's instructions, a C
compiler, git and Bun. `ERGO` names the compiler; without it the one pinned in `ergo-toolchain.json`
is built in scratch first, which takes some minutes and the network.

## What is measured

| Command | What it does |
| --- | --- |
| `start` | `reclaim programs`: starts and prints a list |
| `survey-small` | `survey --json` of a small home |
| `survey-clones` | the same, 8 finished git clones and 8 projects made of APFS clones |
| `survey-100k` | the same, 100,000 files |
| `apply-dry-run` | `apply --force --dry-run` of the plan of the home of clones |
| `tend-idle` | the unattended run with 200 GiB free: nothing to do |
| `tend` | the unattended run with 20 GiB free: trims 512 of a Go cache's 1,024 entries |

Held for each: instructions, peak memory, allocations and allocated bytes, and for the binary its
size. Time and CPU are reported, not held: they follow the load.

- `world.ts` makes the homes, the same each time, in a scratch folder. The programs reclaim may run
  are stand-ins; git is the real one and is let only read.
- `measure.ts` runs each command in a sandbox that refuses a write outside that folder, a signal to
  a process the run did not start, and the network.
- The process table is made up (`replay.go.txt`): 800 processes, the same each run, put in place of
  the kernel's answer in a copy of the source. With the real one the numbers followed what else ran
  on the Mac. The size is that of the binary that ships.
- A row counts reclaim's own process (`meter.c`), not the git or df it starts.
- A third build counts allocations as it exits. About 16 MB of each row's allocated bytes is one
  block by which Ergo's runtime sets its heap floor; it is not touched, so it is not in the peak.

## The readings

A series is 40 runs and 10 of the counting build, and each number is the least. The numbers follow the
length of the paths and variables a process is given, so a run gets its own: a scratch path of constant
length under `/private/tmp`, a fixed PATH and environment, and `GOMAXPROCS=1`. `place.ts`, a part
of the Law, builds and measures `tend-idle` from a short checkout path and from one 200 bytes longer
with a longer PATH and TMPDIR and more variables. Allocations and bytes must be equal, compared by
what most runs counted; instructions, which load moves, must agree within 2%.

## The budgets

A limit is the highest of 16 series plus their spread, highest less lowest, every second series
beside 12 busy processes. The peak of `start` counts a 17th, a page higher, from a loaded Mac. A row over its limit gets up to four more series, each in a new world, and is
judged by the best. The widest is the instructions of `survey-clones`, 41% over its middle; the allocation
limits are all within 3%.

`bun bench/check.ts --set=16` tightens the limits after a gain (about an hour). It never raises one:
a limit that must rise is deleted by hand, in a commit that says why. `--quiet` leaves the busy processes
out, where the Mac must stay quiet; today's limits were set so, and a loaded Mac may need the extra
series. It reads `survey-100k` at twice its instructions or more when macOS has no room to keep that
many files known from one run to the next.

The counts are of the Mac model that `budgets.json` names. On another, CI's included, the Law holds the
size alone, and says so; on Linux it does not run.

`bun bench/report.ts` writes `results.json`: these rows beside an empty C and an empty Ergo program,
beside the binary that ships on the Mac's own processes, and beside the reclaim skill's `survey.ts`
(`RECLAIM_SKILL` names its folder).
