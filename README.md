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
reclaim apply --plan ID (--yes | --force | --dry-run) [--items ID,ID...] [--json]
reclaim sample [--json]                      # record this host now
reclaim history [QUERY] [--since 24h] [--by WHAT] [--json]
reclaim mcp        # survey and apply as MCP tools on stdin/stdout
```

- `sample` records disk, CPU and memory in a small database and `history`
  answers from it: what grew, what shrank and who removed it, what burned CPU,
  when the disk is full ([docs/history.md](docs/history.md)). Neither removes
  anything.
- `--yes` removes the plan's items of the rules the config approves
  unattended (`unattended go-build`).
- `--force` removes those of every regenerable rule (the caches tools
  rebuild).
- `--items` with `--yes` names items one by one: any tier, and a process
  when the config says `processes stop` (SIGTERM, checked against the
  process's start time).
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
remove. Each volume's gain (statfs after `sync -f`) is read once for the
whole apply, and marked `Moved` by how far it lies outside what was
removed when other processes wrote the volume meanwhile: the gain is never
presented as an item's. Applying the same plan twice removes nothing:
every item is stale.

The regenerable caches are emptied, their folder kept for the tool to fill
again. A rule's folder that is a symbolic link is judged and surveyed at
the folder it leads to, or refused with both named. A live Go build cache
also lists trims: `go-build:<root>:trim-5d` and the like (1, 5, 14 and 30
days), each with the bytes and count of the entries Go last used that long
before the survey (Go moves an entry's time forward on use, and its own
trim removes entries past 5 days). Pass a trim's id to `--items` to remove
only those entries; no consent flag takes a trim.

Plans live in `$XDG_STATE_HOME/reclaim/plans` (else `~/.local/state`).

## Build and gate

The compiler is the one pinned in `ergo-toolchain.json`; the scripts run on
[Bun](https://bun.sh) and install nothing.

```
go mod download                    # once: Ergo reads modules from the cache and fetches none
ERGO=/path/to/ergo bun run build   # bin/reclaim, whole or not at all
ERGO=/path/to/ergo bun run gate    # format, check, lint, laws, build, smoke, mutants
bun scripts/gate.ts --fixture      # on Linux: the btrfs fixture too
```

`ERGO` may be left out when `ergo` is on PATH. The smoke step surveys a
scratch home under `tmp/` with the built binary, runs `apply --dry-run` on
the plan, and compares every path, time and byte before and after. CI runs
the gate on Linux and macOS.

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
- **A tool's own command.** Where a tool removes its own things (`work rm`,
  `rift`, `xcrun simctl`, `docker`, `npm cache clean`), the item names that
  command and apply never deletes behind the tool's back: it says `skipped`
  with the command.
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
| LinkedRootIsDirect | `reclaim/survey.ergo` | a rule root reached through a link is listed or refused exactly as the folder reached directly |
| CacheLineOpensOnlyItsFolder | `reclaim/config.ergo` | a cache line opens its folder and nothing else of a never tree; a folder that is not the rule's cache is refused typed; a line that is or holds a never line fails to load |
| CacheSecretsAreFiles | `reclaim/guard.ergo` | a package's `lib/credentials/` folder leaves a cache listed; a `credentials` file in a cache refuses it; outside caches the folder still refuses |
| StopsOnlyTheApprovedProcess | `stop/stop.ergo` | only a process approved by id is sent SIGTERM; a pid reused since the survey is Stale; held processes fail approval |
| DryChangesNothing | `dry/dry.ergo` | the dry run changes nothing |
| TheRecordTellsWhatHappened | `historydb/laws_test.ergo` | two simulated days with planted facts: who grew, who burned, what an apply removed, when the disk is full |
| ThinningKeepsSumsAndPeaks | `historydb/laws_test.ergo` | samples merged by the hour and the day keep every sum and peak |
| AKilledSampleLeavesNoTrace | `historydb/laws_test.ergo` | a sample killed at any statement leaves the store as it was |
| ACloneIsNobodysLoss | `historydb/laws_test.ergo` | a lane made as a clone weighs what it wrote; its project neither shrinks when it comes nor grows when it goes |
| AHomeOfClonesWeighsNoMore | `historydb/laws_test.ergo` | the store keeps nothing for each clone met |
| ASampleKeepsItsBudget | `historydb/laws_test.ergo` | a sample reads no more than its bound, and enough of them walk everything |
| ProcessesHaveOneOwner | `history/place.ergo` | a process's agent and session by the evidence table, and unknown where there is none |
| ASampleChangesNoFile | `probe/probe.ergo` | a sample leaves every path of the disk as it was |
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

On a Mac the gate also runs four comparisons with the real thing, each in a
scratch folder it makes and removes:

- `parity/volume.ts`: on a small APFS disk image, what reclaim says a folder of
  clones, written clones, hard links or plain files frees is what the volume
  gains when it is removed.
- `parity/processes.ts`: processes it starts are listed as `ps` has them, mark
  what they hold, and nothing they hold is removed.
- `parity/survey.ts`: the reclaim skill's survey and this one on the same
  generated homes, item by item (not run where the skill is not).
- `scripts/history-live.ts bound`: a lane made by `cp -c` is recorded with its own
  bytes only, and a process with its CPU and the session its marker names.

`bun scripts/history-live.ts watch|bound|kill|cost|size` records a home it makes itself.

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
| `disk/` | the removing remover |
| `stop/` | the process stopper |
| `statfs/` | the volume gauge |
| `clones/` | what a set of files owns when files are clones, over any `Clones` |
| `holds/` | what processes hold open or work in |
| `darwin/` | a Mac's file ownership and process table, and the Go that asks its kernel |
| `tools/` | the answers of other programs |
| `links/` | the host's symbolic link resolution |
| `dry/` | the dry run |
| `history/` | the record over time: attribution, the walk, a sample, the answers |
| `historydb/` | the record in SQLite |
| `probe/` | what a sample reads of the host |
| `receipts/` | what applies leave for the record |
| `memory/` | a sample host in memory |
| `cmd/reclaim/main.ergo` | the only place that picks providers |

Prior art: [govijr/fix-storage](https://github.com/govijr/fix-storage),
[tw93/Mole](https://github.com/tw93/Mole), gdu, dua. No rule list is copied
from them.
