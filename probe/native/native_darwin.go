package native

import (
	"bytes"
	"encoding/binary"
	"errors"
	"os"
	"syscall"
	"unsafe"

	"golang.org/x/sys/unix"
)

// environment is the environment part of kern.procargs2, which is: argc,
// the program's path, NULs, argc arguments, then the environment.
func environment(pid int) ([]byte, bool) {
	raw, err := unix.SysctlRaw("kern.procargs2", pid)
	if err != nil || len(raw) < 4 {
		return nil, false
	}
	argc := int(binary.LittleEndian.Uint32(raw))
	rest := raw[4:]
	end := bytes.IndexByte(rest, 0)
	if end < 0 {
		return nil, false
	}
	rest = bytes.TrimLeft(rest[end:], "\x00")
	for range argc {
		end := bytes.IndexByte(rest, 0)
		if end < 0 {
			return nil, false
		}
		rest = rest[end+1:]
	}
	// A hardened program's block ends with its arguments: nothing was read.
	rest = bytes.TrimLeft(rest, "\x00")
	return rest, len(rest) > 0
}

const (
	sysProcInfo   = 336  // proc_info(2)
	callPidInfo   = 2    // PROC_INFO_CALL_PIDINFO
	vnodePathInfo = 9    // PROC_PIDVNODEPATHINFO
	pidPath       = 11   // PROC_PIDPATHINFO
	infoSize      = 2352 // struct proc_vnodepathinfo: two of 152 bytes and a path
	folderAt      = 152
	pathSize      = 1024
)

func folder(pid int) string {
	var info [infoSize]byte
	n, _, errno := syscall.Syscall6(sysProcInfo, callPidInfo, uintptr(pid), vnodePathInfo, 0, uintptr(unsafe.Pointer(&info[0])), infoSize)
	if errno != 0 || n != infoSize {
		return ""
	}
	path, _, _ := bytes.Cut(info[folderAt:folderAt+pathSize], []byte{0})
	return string(path)
}

// program is the path proc_pidpath gives.
func program(pid int) string {
	var path [4096]byte
	n, _, errno := syscall.Syscall6(sysProcInfo, callPidInfo, uintptr(pid), pidPath, 0, uintptr(unsafe.Pointer(&path[0])), uintptr(len(path)))
	if errno != 0 || int(n) < 0 {
		return ""
	}
	text, _, _ := bytes.Cut(path[:], []byte{0})
	return string(text)
}

func other(pid int) bool {
	p, err := unix.SysctlKinfoProc("kern.proc.pid", pid)
	return err == nil && int(p.Eproc.Ucred.Uid) != os.Getuid()
}

// ReadMachine reads the machine by sysctl. The memory a program can still
// have is the share kern.memorystatus_level gives, which the system itself
// goes by.
func ReadMachine() (Machine, error) {
	load, err1 := unix.SysctlRaw("vm.loadavg")
	swap, err2 := unix.SysctlRaw("vm.swapusage")
	memory, err3 := unix.SysctlUint64("hw.memsize")
	level, err4 := unix.SysctlUint32("kern.memorystatus_level")
	if err := errors.Join(err1, err2, err3, err4); err != nil {
		return Machine{}, err
	}
	if len(load) < 24 || len(swap) < 24 {
		return Machine{}, errors.New("vm.loadavg or vm.swapusage: too short")
	}
	scale := int64(binary.LittleEndian.Uint64(load[16:]))
	if scale <= 0 {
		return Machine{}, errors.New("vm.loadavg: no scale")
	}
	return Machine{
		Load:      int64(binary.LittleEndian.Uint32(load)) * 100 / scale,
		SwapTotal: int64(binary.LittleEndian.Uint64(swap)),
		SwapUsed:  int64(binary.LittleEndian.Uint64(swap[16:])),
		Memory:    int64(memory),
		Available: int64(memory) / 100 * int64(level),
	}, nil
}
