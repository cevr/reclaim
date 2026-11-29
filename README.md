# reclaim

Lists what on a host can be freed (caches, trash, scratch, temp files, and
the processes that hold the most memory) and frees it. Written in
[Ergo](https://github.com/cevr/ergo). Agent-first: it never asks a question.
A survey saves a plan and prints its id; apply takes that id and a consent
flag, and a call that would remove without one fails at once, naming the
flag.

```
reclaim survey [--json] [--processes N]
reclaim apply --plan ID (--yes | --force | --dry-run) [--items ID,ID...] [--json]
reclaim mcp        # survey and apply as MCP tools on stdin/stdout
```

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
- a tree that gained a `.git`.

The never-touch list beats every flag. Typed refusals, as text or JSON
(`{"error": ..., "message": ...}`):

- `NeedsConsent` (exit 2);
- `Unknown`, `NotRemovable` and `Refused` items (exit 2);
- `NoPlan`, `StalePlan` and `BadPlan` (exit 3). A plan is stale after a day
  or once the config changes.

The receipt gives, per item and per rule, the bytes the survey expected
(exclusive bytes, read from each file's extent map on btrfs/xfs) and the
bytes the volume actually gained across the removal (statfs after
`sync -f`). Applying the same plan twice removes nothing: every item is
stale.

Plans live in `$XDG_STATE_HOME/reclaim/plans` (else `~/.local/state`).

## Config

No host's paths are built in. A host adds its own in
`$XDG_CONFIG_HOME/reclaim/config` (else `~/.config/reclaim/config`). Without
the file the tool uses its generic defaults: the home's well-known caches,
the trash and the temp folder. One entry per line, `#` comments, `~/` for
the home:

```
never ~/src/keep-me      # never listed, approved or removed, whatever the flags
name .work               # a name that protects any path holding it
scratch /tmp/agents      # each entry in it is a candidate
hold myagent             # a process never offered for stopping
unattended go-build      # a regenerable rule apply --yes removes
processes stop           # processes may be stopped, each approved by id
```

Sessions list paths they still need, one per line, in files under
`$XDG_CONFIG_HOME/reclaim/keep.d/`.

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
| ReceiptIsTheVolumeDelta | `disk/disk.ergo` | each removal's Freed is the volume's gain, no less than the expected exclusive bytes and no more than the allocated bytes (L5) |
| StopsOnlyTheApprovedProcess | `stop/stop.ergo` | only a process approved by id is sent SIGTERM; a pid reused since the survey is Stale; held processes fail approval |
| DryChangesNothing | `dry/dry.ergo` | the dry run changes nothing |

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
| `dry/` | the dry run |
| `memory/` | a sample host in memory |
| `cmd/reclaim/main.ergo` | the only place that picks providers |

Prior art: [govijr/fix-storage](https://github.com/govijr/fix-storage),
[tw93/Mole](https://github.com/tw93/Mole), gdu, dua. No rule list is copied
from them.
