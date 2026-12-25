package native

import (
	"fmt"
	"os"
	"strconv"
	"strings"
	"syscall"
)

func environment(pid int) ([]byte, bool) {
	block, err := os.ReadFile("/proc/" + strconv.Itoa(pid) + "/environ")
	return block, err == nil
}

func folder(pid int) string {
	path, err := os.Readlink("/proc/" + strconv.Itoa(pid) + "/cwd")
	if err != nil {
		return ""
	}
	return strings.TrimSuffix(path, " (deleted)")
}

func program(pid int) string {
	path, err := os.Readlink("/proc/" + strconv.Itoa(pid) + "/exe")
	if err != nil {
		return ""
	}
	return path
}

func other(pid int) bool {
	var st syscall.Stat_t
	return syscall.Stat("/proc/"+strconv.Itoa(pid), &st) == nil && int(st.Uid) != os.Getuid()
}

// ReadMachine reads the machine from /proc/loadavg and /proc/meminfo.
func ReadMachine() (Machine, error) {
	text, err := os.ReadFile("/proc/loadavg")
	if err != nil {
		return Machine{}, err
	}
	var load float64
	if _, err := fmt.Sscan(string(text), &load); err != nil {
		return Machine{}, err
	}
	text, err = os.ReadFile("/proc/meminfo")
	if err != nil {
		return Machine{}, err
	}
	kib := map[string]int64{}
	for line := range strings.Lines(string(text)) {
		f := strings.Fields(line)
		if len(f) >= 2 {
			kib[f[0]], _ = strconv.ParseInt(f[1], 10, 64)
		}
	}
	return Machine{
		Load:      int64(load*100 + 0.5),
		SwapUsed:  (kib["SwapTotal:"] - kib["SwapFree:"]) * 1024,
		SwapTotal: kib["SwapTotal:"] * 1024,
		Memory:    kib["MemTotal:"] * 1024,
		Available: kib["MemAvailable:"] * 1024,
	}, nil
}
