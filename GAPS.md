# Gaps

What Ergo at the pin (`ergo-toolchain.json`) lacks for this tool, each with
its smallest program and what it answered on macOS.

## Own bytes of an APFS file

`fs.Owns.ReadOwnership` reads an extent map, which macOS has not, so a file made
by `cp -c` is unmeasured and its shared blocks count as its own. APFS answers
through `getattrlist(2)` (private size, clone family, reference count).

```ergo
import fs
import io
import os

func main() needs os.Ambient {
	let o = fs.NewHost().ReadOwnership(os.NewHost().Args()[0]) catch {
	case fs.NotFound, fs.Denied, fs.Failed:
		return
	}
	io.NewHost().Println("allocated \(o.Allocated), shared \(o.Shared), measured \(o.Method == fs.Extents)")
}
```

For a 100,000-byte file cloned with `cp -c`: `allocated 102400, shared 0, measured false`.

**Filled here, ready to lift.** `clones/` (the `Clones` contract: allocated and
shared bytes, clone family and its size, and `Tally` over a set of folders),
`darwin.Files` and `darwin/kernel.Owned` name nothing of reclaim. The shape is
`fs.Owns.ReadOwnership`'s with two fields more, `Family` and `Refs`: without them
a caller cannot tell a clone whose family is all inside a folder from one that
is not. A file alone is one `getattrlist` (`kernel.Owned`: FSOPT_ATTR_CMN_EXTENDED,
private size, clone id, clone count), a folder one `getattrlistbulk` (`kernel.Folder`,
below). Blocks APFS set aside past the end of a
file it saw growing are neither private nor shared; they are counted as the
file's. `Unmeasured` is said only when the kernel returns no private size.

## The process table on macOS

`host.Processes` reads `/proc` on every system. `host.Mounts` has a macOS body;
`Processes` has none.

```ergo
import io
import os
import os/host

func main() needs os.Ambient {
	let text = say()
	io.NewHost().Println(text)
}

func say() string needs os.Ambient {
	let all = host.NewHost().Processes() catch {
	case host.Unavailable as u:
		return "unavailable \(u.Target): \(u.Reason)"
	case host.Malformed:
		return "malformed"
	}
	"\(all.Len()) processes"
}
```

Answers `unavailable /proc: not found`.

**Filled here, ready to lift.** `darwin.Table` gives `host.System`'s processes by
`sysctl` (kern.proc.all, KERN_PROCARGS2) and `proc_info`, and what each holds
(`holds.Holds`: working folder and open files, which std has on no system). Another
user's processes give only pid, parent, start time and name, as the kernel allows.
`host.Process` has no user either, on any system: whose a process is, which decides
whether it may be stopped, `users/` reads from `/proc/PID/status` on Linux and
`darwin/` from the same `sysctl`.
On Linux `holds` has no provider yet, so nothing is marked busy there: a reader of
`/proc/PID/cwd` and `/proc/PID/fd` is what is missing.

## The real name of a path on macOS

`fs.Links.Resolve` follows links as Go's `EvalSymlinks` does and keeps the case
and Unicode form it was given, so `/users/x` and `/Users/x`, one folder on a Mac,
stay two strings. `darwin.RealName` (`getattrlist`, ATTR_CMN_FULLPATH) gives the
kernel's own spelling.

## Go bodies of a module are built by the text route only

At the pin an `extern go` of the module's own package builds only with
`ERGO_FALLBACK=on`; without it `ergo test` and `ergo build` refuse the three
functions of `darwin/darwin.ergo` and the four of `moves/moves.ergo` that call
one. The gate and `scripts/build.ts` set it. In std these bodies would need no such setting.

## No volume gauge on macOS

`host.Volumes` reads no mount table on macOS, and its `sync` takes no path. The
receipt there runs `sync` and reads `df -Pk` (`statfs.Df`). `statfs(2)` in std
would name the volume, its mount point and its free bytes with no program run.

## A rename that never replaces and never crosses

`fs.Writes.Rename` replaces a file that is at the new name, and whether it may
cross volumes is the provider's to say. Putting a file in a Trash needs the
opposite: fail when the name is taken, in the same step, and never copy.

```ergo
import fs
import os

func main() needs os.Ambient {
	let files = fs.NewHost()
	files.Rename("a", "b") catch {
	case fs.NotFound, fs.Denied, fs.Failed, fs.CrossDevice:
		return
	}
}
```

With both files there, `b` is lost and nothing fails. **Filled here, ready to
lift:** `moves.MoveNew` (`renameatx_np` with RENAME_EXCL, typed `fs.Exists` and
`fs.CrossDevice`); Linux has the same as `renameat2` with RENAME_NOREPLACE. A
volume that knows no exclusive rename (some network and FAT ones) answers
ENOTSUP, and the item is reported failed and stays.

