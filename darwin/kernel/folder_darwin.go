package kernel

import (
	"bytes"
	"encoding/binary"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"syscall"
	"time"
	"unsafe"
)

const (
	sysGetattrlistbulk = 461
	sysGetattrlistat   = 476

	attrCmnName    = 0x1
	attrCmnDevid   = 0x2
	attrCmnObjtype = 0x8
	attrCmnModtime = 0x400
	attrCmnFlags   = 0x40000
	attrCmnFileid  = 0x02000000
	attrCmnError   = 0x20000000

	attrDirMountstatus = 0x4
	attrDirAllocsize   = 0x8

	attrFileLinkcount     = 0x1
	attrFileDataallocsize = 0x400

	attrCmnextExtFlags = 0x200

	fsoptListSnapshot = 0x40

	// EF_MAY_SHARE_BLOCKS and EF_SHARES_ALL_BLOCKS of <sys/stat.h>: a file with neither shares nothing,
	// and one with both has no private byte.
	mayShareBlocks  = 0x1
	sharesAllBlocks = 0x40
	// UF_COMPRESSED: the kernel gives such a file a private size of its own, which no other flag foretells.
	compressedFile = 0x20

	vnodeFile, vnodeFolder, vnodeLink = 1, 2, 5
)

// What Folder's numbers start with, and the time of a folder without files.
const (
	errnoAt = iota
	filesAt
	allocatedAt
	ownAt
	deviceAt
	measuredAt
	newestAt
	newestFileAt
	namesAt
	tiedAt
	headNumbers

	noTime = -1 << 62
)

// kid is a child by itself, its numbers in the order Folder gives them.
type kid struct {
	name    string
	numbers [11]int
}

// reader is what one reading works in; a walk of many folders uses it again.
type reader struct {
	buf  [64 << 10]byte
	kids []kid
	tied []kid
	// kids by name.
	named []*kid
	// What is summed so far, and how many clones were met.
	head   [headNumbers]int
	clones int
}

var readers = sync.Pool{New: func() any { return new(reader) }}

// clonesAbout is that the last folder read held clones. Counting a clone's family costs the kernel half
// as much again for every file of the folder, so it is asked only where clones are.
var clonesAbout atomic.Bool

// snapshots is the volume last asked for its snapshots, when, and whether it has one.
var snapshots struct {
	sync.Mutex
	volume int32
	asked  time.Time
	has    bool
}

// snapshotAge is how long a volume's answer holds: a process may outlive many snapshots.
const snapshotAge = time.Second

// hasSnapshot is whether the volume of fd has a snapshot, or does not say. The blocks a snapshot keeps
// are not a file's own, and no flag of the file tells: each must then be asked for its private size.
func hasSnapshot(fd int) bool {
	var s syscall.Statfs_t
	if syscall.Fstatfs(fd, &s) != nil {
		return true
	}
	snapshots.Lock()
	defer snapshots.Unlock()
	if snapshots.volume == s.Fsid.Val[0] && time.Since(snapshots.asked) < snapshotAge {
		return snapshots.has
	}
	has := true
	mounted := unsafe.Slice((*byte)(unsafe.Pointer(&s.Mntonname)), len(s.Mntonname))
	if root, err := syscall.Open(string(mounted[:bytes.IndexByte(mounted, 0)]), syscall.O_RDONLY|syscall.O_CLOEXEC, 0); err == nil {
		list := attrlist{count: 5, common: attrCmnReturnedAttrs | attrCmnName}
		var buf [1024]byte
		n, _, e := syscall.Syscall6(sysGetattrlistbulk, uintptr(root), uintptr(unsafe.Pointer(&list)), uintptr(unsafe.Pointer(&buf)), uintptr(len(buf)), fsoptListSnapshot, 0)
		has = n != 0 && e != syscall.ENOTSUP
		syscall.Close(root)
	}
	snapshots.volume, snapshots.asked, snapshots.has = s.Fsid.Val[0], time.Now(), has
	return has
}

// Folder reads the folder at path once. Its plain files (one link, no clone family, a name that is not
// in watch and starts with none of prefixes) are summed and not named. The answer is i64 numbers, which
// darwin.FolderOf reads: errno; of the plain files their count, allocated bytes, the bytes no other file
// shares and the device; whether every one of them said what it shares (1 or 0); the last change, in Unix
// seconds, of a child that is no folder and of a regular file; how many children have a name here, and how
// many files that are not plain have none. Then eleven for each of those and, last, the names in order:
//
//	kind (0 file, 1 folder, 2 link, 3 other), allocated, changed, links, device, inode, allocated of all
//	forks, shared, whether it said what it shares, family, files in the family
//
//ergo:host
//ergo:wait none
func Folder(path string, watch []string, prefixes []string) string {
	fd, err := syscall.Open(path, syscall.O_RDONLY|syscall.O_DIRECTORY|syscall.O_CLOEXEC, 0)
	if err != nil {
		return answer([]int{errnoOf(err)}, nil, nil)
	}
	defer syscall.Close(fd)
	r := readers.Get().(*reader)
	defer readers.Put(r)
	again, errno := r.read(path, fd, watch, prefixes, clonesAbout.Load())
	if again {
		if _, err := syscall.Seek(fd, 0, 0); err != nil {
			return answer([]int{errnoOf(err)}, nil, nil)
		}
		_, errno = r.read(path, fd, watch, prefixes, true)
	}
	if errno != 0 {
		return answer([]int{errno}, nil, nil)
	}
	if r.head[filesAt] > 0 || len(r.tied) > 0 {
		clonesAbout.Store(r.clones > 0)
	}
	for i := range r.kids {
		r.named = append(r.named, &r.kids[i])
	}
	slices.SortFunc(r.named, func(a, b *kid) int { return strings.Compare(a.name, b.name) })
	r.head[namesAt], r.head[tiedAt] = len(r.kids), len(r.tied)
	return answer(r.head[:], r.named, r.tied)
}

