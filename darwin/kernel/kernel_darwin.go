//go:build darwin

// Package kernel is the darwin system calls std has no name for:
// getattrlist(2)/getattrlistbulk(2), which say what an APFS file shares, and
// sysctl(3) with proc_info(2), which say what each process is and holds open.
// It only reads, and hands the kernel's records back as they are: package
// darwin decodes them.
package kernel

import (
	"bytes"
	"encoding/binary"
	"strconv"
	"syscall"
	"unsafe"
)

const (
	sysSysctl          = 202
	sysGetattrlist     = 220
	sysProcInfo        = 336
	sysGetattrlistbulk = 461
	sysOpenat          = 463

	fsoptNofollow        = 0x1
	fsoptPackInvalAttrs  = 0x8
	fsoptAttrCmnExtended = 0x20

	attrCmnName          = 0x00000001
	attrCmnDevid         = 0x00000002
	attrCmnObjtype       = 0x00000008
	attrCmnModtime       = 0x00000400
	attrCmnFileid        = 0x02000000
	attrCmnFullpath      = 0x08000000
	attrCmnError         = 0x20000000
	attrCmnReturnedAttrs = 0x80000000

	attrFileLinkcount = 0x1
	attrFileTotalsize = 0x2
	attrFileAllocsize = 0x4

	attrCmnextPrivate   = 0x8
	attrCmnextCloneID   = 0x100
	attrCmnextExtFlags  = 0x200
	attrCmnextCloneRefs = 0x1000

	efMayShareBlocks  = 0x1
	efSharesAllBlocks = 0x40

	vReg = 1
	vDir = 2

	kinfoProcBytes = 648
)

type attrlist struct {
	count, reserved                    uint16
	common, volume, dir, file, forkext uint32
}

type bulkScratch struct {
	buf, path, arena []byte
	dev              uint64
	pbuf             [1024]byte
}

var bulkPool = make(chan *bulkScratch, 4)

//go:noinline
func getBulkScratch() *bulkScratch {
	select {
	case s := <-bulkPool:
		return s
	default:
		return &bulkScratch{
			buf:   make([]byte, 64*1024),
			path:  make([]byte, 0, 512),
			arena: make([]byte, 0, 4096),
		}
	}
}

//go:noinline
func putBulkScratch(s *bulkScratch) {
	s.path = s.path[:0]
	s.arena = s.arena[:0]
	select {
	case bulkPool <- s:
	default:
	}
}

var le = binary.LittleEndian

//go:noinline
func cstr(dir string, name []byte, stack *[1024]byte) (*byte, bool) {
	if bytes.IndexByte([]byte(dir), 0) >= 0 || bytes.IndexByte(name, 0) >= 0 {
		return nil, false
	}
	sep := len(dir) > 0 && len(name) > 0 && dir[len(dir)-1] != '/'
	need := len(dir) + len(name) + 1
	if sep {
		need++
	}
	var b []byte
	if need <= len(stack) {
		b = stack[:need]
	} else {
		b = make([]byte, need)
	}
	n := copy(b, dir)
	if sep {
		b[n] = '/'
		n++
	}
	n += copy(b[n:], name)
	b[n] = 0
	return &b[0], true
}

//go:noinline
func joinPath(dir string, name []byte) string {
	if dir == "/" {
		return "/" + string(name)
	}
	return dir + "/" + string(name)
}

func usedBytes(tot, alloc int64) int64 {
	length := (tot + 4095) / 4096 * 4096
	if alloc < length {
		return alloc
	}
	return length
}

//go:noinline
func readOwnedAttr(dir string, name []byte, pbuf *[1024]byte, buf []byte) syscall.Errno {
	ptr, ok := cstr(dir, name, pbuf)
	if !ok {
		return syscall.EINVAL
	}
	list := attrlist{
		count:   5,
		common:  attrCmnReturnedAttrs,
		file:    attrFileTotalsize | attrFileAllocsize,
		forkext: attrCmnextPrivate | attrCmnextCloneID | attrCmnextCloneRefs,
	}
	_, _, errno := syscall.Syscall6(sysGetattrlist, uintptr(unsafe.Pointer(ptr)), uintptr(unsafe.Pointer(&list)),
		uintptr(unsafe.Pointer(&buf[0])), uintptr(len(buf)), fsoptAttrCmnExtended|fsoptPackInvalAttrs|fsoptNofollow, 0)
	return errno
}

