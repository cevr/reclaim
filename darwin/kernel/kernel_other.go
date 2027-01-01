//go:build !darwin

// Package kernel is darwin's system calls; on another system each reads nothing.
package kernel

//ergo:host
//ergo:wait none
func Owned(path string) string { return "78 " }

//ergo:host
//ergo:wait none
func RealName(path string) string { return "78 " }

//ergo:host
//ergo:wait none
func Mine(pid int, me int) bool { return false }

//ergo:host
//ergo:wait none
func AllProcesses() string { return "" }

//ergo:host
//ergo:wait none
func AllHeld() string { return "" }

//ergo:host
//ergo:wait none
func TallyTrees(spec string, exclusive bool) string { return "" }

//ergo:host
//ergo:wait none
func HasNewer(path string, since int, filesOnly bool) int { return -1 }

//ergo:host
//ergo:wait none
func DirOwned(dir string, exclusive bool) string { return "" }
