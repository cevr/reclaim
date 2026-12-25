# History: what grew, what burned, and when

`reclaim sample` records one sample of this host in a small database.
`reclaim history` answers questions from it. Neither ever removes anything.

## The questions

Each takes a window (`--since 1h|24h|7d`, a count of m, h, d or w).

| Query | Answers |
| --- | --- |
| `grew` | bytes gained, by `--by path\|project\|lane\|session\|rule` |
| `shrank` | bytes lost per path, how many of them a reclaim apply removed (with its plan), and the rest: `unknown` remover |
| `burned` | CPU seconds and peak memory by `--by program\|agent\|session\|project\|lane`, the busiest sample, and the first and last busy one |
| `free` | per volume: free bytes over time, the lowest, the slope, and when it reaches zero at that slope |
| `pressure` | load, swap and memory per sample |
| `patterns` | caches that emptied and filled again on two days or more; lanes that grow only while one agent's session runs in them |

## A sample

1. Take the lock beside the store (`history.lock`, an OS file lock: a killed
   holder frees it). A second sample is refused, typed `Busy`, exit 4.
2. Read volumes, load, swap, memory and the process table.
3. Walk the tracked trees, inside the budget.
4. Read the receipts applies left since the last sample.
5. Write everything in one transaction, which first checks that the store's
   last sample is still the one this sample was worked out from.

A kill before the commit leaves the store at the last sample, a kill after
it at the new one.

### Tracked trees

- **The survey's roots.** Each rule's root as the catalog and config name it,
  judged by the same guard. A root whose entries are candidates one by one
  (`~/.cache`, a temp folder) is one walk with a subtotal per entry. Entries
  under 1 MiB are summed as `ROOT/(small)`, so thousands of temp folders are
  one row; an entry that passes 1 MiB is followed by itself from then on.
- **The trees the history file names** (`track`, `track-each`, `projects`).
  Each repository below a `projects` folder is a tree, and so is each lane.

A tree is only sized: no file in it is opened, and links are not followed.

### The budget

| Bound | Default | What happens past it |
| --- | --- | --- |
| entries walked | 200,000 | the walk stops, its place is saved, the next sample goes on from there |
| walk time | 10 s | the same |
| one folder read at once | 200,000 entries where the system can only list a folder whole (macOS) | the folder is not read: its entries are counted from its link count, its bytes are left out, and the item is marked a lower bound |

Trees a process works in are walked first, with at most half the budget; then
the tree read longest ago. None takes more than a 20th of the budget while
others wait. On a Mac each file is asked for its own bytes, so a full budget is
about 3.5 s of CPU, 1.2% of a core at a sample every 5 minutes; without that
question it is under 0.5 s. So a tree of N entries is measured at least every
`total entries / 100,000` samples, and one of 7 million files is spread over
many samples instead of blocking one. A figure is recorded only when its walk
ends; its row says how long ago the walk before it ended. A file with several
hard links is counted once per tree and sample.

### Own bytes and clones

A tree weighs the bytes no other file shares: a lane made by `cp -c` weighs what
it wrote. Two trees that share say so differently at each end, so the record
keeps, beside an item's own bytes, all that is allocated to it:

- **A clone made elsewhere.** The source's own bytes fall and what is allocated
  to it does not. Nothing was freed: the difference is *lent*, the item's level
  stays, and the source is not told as shrunk. When the clone goes, the bytes
  come back out of what was lent and are not told as grown.
- **A clone written over** takes room: own bytes rise with nothing lent, which is
  growth of the tree that wrote.
- **Clones inside one tree** share bytes that are in its allocated size only. To
  tell that a whole family is inside, a walk would have to keep every clone it
  met between samples (measured: 14 MB of store a sample). When an apply frees
  such a family, its receipt gives the bytes, and they are told as lost.

## The store

SQLite, `$XDG_STATE_HOME/reclaim/history.db`, private to the user. Version in
`PRAGMA user_version`; each step from one version to the next runs in one
transaction, and a newer store than the program is refused, never written.

| Table | One row per | Holds |
| --- | --- | --- |
| `samples` | sample | time, resolution, span, load, swap, memory, processes seen and unattributed |
| `volumes` | sample, volume | free at the end, lowest free, total |
| `deltas` | sample, item, session | bytes grown, bytes shrunk, peak level, span. **Only items that changed** |
| `uses` | sample, group | CPU ms, peak memory, peak CPU rate, processes |
| `items` | tracked path | rule, project, lane, own bytes, those lent to clones, all allocated, files |
| `groups` | program, agent, session, project, lane | |
| `removals` | item of an apply | plan, path, bytes, time |
| `procs`, `walks`, `pending`, `parts` | | the working state of the next sample, replaced each time |

An item's level in the past is its level now less the deltas since. Growth and
loss are kept apart, and the peak is a level, so a merged row is
`(sum, sum, max)`: a cache that filled and emptied inside the hour still shows
both and its peak.

**Thinning**, in the sample's own transaction: samples stay as taken for
7 days, become one per hour until 91 days, and one per day after that. Sums
stay sums, peaks stay peaks, the lowest free stays the lowest. A window that
cuts a merged hour or day takes it whole.

Groups under 1 CPU second and 100 MiB in a sample are summed into one
`(small)` group.

