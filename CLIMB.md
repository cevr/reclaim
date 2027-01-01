# The climb

Every step tried to make reclaim cheaper, on the seven commands of [bench/README.md](bench/README.md):
what it was worth, whether it stayed, and whose cost it was: reclaim's (program), std's, the compiler's or the system's.

| command | instructions, millions | peak, MB | allocations | allocated, MB | wall, ms |
| --- | --- | --- | --- | --- | --- |
| start | 40.6 → 40.7 | 4.5 → 4.6 | 763 → 762 | 16.9 → 16.9 | 6.2 → 7.4 |
| survey-small | 284.2 → 180.9 | 35.2 → 11.4 | 55,444 → 17,106 | 46.7 → 24.5 | 93.7 → 69.0 |
| survey-clones | 1661.9 → 877.6 | 52.8 → 23.4 | 240,109 → 42,229 | 68.8 → 35.9 | 742.7 → 272.1 |
| survey-100k | 9472.7 → 1511.1 | 54.8 → 16.1 | 661,400 → 34,832 | 148.1 → 28.9 | 916.8 → 338.2 |
| apply-dry-run | 42.0 → 42.1 | 4.7 → 4.8 | 2,161 → 2,160 | 17.1 → 17.1 | 8.6 → 6.3 |
| tend-idle | 49.1 → 48.4 | 4.6 → 4.6 | 835 → 835 | 16.9 → 16.9 | 27.7 → 18.3 |
| tend | 725.1 → 537.4 | 27.7 → 12.6 | 45,483 → 28,566 | 39.4 → 25.6 | 125.7 → 93.0 |

The binary: 8,921,570 → 8,889,330 bytes. Each column is the least of 40 runs, before and after measured in two sittings
(the "before" is `bench/results.json` at f359a52). Wall time follows the load of the Mac.

The TypeScript original, in the same sitting as "after": small 386 ms, clones 441 ms, 100k 786 ms.

## The top costs

CPU profiles of a profiling build of the same Go text; where a cost was found by taking it away instead, it says so.

| command | the top cost | class |
| --- | --- | --- |
| survey-100k | system calls: one question a file for its own bytes (four fifths of its instructions went with them in the first step); after it, reading folders is still 73% of the samples and nearly all of that is the kernel's | std |
| survey-clones | the same questions, then memory (the second step's map, 120 of 156 MB) and git, four questions a clone | std, compiler, program |
| survey-small | the process table, read twice a survey with each process's whole environment; found by reading it once | program |
| tend | system calls, 90% of the samples: folders, processes and git's answers | program |
| start, apply-dry-run, tend-idle | net/http and crypto/tls, linked and set up through std/rpc; found by cutting them out | std |

## Steps

Each step was measured alone: the least of five runs of a command, instructions in millions, peak and allocated in MB.
The Mac was shared, so wall times of two steps do not compare; the table above has those of the whole climb.

| step | class | commands: before → after | binary, bytes | |
| --- | --- | --- | --- | --- |
| A folder is read in one `getattrlistbulk`, own bytes included (`darwin/kernel/folder_darwin.go`). Its flags tell which files share no block, so only a clone written to since is asked alone. | std, filled in `darwin` to be lifted | 100k: 9,612 → 1,899 instructions, 661,414 → 123,076 allocations, 147.9 → 53.8 allocated, peak 55.6 → 42.7. clones: 1,711 → 1,309, 240,094 → 185,391. tend: 782 → 682 | 8,921,570 → 9,006,034 | kept |
| The process table is read once a survey, into one buffer, and a process's arguments are cut off before its environment. A folder read once is remembered for that survey. | program | small: 281 → 190 instructions, peak 35.1 → 11.7, 55,084 → 15,855 allocations. clones: 1,309 → 1,092, but 62.1 → 156.2 allocated. 100k: 1,899 → 1,630, but 53.8 → 155.3 | 9,023,330 | kept, its memory mended by the next |
| The remembered folders are kept in many small maps, not one: std copies a whole map for each folder added (row `ref-map-update`). | compiler | clones: 156.2 → 34.7 allocated, peak 62.6 → 22.4. 100k: 155.3 → 29.6, peak 59.0 → 16.9. tend: peak 19.8 → 13.0 | 9,160,290 | kept |
| Git names what is changed, untracked and ignored in one `status`, not two calls, and a few clones are asked at once. | program | clones: 1,086 → 917 instructions. tend: 666 → 564, 30,373 → 26,523 allocations | 9,160,194 | kept |
| Lists are sorted by shared orderings and only where the order is read; the kernel reader and the adapter trimmed. | program, for the compiler's cost (row `sort-per-type`) | no command's instructions; 100k: peak 16.9 → 16.1. small: 15,899 → 17,116 allocations | 9,160,194 → 8,923,074 | kept |
| The system the binary is for is a constant when it is built, so the linker leaves the other one's out. | program | binary alone | 8,923,074 → 8,889,314 | kept |
| A finished clone is checked again by one folder reader, not two. | program | start: 763 → 762 allocations, 16,905,216 → 16,905,192 bytes allocated | 8,889,314 → 8,889,330 | kept |
| The private size asked of every file in `getattrlistbulk`. | system | as dear as one call a file: the system computes it for each | | not taken |
| The repeated appends of items folded into one helper. | program | binary alone | +16,608 | reverted |
| A plain loop in place of the concurrent survey of items. | program | binary alone: -51,504, for a slower survey | | not taken |
| The MCP server without std/rpc's transport. | std | start: 41 → 23.3 instructions, peak 4.9 → 3.7 | about -4,049,000 | not taken: row `rpc-links-http` |

## For Ergo

Each is the smallest program of a cost that a plain program pays. reclaim fills the first two in its own macOS adapter, to be
lifted into std, and keeps the third's map in parts; it works around no other. Instructions and peak are the least of six runs; `nothing` is an empty program.

| bench/rows | class | instructions | peak, bytes | binary, bytes | what should be the default |
| --- | --- | --- | --- | --- | --- |
| nothing | the floor | 18,744,021 | 3,211,864 | 1,642,674 | |
| own-bytes-one-by-one, 2,000 files | std | 64,887,250 | 5,489,240 | 1,777,410 | own bytes come with the folder's listing |
| the same, 4,000 files | | 110,527,284 | 8,471,104 | | |
| folder-by-pages, 2,000 files | std | 456,623,148 | 6,423,104 | 1,777,410 | a page goes on where the last one ended; twice the files cost four times as much today |
| the same, 4,000 files | | 1,736,162,387 | 12,911,192 | | |
| ref-map-update, 8,000 keys | compiler | 891,295,027 | 54,723,208 | 1,659,922 | an Update is in place after a Get; 4,000 keys cost 259,713,860 |
| rpc-links-http | std | 37,783,337 | 4,555,400 | 5,804,274 | joining two strings links no network |
| sort-per-type | compiler | 18,965,899 | 3,162,712 | 1,693,314 | a second list type costs 16,928 bytes: one sort serves all |
| codec-encode-only | compiler | 19,091,957 | 3,277,376 | 1,877,906 | a type that is only encoded links no reader: five are linked today |

## Where the floor is

A hundred times less is not there on this path. macOS itself spends 10,000 to 11,800 instructions on each entry of a folder it
lists, asked for a name alone by a C program: about 1,100 million of the 1,516 million of survey-100k. Only a survey that does not list
every folder (an index kept from the last one) goes below that, and it would measure what was there, not what is. Of the 40.7 million
of a start, an empty Ergo program is 15.8 to 18.7 and net/http's setup most of the rest.
