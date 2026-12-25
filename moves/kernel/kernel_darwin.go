// Package kernel is the darwin system calls std has no name for that move a
// file without replacing one, and set a file's times.
package kernel

import (
	"os"
	"strconv"
	"syscall"
	"time"
	"unsafe"
)

const (
	sysRenameatxNp = 488
	atFdcwd        = ^uintptr(1) // -2
	renameExcl     = 0x4
)

// MoveNew is the digit-text errno of moving from to to with one rename(2)
// that fails (EEXIST) when anything is at to, and never copies (EXDEV
// between two volumes).
//
//ergo:host
//ergo:wait none
func MoveNew(from string, to string) string {
	a, err := syscall.BytePtrFromString(from)
	if err != nil {
		return "22"
	}
	b, err := syscall.BytePtrFromString(to)
	if err != nil {
		return "22"
	}
	_, _, errno := syscall.Syscall6(sysRenameatxNp, atFdcwd, uintptr(unsafe.Pointer(a)), atFdcwd, uintptr(unsafe.Pointer(b)), renameExcl, 0)
	return strconv.Itoa(int(errno))
}

// SetTimes is the digit-text errno of giving the file at path its access and
// modification times, each as Unix seconds and nanoseconds.
//
//ergo:host
//ergo:wait none
func SetTimes(path string, asec int, ansec int, msec int, mnsec int) string {
	err := syscall.UtimesNano(path, []syscall.Timespec{{Sec: int64(asec), Nsec: int64(ansec)}, {Sec: int64(msec), Nsec: int64(mnsec)}})
	if errno, ok := err.(syscall.Errno); ok {
		return strconv.Itoa(int(errno))
	}
	return "0"
}

// User is the number of the user this program runs as.
//
//ergo:host
//ergo:wait none
func User() int { return os.Getuid() }

// LocalClock is sec, Unix seconds, as the owner's clock shows it, spelled as
// Finder spells it in a clashing name.
//
//ergo:host
//ergo:wait none
func LocalClock(sec int) string { return time.Unix(int64(sec), 0).Format("3.04.05 PM") }