Size: see [Measured](#measured).

## Attribution

Every answer has `unknown` as its own row. `unknown` means the sample could
not tell; `none` means it looked and there is none (a path outside any
repository). Nothing is guessed. The names below are rows of a table
(`history/rules.ergo`), and the history file adds to it.

**A path**

| To | Rule |
| --- | --- |
| lane | `PARENT/.work/REPO/NAME` (work) or `PARENT/.rifts/REPO/NAME` (Rift), NAME not hidden; its project is `PARENT/REPO` |
| project | else the nearest folder up that holds `.git` |
| rule | the catalog rule whose root it was found under, else `project`, `lane` or `tracked` |
| session (growth) | the one session with a process working in the lane or project at the sample. None, two, or an agent whose session is not known: `unknown` |

**A process**, judged once when it is first seen:

| Evidence | Gives |
| --- | --- |
| nearest ancestor that is an agent host (`opencode`, `claude`, `codex`), or itself | the agent |
| a marker of that agent in its environment | the session. A marker equal to the host's own was inherited by the host, so it is no evidence |
| the host runs one session per process (`claude`, `codex`) and there is no marker | the session, named by the host's pid and start |
| no host up to the first process, and markers of one agent | the agent and the session (a server an agent left running) |
| an ancestor is a multiplexer (`tmux`, `screen`, `zellij`) | the pane: the multiplexer's child it descends from |
| none of these, environment read | `none` |
| none of these, another user's process, or a program in the system's own folders (`/System`, `/usr/libexec`, `/usr/sbin`, `/sbin`) | `none` |
| none of these, environment not readable | `unknown` |
| its working folder | lane and project, by the path rules |

Markers: `OPENCODE_SESSION_ID`, `CLAUDE_CODE_SESSION_ID`, `CODEX_THREAD_ID`.
A process inherits a marker, so where its own environment cannot be read (macOS
hides that of its own programs: `/bin/sh`, `/usr/bin/git`), the nearest readable
process between it and the host stands for it. The reader looks for those names
only: every other variable is dropped where
the block is read, and neither it nor any command line reaches the store.

Nothing tells the session of a system program that an agent host started itself:
`unknown`.

CPU of a process that started and ended between two samples is not seen: a
figure is a lower bound. A process first seen gives all its CPU to that
sample, except in the first sample, which is the base line and gives none.

Removals: an apply (not a dry run) leaves a receipt in
`$XDG_STATE_HOME/reclaim/receipts`, and the next sample takes it in once. Where a
tree was emptied and filled between two walks, the receipt's bytes are added
to both its loss and its growth.

### The marker a harness should set

What a child carries today on macOS, read from a shell each started (names only;
Claude Code 2.1.358 against a stand-in for its API, OpenCode 2.6.6):

| Harness | Of an agent, in the child's environment |
| --- | --- |
| OpenCode | `OPENCODE_SESSION_ID`, `OPENCODE`, `OPENCODE_TERMINAL`, `AGENT`, `AI_AGENT` |
| Claude Code | `CLAUDE_CODE_SESSION_ID`, `CLAUDECODE`, `CLAUDE_CODE_CHILD_SESSION`, `CLAUDE_CODE_ENTRYPOINT`, `CLAUDE_CODE_EXECPATH`, `CLAUDE_CODE_SESSION_ATTENDED`, `CLAUDE_CODE_CHILD_NOTES_DIR`, `CLAUDE_CODE_SIMPLE`, `CLAUDE_CODE_STARTER_READS_FOLDER_SETTINGS`, `CLAUDE_PID`, `AI_AGENT` |

The session is known for a shell a tool call starts. It is not for what the
harness starts by another way (language servers, MCP servers, workers), nor for
an Apple program directly below the harness, whose environment macOS hides.

One variable would settle it: **`AGENT_SESSION=HARNESS:SESSION`** (for example
`opencode:ses_...`; the harness's name in lower case, a colon, its own session
id; no secret, no path), set by every harness in **every** process it starts,
over the value it inherited, and `HARNESS:shared` for a process that serves all
its sessions. Until a harness sets it, the three markers above are read. A
harness that runs a hidden Apple program should start it below a process of its
own (its shell runner), which can be read in its place.

## The history file

`history` beside the config, one entry per line, `#` a comment, `~/` the home:

```
projects ~/src            # each repository in it, and each lane
track ~/data              # one tree
track-each ~/models       # each entry of it
agent mytool one          # an agent host: one or many sessions per process, or panes
marker MYTOOL_SESSION mytool
```

## Measured

`scripts/history-live.ts` makes a home of its own and measures there. The laptop
is an M-series Mac under load (12 cores, load 14 to 20).

| What | Figure |
| --- | --- |
| a sample of 300,000 small files in 10 lanes | 200,000 entries, 3.4 s, 3.4 s CPU, 67 MiB peak |
| one sample of a working laptop | 200,000 entries, 9.1 s, 5.4 s CPU, 68 MiB peak; 876 processes; 11 of its 145 trees finished |
| the next, 60 s later | 200,000 entries, 4.6 s, 3.0 s CPU, 71 MiB peak; 14 of 146 trees finished since the start |
| the store after both | 668 kB |
| of its processes | 89% belong to no agent, 6% to one, 5% unknown; 79% and 88% of those of an agent that runs many sessions in one process have no known session |
| bytes a sample | 1,400 with 36 process groups and 10 changed trees |
| a year at one sample every 5 minutes | 21 MB thinned; it would be 145 MB as taken |

The year is a simulation: the 36 groups are measured, the changed trees and how
many differ in an hour or a day are assumed (`size` in the script names them).

## Limits

- A home of millions of files takes hours of samples for its first pass; until a
  tree's first walk ends it has no level and no growth.
- Clones inside one tree are in its allocated size only (above).
- A sample every 5 minutes is the caller's to start (cron, launchd, a timer).
