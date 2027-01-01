# Costs that are Ergo's

Each folder holds the smallest program of a cost that plain Ergo code pays today, found while making reclaim cheaper.
reclaim does not work around them, but for those [CLIMB.md](../../CLIMB.md) names. The class says who can mend it: std, the
compiler, the runtime, or a lint that points to a cheaper way.

Measured with the compiler pinned in `ergo-toolchain.json` on an Apple M4 Pro: the least of 24 runs by `bench/meter.c`
(instructions in millions, peak and allocated in MB, binary in bytes). Runs differ by up to 5% in instructions.
Compare each with `nothing`.

| row | class | what it does | instructions | peak | allocations | allocated | binary | what should be the default |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | --- |
| [nothing](nothing/main.ergo) | runtime | The floor: an empty program | 17.1 | 2.90 | 328 | 17.02 | 1,642,674 | 16 MB of it is one block for the heap's floor, which a short program never uses; 40% of the binary is line tables |
| [rpc-links-http](rpc-links-http/main.ergo) | std | Two strings joined by `std/rpc` | 36.1 | 4.18 | 618 | 17.05 | 5,804,274 | joining strings links no network: 4.1 MB of binary and about 19 M instructions at each start |
| [folder-by-pages](folder-by-pages/main.ergo) | std | A folder read by pages, 2,000 files | 176.8 | 6.14 | 16,436 | 19.99 | 1,777,410 | a page goes on where the last ended; today twice the files cost four times as much |
| [folder-by-pages](folder-by-pages/main.ergo) | std | the same, 4,000 files | 656.2 | 12.71 | 64,527 | 26.65 | 1,777,410 |  |
| [own-bytes-one-by-one](own-bytes-one-by-one/main.ergo) | std | The bytes no other file shares, 2,000 files | 63.9 | 5.23 | 6,357 | 19.07 | 1,777,410 | they come with the folder's listing, from `getattrlistbulk` |
| [own-bytes-one-by-one](own-bytes-one-by-one/main.ergo) | std | the same, 4,000 files | 109.8 | 8.27 | 12,369 | 22.29 | 1,777,410 |  |
| [host-links-linux](host-links-linux/main.ergo) | std | The mount table of a Mac | 17.9 | 3.15 | 477 | 17.10 | 1,778,082 | the readers of Linux's `/proc` are not linked on a Mac |
| [ref-map-update](ref-map-update/main.ergo) | compiler | A map in a `sync.Ref`, read and then added to, 8,000 keys | 889.6 | 55.05 | 119,992 | 968.37 | 1,659,922 | an Update after a Get is in place, as it is without the Get: 19.9 M instructions. Until then, lint: use `sync.Modify` |
| [map-of-lists-append](map-of-lists-append/main.ergo) | compiler | A list in a map gets one more item, 2,000 times | 38.6 | 27.79 | 2,330 | 41.02 | 1,659,650 | in place; today 1,000 times cost 23.5 M instructions and 10.2 MB |
| [element-read-copied](element-read-copied/main.ergo) | compiler | An element that holds a list is read, then written over, 1,000 times | 18.2 | 3.49 | 1,795 | 17.37 | 1,659,538 | its list is not copied to be read |
| [append-in-counted-loop](append-in-counted-loop/main.ergo) | compiler | One item appended a turn of a counted loop, 20,000 times | 21.2 | 8.00 | 353 | 22.17 | 1,659,554 | the list is made at its size: by hand 18.6 M instructions and 3.97 MB |
| [spread-of-own-value](spread-of-own-value/main.ergo) | compiler | A value made by `..` from one that ends there, 2,000 times | 18.0 | 3.05 | 2,332 | 17.07 | 1,659,474 | its lists move: with fields set by hand, 331 allocations |
| [prefix-joined-in-loop](prefix-joined-in-loop/main.ergo) | compiler, or lint | `HasPrefix(path, root+"/")` in a loop, 24,000 times | 23.8 | 3.21 | 4,330 | 17.21 | 1,659,474 | no string is made only to be compared: without the join, 18.6 M instructions and 330 allocations |
| [sort-per-type](sort-per-type/main.ergo) | compiler | Two lists of two types sorted | 17.4 | 2.97 | 333 | 17.02 | 1,693,314 | one sort serves all types; the second costs 17 KB |
| [tasks-per-type](tasks-per-type/main.ergo) | compiler | Two lists of two types through `tasks.Transform` | 17.2 | 2.98 | 355 | 17.02 | 1,778,226 | one pool serves all types |
| [codec-encode-only](codec-encode-only/main.ergo) | compiler | A record written as JSON, never read | 17.7 | 3.03 | 340 | 17.02 | 1,877,906 | its five readers are not linked |

`folder-by-pages` and `own-bytes-one-by-one` read the folder they are run in.

To run one: copy its folder out, add an `ergo.mod` with `module row`, and `ergo build . -o row`.

Three things the two climbs held did not stand when read in the Go text. An `append` of a value just made copies nothing:
the allocations of that program were its own lists. Writing one element of a list copies the lists of no other element.
And line tables are no row of their own: they are 40% of `nothing` already.
