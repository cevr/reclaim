# reclaim

Lists what on a host can be freed (caches, build output, trash, scratch, temp
files, and the processes that hold the most memory) and frees it. Written in
[Ergo](https://github.com/cevr/ergo). Agent-first: it never asks a question.
A survey saves a plan and prints its id; apply takes that id and a consent
flag, and a call that would remove without one fails at once, naming the
flag.

```
reclaim survey [--json] [--processes N]          # and on a Mac: [--roots DIR,DIR...] [--idle-days N]
                [--build-days N] [--transcript-days N] [--keep-since YYYY-MM-DD] [--jobs N]
reclaim apply --plan ID (--yes | --force | --dry-run) [--items ID,ID...]
                [--stop-processes] [--json]
reclaim tend [--dry-run [--free GIB]] [--receipt FILE] [--json]              # the unattended run
reclaim tend (--install | --uninstall | --status) [--json]
reclaim programs   # the name of every program it may run
reclaim mcp        # survey and apply as MCP tools on stdin/stdout
```

- `tend` takes, with nobody asked, only what the config lets it when space runs
  low, and `--install` has the system run it ([below](#the-unattended-run)).
- `--yes` removes the plan's items of the rules the config approves
  unattended (`unattended go-build`).
- `--force` removes those of every regenerable rule (the caches tools
  rebuild).
- `--items` with `--yes` names items one by one: any tier, and a process
  when the config says `processes stop` and the same call says
  `--stop-processes` ([Safety](#safety)).
- `--dry-run` says what either would do and changes nothing.

Neither flag ever takes a costly or user-data item or a process: those are
named by id. Some items are skipped and listed with why, never removed:

- an item whose size, files, identity or process changed since the survey;
- a tree that gained a `.git`;
- on a Mac, an item in use: a process works in it or has a file of it open.

The never-touch list beats every flag. Typed refusals, as text or JSON
(`{"error": ..., "message": ...}`):

- `NeedsConsent` (exit 2);
- `Unknown`, `NotRemovable` and `Refused` items (exit 2);
- `NoPlan`, `StalePlan` and `BadPlan` (exit 3). A plan is stale after a day
  or once the config changes.

The receipt gives, per item and per rule, the bytes the survey expected
(exclusive bytes, read from each file's extent map on btrfs/xfs, and from
APFS on a Mac) and the
exclusive and allocated bytes and files measured from the item itself as
it was removed. A dry run fills the same totals with the items it would
remove. Each volume's gain (statfs after `sync -f`; on a Mac `df` after `sync`) is read once for the
whole apply, and marked `Moved` by how far it lies outside what was
removed when other processes wrote the volume meanwhile: the gain is never
presented as an item's. Applying the same plan twice removes nothing:
every item is stale.

The regenerable caches are emptied, their folder kept for the tool to fill
again. A rule's folder that is a symbolic link is judged and surveyed at
the folder it leads to, or refused with both named. A live Go build cache
also lists trims: `go-build:<root>:trim-5d` and the like (20 minutes, 1, 5, 14
and 30 days; on a Mac under `go-cache`), each with the bytes and count of the entries Go last used that long
before the survey (Go moves an entry's time forward on use, and its own
trim removes entries past 5 days). Pass a trim's id to `--items` to remove
only those entries; no consent flag takes a trim.

Plans live in `$XDG_STATE_HOME/reclaim/plans` (else `~/.local/state`).

## Install

```
bun run install-reclaim                       # ~/.local/bin/reclaim, for this user
ERGO=/path/to/ergo bun run install-reclaim    # with a compiler at the pin that is already built
```

It builds the commit checked out (a change not committed is left out, and it says
so) with the compiler pinned in `ergo-toolchain.json`, which it builds in a scratch
folder when `ERGO` is not set: that takes [Bun](https://bun.sh), `git`, `go` and the
network. Put `~/.local/bin` on your `PATH`. `--prefix DIR` and `--bin DIR` install elsewhere.

| Path | What it is |
| --- | --- |
| `~/.local/bin/reclaim` | a link to the next |
| `~/.local/share/reclaim/bin/reclaim` | the program in use |
| `~/.local/share/reclaim/bin/built.json` | the commits of reclaim and of the compiler it was built from |
| `~/.local/share/reclaim/bin/reclaim.previous` | the program it replaced |

**To go back**, run the line after `way back:` in what the install printed; it is also
`back` in `built.json`. It makes the previous install the one in use, its record with
it; after a first install it takes the command away. An install killed at any point
leaves the old one or the new one. The one in use and the one before it are kept, and
older ones go at an install made an hour or more after them. A `reclaim` in
`~/.local/bin` that this did not make is refused, not replaced.

**To have it run unattended** (off until you turn it on), from a shell where `go` and
`git` are found:

```
reclaim tend --dry-run             # what it would take now
reclaim tend --dry-run --free 10   # what it would take with 10 GiB free
reclaim tend --install             # turn it on: every 2 minutes, and on a Mac at once
reclaim tend --status              # is it on, and what the last run did
reclaim tend --uninstall           # turn it off
```

It needs no config and no root. With none it acts only below 25 GiB free, and only on
what [the table below](#the-unattended-run) lists. On a Mac the agent runs
`~/.local/bin/reclaim`, so it follows each install and each way back; on Linux it
names the program itself, so run `reclaim tend --install` again after either. Turn it
off before you take the command away.

## Safety

What it stops, always with SIGTERM and never with SIGKILL, is a process that an
item of the plan names by its number and its start time. Two rules have such
items, each on its own evidence:

| Rule | Why the item names the process | Stopped when |
| --- | --- | --- |
| `process` | it was among the `--processes N` that hold the most memory (15 with no number, none with 0): a list to read, no advice | its own id is in `--items`, with `--yes` and `--stop-processes`, and the config says `processes stop` |
| `bun-webview` | its command line is a headless Chrome's, on a profile of the item's (`.HEX-HEX.bun-chrome`, a name Bun generates, in the temp folder), and its parent is gone | the item is taken with `--stop-processes`; a tend takes it by `tend bun-webview` alone |

The consent is the call's, each time. A line of the config, `--yes` and
`--force` stop nothing by themselves: without `--stop-processes` they leave such
an item out, and one named by id fails `NeedsConsent`. No tier's line lets a tend
stop a process.

These it never stops, whatever a flag, the config or a plan says. The survey
lists the first three as not removable, and each is judged again, on a new reading
of the process table, before the signal (`spared`, with the reason):

- itself, and every process it runs below: the shell, the terminal, the agent, up
  to the first process;
- the first process (launchd, systemd or a container's own);
- anything, when it cannot see the whole chain of its parents;
- a process of another user, or one that runs with another user's rights; one whose
  user cannot be read counts as another's;
- a process the item does not name: the number with another start time is another
  process.

One place sends the signal (`stop.Tell`), and one list holds the programs the tool
may run (`reclaim programs`): another name is refused as if it were not installed.

The tests keep to this too. Each script runs in a sandbox that denies signals to
any process outside it (on Linux in a pid namespace, or, where the host gives none,
with the stand-ins alone, and the gate says which), and the binary only starts on a
`PATH` where each of those names is a stand-in: `kill` signals the processes the
script planted and no other, and `git` only reads.

## The unattended run

`reclaim tend` is a survey and an apply in one, for a timer. It reads the free
space of the home's volume; with enough of it, it says so and ends, having read
no folder of the home (13 ms, 7 ms of processor). Under pressure it surveys the
folders of the granted rules and no others, applies exactly the items of those
rules, says one line and leaves a JSON receipt in
`$XDG_STATE_HOME/reclaim/tend/last.json` (`--receipt FILE` for a copy).

The config says what it may take, a line for a rule or for a tier:

```
tend trim under 25            # GiB free: below it what has an age is trimmed by it (the default)
tend clear under 12           # GiB free: below it caches are cleared whole (the default)
tend npm-cache under 15       # a rule: never, always, or under N GiB free
tend regenerable never        # a tier: regenerable or costly
tend loose-folder always      # the owner's own files: only by the rule's own name, and to the Trash
tend every 120                # seconds between the runs of an installed tend (the default)
clones 7 ~/rows               # git clones in this folder are finished once untouched for 7 days
tend row-clone under 25       # ... and a tend may take them
```

A rule's own line beats its tier's, which beats the default. **With no line** a
tend takes only what local builds make again with nothing downloaded:

| Rule | Under the first threshold | Under the second |
| --- | --- | --- |
| `go-build` (Linux), `go-cache` (a Mac) | entries unused for 20 minutes | the whole cache |
| `ergo-cache`: what an Ergo toolchain keeps | copies unwritten for 2 days | those, and its Go caches whole |
| `build-temp`: `go-build*` and `ergo-*` in `$TMPDIR` | | those unchanged for 45 minutes |

Package downloads, `node_modules` and the rest are regenerable too, but wait for a
line that names them or their tier.

A line is refused (`BadConfig`, exit 2) and nothing runs when it names no rule, a
size below 1, every rule at once, `user-data`, a rule the tool never takes (the
Trash, models), or a name a second time, in any of the files.

The rest is as in apply. A never-touch path, an item changed since the survey
and one in use stay. A cache a process holds is trimmed by age, not cleared. Two
tends never run at once: the second fails `TendRunning` (exit 3), and one that is
killed leaves no lock behind, for the system frees it. A program it asks has 2
minutes to answer, and a tool that removes its own things an hour. With no free
space to read it fails (`NoGauge`, exit 1) and removes nothing.

`tend --dry-run` says what it would take now and `--free 10` what it would with
10 GiB free; neither changes anything.

**Finished clones** (`row-clone`, costly). Of a folder a `clones DAYS PATH` line
names, a git clone goes, with the folder `scratch-NAME` beside it, when git says
that nothing in it is uncommitted, no branch or HEAD has a commit no remote branch
has and there is no stash; when it has no worktrees elsewhere; when nothing in
either folder was written for the days; and when git ignores no key or `.env`
file in it. Git is asked again just before it goes. What else git ignores in it
(build output) goes with it. Clones made with `--shared` or `--reference` from one
borrow its objects: do not name a folder that holds the source of such clones.

**Installed.** `tend --install` writes the launchd agent
`~/Library/LaunchAgents/com.github.cevr.reclaim.tend.plist`, or on Linux
`reclaim-tend.service` and `reclaim-tend.timer` in the user's systemd folder, and
has launchctl or systemctl take them up. It runs this same binary by its absolute
path, at the lowest priority, with the `PATH` and `XDG_*` folders of the install:
install from a shell where `go` and `git` are found, and again after moving the
binary or changing `tend every`. Its lines go to
`$XDG_STATE_HOME/reclaim/tend/tend.log`, set aside as `tend.log.1` past 1 MiB.
`--status` says whether it is installed, when it last ran and what it did;
`--uninstall` removes it. On Linux a user's timers stop at logout unless
`loginctl enable-linger` was run.

On Linux the tool does not see which files a process holds, in a tend as in
apply ([GAPS.md](GAPS.md)): there the ages alone keep what is in use.

## Build and gate

The compiler is the one pinned in `ergo-toolchain.json`; the scripts run on
[Bun](https://bun.sh) and, but for `install-reclaim`, install nothing.

```
go mod download                    # once: Ergo reads modules from the cache and fetches none
ERGO=/path/to/ergo bun run build   # bin/reclaim, whole or not at all
ERGO=/path/to/ergo bun run gate    # format, check, lint, laws, build, mutants and the scripts
bun scripts/gate.ts --fixture      # on Linux: the btrfs fixture too
```

`ERGO` may be left out when `ergo` is on PATH. The smoke step surveys a
scratch home under `tmp/` with the built binary, runs `apply --dry-run` on
the plan, and compares every path, time and byte before and after.
`scripts/stops.ts` starts processes and holds that only the one named is stopped.
`scripts/wrap-holds.ts` proves the wrap on two processes, and
`scripts/no-host-tool.ts` that no script reached a program of the host.
`scripts/tend-live.ts` runs `tend` on generated homes under generated
configs, two at once, killed at 20 points, idle and installed with stand-ins.
`scripts/install-law.ts` installs into scratch folders, goes back, and kills an install
while it builds and after each change it makes to the disk. CI runs
the gate on Linux and macOS.

## The bench

`bun bench/check.ts` exits 1 when a command of reclaim takes more instructions, peak memory,
allocations or bytes than its limit in `bench/budgets.json`, or when the binary grew.
[bench/README.md](bench/README.md) says what each row runs and how it is read. Today, on one
Apple M4 Pro, 12 cores (`bench/results.json`, least of 40 runs, of 5 for the rows with a note):

| Command | Instructions, M | Peak, MB | Allocations | Allocated, MB | CPU ms, with children | Time, ms |
| --- | --- | --- | --- | --- | --- | --- |
| an empty C program | 7.9 | 1.3 |  |  | 1 | 2 |
| an empty Ergo program | 16 | 2.7 |  |  | 2 | 3 |
| `start` | 41 | 4.5 | 763 | 16.9 | 4 | 6 |
| `survey-small` | 284 | 35.2 | 55,444 | 46.7 | 73 | 94 |
| `survey-clones` | 1662 | 52.8 | 240,109 | 68.8 | 591 | 743 |
| `survey-100k` | 9473 | 54.8 | 661,400 | 148.1 | 986 | 917 |
| `apply-dry-run` | 42 | 4.7 | 2,161 | 17.1 | 6 | 9 |
| `tend-idle` | 49 | 4.6 | 835 | 16.9 | 17 | 28 |
| `tend` | 725 | 27.7 | 45,483 | 39.4 | 103 | 126 |
| `survey-small`, this Mac's processes | 415 | 35.7 |  |  | 115 | 144 |
| `survey-small`, the TypeScript original | 167 | 10.1 |  |  | 348 | 378 |
| `survey-clones`, this Mac's processes | 1813 | 53.5 |  |  | 705 | 860 |
| `survey-clones`, the TypeScript original | 253 | 12.9 |  |  | 522 | 446 |
| `survey-100k`, this Mac's processes | 9629 | 56.1 |  |  | 1038 | 969 |
| `survey-100k`, the TypeScript original | 346 | 12.1 |  |  | 1717 | 1032 |

Instructions and peak are of the command's own process. The original, the reclaim skill's
`survey.ts` on Bun, leaves the sizing to `du` and others, which are in its CPU and time alone: compare
those two, with the row above it, which reads the Mac's own process table as the original does. The
original has no `apply` and no unattended run. Sizes: `bin/reclaim` 8,921,570 bytes, an empty
Ergo program 1,642,674, an empty C program 16,840, and Bun, which the original needs,
88,660,864.

## Platforms

On Linux the catalog is the caches, trash, temp and scratch folders above. On
macOS it is the reclaim skill's: package caches, build output, `node_modules`,
Xcode's DerivedData, DeviceSupport and simulators, Docker, updater leftovers,
old CLI versions, Bun WebView profiles, agent transcripts and scratchpads, Rifts
and `work` workspaces and their trash, worktrees, loose folders and big files.

- **Tiers.** Regenerable, costly and user data, as everywhere. An item is
  listed from 50 MiB of its own bytes, a loose folder from 1 GiB; config lines
  are listed whatever their size.
- **Idle.** Build output waits until nothing wrote to it for 2 days
  (`--build-days`), a project's `node_modules` until the project is idle for 30
  (`--idle-days`), agent files and temp entries for 7 (`--transcript-days`);
  `--keep-since` keeps every agent file written since that day. Code is looked
  for in `~/Developer` (`--roots`).
- **What removes an item** is the item's `action`, as the next section says.
- **Own bytes** are what removing the item gives back. Blocks shared by clones
  count only when the whole clone family is inside the item, and a hard-linked
  file only when all its links are. When a clone was written to since, APFS no
  longer counts it with its family, and what the two still share is left out:
  then the figure is a lower bound. A volume without clones gives allocated
  bytes, and the method says `blocks`.
- **Never touched**, whatever the flags: the system's folders, `/Library`,
  `/Applications`, volume roots, other users' homes, all of `/private` but the
  user's own temp and cache folders and the entries of `/private/tmp`; Photos,
  Mail, Messages, Keychains, `~/.ssh`, credential and `.env` files; and every
  part of a checkout but build output and `node_modules`, so work nobody
  committed or pushed is never in reach.

[DIFFERENCES.md](DIFFERENCES.md) says where the macOS survey differs from the
skill's, [MEASURE.md](MEASURE.md) what it costs, and [GAPS.md](GAPS.md) what
Ergo's library lacks for it. The btrfs fixture runs on Linux only
(`scripts/gate.ts` says why).

### How a Mac's items are removed

- **By path**: caches, build output and other things a tool makes again are
  deleted.
- **To the Trash**: the owner's own files (ignored data, loose folders, big
  files, old temp entries) are never deleted. Each path moves in one rename,
  whole, so it can be put back: into `~/.Trash` when it is on the volume of the
  home, else into `.Trashes/<uid>` at the top of its own volume. Which volume
  that is, the device numbers say. A name the Trash holds gets the time of day,
  as Finder gives it. Without a Trash on its volume the item is refused as
  `no-trash` and stays: nothing is made there and nothing is copied across. The
  receipt says where each path went. **A moved item frees nothing** until the
  Trash is emptied, which is yours to do in Finder; its size is under
  `trashed`, not `own`, and each volume shows its free bytes before and after.
  Finder's own Put Back does not know these items: move them back by hand, from
  the receipt.
- **By the owning tool**: a `work` workspace (`work rm`), a Rift (`rift
  remove`), their trash (`work gc -older 24h`, `rift gc`), a worktree (`git
  worktree remove`), dead simulators (`xcrun simctl delete unavailable`), Docker
  (`docker image prune -f -a` and the like) and the package managers' caches.
  Apply runs that command, with your environment, in the folder the action names,
  and never deletes such an item itself. `ran` gives what the tool printed; a
  tool that is not installed is `no-tool`, one that fails is `failed` with its
  output, and the other items go on.
- **Agents' files**, which the skill has three scripts for:
  - *inlined images*: transcripts of Claude and Codex are rewritten without
    their base64 images and documents. The text, the mode and the times stay,
    and every other line stays byte for byte. A transcript written in the last
    hour, or that a process has open, is left.
  - *subagent transcripts, tool-result spills, scratchpads* last written before
    `--transcript-days`, or before `--keep-since` when that is earlier. A
    session's own transcript and memory stay, so it still resumes.
  - *Bun WebView profiles* nobody uses for an hour. A headless Chrome whose
    parent is gone is stopped first (SIGTERM), when the call says
    `--stop-processes` and it is still the process the survey saw; else the item is
    left as it is.

User data and what a tool warns of are taken by id alone (`--yes --items`). On
Linux nothing moves to a trash: no rule there lists the owner's own files but the
trash itself, which is emptied by id, and such an item would be `no-trash`.
What has no safe command to run (models, Android's SDK and emulators, large logs,
the Trash) is listed with what to do and is not removable.

## Config

No host's paths are built in. A host adds its own in
`$XDG_CONFIG_HOME/reclaim/config` (else `~/.config/reclaim/config`). Without
the file the tool uses its generic defaults: the home's well-known caches,
the trash and the temp folder. One entry per line, `~/` for the home; a `#`
that begins a line or follows a blank starts a comment, and a path may hold
blanks.

On macOS `~/Library/Application Support/reclaim/config` is read too. Every
config there is counts: their lines are joined, so no `never` line is ever
dropped for another file. Two things stop the tool, naming both files: a
`cache` line that would open what another file says `never` of, and two
different `tmp` lines. A config or keep file that cannot be read stops it as
well. A `never` line guards the folder it leads to, through a link and in
whatever case or accents the volume accepts.


```
never ~/src/keep-me      # never listed, approved or removed, whatever the flags
name .work               # a name that protects any path holding it
scratch /tmp/agents      # each entry in it is a candidate
tmp /private/tmp         # on a Mac, the temp folder all users share (this is the default)
hold myagent             # a process never offered for stopping
unattended go-build      # a regenerable rule apply --yes removes
tend go-build under 25   # what `reclaim tend` may take, and when (the unattended run)
clones 7 ~/rows          # git clones here are finished once untouched for 7 days
processes stop           # processes may be stopped, each approved by id
cache go-build /data/go  # this folder is a go-build cache, even inside a never tree
```

A `cache RULE PATH` line (rules `go-build` and `npm`, whose caches the tool
recognizes) opens exactly that folder and what is inside it, and nothing
else of a never tree. The folder must look like the rule's cache when
surveyed (a Go cache has Go's `README` and its folders `00` to `ff`; an npm
cache has `index-v5` and `content-v2`), else the survey lists it under
`notCaches` and takes nothing. The line may not be a never line, nor above
one, nor hold a protected name, else the config fails to load. So a typo
can name only another real cache of that kind, or nothing.

Inside a regenerable cache, the secret names (`credentials`, `id_rsa`,
`id_ed25519`, `.env`, `.envrc`) protect the cache only as files: a
package's `lib/credentials/` folder of code does not. Everywhere else, and
always for `.git` and `.lock`, a protected name protects as any kind.

Sessions list paths they still need, one per line, in files under
`keep.d/` beside any of the configs.

An earlier version kept a record of the host in `$XDG_STATE_HOME/reclaim`
(`~/.local/state/reclaim`): reclaim no longer reads, writes or removes
`history.db*`, `history.lock` and `receipts/` there, and you can delete them by hand.

## Laws (run with `ergo test ./...`, on a host in memory)

| Law | Where | Says |
| --- | --- | --- |
| SurveyChangesNothing | `reclaim/survey.ergo` | a survey leaves every path, size, identity, time and text as it was (its row has no `fs.Writes`) |
| SurveyListsOnlyAllowed | `reclaim/survey.ergo` | no listed path is on the never-touch list; a tree holding `.git` is refused whole; reflinked files count their exclusive bytes |
| PlanIDTracksState | `reclaim/survey.ergo` | an unchanged host gives the same plan id; a write gives another |
| SavedRoundTrips | `reclaim/saved.ergo` | a plan file restores to its survey; another config or a day makes it stale; an edited item makes it bad |
| ConfiguredNeverBeatsForce | `reclaim/approval.ergo` | `--force` takes every regenerable rule and `--yes` only the unattended ones, and neither takes a configured never path |
| ApproveNamesOnlySurveyed | `reclaim/approval.ergo` | only ids the survey listed are approved; held and protected ones fail typed |
| GuardRefusesAncestorsAndInsides | `reclaim/guard.ergo` | the guard refuses a protected path, every folder above it and everything inside it |
| PathsAreAbsoluteAndClean | `reclaim/path.ergo` | a `Path` is absolute, clean and non-empty |
| SavedPlansLoad | `planfile/planfile.ergo` | a saved plan loads as saved; an unknown or unsafe id is `NoPlan` |
| ApplyRemovesOnlyApproved | `disk/disk.ergo` | the removing remover removes only the approved tree; a replaced tree is Stale and stays; a tree that gained `.git` is Blocked |
| ApplyTakesOnlyWhatItIsTold | `disk/disk.ergo` | no consent flag fails `NeedsConsent`; unknown and stale plans fail typed; `--yes` removes only the unattended rule; a tree written into since the survey is skipped as stale |
| ReceiptMeasuresTheItems | `disk/disk.ergo` | each removed item's bytes are measured from the item; the volume's gain over the apply is accounted for by them, and marked Moved by the right amount when another writer fills the volume meanwhile (L5) |
| DryExpectsWhatApplyRemoves | `disk/disk.ergo` | a dry run expects, in total and per rule, what the apply on an unchanged host then removes |
| GoTrimKeepsRecent | `disk/disk.ergo` | a Go cache trim lists and removes only the entries unused past its age, keeps an entry used since, and is taken by id only |
| TendLinesAreRefusedTyped | `reclaim/tend.ergo` | a tend line that names no rule, a size below 1, every rule, user data by its tier or a name twice is refused with its line |
| AskedOnlyWhatItMay | `reclaim/tend.ergo` | whatever the config and the space, a tend is granted a rule by its own line, its tier's or the default, in that order, and user data by its own line alone |
| EverySurveyedRuleIsKnown | `reclaim/tend.ergo` | every rule a survey lists can be named, at its tier |
| ATendTakesTheFullSurveysItems | `reclaim/tend.ergo` | a survey for some rules lists for them what the full one does and nothing else |
| ACacheInUseIsTrimmed | `reclaim/tend.ergo` | a cache goes whole or by age, never both; one in use only by age |
| BuildLeftoversWaitTheirAge | `reclaim/built.ergo` | build temp folders and an Ergo toolchain's copies wait their age; a key keeps a temp folder |
| AClonesWorkIsNeverListed | `reclaim/built.ergo` | a clone with a change, a commit of its own, a stash, a worktree elsewhere, an ignored key or a late write is not listed |
| AskedAgainBeforeItGoes | `finished/finished.ergo` | a clone that got work since the survey is Stale and stays |
| AnIdleTendReadsNoFolder | `tend/tend.ergo` | with space enough, or no gauge, a tend never makes the host it would survey through |
| ATendTakesWhatItIsGrantedAlone | `tend/tend.ergo` | a tend removes the granted items and leaves everything else byte for byte; its dry run names the same items |
| WhatIsWrittenIsExactlyThis | `schedule/schedule.ergo` | the launchd agent and the systemd units, byte for byte |
| InstalledThenGone | `schedule/schedule.ergo` | an uninstall undoes an install; one the system refuses leaves no file |
| LinkedRootIsDirect | `reclaim/survey.ergo` | a rule root reached through a link is listed or refused exactly as the folder reached directly |
| CacheLineOpensOnlyItsFolder | `reclaim/config.ergo` | a cache line opens its folder and nothing else of a never tree; a folder that is not the rule's cache is refused typed; a line that is or holds a never line fails to load |
| CacheSecretsAreFiles | `reclaim/guard.ergo` | a package's `lib/credentials/` folder leaves a cache listed; a `credentials` file in a cache refuses it; outside caches the folder still refuses |
| StopsOnlyTheApprovedProcess | `stop/stop.ergo` | only a process approved by id is sent SIGTERM; a pid reused since the survey is Stale; held processes fail approval |
| OnlyTheNamedAreSignalled | `stop/stop.ergo` | over made process tables, only a process an approved item names, unchanged since the survey, this user's and no parent of the tool is signalled |
| ParentsAreNeverStopped | `reclaim/processes.ergo` | the tool, all it runs below and the first process are refused; all are when a link of the chain is missing |
| AProcessTakesItsOwnConsent | `disk/disk.ergo` | a survey lists the number of processes asked for, 0 none; one is stopped only by its id, the config's line and the call's flag together |
| OnlyItsOwnNameStops | `reclaim/tend.ergo` | no consent flag takes an item that stops a process without the call's own; a tend only by the line of its rule |
| OnlyTheSameUserIsMine | `users/users.ergo` | a process of another user, with another's rights or unread is not this user's |
| OnlyListedProgramsRun | `programs/programs.ergo` | the list has the tool of every command the tool may run, and no other name runs |
| DryChangesNothing | `dry/dry.ergo` | the dry run changes nothing |
| NeverLineAnywhereGuards | `reclaim/config.ergo` | on a Mac a never line in any config folder guards its tree; a cache line elsewhere cannot open it; an unreadable config fails |
| NeverLineFollowsLinks | `reclaim/config.ergo` | a never line or kept path through a link guards the folder it leads to |
| NeverTouchBeatsEveryFlagOnAMac | `reclaim/mac.ergo` | each never-touch place of a Mac is refused to `--yes`, `--force` and an id; the user's own temp and cache folders are open |
| CheckoutsStayWhole | `reclaim/mac.ergo` | nothing of a checkout but build output and `node_modules` may go, wherever it lies |
| MacRulesWaitTheirDays | `reclaim/mac.ergo` | a Mac home, also one under the system's temp folder, lists each item with its tier and way, and only past its rule's days |
| BusyIsNeverTaken | `reclaim/mac.ergo` | an item in use is taken by no flag and no id, nor is any when what processes hold cannot be read |
| ToolsWordsRead | `reclaim/mac.ergo` | what Docker, simctl, transcripts and command lines say is read as the skill reads it |
| SetRemovedOnlyUnchanged | `disk/disk.ergo` | several folders freed as one go together, or not at all when one was replaced, grew, gained a checkout or came into use |
| FamilyCountsOnceWhenWhole | `clones/clones.ergo` | shared blocks count once, and only when their whole clone family is inside |
| LinkedFileCountsWhenWhole | `clones/clones.ergo` | a hard-linked file counts once, and as own only when all its links are inside |
| HoldsAreInside | `holds/holds.ergo` | a folder is held by what is open inside it, not beside it |
| OwnedDecodes, ProcessDecodes | `darwin/darwin.ergo` | the kernel's records read back as written |
| OwnersFilesMoveWhole | `trash/trash.ergo` | every item of the owner's own that the tool takes ends in the Trash with its files and bytes as they were, beside what the Trash held, and none may be unlinked |
| EachVolumeItsOwnTrash | `trash/trash.ergo` | a file goes to the Trash of its own volume and to this user's folder there; without one, or on a host that keeps none, it is refused and stays |
| StoppedAnywhereEachIsWhole | `trash/trash.ergo` | an apply cut after any number of moves leaves each path whole in its place or in the Trash, and says which |
| OnlyTheSurveyedMove | `trash/trash.ergo` | an item changed, in use or kept since the survey does not move |
| ClashNamesAsFinder | `trash/trash.ergo` | a name the Trash holds gets the time of day before its extension |
| AToolRemovesWhatItOwns | `command/command.ergo` | an item a tool owns is taken by one run of its command, in its folder, and by nothing else; a missing or a failing tool is said |
| CullTakesOnlyImages | `transcripts/transcripts.ergo` | a line loses its inline images and is written as JavaScript writes it; every other line stays byte for byte |
| NumbersAsJavaScript | `transcripts/transcripts.ergo` | a number is written with JavaScript's digits at each edge of their shape |
| ALiveTranscriptIsLeft | `cull/cull.ergo` | a transcript written within the hour or since the survey, held open or kept stays; the others keep their times |
| OnlyOldAgentFilesGo | `cull/cull.ergo` | a prune takes the old files of the one kind it names and no folder, transcript, memory or file in use |
| OnlyTheUnownedStop | `unowned/unowned.ergo` | only a headless browser without a parent, as the survey saw it, is stopped, and its profile goes once it ended |
| EachWayHasItsPlaces | `reclaim/guard.ergo` | what each way may take: the Trash the owner's source folders, a cull and a prune the agents' two folders; the owner's own lines stop every way |
| EachWayHasOneRemover | `ways/ways.ergo` | an item goes to the remover of its way and to no other |
| EveryWayIsSaved | `reclaim/mac.ergo` | a saved plan keeps each item's way with all it needs |
| DfReadsAnyMount | `statfs/statfs.ergo` | a Mac volume's free bytes are read whatever its name holds |

On a Mac the gate also runs seven comparisons with the real thing, each in a
scratch folder it makes and removes:

- `parity/volume.ts`: on a small APFS disk image, what reclaim says a folder of
  clones, written clones, hard links or plain files frees is what the volume
  gains when it is removed.
- `parity/processes.ts`: processes it starts are listed as `ps` has them, mark
  what they hold, and nothing they hold is removed but the profile of a browser
  nobody owns, which is stopped first.
- `parity/survey.ts`: the reclaim skill's survey and this one on the same
  generated homes, item by item (not run where the skill is not).
- `parity/trash.ts`: the built program on generated homes and a disk image of its
  own: every item of the owner's own ends whole in the Trash of its volume, each
  tool is run once as named (all are stand-ins), and a program killed at 20
  points leaves every folder whole.
- `parity/cull.ts`, `parity/prune.ts`, `parity/webview.ts`: each cleanup script of
  the skill and this program on two copies of one tree, file by file (not run
  where the skill is not).

`bun scripts/fixture.ts <reclaim-binary>` runs the same apply on a real btrfs
volume made in a loop image (it needs passwordless sudo to mount it). The
volume holds a reflink clone pair, a never-touch cache and a cache written
into after the survey.

## Layout

| Folder | What it holds |
| --- | --- |
| `reclaim/` | the domain, including the `Reclaimer` contract |
| `reclaim/reclaimapi`, `reclaim/reclaimmcp` | generated by `ergo gen mcp ./reclaim.Reclaimer` |
| `service/` | the host's Reclaimer |
| `planfile/` | the plans folder |
| `ways/` | the remover that hands an item to the one for its way |
| `disk/` | the removing remover |
| `trash/` | the move to the Trash of the item's volume |
| `command/` | the owning tool's own command |
| `cull/` | the image cull and the prune of agents' files |
| `transcripts/` | a transcript line without its images, written as JavaScript writes it |
| `unowned/` | the browsers nobody owns, and their profiles |
| `moves/` | a rename that never replaces or crosses volumes, a file's times, the user number |
| `finished/` | git asked again before a finished clone goes |
| `stop/` | the process stopper: the one place that signals |
| `users/` | whose a process is |
| `programs/` | the list of programs the tool may run |
| `statfs/` | the volume gauge |
| `clones/` | what a set of files owns when files are clones, over any `Clones` |
| `holds/` | what processes hold open or work in |
| `darwin/` | a Mac's file ownership and process table, and the Go that asks its kernel |
| `tools/` | the answers of other programs |
| `links/` | the host's symbolic link resolution |
| `dry/` | the dry run |
| `tend/` | one unattended run and its receipt |
| `schedule/` | the launchd agent and the systemd timer that run it |
| `memory/` | a sample host in memory |
| `cmd/reclaim/` | the only place that picks providers (`main.ergo`), and the commands |

Prior art: [govijr/fix-storage](https://github.com/govijr/fix-storage),
[tw93/Mole](https://github.com/tw93/Mole), gdu, dua. No rule list is copied
from them.
