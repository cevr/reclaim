# reclaim

Lists what on a host can be freed (caches, trash, scratch, and the processes
that hold the most memory) and says how each would be reclaimed. Written in
[Ergo](https://github.com/cevr/ergo). Agent-first: it never asks a question;
a survey returns a plan id, and an apply names that plan id.

```
reclaim survey [--json] [--processes N]
reclaim apply --plan ID --dry-run [--ids ID,ID...] [--json]
```

This version surveys and dry-runs only: `apply` without `--dry-run` is refused.

## Config

No host's paths are built in. A host adds its own in
`$XDG_CONFIG_HOME/reclaim/config` (else `~/.config/reclaim/config`); without
the file the tool uses its generic defaults (the home's well-known caches, the
trash, the temp folder). One entry per line, `#` comments, `~/` for the home:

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
| ApproveNamesOnlySurveyed | `reclaim/approval.ergo` | only ids the survey listed are approved; held and protected ones fail typed |
| GuardRefusesAncestorsAndInsides | `reclaim/guard.ergo` | the guard refuses a protected path, every folder above it and everything inside it |
| PathsAreAbsoluteAndClean | `reclaim/path.ergo` | a `Path` is absolute, clean and non-empty |
| DryChangesNothing | `dry/dry.ergo` | the dry remover changes nothing |
| ApplyRemovesOnlyApproved | `disk/disk.ergo` | the removing remover removes only the approved tree; a changed tree is Stale and stays; a tree that gained `.git` is Blocked |

## Layout

`reclaim/` the domain (no provider); `memory/` a sample host in memory;
`dry/` the dry remover; `disk/` the removing remover (bound by no binary
yet); `cmd/reclaim/main.ergo` the only place that picks providers.

Prior art: [govijr/fix-storage](https://github.com/govijr/fix-storage),
[tw93/Mole](https://github.com/tw93/Mole), gdu, dua. No rule list is copied
from them.
