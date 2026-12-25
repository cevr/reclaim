# What a survey costs

`bun parity/measure.ts` makes a home of 200,305 files (16 projects with
`node_modules` and `dist`, an npm and a Gradle cache, 8 KiB a file) and times the
reclaim skill's `survey.ts` and `reclaim survey --json` on it by turns. Both list
the same 18 items. One Mac with 12 cores and an APFS disk, macOS arm64, other
work running (load 10.7 to 11.6 before the runs), files in the page cache after
the first pair.

| Who | Seconds, runs 1 to 3 | CPU seconds | Peak MiB of the largest process |
| --- | --- | --- | --- |
| the skill | 1.40, 1.45, 1.53 | 3.00, 3.15, 3.04 | 30, 30, 30 |
| reclaim | 1.43, 1.53, 1.35 | 3.67, 3.85, 3.35 | 63, 64, 64 |

The first pair, before the page cache was warm for either: the skill 1.65 s and
then reclaim 1.42 s.

- **Time** is the same within the noise of three runs.
- **CPU** is about a fifth more for reclaim (medians 3.67 against 3.04 s).
- **Memory** is not a like comparison: the skill starts a `du`, `git` and `bun`
  process per item and the column has only its largest, while reclaim does the
  sizing itself in one process.
- **Binary**: 8,224,978 bytes for `bin/reclaim` (darwin arm64); the skill needs
  Bun.

## A real home

One read-only run each, on a home whose listed items hold 16.4 million files:
the skill 3 min 53 s (382 CPU seconds), reclaim 6 min 0 s (859 CPU seconds). The
runs were not side by side and the load was not the same, so this is no fair
ratio, but reclaim is not shown to be as fast there as on the generated home. Reading a
folder's clone data with one `getattrlistbulk` instead of one `getattrlist` a
file was tried and left out: over nine runs each on the generated home the
median was 2.27 s with it and 2.00 s without.