// answer is the numbers, each little-endian in 8 bytes as this machine holds them, and then the names,
// each ended by a NUL.
func answer(head []int, kids []*kid, tied []kid) string {
	size := 8*len(head) + int(unsafe.Sizeof(kid{}.numbers))*(len(kids)+len(tied))
	for _, k := range kids {
		size += len(k.name) + 1
	}
	out := make([]byte, 0, size)
	add := func(numbers []int) {
		out = append(out, unsafe.Slice((*byte)(unsafe.Pointer(&numbers[0])), 8*len(numbers))...)
	}
	add(head)
	for _, k := range kids {
		add(k.numbers[:])
	}
	for i := range tied {
		add(tied[i].numbers[:])
	}
	for _, k := range kids {
		out = append(append(out, k.name...), 0)
	}
	return unsafe.String(unsafe.SliceData(out), len(out))
}

func errnoOf(err error) int {
	if e, ok := err.(syscall.Errno); ok {
		return int(e)
	}
	return int(syscall.EIO)
}

// read fills r from the start of fd. again is that it met a clone and had not asked for families.
func (r *reader) read(path string, fd int, watch, prefixes []string, families bool) (again bool, errno int) {
	clear(r.kids)
	r.kids, r.tied, r.named, r.clones = r.kids[:0], r.tied[:0], r.named[:0], 0
	r.head = [headNumbers]int{measuredAt: 1, newestAt: noTime, newestFileAt: noTime}
	list := attrlist{
		count:   5,
		common:  attrCmnReturnedAttrs | attrCmnError | wantCommon,
		dir:     wantDir,
		file:    wantFile,
		forkext: attrCmnextCloneID | attrCmnextExtFlags,
	}
	if families {
		list.forkext |= attrCmnextCloneRefs
	}
	if hasSnapshot(fd) {
		list.forkext |= attrCmnextPrivate
	}
	for {
		n, _, e := syscall.Syscall6(sysGetattrlistbulk, uintptr(fd), uintptr(unsafe.Pointer(&list)), uintptr(unsafe.Pointer(&r.buf)), uintptr(len(r.buf)), fsoptAttrCmnExtended, 0)
		if e == syscall.EINTR {
			continue
		}
		if e != 0 {
			return false, int(e)
		}
		if n == 0 {
			return false, 0
		}
		rest := r.buf[:]
		for range int(n) {
			size := int(binary.LittleEndian.Uint32(rest))
			if size < 24 || size > len(rest) {
				return false, int(syscall.EIO)
			}
			r.child(path, fd, rest[:size], watch, prefixes)
			if r.clones > 0 && !families {
				return true, 0
			}
			rest = rest[size:]
		}
	}
}

const (
	wantCommon = attrCmnName | attrCmnDevid | attrCmnObjtype | attrCmnModtime | attrCmnFlags | attrCmnFileid
	wantDir    = attrDirMountstatus | attrDirAllocsize
	wantFile   = attrFileLinkcount | attrFileTotalsize | attrFileAllocsize | attrFileDataallocsize
	wantLink   = attrFileLinkcount | attrFileDataallocsize
)

