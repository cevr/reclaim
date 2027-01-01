# The climb

Two climbs made reclaim cheaper from the same start, without seeing each other: one by Opus, one by Neon.
This is both, joined. The commands are those of [bench/README.md](bench/README.md).

## One measure for all

Base, both climbs and the joined head: one compiler (the pin), main's bench, one world, by turns. Each number is the least
of 80 runs. survey-100k, tend-idle and tend had a second sitting of 48: their instructions and time are from that one, their
peak and allocations the least of both. `bench/results.json` is a later sitting of the joined head alone.

| command | measure | base | Opus | Neon | joined |
| --- | --- | ---: | ---: | ---: | ---: |
| start | instructions, M | 40.6 | 40.7 | 39.8 | 40.3 |
|  | peak, MB | 4.54 | 4.52 | 4.46 | 4.46 |
|  | allocations | 763 | 762 | 549 | 629 |
|  | allocated, MB | 16.91 | 16.91 | 16.88 | 16.89 |
|  | wall, ms (not held) | 5.1 | 4.9 | 4.4 | 5.1 |
| survey-small | instructions, M | 281.6 | 181.0 | 191.6 | 179.3 |
|  | peak, MB | 35.16 | 11.34 | 13.35 | 10.93 |
|  | allocations | 55,444 | 17,107 | 13,011 | 12,873 |
|  | allocated, MB | 46.68 | 24.53 | 25.39 | 24.15 |
|  | wall, ms (not held) | 71.6 | 60.4 | 62.2 | 65.0 |
| survey-clones | instructions, M | 1663.2 | 875.1 | 1089.1 | 853.0 |
|  | peak, MB | 53.40 | 23.30 | 16.34 | 19.50 |
|  | allocations | 240,099 | 42,196 | 20,884 | 33,950 |
|  | allocated, MB | 68.69 | 35.79 | 27.98 | 32.24 |
|  | wall, ms (not held) | 584.9 | 234.1 | 265.2 | 228.7 |
| survey-100k | instructions, M | 9245.9 | 1489.0 | 1535.4 | 1501.3 |
|  | peak, MB | 54.97 | 16.01 | 14.32 | 13.47 |
|  | allocations | 661,400 | 34,826 | 17,137 | 26,195 |
|  | allocated, MB | 148.09 | 28.91 | 26.08 | 26.49 |
|  | wall, ms (not held) | 718.1 | 246.9 | 149.8 | 252.1 |
| apply-dry-run | instructions, M | 42.2 | 42.2 | 41.6 | 42.1 |
|  | peak, MB | 4.77 | 4.75 | 4.75 | 4.75 |
|  | allocations | 2,161 | 2,160 | 1,365 | 2,030 |
|  | allocated, MB | 17.09 | 17.09 | 17.02 | 17.08 |
|  | wall, ms (not held) | 5.5 | 5.5 | 5.5 | 5.6 |
| tend-idle | instructions, M | 48.5 | 49.0 | 48.1 | 49.5 |
|  | peak, MB | 4.59 | 4.60 | 4.59 | 4.51 |
|  | allocations | 835 | 829 | 773 | 772 |
|  | allocated, MB | 16.93 | 16.92 | 16.91 | 16.91 |
|  | wall, ms (not held) | 16.4 | 17.3 | 17.4 | 16.6 |
| tend | instructions, M | 721.9 | 535.5 | 419.4 | 434.5 |
|  | peak, MB | 27.76 | 12.57 | 5.47 | 6.44 |
|  | allocations | 45,483 | 28,566 | 6,655 | 13,735 |
|  | allocated, MB | 39.36 | 25.61 | 17.64 | 18.54 |
|  | wall, ms (not held) | 91.1 | 79.6 | 70.7 | 69.1 |
| binary | bytes | 8,921,570 | 8,905,842 | 8,905,394 | 8,906,098 |

Of the 28 numbers held, Neon has 22 lower, Opus 5, and 1 are equal. The joined head still starts from Opus: much of
Neon's lead is its walk in Go, which does not stay (below), and without it the folder reading would have to be written again.
What that leaves behind: survey-clones' peak, the allocations of five commands, and tend are lower in Neon's own head.

survey-100k costs twice its instructions or more when macOS has no room to keep 100,000 files known between runs. The first
sitting of this table hit that, so these are from the second.

## Every step

Numbers are of the step alone, measured while joining, unless they say "its own log".

### From the Opus climb

| its step | here | why |
| --- | --- | --- |
| A folder read in one `getattrlistbulk`, own bytes included | taken | its largest gain: survey-100k 9,612 → 1,899 M instructions in its own log |
| The process table read once, arguments cut before the environment, folders remembered for a survey | taken | small: peak 35.1 → 11.7 MB in its own log |
| The remembered folders in 1,024 small maps | replaced | a trick around row `ref-map-update`. One map, read and written by `sync.Modify`: survey-clones peak 23.27 → 22.46 MB, survey-100k 16.07 → 15.21 MB, instructions the same |
| One `git status` for two calls, a few clones asked at once | taken | |
| Lists sorted by shared orderings, and only where the order is read | taken | the binary stays under main's by it; see the judgments |
| The system is a constant of the build | taken | |
| A finished clone checked again by one reader | taken | |
| The private size asked of every file; appends in a helper; a loop for the concurrent survey; the MCP server without `std/rpc` | dropped | its own log dropped them: no gain, a slower survey, or Ergo's to mend (row `rpc-links-http`) |

