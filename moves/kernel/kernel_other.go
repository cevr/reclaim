//go:build !darwin

// Package kernel is darwin's system calls; on another system each does nothing
// and answers ENOSYS.
package kernel

//ergo:host
//ergo:wait none
func MoveNew(from string, to string) string { return "78" }

//ergo:host
//ergo:wait none
func SetTimes(path string, asec int, ansec int, msec int, mnsec int) string { return "78" }

//ergo:host
//ergo:wait none
func User() int { return -1 }

//ergo:host
//ergo:wait none
func LocalClock(sec int) string { return "" }