## Times, modes and extended attributes of a rewritten file

`fs.Writes` sets no times (`moves.SetTimes`, `utimensat`, does), and
`fs.Access` has no variant for a permission to write or execute without reading,
so `Info.Perm` is not always a `Mode`: `cull` gives such a file the read too.
Extended attributes and ACLs can be neither read nor written, so a transcript
that has some loses them when it is rewritten, as with the skill's script.

## Finder's Put Back

Finder keeps where a trashed item came from in the Trash's own `.DS_Store`, which
no documented call writes; the public way (`NSFileManager trashItemAtURL`) needs
Foundation, which Ergo binds nothing of. So Finder offers no Put Back for an
item moved here, and the receipt says where it was.

## Who runs the program, and the owner's clock

`os` gives no user number, and `time` no local zone. `moves.User` and
`moves.LocalClock` call Go for them: the number names the folder in `.Trashes`,
and the clock the suffix of a name that is taken.

## The XDG config folder on macOS

`os.ConfigDir` follows Go: on macOS it is `~/Library/Application Support`, and
`XDG_CONFIG_HOME` is not read. That is documented, not a fault of the library,
but a command-line tool that promises `~/.config` must read the variable itself.

```ergo
import io
import os

func main() needs os.Ambient {
	let dir = os.NewHost().ConfigDir() catch {
	case os.NoDir:
		return
	}
	io.NewHost().Println(dir)
}
```

With `HOME=/h XDG_CONFIG_HOME=/x` it prints `/h/Library/Application Support`.
`reclaim.ConfigDirs` lists all three folders, and every config in them is read.

## A mutant row cannot name one of two functions of the same name

Two receivers in one file may each have a `Put`, but a ledger row's `decl` is the
bare name, and `ergo verify mutants` calls the row invalid.

```ergo
type A { n int }
type B { n int }

func Put(a A) int { a.n + 1 }
func Put(b B) int { b.n + 2 }

law PutAdds(n int) { A{n: n}.Put() == n+1 && B{n: n}.Put() == n+2 }
```

A row with `"decl":"Put","from":"a.n + 1"` answers `INVALID ... has 2
declarations named Put`. The same row with no `decl` is matched over the whole
file and is killed. Five rows for `disk/disk.ergo` leave `decl` out for this
reason; `decl` could take a receiver (`A.Put`).

## Own bytes of a folder in one call on macOS

std reads a folder in one call and then asks for each file for its own bytes: about
23,000 instructions a file, listing included (`bench/rows/own-bytes-one-by-one`). Asked for its private size in
`getattrlistbulk`, the system computes it for every file, which costs as much as the
calls it saves. Its flags cost nothing: `EF_MAY_SHARE_BLOCKS` is not set on a
file that shares none, and `EF_SHARES_ALL_BLOCKS` is set on one that has no byte of its
own, so the private size is asked only of a clone written to since.

**Filled here, ready to lift.** `darwin/kernel.Folder` and `darwin.FolderOf`: the plain
files of a folder summed, its folders and the files that share blocks one by one.
`Clones.ReadFolder` is the contract, `clones.Summed` the same answer over `fs.Pages`.
Two cases ask each file: a compressed one, whose private size follows no flag, and a
volume with a snapshot, whose blocks are not the file's own and whose files say nothing of it.

## A page of a macOS folder reads the whole folder

`fs.Pages.ReadDirPage` lists the whole folder for each page there, so reading a
folder of N entries by pages of P costs N * N / P (`bench/rows/folder-by-pages`).
`getattrlistbulk` keeps a place in the folder.

## What a process holds, on Linux

`os/host` says neither which files a process has open nor where it works. On
macOS `darwin.Table` asks the kernel, and an item in use stays. On Linux the same
is in `/proc/PID/cwd` and `/proc/PID/fd`, which this tool does not read yet:
`holds.Fixed` stands there and no item is ever marked in use, in apply or in a
tend. A `Held()` beside `host.Processes`, on both systems, is what std would need.

## Installing a timer

Std has nothing for launchd or systemd. `schedule/` writes the property list and
the units as text, with the escaping each format asks for, and runs their tools;
it names nothing of reclaim but its label, its unit and the argument `tend`.

## No wrap that denies signals on every Linux host

Every script that runs the binary runs where no signal reaches a process outside:
on a Mac in a sandbox profile, on Linux in a pid namespace, by passwordless sudo or
in a user namespace. A host that gives neither (a container without the right, a
distribution that closes user namespaces) has the stand-ins alone; the gate's
first line and the step "the wrap" say so.
