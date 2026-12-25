// Package native reads what Ergo's std does not of a process and of the
// machine: a process's working folder, the few environment variables a
// caller names, and the machine's load, swap and memory. It is Go because
// macOS gives them by sysctl(3) and proc_info(2) only, into a buffer.
package native

import (
	"bytes"
	"errors"
	"os"
	"strings"
)

// Seen is what could be read of a process. Folder is "" when the system
// would not say, and so is Program, its executable. Other says that another
// user runs it. Env says whether its environment could be read, and Values
// holds one value per name asked for, "" where it has none.
type Seen struct {
	Folder  string
	Program string
	Other   bool
	Env     bool
	Values  []string
}

// Process reads pid. The block of its environment is searched for names and
// dropped here: no other variable, and no argument, leaves this function.
func Process(pid int, names []string) Seen {
	block, ok := environment(pid)
	return Seen{Folder: folder(pid), Program: program(pid), Other: other(pid), Env: ok, Values: Pick(block, names)}
}

// Pick is the value of each of names in block, NUL-separated NAME=VALUE
// entries. A value is an id: letters, digits, "-", "_" and ".", at most 128
// of them. Any other value is as good as none.
func Pick(block []byte, names []string) []string {
	out := make([]string, len(names))
	for len(block) > 0 {
		var entry []byte
		entry, block, _ = bytes.Cut(block, []byte{0})
		name, value, ok := bytes.Cut(entry, []byte{'='})
		if !ok {
			continue
		}
		for i, want := range names {
			if out[i] == "" && string(name) == want && isID(value) {
				out[i] = strings.Clone(string(value))
			}
		}
	}
	return out
}

func isID(value []byte) bool {
	for _, c := range value {
		if !(c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z' || c >= '0' && c <= '9' || c == '-' || c == '_' || c == '.') {
			return false
		}
	}
	return len(value) <= 128
}

// Machine is the host's load over a minute in hundredths, its swap used and
// in all, its memory in all and the part a program can still have, in bytes.
type Machine struct {
	Load, SwapUsed, SwapTotal, Memory, Available int64
}

// Private makes the file at path, when it is not there, and lets only its
// owner read it: SQLite gives its own files beside it the same mode.
func Private(path string) error {
	f, err := os.OpenFile(path, os.O_CREATE|os.O_RDWR, 0o600)
	if err != nil {
		return err
	}
	return errors.Join(f.Chmod(0o600), f.Close())
}
