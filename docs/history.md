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
| entries walked | 100,000 | the walk stops, its place is saved, the next sample goes on from there |
| walk time | 10 s | the same |
| one folder read at once | 200,000 entries where the system can only list a folder whole (macOS) | the folder is not read: its entries are counted from its link count, its bytes are left out, and the item is marked a lower bound |

Trees a process works in are walked first, with at most half the budget; then
the tree walked longest ago. So a tree of N entries is measured at least every
`total entries / 50,000` samples, and one of 7 million files is spread over
many samples instead of blocking one. A figure is recorded only when its walk
ends; its row says how long ago the walk before it ended. A file with several
hard links is counted once per tree and sample.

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
| `items` | tracked path | rule, project, lane, level now, when last walked |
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
| none of these, environment not readable | `unknown` |
| its working folder | lane and project, by the path rules |

Markers: `OPENCODE_SESSION_ID`, `CLAUDE_CODE_SESSION_ID`, `CODEX_THREAD_ID`.
The reader looks for those names only: every other variable is dropped where
the block is read, and neither it nor any command line reaches the store.

CPU of a process that started and ended between two samples is not seen: a
figure is a lower bound. A process first seen gives all its CPU to that
sample, except in the first sample, which is the base line and gives none.

Removals: an apply (not a dry run) leaves a receipt in
`$XDG_STATE_HOME/reclaim/receipts`, and the next sample takes it in once. Where a
tree was emptied and filled between two walks, the receipt's bytes are added
to both its loss and its growth.

## The history file

`history` beside the config, one entry per line, `#` a comment, `~/` the home:

```
projects ~/src            # each repository in it, and each lane
track ~/data              # one tree
track-each ~/models       # each entry of it
agent mytool one          # an agent host: one or many sessions per process, or panes
marker MYTOOL_SESSION mytool
```