// child adds one record of getattrlistbulk to r: u32 length, five u32 of the attributes returned, then
// each of those in the order of its bit.
func (r *reader) child(path string, fd int, rec []byte, watch, prefixes []string) {
	common, dir := binary.LittleEndian.Uint32(rec[4:]), binary.LittleEndian.Uint32(rec[12:])
	file, ext := binary.LittleEndian.Uint32(rec[16:]), binary.LittleEndian.Uint32(rec[20:])
	at := 24
	u32 := func(returned uint32) uint32 {
		if returned == 0 {
			return 0
		}
		at += 4
		return binary.LittleEndian.Uint32(rec[at-4:])
	}
	u64 := func(returned uint32) int {
		if returned == 0 {
			return 0
		}
		at += 8
		return int(binary.LittleEndian.Uint64(rec[at-8:]))
	}
	failed := u32(common & attrCmnError)
	from := at // the name lies as far from here as its reference says
	from += int(int32(u32(attrCmnName)))
	name := rec[from:][:u32(attrCmnName)]
	if i := bytes.IndexByte(name, 0); i >= 0 {
		name = name[:i]
	}
	device, kind := int(int32(u32(common&attrCmnDevid))), u32(common&attrCmnObjtype)
	changed := u64(common & attrCmnModtime)
	u64(common & attrCmnModtime) // its nanoseconds
	compressed := u32(common&attrCmnFlags)&compressedFile != 0
	inode := u64(common & attrCmnFileid)
	mount, allocated := u32(dir&attrDirMountstatus), u64(dir&attrDirAllocsize)
	links := int(u32(file & attrFileLinkcount))
	length, forks := u64(file&attrFileTotalsize), u64(file&attrFileAllocsize)
	allocated += u64(file & attrFileDataallocsize)
	private := u64(ext & attrCmnextPrivate)
	family, flags, refs := u64(ext&attrCmnextCloneID), u64(ext&attrCmnextExtFlags), int(u32(ext&attrCmnextCloneRefs))

	// What the record leaves out (an error, a mount point, a file system without the attribute) lstat says.
	whole := failed == 0 && common&wantCommon == wantCommon
	switch kind {
	case vnodeFile:
		whole = whole && file&wantFile == wantFile
	case vnodeFolder:
		whole = whole && dir&wantDir == wantDir && mount == 0
	case vnodeLink:
		whole = whole && file&wantLink == wantLink
	default:
		whole = false
	}
	if !whole {
		var s syscall.Stat_t
		if syscall.Lstat(path+"/"+string(name), &s) != nil {
			return // gone since
		}
		device, inode, links, changed, allocated = int(s.Dev), int(s.Ino), int(s.Nlink), int(s.Mtimespec.Sec), int(s.Blocks)*512
		kind = map[uint16]uint32{syscall.S_IFREG: vnodeFile, syscall.S_IFDIR: vnodeFolder, syscall.S_IFLNK: vnodeLink}[s.Mode&syscall.S_IFMT]
	}
	if kind != vnodeFolder {
		r.head[newestAt] = max(r.head[newestAt], changed)
		if kind == vnodeFile {
			r.head[newestFileAt] = max(r.head[newestFileAt], changed)
		}
		if r.head[filesAt] == 0 {
			r.head[deviceAt] = device
		}
	}
	owned, shared, measured := allocated, 0, 1
	if kind == vnodeFile && allocated > 0 {
		if whole {
			owned = forks
		}
		if ext&attrCmnextExtFlags == 0 {
			measured = 0
		}
		if flags&mayShareBlocks != 0 {
			r.clones++
		}
		if asked := ext&attrCmnextPrivate != 0; asked || compressed || flags&mayShareBlocks != 0 {
			if !asked && flags&sharesAllBlocks == 0 {
				private = privateOf(fd, name)
			}
			// What is allocated past the length goes with the file, as in darwin.OwnedOf.
			if used := min((length+4095)/4096*4096, owned); private < 0 {
				measured = 0
			} else if used > private {
				shared = used - private
			}
		}
	}
	k := kid{numbers: [...]int{kindOf(kind), allocated, changed, links, device, inode, owned, shared, measured, family, max(refs, 1)}}
	switch {
	case !whole || kind == vnodeFolder || r.head[deviceAt] != device || watched(name, watch, prefixes):
		k.name = string(name)
		r.kids = append(r.kids, k)
	case links > 1 || refs > 1:
		r.tied = append(r.tied, k)
	default:
		r.head[filesAt]++
		r.head[allocatedAt] += allocated
		r.head[ownAt] += owned - shared
		r.head[measuredAt] = min(r.head[measuredAt], measured)
	}
}

func watched(name []byte, watch, prefixes []string) bool {
	for _, w := range watch {
		if string(name) == w {
			return true
		}
	}
	for _, p := range prefixes {
		if len(name) >= len(p) && string(name[:len(p)]) == p {
			return true
		}
	}
	return false
}

func kindOf(vnode uint32) int {
	switch vnode {
	case vnodeFile:
		return 0
	case vnodeFolder:
		return 1
	case vnodeLink:
		return 2
	}
	return 3
}

// privateOf is the bytes of the file name in the folder fd that no other file shares, or -1 when the
// kernel does not say.
func privateOf(fd int, name []byte) int {
	var path [1024]byte
	if len(name) >= len(path) {
		return -1
	}
	copy(path[:], name)
	list := attrlist{count: 5, common: attrCmnReturnedAttrs, forkext: attrCmnextPrivate}
	var buf [64]byte
	_, _, e := syscall.Syscall6(sysGetattrlistat, uintptr(fd), uintptr(unsafe.Pointer(&path)), uintptr(unsafe.Pointer(&list)),
		uintptr(unsafe.Pointer(&buf)), uintptr(len(buf)), fsoptAttrCmnExtended|fsoptNofollow)
	if e != 0 || binary.LittleEndian.Uint32(buf[20:])&attrCmnextPrivate == 0 {
		return -1
	}
	return int(binary.LittleEndian.Uint64(buf[24:]))
}
