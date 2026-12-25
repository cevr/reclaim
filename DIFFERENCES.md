# Differences from the reclaim skill's survey

`bun parity/survey.ts` builds two scratch homes (seeds 42 and 7) that hold every
category of the reclaim skill's `survey.ts`, runs both surveys on each, and
compares them item by item: paths, tier, category, own bytes, `du` bytes, idle
days and the busy mark. A difference passes only if it is a row of the first
table, and each row must be seen, so a row that no longer holds fails too.

## Seen in the generated homes

| Name | Case | The skill | reclaim |
| --- | --- | --- | --- |
| unreadable-folder | a Gradle cache with a folder nobody may open | drops the whole item: `du` exits 1 | lists it and says its size is a lower bound; apply refuses it, for it cannot read all of it |
| linked-root | `~/.cache/turbo` is a link to another folder | `du` of a link is 0, so nothing is listed | lists the folder it leads to |
| open-file-is-busy | a process has a file open in a build folder it does not work in | not busy: only working folders are read | busy |
| open-code-sign-clone | a process has a file open in a browser's code-sign clone | not busy | busy |
| quoted-git-name | build output in a project whose name is not ASCII | missing: `git check-ignore` quotes the name and the script does not unquote it | listed (`-z`) |
| clones-inside-a-du-item | a build folder whose files are clones of each other | its `du` bytes, which count each clone | what removing it frees |
| files-linked-from-outside | node_modules with files hard-linked from a store | their bytes count as freed | they do not, while a link outside keeps them |
| secret-in-node-modules | node_modules holding an `id_rsa` | listed | refused, naming the file |
| checkout-in-stale-temp | an old checkout among the shared temp folder's idle entries | one of the item's paths | left out: a checkout stays whole |

## Not in the generated homes

| Case | The skill | reclaim | Shown by |
| --- | --- | --- | --- |
| an entry of the Claude versions folder that is no version | stops with an error | passes over it | `MacRulesWaitTheirDays` (`latest`) |
| a transcript or temp folder that only a config line guards | knows no config | refused | `NeverLineAnywhereGuards` |
| a flag it does not know, or a count of 0 | ignores the flag; takes 0 | exit 2 with the usage | `cmd/reclaim` |
| ignored data, or old shared temp files, whose blocks are all clones held elsewhere too | gives their `du` bytes as what removal frees | own bytes 0, under the least an item must free, so not listed | the rule of `clones-inside-a-du-item`; four such items on a real home |
| a volume without clones (not APFS) | takes the `du` bytes | the same, and the item's method says `blocks` | `OwnedDecodes` |
| two sizes that differ only in rounding | prints GB with two decimals | gives bytes | the comparison allows 0.01 GB where the skill's own source rounds |
