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

# Differences from the skill's cleanup scripts

`parity/cull.ts`, `parity/prune.ts` and `parity/webview.ts` make one generated
tree twice (seeds 42 and 7), run the skill's script on one and `reclaim apply` on
the other, and compare every file left (bytes, mode, time) and the bytes freed.
Again a difference passes only as a row here, and each must be seen.

## Seen in the generated trees

| Name | Case | The skill | reclaim |
| --- | --- | --- | --- |
| private-transcript | a transcript only its owner may read (0600) | rewrites it readable by all (0644) | keeps its mode |
| linked-transcript | a transcript that is a link to a file elsewhere | puts a rewritten copy where the link was | leaves a link alone |
| open-transcript | an old transcript a process has open | rewrites it | leaves it, for the next run |
| broken-utf8 | a transcript with bytes that are no UTF-8 beside its images | turns those bytes into U+FFFD in every line | keeps every other line byte for byte |
| proto-key | a rewritten line with a `__proto__` key | drops that key and its value | keeps it |
| open-spill | an old tool-result a process has open | removes it | leaves it |
| checkout-in-scratchpad | an idle scratchpad that holds a `.git` | removes it | refuses it: a checkout stays whole |

The WebView leftovers have no difference.

## Not in the generated trees

| Case | The skill | reclaim | Shown by |
| --- | --- | --- | --- |
| a rewritten transcript's times | cut to the millisecond | to the nanosecond | `parity/cull.ts` compares its own to the nanosecond |
| a line with more than 10,000 lists in each other | rewritten up to what the runtime's stack holds | stays | `CullTakesOnlyImages` |
| an agent file or transcript under a `never` or `keep.d` line | knows neither | stays | `ALiveTranscriptIsLeft`, `EachWayHasItsPlaces` |
| under 55 MB of images, or 50 MiB of old files | cleaned | not listed, as in the skill's survey | `parity/survey.ts` |
| a browser that does not end | its profile is removed under it after a second | waits 5 seconds, then says so and leaves the profile | `OnlyTheUnownedStop` |
| a browser nobody owns, by the script's one flag | stopped with `--apply` | only with `--stop-processes`; else it and its profile stay | `parity/processes.ts` |
| a browser stopped by its number | whatever has the number now | only the process that started when the survey saw it | `OnlyTheUnownedStop` |
