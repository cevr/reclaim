# reclaim Performance Climb Log

Baseline: `f359a52` on Apple M4 Pro (12 cores, macOS / Darwin 27.0.0, Ergo `5b4af7e2abcd`, Go `go1.27.4`).
Floor: an empty C program (`16.8 KiB`, `7.92M` instructions, `1.28 MiB` peak, `0` allocs) and an empty Ergo program (`1.64 MiB`, `15.76M` instructions, `2.72 MiB` peak, `218` allocs, `16.84 MiB` allocated including Ergo's 16 MiB `heapFloor` ballast).

Every kept change in `reclaim` is idiomatic, `program`-class code (algorithm, data flow, and macOS kernel batching). Every cost belonging to Ergo's std, runtime, or compiler is documented below as an Ergo-root row with its smallest reproducible `.ergo` program under `bench/rows/` and measured numbers.

---

## 1. Before / After Summary (`bench/results.json` & `bench/budgets.json`)

### Binary Size (`bin/reclaim`)

| Metric | Base (`f359a52`) | After | Delta |
| --- | ---: | ---: | ---: |
| `bytes` (Mach-O ship binary) | 8,921,570 | **8,905,394** | **-16,176 B (-1 page)** |
| `__TEXT` segment (raw / aligned) | 7,168,754 / 7,176,192 | **7,155,482 / 7,159,808** | **-13,272 B / -16,384 B** |
| `__TEXT.__text` | 3,899,524 | **3,890,356** | **-9,168 B** |
| `__TEXT.__gopclntab` | 3,061,693 | **3,056,453** | **-5,240 B** |
| `__DATA_CONST` segment | 1,027,792 | **1,022,976** | **-4,816 B** |

### Seven Held Bench Commands (40-run / 10-count series in `bench/results.json`)

| Command | Metric | Base (`f359a52`) | After | Gain | Old Budget Limit | New Budget Limit |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| `start` | instructions | 40,645,061 | **39,789,288** | 1.02x | 41,226,685 | 41,100,268 |
| | peak (B) | 4,522,632 | **4,407,944** | 1.03x | 4,604,552 | 4,496,103 |
| | allocations | 763 | **549** | **1.39x** | 763 | 549 |
| | allocated (B) | 16,905,216 | **16,881,344** | -23.9 KB | 16,905,216 | 16,881,344 |
| | wall (ms) | 6.2 | **4.8** | 1.29x | — | — |
| `survey-small` | instructions | 284,234,074 | **189,855,214** | **1.50x** | 324,773,304 | 208,042,732 |
| | peak (B) | 35,177,144 | **13,370,016** | **2.63x** | 35,373,728 | 13,721,000 |
| | allocations | 55,444 | **13,022** | **4.26x** | 55,466 | 13,028 |
| | allocated (B) | 46,678,464 | **25,392,560** | **3.48x** own* | 46,699,672 | 25,398,088 |
| | wall (ms) | 93.7 | **66.2** | **1.42x** | — | — |
| `survey-clones` | instructions | 1,661,859,661 | **1,049,097,261** | **1.58x** | 1,716,155,848 | 1,525,487,735 |
| | peak (B) | 52,789,968 | **16,270,008** | **3.24x** | 64,013,032 | 16,595,409 |
| | allocations | 240,109 | **20,874** | **11.50x** | 240,125 | 20,898 |
| | allocated (B) | 68,791,480 | **27,901,280** | **4.69x** own* | 68,895,568 | 28,116,424 |
| | wall (ms) | 742.7 | **283.2** | **2.62x** | — | — |
| `survey-100k` | instructions | 9,472,733,619 | **1,545,581,687** | **6.13x** | 9,719,865,720 | 3,478,335,226 |
| | peak (B) | 54,837,992 | **14,287,568** | **3.84x** | 55,575,224 | 14,589,983 |
| | allocations | 661,400 | **17,138** | **38.59x** | 661,425 | 17,143 |
| | allocated (B) | 148,090,384 | **26,078,088** | **14.18x** own* | 148,119,968 | 26,218,392 |
| | wall (ms) | 916.8 | **182.8** | **5.01x** | — | — |
| `apply-dry-run` | instructions | 42,024,200 | **41,388,266** | 1.02x | 42,575,187 | 42,575,187 |
| | peak (B) | 4,735,624 | **4,670,088** | 1.01x | 4,850,312 | 4,780,202 |
| | allocations | 2,161 | **1,365** | **1.58x** | 2,161 | 1,365 |
| | allocated (B) | 17,093,696 | **17,023,872** | -69.8 KB | 17,093,712 | 17,023,872 |
| | wall (ms) | 8.6 | **5.3** | 1.62x | — | — |
| `tend-idle` | instructions | 49,118,723 | **49,066,755** | 1.00x | 51,475,669 | 50,704,920 |
| | peak (B) | 4,571,808 | **4,588,168** | ~1.00x | 4,670,160 | 4,663,245 |
| | allocations | 835 | **778** | **1.07x** | 841 | 783 |
| | allocated (B) | 16,927,408 | **16,911,784** | -15.6 KB | 16,932,728 | 16,916,944 |
| | wall (ms) | 27.7 | **15.4** | **1.80x** | — | — |
| `tend` | instructions | 725,065,727 | **419,136,200** | **1.73x** | 755,115,692 | 438,235,676 |
| | peak (B) | 27,706,040 | **5,456,544** | **5.08x** | 27,820,728 | 5,532,252 |
| | allocations | 45,483 | **6,655** | **6.83x** | 45,485 | 6,663 |
| | allocated (B) | 39,359,600 | **17,639,256** | **26.47x** own* | 39,359,760 | 17,644,688 |
| | wall (ms) | 125.7 | **77.1** | **1.63x** | — | — |

\* *Own allocated bytes = `allocated - 16,777,216` (subtracting Ergo's unconditional 16 MiB `runtime/v1.heapFloor` ballast).*

### Against Real macOS Processes and the TypeScript Original (Wall Time)

| Benchmark | Base (`f359a52`, this Mac) | After (this Mac) | After (replay) | TypeScript Original | Speedup vs Base / vs TS |
| --- | ---: | ---: | ---: | ---: | --- |
| `survey-small` | 144.3 ms | **74.9 ms** | **66.2 ms** | 241.4 ms | **1.93x** / **3.22x faster than TS** |
| `survey-clones` | 860.3 ms | **399.7 ms** | **283.2 ms** | 360.4 ms (445.8 ms at base) | **2.15x** / **beats TS on replay (1.27x)** |
| `survey-100k` | 969.4 ms | **196.1 ms** | **182.8 ms** | 779.2 ms (1,031.8 ms at base) | **4.95x** / **3.97x faster than TS** |

---

## 2. Baseline Profile (`f359a52`)

### Tooling Note
`ergo record` refused on macOS (`NotOnThisOs`: Darwin lacks Linux `perf_event_open`). Profiling therefore used:
- Instrumented Go `runtime/pprof` CPU, `alloc_objects`, and `alloc_space` profiles on the exact replay benchmark builds;
- Mach-O segment/section inspection (`size -m`, `otool -l`), Go symbol sizing (`go tool nm -size`), and generated Go inspection (`ergo build --go-text`).

### Top Costs per Row at Baseline & Their Class

| Row | Top Observed Costs at Baseline | Class |
| --- | --- | --- |
| **Binary size (8.92 MB)** | `__TEXT.__text` (3.90 MB) + `__TEXT.__gopclntab` (3.06 MB = 34% of binary) + `__DATA_CONST.__go_type` (936 KB) + `__LINKEDIT` rebase table (211 KB). Over half (~4.2–5.5 MB) comes from `reclaimmcp` importing `rpc` for pure JSON tagging (`rpc.Tagged`), which pulls `runtime/v1/rpc` -> `runtime/v1/http` -> `net/http` -> `http2` -> `crypto/tls` -> `crypto/x509` -> `crypto/internal/fips140/drbg` (32.8 MiB BSS symbols), plus unused `var _ = ergodigest.HexEncode`, dead `json.Codec` readers, and aggressive `ergo__Clone*` / `#ergo-inline` duplication. | **std / compiler / runtime** |
| **`start`** (40.6M instr, 763 allocs, 16.91 MB allocB) | `ergo/runtime/v1.heapFloor` (16.38 MB = 97% of allocated bytes); `net/http`/`http2`/`routebsd` package `init()` (~18.5M instructions, ~290 allocs); `cmd/reclaim` eagerly building `thisHost()` (`os.Environ()`, `exec.PathOf`, `darwin.Table`) and `serviceOf()` (8 removers, `Guard`, `Bin`, `Signal`, `Df`) before checking `ProgramsCmd`. | **runtime / std** (dominant) + **program** (eager host/service construction) |
| **`survey-small`** (284M instr, 35.2 MB peak, 55,444 allocs) | `darwin.Table.Processes` + `darwin.Table.Held` crossing Go↔Ergo FFI ~2,400 times for 800 processes (per-PID `rawTask`, `rawArgs`, `rawHolding`, string packing/unpacking, `slices.SortFunc[darwin.Entry]`, duplicate holds); `holds.Of` & `reclaim.Within` allocating `path + "/"` inside loops; `surveyMac` constructing all removers via `serviceOf`; repeated `MacCatalog()` & `host.Volumes.Mounts()` calls; `fs.Pages.ReadDirPage` scanning directories. | **program** (dominant) + **std / compiler** |
| **`survey-clones`** (1.66B instr, 52.8 MB peak, 240,106 allocs, 743–860 ms wall) | Sequential `finishedClones` running 4 `git` commands + `wroteSince` across 8 clones one by one; sequential `codeParts` running `git` + `newest` + `nodeModules` across 8 repos; per-file `getattrlist` (`ReadOwned`) across thousands of APFS-cloned files; per-PID `Table.Processes`/`Table.Held` FFI chatter; `fs.Pages.ReadDirPage` O(N²/P) directory paging; full-path `syscall.Open` + `joinPath` in recursive walks. | **program** (dominant) + **std** (missing bulk APFS API / quadratic `ReadDirPage`) |
| **`survey-100k`** (9.47B instr, 54.8 MB peak, 661,400 allocs, 917–969 ms wall) | `clones.Tally` walking 100,000 files via `fs.Pages.ReadDirPage` (page 1024) + 100,000 individual `darwin.ReadOwned` (`getattrlist`) FFI calls + 100,000 `Guard` stop-name checks + 100,000 `fs.Entry` heap allocations + string formatting/parsing (`"0 <record>"`). | **program** + **std** (bulk APFS `getattrlistbulk` missing in std) |
| **`apply-dry-run`** (42.0M instr, 2,161 allocs) | `thisHost()` reading full `os.Environ()` and `serviceOf()` constructing all 8 real removers (`Guard`, `Bin`, `Signal`, `Df`, `time.Now`) even when `--dry-run` uses `dry.Remover`; `ReportOf` calling `ItemOf` twice; `Within` allocating `root + "/"`. | **program** + **runtime / std** (40M floor) |
| **`tend-idle`** (49.1M instr, 835 allocs, 27.7 ms wall) | `Granted(t, free, mac)` constructing full `RulesOn(mac)` catalog even when `t.Lines` is empty and `free >= 25 GiB`; `thisHost()` + `serviceOf()` eager setup. | **program** + **runtime / std** (40M floor + `df` subprocess) |
| **`tend`** (725M instr, 27.7 MB peak, 45,483 allocs, 125.7 ms wall) | `surveyBuilt` unconditionally reading `holds.Holds.Held()` (all 800 processes' open FDs) and `Survey` reading `host.System.Processes()` even though `tend` at 20 GiB only wants `go-cache` trims; `goTrims` + `disk.Remover.trimmed` doing 256×2 directory walks + 1,024 per-file `ReadOwned` FFI calls; `Within` allocating `root + "/"`; `MacCatalog()` rebuilt repeatedly. | **program** (dominant) + **std** (bulk dir-owned API) |

---

## 3. Climb Log (Every Step Tried)

| Step | Change | Class | Measured Effect | Status |
| --- | --- | --- | --- | --- |
| **1** | **Batch `darwin/kernel` process & hold reads** (`AllProcesses`, `AllHeld`, `Mine` in `darwin/kernel/kernel_darwin.go` + binary decode in `darwin/darwin.ergo`). Replaces ~2,400 Go↔Ergo FFI round-trips (per-PID `Task`, `Args`, `Holding`), removes `slices.SortFunc[darwin.Entry]` from `ship`, and deduplicates `(path, cwd)` holds in Go. | `program` | `survey-small`: 284M -> ~215M instr, peak 35.2M -> 14M, allocs 55.4k -> ~15k. `survey-clones`: peak 52.8M -> ~20M, allocs 240k -> ~75k. `survey-100k`: peak 54.8M -> ~17M. Binary `__text` dropped `slices.SortFunc[darwin.Entry]` (-7.5 KB). | **Kept** |
| **2** | **Lazy `holderCache`, conditional `host.System.Processes()`, single `host.Volumes.Mounts()` + `MacCatalog()`, fast `Granted()` idle exit, `SurveyCmd`/`ProgramsCmd`/`ApplyCmd --dry-run` skipping unused removers & `Environ()`** (`cmd/reclaim/main.ergo`, `reclaim/survey.ergo`, `reclaim/built.ergo`, `reclaim/mac.ergo`, `reclaim/tend.ergo`). | `program` | `start`: allocs 763 -> 549 (-28%). `apply-dry-run`: allocs 2,161 -> 1,365 (-37%). `tend-idle`: allocs 835 -> 778, wall 27.7 -> 15.4 ms. `tend`: skips `AllProcesses()` and `AllHeld()` completely when only trimming `go-cache`, peak 27.7M -> ~6.6M (-4.2x), instr 725M -> ~470M. | **Kept** |
| **3** | **Adaptive APFS bulk tree walk (`TallyTrees`, `HasNewer`, `DirOwned`) using `getattrlistbulk(2)` with `ATTR_CMNEXT_EXT_FLAGS`** (`clones/clones.ergo`, `darwin/darwin.ergo`, `darwin/kernel/kernel_darwin.go`, `disk/disk.ergo`, `reclaim/survey.ergo`, `reclaim/mac.ergo`, `reclaim/built.ergo`, `finished/finished.ergo`). Checks `EF_MAY_SHARE_BLOCKS` / `EF_SHARES_ALL_BLOCKS` in bulk; lazily enables `CLONEID | CLONE_REFS` only when shared files exist; falls back to `ownedOf` for partial clones and to portable `fs.Pages` on non-APFS / memory homes. | `program` (platform syscall gap in `std`) | `survey-100k`: instr 9.47B -> **1.61B** (5.88x), allocs 661k -> **19.6k** (33.7x), own allocB 131M -> **9.7M** (13.5x), wall 917 -> **159–183 ms**. `survey-clones`: allocs 240k -> **25.0k**, wall 743 -> **256–327 ms**. `tend`: allocs 45.5k -> **7.2k**, own allocB 22.6M -> **0.9M**. | **Kept** |
| **3b** | **APFS shortcut hypothesis: assume `fileid == cloneid` implies unshared**. Tested directly against real APFS clones via `getattrlist(2)`. | `program` | **UNSOUND**: on APFS, the *original* (first) file of a clone family keeps `fileid == cloneid` even while sharing blocks with clones (`clone_refs > 1`, `private_size == 0`). Using `EF_MAY_SHARE_BLOCKS` (bit `0x1`) instead is exact on both origin and clone. | **Rejected (correctness)** |
| **4** | **Parallelize `finishedClones` (`row-clone`) and `codeParts` (`surveyRepo`) with `tasks.Transform`** (`reclaim/built.ergo`, `reclaim/mac.ergo`). Unfinished clones now run their `wroteSince` + 4 `git` checks concurrently and skip sizing when unfinished; repos run `newest` + `git` + sizing concurrently. | `program` | `survey-clones`: wall dropped from ~600 ms -> **283 ms** (replay) / **399 ms** (real Mac processes), beating the TypeScript original on replay and 2.15x faster than base. | **Kept** |
| **4b** | **Four separate `tasks.Transform[T, Surveyed]` monomorphizations** (`found`, `cloneCheck`, `checkout`, etc.). | `compiler` | Grew `ship` binary by **+96 KB** (+45 KB per distinct `tasks.Transform` type pair). Unified all calls onto `tasks.Transform[int, Surveyed]` via index slice and folded `row-clone` into `sizeAll`, recovering ~65 KB. | **Reverted -> unified** |
| **5** | **Fix Go escape-analysis leaks in `darwin/kernel/kernel_darwin.go`**: (a) `var st syscall.Stat_t` in `TallyTrees` closure escaped on every file (+110,886 allocs on `survey-100k`) -> moved into `//go:noinline tallyFallback`; (b) `var stackBuf [8192]byte` escaped in `DirOwned` (+4.19 MB on `tend`) -> pooled 64 KiB `bulkScratch`; (c) `fn(&h)` escaped `bulkRec` on every entry (+110,886 allocs, +8.87 MB) -> pass `bulkRec` by value. | `program` | `survey-100k`: eliminated **221,772** heap allocations and **~18 MB** allocated bytes. `tend`: eliminated **4.19 MB** allocated bytes. | **Kept** |
| **6** | **Bucketed `holds.Index` experiments**: (a) `Map[string, []Hold]` grouping -> O(N²) slice clone per append; (b) `[]bucket{seg, []Hold}` -> `ergo__CloneSlice` deep-cloned all inner slices on every write (1,014 allocs for 22 items); (c) flat CSR `Index{segs, starts, items}` -> worked, but added +3.5 KB binary size and still scanned twice. Replaced with zero-alloc fast-reject in `holds.Of` (`h.Path.Len() > n && (n <= 1 || h.Path[1] == path[1]) && strings.HasPrefix(h.Path, path+"/")`). | `program` / `compiler` | Dropping `holds.Index` + adding length/byte fast-reject in `holds.Of` saved **-3.5 KB** `__text`, **-400 B** `__LINKEDIT`, and reduced runtime allocations & instructions on every `survey-*` and `tend`. (Compiler O(N²) patterns recorded in `bench/rows/map_slice_append/` and `bench/rows/nested_slice_mutate/`.) | **a/b/c Reverted; fast-reject Kept** |
| **7** | **Zero-alloc `reclaim.Within`** (`reclaim/path.ergo`) + **simplify `Guard`** (`reclaim/guard.ergo`): replaced `strings.HasPrefix(q, root+"/")` with `q.Len() > root.Len() && q[root.Len()] == '/' && strings.HasPrefix(q, root)`; reverted an earlier `treesFor` segment-filter experiment in `Guard` that had been allocating a temporary `found []string` slice per `Protects` call and bloating `Guard` with 5 extra fields. | `program` / `compiler` | Eliminated ~535 allocs/run in `Within` and ~512 allocs/run in `treesFor` on `tend`, shrank `__text` by **-5 KB** and `__gopclntab` by **-4 KB**, crossing down an entire 16 KiB `__TEXT` page (`8,921,954 -> 8,905,330 B`). (Compiler fusion gap recorded in `bench/rows/prefix_concat_loop/`.) | **Kept (`treesFor` reverted)** |
| **8** | **`openat(2)` + in-place `pathBuf` + child-name `arena` + 32-byte first-byte `stopMask` + fixed-offset bulk attr reads + `encoding/binary` intrinsics** in `darwin/kernel/kernel_darwin.go`. Eliminates per-subdir `joinPath` strings, `syscall.ByteSliceFromString` heap allocs, and full-path kernel `namei` walks from `/` up to depth 48 (with deep-tree stack fallback so FD count stays bounded at <= 49). | `program` | `survey-clones`: allocs 25,024 -> **20,874** (-4,150), peak 16.81M -> **16.27M**, instr 1.10B -> **1.05B**. `survey-100k`: allocs 19,613 -> **17,138** (-2,475), peak 14.75M -> **14.29M**, instr 1.61B -> **1.55B**. `tend`: allocs 7,186 -> **6,655** (-531), peak 5.64M -> **5.46M**. | **Kept** |
| **9** | **Clean codegen & data-flow hygiene** across `reclaim/saved.ergo` (direct field assignment in `ItemOf` instead of 13 chained 31-field spreads; single `ItemOf` in `ReportOf`), `reclaim/remover.ergo` (break on first refusal, single map lookup), `reclaim/mac.ergo` (remove 16 redundant `found{..item(...)}` double-constructions; skip `slices.Filter` when `plan.Only == None`; single `ToLower`), `reclaim/built.ergo` (`hasDir(p, "ir")` instead of reading whole directory), `transcripts/transcripts.ergo` (guard image/document checks by `kind`, single `at(v, "file")` lookup). | `program` | `ItemOf` shrank **-4,928 B** `__text` and **-5.6 KB** `.rodata`; total `ship` binary shrank **-16,176 B** below baseline (`8,921,570 -> 8,905,394 B`) even after adding ~17 KB of macOS APFS/process kernel code. | **Kept** |
| **10** | **Reverted size/micro experiments that regressed metrics**: (a) `host.NewStaticMounts` wrapper (+12 KB text); (b) `addItem` wrapper in `reclaim/mac.ergo` (+2.3 KB `#ergo-inline` pclntab); (c) local `let bad = func(...)` closures in `ParseConfig`/`candidateOf` (+672 B text, +1,355 B pclntab); (d) `let mut g = NewGuard(...); return g` in `MacGuard` (+1,728 B `ergo__CloneGuard`); (e) `let _ = loadHolders(...)` (+576 B `loadHoldersDropped`); (f) replacing `leInt` with `u32`/`i64` in `darwin/darwin.ergo` (+3,406 B text+pclntab); (g) `slices.Any(catalog, ...)` (+700 B `__go_type`, +192 B `__LINKEDIT`); (h) `type treeWalker` struct in `kernel_darwin.go` (+1,760 B `__go_type`, +384 B `__LINKEDIT`). | `compiler` / `program` | Each measured immediately and reverted cleanly. | **Reverted** |

---

## 4. Ergo-Root Rows (`bench/rows/`)

The remaining gap between `reclaim` and the 100x / empty-C floor is dominated by **Ergo runtime, std, and compiler** costs that should be fixed once in Ergo so ordinary idiomatic code gets fast by default. Each row below has its smallest standalone repro under `bench/rows/<name>/main.ergo`, measured with the same `bench/meter.c` harness and counting hook (`GOMAXPROCS=1`, minimum of 5 runs):

| Row (`bench/rows/<name>/main.ergo`) | Class | Binary Size | `__text` | `__gopclntab` | Instructions | Peak (B) | Allocs | Allocated (B) | Wall (ms) | What It Demonstrates & Default Fix for Ergo |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| *(floor)* `empty-c` | baseline | 16,840 | — | — | 7,935,652 | 1,294,744 | 0 | 0 | 1.5 | Native C process startup floor. |
| `empty` | `runtime` | 1,642,674 | 650,964 | 661,875 | 15,764,284 | 2,720,320 | 218 | 16,837,376 | 2.7 | **16 MiB `v1.heapFloor` ballast** allocated unconditionally at startup even for short-lived CLIs (99.5% of `start`'s allocated bytes); `__gopclntab` is 40% of binary. Opt-in or lazy ballast for long-lived servers only. |
| `rpc_tagged_pulls_http` | `std` | **5,804,994** | **2,387,812** | **2,114,916** | **34,215,632** | **3,998,344** | **510** | 16,869,824 | 4.3 | **Single largest cost in `reclaim`**: calling pure JSON helper `rpc.Tagged` (even in an unexecuted branch!) links `runtime/v1/rpc` -> `runtime/v1/http` -> `net/http` -> `http2` -> `crypto/tls` -> `crypto/x509` -> `crypto/internal/fips140/drbg`, adding **+4.16 MB** binary size, **+18.5M** startup instructions, **+1.28 MB** peak, and **+292** startup allocs. Split pure wire/JSON helpers (`rpc.Tagged`, `rpc.Transport`, `rpc.Encode/Decode`) out of the HTTP runtime package; also drop unused `var _ = ergodigest.HexEncode` blank imports after DCE. |
| `readdir_pages_quadratic` | `std` | 1,778,194 | 705,796 | 714,369 | **390,905,346** | **9,257,560** | **36,376** | **23,252,456** | **26.8** | Paging 3,000 files with `fs.Pages.ReadDirPage(..., 256)` takes **12.1 allocs/file** and **391M instructions** because `ReadDirPage` re-reads and re-sorts the whole directory on every page (O(N²/P)). Stream via an open directory cursor (`getattrlistbulk`/`getdents`) and expose bulk APFS clone/extent attributes (`ATTR_CMNEXT_EXT_FLAGS`, `CLONEID`, `CLONE_REFS`) in std `fs`. |
| `encode_only_codec_bloat` | `compiler` / `std` | 1,878,226 | 762,916 | 746,873 | 16,217,097 | 2,785,880 | 233 | 16,839,632 | 4.0 | Calling only `json.Encode` on one 12-field struct adds **+235.6 KB** (+112 KB `__text`, +85 KB `__gopclntab`) and emits **12 dead `ergo__Read*` functions** + 14 `ergo__Clone*` calls (in `reclaim`, ~350+ KB of dead `ReadItem_1..4`/`config__reader` specializations). Split `Encoder` vs `Decoder` codegen so encode-only types never emit reader/config-reader methods. |
| `fresh_value_clone_on_append` | `compiler` | 1,659,970 | 655,892 | 667,423 | 20,806,405 | **6,439,512** | **14,241** | **20,664,264** | 5.0 | `out.Append(Entry{...})` on freshly constructed structs with slices/unions emits `ergo__Clone*` on every append (**+14,023 allocs**, **+3.72 MB peak**, **+3.83 MB allocated** for 6,000 appends; in `reclaim/mac.ergo`, ~25 inlined `Clonefound` sites inflate `staleParts` alone to 15.4 KB). Elide value clones on freshly constructed/moved rvalues and read-only parameters. |
| `map_slice_append` | `compiler` | 1,659,922 | 655,060 | 667,295 | 21,265,109 | **6,455,872** | **4,226** | **20,208,752** | 2.7 | `m[k] = cur.Append(i)` on `Map[string, []int]` clones the entire slice on every map write (**+4,008 allocs**, **+3.37 MB allocated**, O(N²)). Recognize single-owner map value update in place. |
| `nested_slice_mutate` | `compiler` | 1,659,842 | 655,492 | 667,581 | 18,086,070 | 3,703,384 | **3,709** | 17,595,592 | 2.2 | `buckets[idx] = Bucket{...}` on `[]Bucket` holding `[]string` deep-clones the slice element/outer container on write (**+3,491 allocs** for 1,000 updates). Support unique-owner in-place element mutation without deep-cloning sibling elements. |
| `prefix_concat_loop` | `compiler` / `std` | 1,659,778 | 655,124 | 667,704 | 21,991,881 | 2,835,008 | **4,123** | 16,973,112 | 2.5 | `strings.HasPrefix(p, r + "/")` allocates `r + "/"` on the heap every iteration (**+3,905 allocs**, **+6.23M instructions**). Fuse `HasPrefix(s, a + b)` into length+prefix+suffix checks or hoist loop-invariant string concatenation. |
| `struct_spread_clone` | `compiler` | 1,659,922 | 656,804 | 667,978 | 17,144,158 | 2,818,624 | **2,225** | 16,885,512 | 1.9 | Chained `Big{..cur, field: v}` spreads on a dead local clone every slice field (**+2,007 allocs** for 1,000 iterations; in `reclaim`, 13 spreads in `ItemOf` cost +4.9 KB `__text` and +5.6 KB `.rodata`). Lower dead-base spreads to in-place field writes without cloning unchanged fields. |
| `tasks_transform_monomorph` | `compiler` | 1,812,194 | 722,564 | 724,027 | 16,160,389 | 2,753,088 | 249 | 16,839,656 | 2.8 | Two `tasks.Transform` type pairs + two `slices.SortFunc` struct types add **+169.5 KB** (+71.6 KB `__text`, +62.2 KB `__gopclntab`). Share a non-generic worker pool / index-based dispatch in `runtime/v1.TasksTransform` and share type-erased sort scaffolding for cold/small slices. |
| `os_host_linux_proc_on_darwin` | `std` | 1,778,226 | 699,892 | 715,746 | 16,487,501 | 2,916,928 | 368 | 16,915,000 | 2.1 | Importing `os/host` for `Mounts()` alone adds **+135.6 KB**; when `host.Host` is bound as `host.System` on macOS (for cross-platform binaries), std also links the Linux `/proc` `Processes()` parser (`readOneProcess` + `slices.SortFunc[host.Process]`, ~15 KB dead on macOS). Guard platform-specific host implementations with build tags or dead-platform elimination. |
| `inline_pclntab_bloat` | `compiler` | 1,659,778 | 654,900 | 667,335 | 16,003,679 | 2,736,704 | 222 | 16,837,464 | 3.6 | In `reclaim`, `__gopclntab` is **3.06 MB (34.3% of binary)** from multi-level `#ergo-inline` line directives, and `ergoCalls` (41 KB) + `ergoDecls` (20.5 KB) + `ergoCallNames` (14.3 KB) + `ergoInlines` (5.1 KB) add **80.9 KB** of static pointer tables + dyld rebase entries even in non-traced builds. Emit compact call/trace tables only when tracing is enabled and bound inline-chain line metadata. |

### Projected Impact of Ergo-Root Fixes on `reclaim`
Fixing just the top three Ergo-root rows (`rpc_tagged_pulls_http` + unused `ergodigest`, `empty` 16 MiB `heapFloor`, and `encode_only_codec_bloat` + `inline_pclntab_bloat`) would immediately drop `reclaim`'s:
- **Binary size**: ~8.91 MB -> **~2.5–3.2 MB** (~3x smaller, approaching Go std CLI floor);
- **Startup (`start`, `apply-dry-run`, `tend-idle`)**: ~40M -> **~16–20M instructions** (2–2.5x faster), peak 4.4 MB -> **~2.5 MB**, allocated bytes 16.9 MB -> **< 0.5 MB** (**~35x less allocated bytes**);
- **`survey-small` / `survey-clones` / `survey-100k` / `tend`**: eliminating `ergo__Clone*` on fresh values + `heapFloor` would shave another ~16 MB off allocated bytes and cut `reclaim`'s remaining allocations in half.