### From the Neon climb

| its step | here | why |
| --- | --- | --- |
| 1. Processes and holds read in one call | in part | The fixed-size task records come in one call, and held paths are read without a list a process: survey-small 14,446 → 12,887 allocations. All held paths in one answer saved 800 more but cost 0.9 MB of peak: dropped. Arguments stay one call a process |
| 2. Only what a command needs is set up | taken | a survey and a dry run build no remover: start 762 → 629 allocations. Two parts are not here: `programs` still refuses a broken config as on main (Neon's skips that check), and a dry run still reads the environment (11 allocations) |
| 2. Holds and processes read only when a rule asks; no grants worked out on a roomy disk | taken | its second gain: tend 535 → 437 M instructions, peak 12.3 → 6.7 MB, 26,006 → 14,769 allocations |
| 2. The mount table read once | taken | survey-small 14,905 → 14,449 allocations, peak 11.19 → 10.95 MB |
| 2. The catalog built once | not measured | survey-small already allocates less than Neon's |
| 3. The whole tally in Go (`TallyTrees`, `HasNewer`, `DirOwned`) | dropped | about 1,100 lines that move what reclaim decides (families, links, stop names) out of Ergo and away from its laws and mutants; see the judgments. The folder reading above does the same work within 3% of its instructions on survey-100k |
| 3b. An equal file and clone id taken to mean "not shared" | dropped | its own log found it wrong |
| 4. Clones and projects surveyed at once | already there | the Opus tree asks git of several at once |
| 4b. One type pair for `tasks.Transform` | already there | row `tasks-per-type` |
| 5. Escapes in the Go walk; 8. `openat` and an arena | dropped | parts of the walk of step 3 |
| 6. A quick refusal by length and byte in `holds.Of` | replaced | `path + "/"` is made once before the loop |
| 7. `Within` by length and byte | dropped | a hand-written form of a plain prefix test: row `prefix-joined-in-loop`. It is most of why a dry run allocates 2,030 times here and 1,365 there (inferred) |
| 9. An item's fields set, not spread | taken | 16,592 bytes of binary |
| 9. An item written out once a report | dropped | no gain, and 16,560 bytes more |
| 9. The remover stops at the first refusal | dropped | no change in apply-dry-run or tend |
| 9. Whole `found` values written out | dropped, not measured | the copies it was to avoid are not there: an `append` of a value just made copies nothing |
| 9. `hasDir`, the transcripts' checks by kind | dropped, not measured | the folder is remembered anyway; no command of the bench reads a transcript's images |
| Names of build folders skipped in `nodeModules` | dropped | it changes what is found |
| 10. Its reverted size experiments | dropped | its own log: each made the binary larger |

### Found while joining

| step | result |
| --- | --- |
| A folder's children listed at their known number | kept: survey-clones peak 21.73 → 19.32 MB, 35,241 → 33,952 allocations; row `append-in-counted-loop` |
| `std/cache` for the remembered folders | dropped: 69,000 bytes more binary |

## Where the line was drawn

A gain that is a special way of writing Ergo is a row, not program code, unless it sits in reclaim's macOS adapter
(`darwin` and `darwin/kernel`: the kernel's records are handed back as they are and decoded in Ergo).

1. `kernel.Folder` and `kernel.Tasks` stay: system calls std lacks, in the adapter.
2. Neon's walk is out, though in the adapter: it also decides, which is the program's part.
3. The remembered folders are read by `sync.Modify`, not `Get`: a plain call of std, but chosen for row `ref-map-update`.
   Once an Update after a Get is in place, `Get` and `Update` can come back.
4. The shared orderings are kept. They are ordinary sorts, but there are few of them because each type's sort costs 17 KB
   (row `sort-per-type`). Without them the binary would be over main's size.
5. An item's fields are set on one value: ordinary Ergo, and it saves what row `spread-of-own-value` costs.
6. `slices.WithCapacity` is used in the adapter's decoder alone.
7. `Within` and `holds.Of` are plain prefix tests again.

## Where the floor is

A hundred times less is not there on this path. macOS itself spends 10,000 to 11,800 instructions on each entry of a folder it
lists, asked for a name alone by a C program: about 1,100 of the 1,500 million of survey-100k. Only a survey that does not list
every folder (an index kept from the last one) goes below that, and it would say what was there, not what is. Of the 40 million of a
start, an empty Ergo program is about 16 and net/http's setup, linked by `std/rpc`, most of the rest. Those are Ergo's:
[bench/rows](bench/rows/README.md).