// Owned is a digit-text errno and a space ("0 " when it was read), then
// getattrlist's record of the file at path itself.
//
//ergo:host
//ergo:wait none
func Owned(path string) string {
	var pbuf [1024]byte
	var out [66]byte
	out[0], out[1] = '0', ' '
	if errno := readOwnedAttr(path, nil, &pbuf, out[2:]); errno != 0 {
		return strconv.Itoa(int(errno)) + " "
	}
	n := int(le.Uint32(out[2:6]))
	if n > 64 {
		n = 64
	}
	return string(out[:2+n])
}

// RealName is a digit-text errno and a space ("0 " when it was read), then
// the name the kernel has for what path leads to.
//
//ergo:host
//ergo:wait none
func RealName(path string) string {
	var pbuf [1024]byte
	name, ok := cstr(path, nil, &pbuf)
	if !ok {
		return "22 "
	}
	list := attrlist{count: 5, common: attrCmnFullpath}
	var buf [4096]byte
	_, _, errno := syscall.Syscall6(sysGetattrlist, uintptr(unsafe.Pointer(name)), uintptr(unsafe.Pointer(&list)),
		uintptr(unsafe.Pointer(&buf)), uintptr(len(buf)), 0, 0)
	if errno != 0 {
		return strconv.Itoa(int(errno)) + " "
	}
	from := 4 + int(int32(le.Uint32(buf[4:8])))
	to := from + int(le.Uint32(buf[8:12])) - 1
	if from < 12 || to < from || to > len(buf) {
		return "34 "
	}
	buf[from-2] = '0'
	buf[from-1] = ' '
	return string(buf[from-2 : to])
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

func stateByte(code byte) byte {
	switch code {
	case 2:
		return 'R'
	case 3:
		return 'S'
	case 4:
		return 'T'
	case 5:
		return 'Z'
	default:
		return 'I'
	}
}

type procRow struct {
	pid, ppid, commOff, commLen int
	state                       byte
	startTicks                  int64
}

//go:noinline
func readProcTable() ([]byte, []procRow) {
	mib := [3]int32{1, 14, 0}
	table := sysctl(mib[:])
	if len(table) == 0 {
		return nil, nil
	}
	n := len(table) / kinfoProcBytes
	rows := make([]procRow, 0, n)
	for at := n - 1; at >= 0; at-- {
		p := at * kinfoProcBytes
		pid := int(le.Uint32(table[p+40:]))
		if pid <= 0 {
			continue
		}
		commSlice := table[p+243 : p+260]
		clen := bytes.IndexByte(commSlice, 0)
		if clen < 0 {
			clen = len(commSlice)
		}
		rows = append(rows, procRow{
			pid:        pid,
			ppid:       int(le.Uint32(table[p+560:])),
			state:      stateByte(table[p+36]),
			startTicks: int64(le.Uint64(table[p:]))*100 + int64(le.Uint32(table[p+8:])/10000),
			commOff:    p + 243,
			commLen:    clen,
		})
	}
	for i := 1; i < len(rows); i++ {
		cur := rows[i]
		j := i - 1
		for j >= 0 && rows[j].pid > cur.pid {
			rows[j+1] = rows[j]
			j--
		}
		rows[j+1] = cur
	}
	return table, rows
}

// Mine reports whether pid runs with real and effective user id me.
//
//ergo:host
//ergo:wait none
func Mine(pid int, me int) bool {
	mib := [3]int32{1, 14, 0}
	table := sysctl(mib[:])
	for p := 0; p+kinfoProcBytes <= len(table); p += kinfoProcBytes {
		if int(le.Uint32(table[p+40:])) == pid {
			return int(le.Uint32(table[p+392:])) == me && int(le.Uint32(table[p+420:])) == me
		}
	}
	return false
}

// AllProcesses reads kern.proc.all, each process's task info and argv.
//
//ergo:host
//ergo:wait none
func AllProcesses() string {
	table, rows := readProcTable()
	if len(table) == 0 {
		return ""
	}
	mib := [3]int32{1, 49, 0}
	rate := int64(1000000000)
	if r, err := syscall.SysctlUint32("hw.tbfrequency"); err == nil && r != 0 {
		rate = int64(r)
	}
	out := make([]byte, 5, 5+len(rows)*128)
	out[0] = '1'
	le.PutUint32(out[1:5], uint32(len(rows)))
	var task [96]byte
	var hdr [55]byte
	for _, r := range rows {
		var vsize, rss, user, sys int64
		var threads uint32
		if procInfo(2, r.pid, 4, 0, task[:]) >= 96 {
			vsize = int64(le.Uint64(task[0:8]))
			rss = int64(le.Uint64(task[8:16]))
			u := int64(le.Uint64(task[16:24]))
			s := int64(le.Uint64(task[24:32]))
			user = u/rate*100 + u%rate*100/rate
			sys = s/rate*100 + s%rate*100/rate
			threads = le.Uint32(task[84:88])
		}
		le.PutUint32(hdr[0:4], uint32(r.pid))
		le.PutUint32(hdr[4:8], uint32(r.ppid))
		hdr[8] = r.state
		le.PutUint32(hdr[9:13], threads)
		le.PutUint64(hdr[13:21], uint64(r.startTicks))
		le.PutUint64(hdr[21:29], uint64(user))
		le.PutUint64(hdr[29:37], uint64(sys))
		le.PutUint64(hdr[37:45], uint64(rss))
		le.PutUint64(hdr[45:53], uint64(vsize))
		le.PutUint16(hdr[53:55], uint16(r.commLen))
		out = append(out, hdr[:]...)
		out = append(out, table[r.commOff:r.commOff+r.commLen]...)

		mib[2] = int32(r.pid)
		rawArgs := sysctl(mib[:])
		lenPos := len(out)
		out = append(out, 0, 0, 0, 0)
		if len(rawArgs) >= 4 {
			want := int(le.Uint32(rawArgs[0:4]))
			at := 4
			if nul := bytes.IndexByte(rawArgs[at:], 0); nul >= 0 {
				at += nul
			} else {
				at = len(rawArgs)
			}
			for at < len(rawArgs) && rawArgs[at] == 0 {
				at++
			}
			start := len(out)
			got := 0
			for got < want && at < len(rawArgs) {
				nul := bytes.IndexByte(rawArgs[at:], 0)
				end := len(rawArgs)
				if nul >= 0 {
					end = at + nul
				}
				if got > 0 {
					out = append(out, 0)
				}
				out = append(out, rawArgs[at:end]...)
				got++
				at = end + 1
			}
			if got > 0 {
				le.PutUint32(out[lenPos:], uint32(len(out)-start+1))
			}
		}
	}
	return string(out)
}

//go:noinline
func emitHeld(out []byte, table []byte, seen map[string]byte, total *uint32, r procRow, b []byte, isCwd bool) []byte {
	i := bytes.IndexByte(b, 0)
	if i <= 0 {
		return out
	}
	p := b[:i]
	bit := byte(1)
	if isCwd {
		bit = 2
	}
	cur := seen[string(p)]
	if cur&bit != 0 {
		return out
	}
	seen[string(p)] = cur | bit | 1
	*total++
	var hdr [7]byte
	le.PutUint32(hdr[0:4], uint32(r.pid))
	if isCwd {
		hdr[4] = 1
	}
	le.PutUint16(hdr[5:7], uint16(r.commLen))
	out = append(out, hdr[:]...)
	out = append(out, table[r.commOff:r.commOff+r.commLen]...)
	out = le.AppendUint32(out, uint32(len(p)))
	return append(out, p...)
}

// AllHeld reads every unique (path, cwd) held by processes.
//
//ergo:host
//ergo:wait none
func AllHeld() string {
	table, rows := readProcTable()
	if len(table) == 0 {
		return ""
	}
	const vnode, pathAt = 1, 152
	out := make([]byte, 5, 5+len(rows)*64)
	out[0] = '1'
	seen := make(map[string]byte, len(rows))
	var total uint32
	var cwd [2352]byte
	var program [4096]byte
	var file [1200]byte
	var fdsStack [8 * 64]byte
	fds := fdsStack[:]

	for _, r := range rows {
		if procInfo(2, r.pid, 9, 0, cwd[:]) == len(cwd) {
			out = emitHeld(out, table, seen, &total, r, cwd[pathAt:1176], true)
		}
		if procInfo(2, r.pid, 11, 0, program[:len(program)-1]) >= 0 {
			out = emitHeld(out, table, seen, &total, r, program[:], false)
		}
		n := procInfo(2, r.pid, 1, 0, fds)
		for n == len(fds) && len(fds) < 1<<22 {
			fds = make([]byte, 4*len(fds))
			n = procInfo(2, r.pid, 1, 0, fds)
		}
		for i := 0; i+8 <= n; i += 8 {
			fd, kind := le.Uint32(fds[i:]), le.Uint32(fds[i+4:])
			if kind == vnode && procInfo(3, r.pid, 2, int(fd), file[:]) == len(file) {
				out = emitHeld(out, table, seen, &total, r, file[24+pathAt:], false)
			}
		}
	}
	le.PutUint32(out[1:5], total)
	return string(out)
}

type bulkRec struct {
	rec                      []byte
	off                      int
	retCmn, retFile, retFork uint32
	entryErr                 uint32
	name                     []byte
}

//go:noinline
func openDirFD(dirFD int, dir string, name []byte) int {
	var stack [1024]byte
	ptr, ok := cstr(dir, name, &stack)
	if !ok {
		return -1
	}
	for {
		var r1 uintptr
		var errno syscall.Errno
		if dirFD < 0 {
			r1, _, errno = syscall.Syscall(syscall.SYS_OPEN, uintptr(unsafe.Pointer(ptr)),
				uintptr(syscall.O_RDONLY|syscall.O_DIRECTORY|syscall.O_CLOEXEC), 0)
		} else {
			r1, _, errno = syscall.Syscall6(sysOpenat, uintptr(dirFD), uintptr(unsafe.Pointer(ptr)),
				uintptr(syscall.O_RDONLY|syscall.O_DIRECTORY|syscall.O_CLOEXEC|syscall.O_NOFOLLOW), 0, 0, 0)
		}
		if errno == syscall.EINTR {
			continue
		}
		if errno != 0 {
			return -1
		}
		return int(r1)
	}
}

//go:noinline
func walkFD(fd, depth int, s *bulkScratch, dirs *[]string, devs *[]uint64, alist *attrlist, opts uintptr, unreadable *int, stopped *string, fn func(bulkRec) bool) int {
	mark := len(s.arena)
	rc := walkBulkFD(fd, alist, s.buf, opts, fn)
	if rc != 0 {
		s.arena = s.arena[:mark]
		if rc == 1 {
			if unreadable != nil {
				*unreadable++
			}
			return 0
		}
		return rc
	}
	if stopped != nil && *stopped != "" {
		s.arena = s.arena[:mark]
		return 2
	}
	res := 0
	end := len(s.arena)
	for off := mark; off < end && res == 0; {
		nul := bytes.IndexByte(s.arena[off:end], 0)
		cname := s.arena[off : off+nul]
		off += nul + 1
		oldLen := len(s.path)
		if oldLen == 0 || s.path[oldLen-1] != '/' {
			s.path = append(s.path, '/')
		}
		s.path = append(s.path, cname...)
		if depth < 48 {
			if cfd := openDirFD(fd, "", cname); cfd >= 0 {
				res = walkFD(cfd, depth+1, s, dirs, devs, alist, opts, unreadable, stopped, fn)
				syscall.Close(cfd)
			} else if unreadable != nil {
				*unreadable++
			}
		} else {
			*dirs = append(*dirs, string(s.path))
			if devs != nil {
				*devs = append(*devs, s.dev)
			}
		}
		s.path = s.path[:oldLen]
	}
	s.arena = s.arena[:mark]
	return res
}

//go:noinline
func walkTree(dirs []string, devs []uint64, alist *attrlist, opts uintptr, s *bulkScratch, unreadable *int, stopped *string, fn func(bulkRec) bool) int {
	var devsPtr *[]uint64
	if devs != nil {
		devsPtr = &devs
	}
	res := 0
	for len(dirs) > 0 && res == 0 {
		last := len(dirs) - 1
		atDir := dirs[last]
		dirs = dirs[:last]
		if devsPtr != nil {
			s.dev = devs[last]
			devs = devs[:last]
		}
		fd := openDirFD(-1, atDir, nil)
		if fd < 0 {
			if unreadable != nil {
				*unreadable++
			}
			continue
		}
		s.path = append(s.path[:0], atDir...)
		res = walkFD(fd, 0, s, &dirs, devsPtr, alist, opts, unreadable, stopped, fn)
		syscall.Close(fd)
	}
	return res
}

// walkBulkFD calls fn for every non-dot entry of an open directory fd.
// Returns: 0 ok, 1 unreadable, -1 unsupported (fallback), 2 stopped early by fn.
//go:noinline
func walkBulkFD(fd int, alist *attrlist, buf []byte, opts uintptr, fn func(bulkRec) bool) int {
	rc := 0
	for {
		var r1 uintptr
		var errno syscall.Errno
		for {
			r1, _, errno = syscall.Syscall6(sysGetattrlistbulk, uintptr(fd), uintptr(unsafe.Pointer(alist)),
				uintptr(unsafe.Pointer(&buf[0])), uintptr(len(buf)), opts, 0)
			if errno != syscall.EINTR {
				break
			}
		}
		if errno != 0 {
			if errno == syscall.ENOTSUP || errno == syscall.ENOSYS || errno == syscall.EINVAL {
				rc = -1
			} else {
				rc = 1
			}
			break
		}
		count := int(r1)
		if count <= 0 {
			break
		}
		pos := 0
		for i := 0; i < count; i++ {
			if pos+4 > len(buf) {
				rc = -1
				break
			}
			recLen := int(le.Uint32(buf[pos:]))
			if recLen < 24 || pos+recLen > len(buf) {
				rc = -1
				break
			}
			rec := buf[pos : pos+recLen]
			pos += recLen
			h := bulkRec{rec: rec, retCmn: le.Uint32(rec[4:]), retFile: le.Uint32(rec[16:]), retFork: le.Uint32(rec[20:]), off: 24}
			if h.retCmn&attrCmnError != 0 {
				h.entryErr = le.Uint32(rec[h.off:])
				h.off += 4
			}
			if h.retCmn&attrCmnName != 0 {
				start := h.off + int(int32(le.Uint32(rec[h.off:])))
				dLen := int(le.Uint32(rec[h.off+4:]))
				h.off += 8
				if dLen >= 0 && start >= 0 && start+dLen <= len(rec) {
					h.name = bytes.TrimRight(rec[start:start+dLen], "\x00")
				}
			}
			if len(h.name) == 0 || (h.name[0] == '.' && (len(h.name) == 1 || (len(h.name) == 2 && h.name[1] == '.'))) {
				continue
			}
			if !fn(h) {
				rc = 2
				break
			}
		}
		if rc != 0 {
			break
		}
	}
	return rc
}

//go:noinline
func matchesStop(name []byte, isDir bool, stop, prefixes, stopFiles []string) bool {
	for _, s := range stop {
		if string(name) == s {
			return true
		}
	}
	for _, p := range prefixes {
		if len(name) >= len(p) && string(name[:len(p)]) == p {
			return true
		}
	}
	if !isDir {
		for _, s := range stopFiles {
			if string(name) == s {
				return true
			}
		}
	}
	return false
}

//go:noinline
func ownedOf(dir string, name []byte, pbuf *[1024]byte) (alloc, shared int64, family uint64, refs int, measured bool) {
	var buf [64]byte
	if readOwnedAttr(dir, name, pbuf, buf[:]) != 0 {
		return 0, 0, 0, 1, false
	}
	retFork := le.Uint32(buf[20:24])
	tot := int64(le.Uint64(buf[24:32]))
	alloc = int64(le.Uint64(buf[32:40]))
	if retFork&attrCmnextPrivate == 0 {
		return alloc, 0, 0, 1, false
	}
	priv := int64(le.Uint64(buf[40:48]))
	family = le.Uint64(buf[48:56])
	refs = 1
	if retFork&attrCmnextCloneRefs != 0 {
		refs = int(le.Uint32(buf[56:60]))
		if refs < 1 {
			refs = 1
		}
	}
	used := usedBytes(tot, alloc)
	if used > priv {
		shared = used - priv
	}
	return alloc, shared, family, refs, true
}

type tallyGroup struct {
	seen, limit int
	bytes       int64
}

type tallyState struct {
	allocated, ownSum       int64
	files, dirs, unreadable int
	measured                bool
	families                map[uint64]tallyGroup
	links                   map[[2]uint64]tallyGroup
}

//go:noinline
func (t *tallyState) addFamily(fam uint64, refs int, shared int64) {
	if refs <= 1 {
		return
	}
	if t.families == nil {
		t.families = make(map[uint64]tallyGroup, 256)
	}
	met := t.families[fam]
	met.seen++
	met.limit = refs
	if shared > met.bytes {
		met.bytes = shared
	}
	t.families[fam] = met
}

//go:noinline
func (t *tallyState) addLink(dev, ino uint64, nlink int, own int64) {
	if nlink > 1 {
		if t.links == nil {
			t.links = make(map[[2]uint64]tallyGroup, 16)
		}
		t.links[[2]uint64{dev, ino}] = tallyGroup{seen: 1, limit: nlink, bytes: own}
	} else {
		t.ownSum += own
	}
}

//go:noinline
func (t *tallyState) seenLink(dev, ino uint64, nlink int) bool {
	if nlink <= 1 || t.links == nil {
		return false
	}
	key := [2]uint64{dev, ino}
	if met, ok := t.links[key]; ok {
		met.seen++
		t.links[key] = met
		return true
	}
	return false
}

//go:noinline
func (t *tallyState) countSingle(path string, st syscall.Stat_t, pbuf *[1024]byte) {
	nlink := int(st.Nlink)
	if t.seenLink(uint64(st.Dev), st.Ino, nlink) {
		return
	}
	t.files++
	a := st.Blocks * 512
	t.allocated += a
	own := a
	if st.Mode&syscall.S_IFMT == syscall.S_IFREG && t.measured && a > 0 {
		if oAlloc, oShared, fam, refs, ok := ownedOf(path, nil, pbuf); ok {
			t.addFamily(fam, refs, oShared)
			own = oAlloc - oShared
		} else {
			t.measured = false
		}
	}
	t.addLink(uint64(st.Dev), st.Ino, nlink, own)
}

//go:noinline
func (t *tallyState) finish(stopped string) string {
	own := t.allocated
	if t.measured {
		own = t.ownSum
		for _, f := range t.families {
			if f.seen >= f.limit {
				own += f.bytes
			}
		}
		for _, l := range t.links {
			if l.seen >= l.limit {
				own += l.bytes
			}
		}
	}
	var hdr [42]byte
	hdr[0] = 'O'
	le.PutUint64(hdr[1:9], uint64(t.allocated))
	le.PutUint64(hdr[9:17], uint64(own))
	if t.measured {
		hdr[17] = 1
	}
	le.PutUint64(hdr[18:26], uint64(t.files))
	le.PutUint64(hdr[26:34], uint64(t.dirs))
	le.PutUint64(hdr[34:42], uint64(t.unreadable))
	if stopped == "" {
		return string(hdr[:])
	}
	out := make([]byte, 42+len(stopped))
	copy(out, hdr[:])
	copy(out[42:], stopped)
	return string(out)
}

//go:noinline
func (t *tallyState) tallyFallback(atDir []byte, atDev uint64, entryErr uint32, name []byte, stop, stopPrefixes, stopFiles []string, stoppedHere *string, arena *[]byte, pbuf *[1024]byte) {
	if entryErr == uint32(syscall.ENOENT) {
		return
	}
	p := joinPath(string(atDir), name)
	var st syscall.Stat_t
	if syscall.Lstat(p, &st) != nil {
		return
	}
	if entryErr == 0 {
		t.countSingle(p, st, pbuf)
		return
	}
	isDir := st.Mode&syscall.S_IFMT == syscall.S_IFDIR
	if matchesStop(name, isDir, stop, stopPrefixes, stopFiles) {
		if *stoppedHere == "" || p < *stoppedHere {
			*stoppedHere = p
		}
		return
	}
	if uint64(st.Dev) != atDev {
		return
	}
	if isDir {
		t.dirs++
		a := st.Blocks * 512
		t.allocated += a
		t.ownSum += a
		*arena = append(*arena, name...)
		*arena = append(*arena, 0)
	} else {
		t.countSingle(p, st, pbuf)
	}
}

// TallyTrees tallies roots on APFS using a single adaptive getattrlistbulk pass
// per folder. Returns "" to request the portable fs.Pages fallback.
//
//ergo:host
//ergo:wait none
func TallyTrees(spec string, exclusive bool) string {
	var parts [4][]string
	for idx, start, i := 0, 0, 0; i <= len(spec) && idx < 4; i++ {
		if i == len(spec) || spec[i] == 0 || spec[i] == 1 {
			if i > start {
				parts[idx] = append(parts[idx], spec[start:i])
			}
			if i < len(spec) && spec[i] == 1 {
				idx++
			}
			start = i + 1
		}
	}
	roots, stop, stopPrefixes, stopFiles := parts[0], parts[1], parts[2], parts[3]

	s := getBulkScratch()
	ts := tallyState{measured: exclusive}
	var stackDirs []string
	var stackDevs []uint64
	for _, root := range roots {
		var st syscall.Stat_t
		if err := syscall.Lstat(root, &st); err != nil {
			putBulkScratch(s)
			errno, ok := err.(syscall.Errno)
			if !ok {
				errno = syscall.EIO
			}
			var hdr [5]byte
			hdr[0] = 'E'
			le.PutUint32(hdr[1:5], uint32(errno))
			return string(hdr[:]) + root
		}
		if st.Mode&syscall.S_IFMT == syscall.S_IFDIR {
			a := st.Blocks * 512
			ts.allocated += a
			ts.ownSum += a
			stackDirs = append(stackDirs, root)
			stackDevs = append(stackDevs, uint64(st.Dev))
		} else {
			ts.countSingle(root, st, &s.pbuf)
		}
	}
	if len(stackDirs) == 0 {
		putBulkScratch(s)
		return ts.finish("")
	}

	var stopMask [4]uint64
	for _, grp := range [3][]string{stop, stopPrefixes, stopFiles} {
		for _, item := range grp {
			if len(item) > 0 {
				b := item[0]
				stopMask[b>>6] |= 1 << (b & 63)
			}
		}
	}
	const commonWant = attrCmnDevid | attrCmnObjtype | attrCmnFileid
	const fileWant = attrFileLinkcount | attrFileTotalsize | attrFileAllocsize
	var wantFork uint32
	var opts uintptr
	if exclusive {
		wantFork = attrCmnextExtFlags
		opts = fsoptAttrCmnExtended | fsoptPackInvalAttrs
	}
	alist := attrlist{
		count:   5,
		common:  attrCmnReturnedAttrs | attrCmnError | attrCmnName | commonWant,
		file:    fileWant,
		forkext: wantFork,
	}
	clonesActive := false
	var stoppedHere string
	rc := walkTree(stackDirs, stackDevs, &alist, opts, s, &ts.unreadable, &stoppedHere, func(h bulkRec) bool {
		if h.entryErr != 0 || h.retCmn&commonWant != commonWant {
			errCode := h.entryErr
			if errCode == 0 {
				errCode = uint32(syscall.EIO)
			}
			ts.tallyFallback(s.path, s.dev, errCode, h.name, stop, stopPrefixes, stopFiles, &stoppedHere, &s.arena, &s.pbuf)
			return true
		}
		o := h.off
		dev := uint64(int32(le.Uint32(h.rec[o:])))
		objtype := le.Uint32(h.rec[o+4:])
		fileid := le.Uint64(h.rec[o+8:])
		h.off = o + 16
		isDir := objtype == vDir
		if b0 := h.name[0]; stopMask[b0>>6]&(1<<(b0&63)) != 0 && matchesStop(h.name, isDir, stop, stopPrefixes, stopFiles) {
			if p := joinPath(string(s.path), h.name); stoppedHere == "" || p < stoppedHere {
				stoppedHere = p
			}
			return true
		}
		if dev != s.dev {
			return true
		}
		if isDir {
			ts.dirs++
			s.arena = append(s.arena, h.name...)
			s.arena = append(s.arena, 0)
			return true
		}
		if objtype != vReg || h.retFile&fileWant != fileWant {
			ts.tallyFallback(s.path, s.dev, 0, h.name, nil, nil, nil, nil, nil, &s.pbuf)
			return true
		}
		o = h.off
		nlink := int(le.Uint32(h.rec[o:]))
		tot := int64(le.Uint64(h.rec[o+4:]))
		alloc := int64(le.Uint64(h.rec[o+12:]))
		h.off = o + 20
		if nlink <= 0 {
			nlink = 1
		}
		var cloneid, extFlags, refcnt uint64
		if h.retFork != 0 {
			o := h.off
			if h.retFork&attrCmnextCloneID != 0 {
				cloneid = le.Uint64(h.rec[o:])
				o += 8
			}
			if h.retFork&attrCmnextExtFlags != 0 {
				extFlags = le.Uint64(h.rec[o:])
				o += 8
			}
			if h.retFork&attrCmnextCloneRefs != 0 {
				refcnt = uint64(le.Uint32(h.rec[o:]))
			}
		}
		if nlink > 1 && ts.seenLink(dev, fileid, nlink) {
			return true
		}
		ts.files++
		ts.allocated += alloc
		own := alloc
		if ts.measured && alloc > 0 {
			if h.retFork&attrCmnextExtFlags != 0 && extFlags&efMayShareBlocks == 0 {
			} else if h.retFork&attrCmnextExtFlags != 0 && extFlags&efSharesAllBlocks != 0 && h.retFork&attrCmnextCloneID != 0 {
				used := usedBytes(tot, alloc)
				own = alloc - used
				refs := int(refcnt)
				if refs < 1 {
					refs = 1
				}
				ts.addFamily(cloneid, refs, used)
			} else {
				if h.retFork&attrCmnextExtFlags != 0 && !clonesActive {
					clonesActive = true
					alist.forkext = attrCmnextCloneID | attrCmnextExtFlags | attrCmnextCloneRefs
				}
				if oAlloc, oShared, fam, refs, ok := ownedOf(string(s.path), h.name, &s.pbuf); ok {
					ts.addFamily(fam, refs, oShared)
					own = oAlloc - oShared
				} else {
					ts.measured = false
				}
			}
		}
		if nlink > 1 {
			ts.addLink(dev, fileid, nlink, own)
		} else {
			ts.ownSum += own
		}
		return true
	})
	putBulkScratch(s)
	if rc == -1 {
		return ""
	}
	return ts.finish(stoppedHere)
}

// HasNewer reports whether path or anything below it has ModTime > since.
//
//ergo:host
//ergo:wait none
func HasNewer(path string, since int, filesOnly bool) int {
	var st syscall.Stat_t
	if syscall.Lstat(path, &st) != nil {
		return 0
	}
	kind := st.Mode & syscall.S_IFMT
	if kind != syscall.S_IFDIR {
		if filesOnly && kind == syscall.S_IFREG && st.Mtimespec.Sec > int64(since) {
			return 1
		}
		return 0
	}
	alist := attrlist{
		count:  5,
		common: attrCmnReturnedAttrs | attrCmnError | attrCmnName | attrCmnObjtype | attrCmnModtime,
	}
	s := getBulkScratch()
	rc := walkTree([]string{path}, nil, &alist, 0, s, nil, nil, func(h bulkRec) bool {
		if h.entryErr != 0 {
			if h.entryErr != uint32(syscall.ENOENT) {
				p := joinPath(string(s.path), h.name)
				var est syscall.Stat_t
				if syscall.Lstat(p, &est) == nil {
					ek := est.Mode & syscall.S_IFMT
					if ek == syscall.S_IFDIR {
						s.arena = append(s.arena, h.name...)
						s.arena = append(s.arena, 0)
					} else if (!filesOnly || ek == syscall.S_IFREG) && est.Mtimespec.Sec > int64(since) {
						return false
					}
				}
			}
			return true
		}
		if h.retCmn&(attrCmnObjtype|attrCmnModtime) == attrCmnObjtype|attrCmnModtime {
			objtype := le.Uint32(h.rec[h.off:])
			modSec := int64(le.Uint64(h.rec[h.off+4:]))
			if objtype == vDir {
				s.arena = append(s.arena, h.name...)
				s.arena = append(s.arena, 0)
			} else if (!filesOnly || objtype == vReg) && modSec > int64(since) {
				return false
			}
		}
		return true
	})
	putBulkScratch(s)
	if rc == -1 {
		return -1
	}
	if rc == 2 {
		return 1
	}
	return 0
}

// DirOwned lists regular files of dir with modtime, allocated and own bytes.
//
//ergo:host
//ergo:wait none
func DirOwned(dir string, exclusive bool) string {
	var wantFork uint32
	var opts uintptr
	if exclusive {
		wantFork = attrCmnextExtFlags
		opts = fsoptAttrCmnExtended | fsoptPackInvalAttrs
	}
	alist := attrlist{
		count:   5,
		common:  attrCmnReturnedAttrs | attrCmnError | attrCmnName | attrCmnObjtype | attrCmnModtime,
		file:    attrFileTotalsize | attrFileAllocsize,
		forkext: wantFork,
	}
	fd := openDirFD(-1, dir, nil)
	if fd < 0 {
		return "N"
	}
	s := getBulkScratch()
	var hdr [27]byte
	out := make([]byte, 5, 256)
	out[0] = 'O'
	var total uint32
	rc := walkBulkFD(fd, &alist, s.buf, opts, func(h bulkRec) bool {
		if h.entryErr != 0 || h.retCmn&(attrCmnObjtype|attrCmnModtime) != attrCmnObjtype|attrCmnModtime {
			return true
		}
		if le.Uint32(h.rec[h.off:]) != vReg || h.retFile&(attrFileTotalsize|attrFileAllocsize) != attrFileTotalsize|attrFileAllocsize {
			return true
		}
		modSec := int64(le.Uint64(h.rec[h.off+4:]))
		tot := int64(le.Uint64(h.rec[h.off+20:]))
		alloc := int64(le.Uint64(h.rec[h.off+28:]))
		var extFlags uint64
		if h.retFork&attrCmnextExtFlags != 0 {
			extFlags = le.Uint64(h.rec[h.off+36:])
		}
		own := alloc
		measured := byte(1)
		if exclusive && alloc > 0 {
			if h.retFork&attrCmnextExtFlags != 0 && extFlags&efMayShareBlocks == 0 {
			} else if h.retFork&attrCmnextExtFlags != 0 && extFlags&efSharesAllBlocks != 0 {
				own = alloc - usedBytes(tot, alloc)
			} else if oAlloc, oShared, _, _, ok := ownedOf(dir, h.name, &s.pbuf); ok {
				own = oAlloc - oShared
			} else {
				measured = 0
			}
		}
		total++
		le.PutUint64(hdr[0:8], uint64(modSec))
		le.PutUint64(hdr[8:16], uint64(alloc))
		le.PutUint64(hdr[16:24], uint64(own))
		hdr[24] = measured
		le.PutUint16(hdr[25:27], uint16(len(h.name)))
		out = append(out, hdr[:]...)
		out = append(out, h.name...)
		return true
	})
	syscall.Close(fd)
	putBulkScratch(s)
	if rc == -1 {
		return ""
	}
	if rc == 1 {
		return "N"
	}
	le.PutUint32(out[1:5], total)
	return string(out)
}
