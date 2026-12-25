// Package kernel is the darwin system calls std has no name for:
// getattrlist(2), which says what an APFS file shares, and sysctl(3) with
// proc_info(2), which say what each process is and holds open. It only reads,
// and hands the kernel's records back as they are: package darwin decodes them.
package kernel

import (
	"encoding/binary"
	"strconv"
	"strings"
	"syscall"
	"unsafe"
)

const (
	sysSysctl      = 202
	sysGetattrlist = 220
	sysProcInfo    = 336

	fsoptNofollow        = 0x1
	fsoptPackInvalAttrs  = 0x8
	fsoptAttrCmnExtended = 0x20

	attrCmnReturnedAttrs = 0x80000000
	attrCmnFullpath      = 0x08000000
	attrFileTotalsize    = 0x2
	attrFileAllocsize    = 0x4
	attrCmnextPrivate    = 0x8
	attrCmnextCloneID    = 0x100
	attrCmnextCloneRefs  = 0x1000
)

// attrlist is struct attrlist of <sys/attr.h>.
type attrlist struct {
	count, reserved                    uint16
	common, volume, dir, file, forkext uint32
}

// Owned is a digit-text errno and a space ("0 " when it was read), then
// getattrlist's record of the file at path itself: u32 length, five u32 of
// the attributes returned, then i64 length of all forks, i64 allocated, i64
// private, u64 clone id and u32 clone count.
//
//ergo:host
//ergo:wait none
func Owned(path string) string {
	name, err := syscall.BytePtrFromString(path)
	if err != nil {
		return "22 "
	}
	list := attrlist{count: 5, common: attrCmnReturnedAttrs, file: attrFileTotalsize | attrFileAllocsize, forkext: attrCmnextPrivate | attrCmnextCloneID | attrCmnextCloneRefs}
	var buf [64]byte
	_, _, errno := syscall.Syscall6(sysGetattrlist, uintptr(unsafe.Pointer(name)), uintptr(unsafe.Pointer(&list)),
		uintptr(unsafe.Pointer(&buf)), uintptr(len(buf)), fsoptAttrCmnExtended|fsoptPackInvalAttrs|fsoptNofollow, 0)
	if errno != 0 {
		return strconv.Itoa(int(errno)) + " "
	}
	return "0 " + string(buf[:min(int(binary.LittleEndian.Uint32(buf[:])), len(buf))])
}

// RealName is a digit-text errno and a space ("0 " when it was read), then
// the name the kernel has for what path leads to: every link followed, and
// each part as the volume spells it, which may differ in case and in how a
// letter's accents are written.
//
//ergo:host
//ergo:wait none
func RealName(path string) string {
	name, err := syscall.BytePtrFromString(path)
	if err != nil {
		return "22 "
	}
	list := attrlist{count: 5, common: attrCmnFullpath}
	var buf [4096]byte
	_, _, errno := syscall.Syscall6(sysGetattrlist, uintptr(unsafe.Pointer(name)), uintptr(unsafe.Pointer(&list)),
		uintptr(unsafe.Pointer(&buf)), uintptr(len(buf)), 0, 0)
	if errno != 0 {
		return strconv.Itoa(int(errno)) + " "
	}
	// u32 length, then an attrreference: i32 offset from itself, u32 length with the NUL.
	from := 4 + int(int32(binary.LittleEndian.Uint32(buf[4:])))
	to := from + int(binary.LittleEndian.Uint32(buf[8:])) - 1
	if from < 12 || to < from || to > len(buf) {
		return "34 "
	}
	return "0 " + string(buf[from:to])
}

func sysctl(mib []int32) []byte {
	for range 8 {
		var size uintptr
		if _, _, e := syscall.Syscall6(sysSysctl, uintptr(unsafe.Pointer(&mib[0])), uintptr(len(mib)), 0, uintptr(unsafe.Pointer(&size)), 0, 0); e != 0 || size == 0 {
			return nil
		}
		size += size/8 + 4096
		buf := make([]byte, size)
		_, _, e := syscall.Syscall6(sysSysctl, uintptr(unsafe.Pointer(&mib[0])), uintptr(len(mib)), uintptr(unsafe.Pointer(&buf[0])), uintptr(unsafe.Pointer(&size)), 0, 0)
		if e == 0 {
			return buf[:size]
		}
		if e != syscall.ENOMEM {
			return nil
		}
	}
	return nil
}

func procInfo(call, pid, flavor, arg int, buf []byte) int {
	n, _, e := syscall.Syscall6(sysProcInfo, uintptr(call), uintptr(pid), uintptr(flavor), uintptr(arg), uintptr(unsafe.Pointer(&buf[0])), uintptr(len(buf)))
	if e != 0 {
		return 0
	}
	return int(n)
}

// Table is every process as one struct kinfo_proc (648 bytes) after another.
//
//ergo:host
//ergo:wait none
func Table() string { return string(sysctl([]int32{1, 14, 0})) }

// Task is the process's struct proc_taskinfo, or nothing when the kernel does
// not let the caller read it (another user's process) or it has ended.
//
//ergo:host
//ergo:wait none
func Task(pid int) string {
	var buf [96]byte
	return string(buf[:procInfo(2, pid, 4, 0, buf[:])])
}

// Args is the process's arguments as the kernel keeps them: i32 count, the
// program's path, NULs, then each argument ended by a NUL.
//
//ergo:host
//ergo:wait none
func Args(pid int) string { return string(sysctl([]int32{1, 49, int32(pid)})) }

// TickRate is how many of proc_taskinfo's time units are in a second.
//
//ergo:host
//ergo:wait none
func TickRate() int {
	rate, err := syscall.SysctlUint32("hw.tbfrequency")
	if err != nil || rate == 0 {
		return 1000000000
	}
	return int(rate)
}

// Holding is the paths the process holds, each ended by a NUL: its working
// folder, its program, then every open file.
//
//ergo:host
//ergo:wait none
func Holding(pid int) string {
	const vnode, pathAt = 1, 152
	var out strings.Builder
	add := func(b []byte) {
		if i := strings.IndexByte(string(b), 0); i > 0 {
			out.Write(b[:i+1])
		}
	}
	var cwd [2352]byte
	if procInfo(2, pid, 9, 0, cwd[:]) == len(cwd) {
		add(cwd[pathAt:1176])
	}
	var program [4096]byte
	if procInfo(2, pid, 11, 0, program[:len(program)-1]) >= 0 {
		add(program[:])
	}
	fds := make([]byte, 8*256)
	n := procInfo(2, pid, 1, 0, fds)
	for n == len(fds) && len(fds) < 1<<22 {
		fds = make([]byte, 4*len(fds))
		n = procInfo(2, pid, 1, 0, fds)
	}
	var file [1200]byte
	for i := 0; i+8 <= n; i += 8 {
		fd, kind := binary.LittleEndian.Uint32(fds[i:]), binary.LittleEndian.Uint32(fds[i+4:])
		if kind == vnode && procInfo(3, pid, 2, int(fd), file[:]) == len(file) {
			add(file[24+pathAt:])
		}
	}
	return out.String()
}
