//go:build !darwin

// Package kernel is darwin's system calls; on another system each reads nothing.
package kernel

//ergo:host
//ergo:wait none
func Here() bool { return false }

//ergo:host
//ergo:wait none
func Owned(path string) string { return "78 " }

//ergo:host
//ergo:wait none
func Folder(path string, watch []string, prefixes []string) string {
	return "\x4e\x00\x00\x00\x00\x00\x00\x00"
}

//ergo:host
//ergo:wait none
func RealName(path string) string { return "78 " }

//ergo:host
//ergo:wait none
func Table() string { return "" }

//ergo:host
//ergo:wait none
func Tasks(pids []int) string { return "" }

//ergo:host
//ergo:wait none
func Args(pid int) string { return "" }

//ergo:host
//ergo:wait none
func TickRate() int { return 0 }

//ergo:host
//ergo:wait none
func Holding(pid int) string { return "" }
