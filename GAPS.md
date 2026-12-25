# Gaps

What Ergo at the pin (`ergo-toolchain.json`) lacks for this tool, each with
its smallest program and what it answered on macOS. No Ergo source here had to
change for this pin: every law written for the November compiler holds as it was.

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
