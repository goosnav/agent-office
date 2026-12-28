import { randomUUID } from 'node:crypto'
import {
  type BigIntStats,
  closeSync,
  constants,
  fstatSync,
  fsyncSync,
  linkSync,
  lstatSync,
  mkdirSync,
  opendirSync,
  openSync,
  readdirSync,
  readSync,
  realpathSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { join, resolve } from 'node:path'
import type { CatalogEntry } from '../core/catalog'
import { device, privateName } from '../core/portable.ts'

const big = { bigint: true } as const
const optional = { bigint: true, throwIfNoEntry: false } as const
const readOnly = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0)
const numbered = /^company-(00[1-9]|0[1-9]\d|[1-9]\d{2,})$/

function ensure(ok: unknown, message = 'Company folder or file changed. Check for links.'): asserts ok {
  if (!ok) throw Error(message)
}
function segment(name: string) {
  ensure(
    typeof name === 'string' &&
      name &&
      name.isWellFormed() &&
      Buffer.byteLength(name) <= 255 &&
      !/[<>:"/\\|?*\p{Cc}]/u.test(name) &&
      !/[. ]$/.test(name) &&
      !device.test(name),
    'Invalid company path segment.',
  )
}
function same(a: BigIntStats, b: BigIntStats) {
  return a.dev === b.dev && a.ino === b.ino && a.birthtimeNs === b.birthtimeNs
}
function repository(dir: string) {
  return (
    lstatSync(join(dir, '.git'), optional) ||
    lstatSync(join(dir, '.hg'), optional) ||
    lstatSync(join(dir, '.svn'), optional) ||
    (lstatSync(join(dir, 'HEAD'), optional) && lstatSync(join(dir, 'objects'), optional))
  )
}
function alreadyExists(error: unknown) {
  if ((error as NodeJS.ErrnoException)?.code !== 'EEXIST') throw error
}

// Private workspace markers are accessible only by their dedicated runner
// routines. Filter both names supplied by callers and names returned by disk.
export function visibleName(name: string) {
  try {
    segment(name)
  } catch {
    return false
  }
  return !/^[. $]|[\p{Cf}\uFFFD]/u.test(name) && !privateName(name)
}

/** The companies directory is provisioned by the runner. Only its numbered children are addressable. */
export class DeskDisk {
  static numbered(name: string) {
    return numbered.test(name)
  }
  private readonly root: string
  private readonly anchors = new Map<string, BigIntStats>()
  private last = 0n

  constructor(root: string) {
    const original = lstatSync(resolve(root), big)
    ensure(original.isDirectory())
    this.root = realpathSync.native(root)
    ensure(same(original, lstatSync(this.root, big)))
    this.anchors.set(this.root, original)
  }

  private plain(file: BigIntStats) {
    ensure(
      file.isFile() && file.nlink === 1n && file.dev === this.anchors.get(this.root)?.dev,
      'Use a regular file without links on the company drive.',
    )
  }

  // Pin each directory by descriptor on Linux. Native Node has no portable
  // openat, so also check the entire named chain before and after use.
  private inside<T>(
    parts: string[],
    make: boolean,
    use: (dir: string, verify: () => void) => T,
    isolated = false,
  ): T {
    if (parts.length) ensure(numbered.test(parts[0]), 'Invalid company folder.')
    parts.forEach(segment)
    const chain = new Map<string, BigIntStats>()
    const handles: number[] = []
    const verify = () => {
      for (const [path, stat] of chain) {
        ensure(same(stat, lstatSync(path, big)))
        if (isolated && path !== this.root) ensure(!repository(path), 'Cannot transfer a repository.')
      }
    }
    let path = this.root,
      dir = path
    try {
      for (let i = 0; i <= parts.length; i++) {
        if (i) {
          path = join(path, parts[i - 1])
          dir = join(dir, parts[i - 1])
        }
        if (make && i > 1 && !lstatSync(dir, optional)) {
          verify()
          try {
            mkdirSync(dir, { mode: 0o700 })
          } catch (error) {
            alreadyExists(error)
          }
        }
        const stat = lstatSync(dir, big)
        ensure(stat.isDirectory() && stat.dev === this.anchors.get(this.root)?.dev)
        const prior = this.anchors.get(path)
        if (prior) ensure(same(prior, stat))
        if (process.platform === 'linux') {
          const fd = openSync(dir, readOnly | constants.O_DIRECTORY)
          handles.push(fd)
          ensure(same(stat, fstatSync(fd, big)))
          dir = `/proc/self/fd/${fd}`
        } else ensure(realpathSync.native(path).normalize() === path.normalize())
        chain.set(path, stat)
        if (i === 1) this.anchors.set(path, stat)
      }
      verify()
      const value = use(dir, verify)
      verify()
      return value
    } finally {
      for (const fd of handles) closeSync(fd)
    }
  }

  // Existing company records retain their numbers even when the folder moved.
  reserve(name: string): void {
    segment(name)
    const match = numbered.exec(name)
    ensure(match, 'Invalid company folder.')
    const index = BigInt(match[1])
    if (index > this.last) this.last = index
  }

  allocate() {
    const name = this.inside([], false, (dir, verify) => {
      for (const entry of readdirSync(dir)) {
        const match = /^company-(\d+)$/i.exec(entry)
        if (match && BigInt(match[1]) > this.last) this.last = BigInt(match[1])
      }
      for (;;) {
        const next = `company-${String(++this.last).padStart(3, '0')}`
        segment(next)
        verify()
        try {
          mkdirSync(join(dir, next), { mode: 0o700 })
          return next
        } catch (error) {
          alreadyExists(error)
        }
      }
    })
    this.folder(name)
    return name
  }

  libraryFolder(name: string, relative: string): string {
    const parts = relative === '' ? [] : relative.split('/')
    ensure(parts.length <= 32 && parts.every(visibleName), 'Choose a visible Library folder.')
    const path = [name, 'library', ...parts]
    return this.inside(path, false, () => join(this.root, ...path))
  }

  folder(name: string): string {
    return this.inside([name], false, () => join(this.root, name))
  }

  mkdir(...parts: string[]): void {
    ensure(parts.length, 'A company folder is required.')
    this.inside(parts, true, () => {})
  }

  // Check each parent for repository markers before creating a starter directory.
  seedLibraryFolder(name: string, child: string): void {
    ensure(visibleName(child))
    this.inside([name, 'library', child], true, () => {}, true)
  }

  stamp(parts: string[]) {
    ensure(parts.length === 3 && parts[1] === 'library' && parts.every(visibleName))
    return this.inside(parts, false, (dir) => {
      const stat = lstatSync(`${dir}/.`, big)
      return [stat.dev, stat.ino, stat.birthtimeNs].join('-')
    })
  }

  isFile(parts: string[]): boolean {
    const name = parts.at(-1)
    ensure(name && parts.length >= 2 && parts.length <= 36 && parts.every(visibleName))
    return this.inside(parts.slice(0, -1), false, (dir) => {
      const stat = lstatSync(join(dir, name), big)
      if (stat.isDirectory()) return false
      this.plain(stat)
      return true
    })
  }

  /** One level per request. Bound work even when most children are excluded. */
  list(
    parts: string[],
    include: (name: string) => boolean = () => true,
    limit = 256,
    mode: 'catalog' | 'portable' | 'reference' = 'catalog',
  ): { entries: CatalogEntry[]; more: boolean } {
    const portable = mode === 'portable'
    ensure(parts.length >= 2 && parts.length <= 36 && parts.every(visibleName))
    ensure(
      Number.isInteger(limit) && limit > 0 && limit <= (portable ? 512 : 256),
      'Invalid folder listing limit.',
    )
    return this.inside(parts, false, (dir) => {
      const entries: CatalogEntry[] = []
      if (portable && repository(dir)) return { entries, more: false }
      const cursor = opendirSync(dir)
      // Working desk projections are regenerated from the journal on import.
      // Do not let old results crowd user notes out of searches or exports.
      const desk = portable && parts.length === 4 && parts[1] === 'desks' && parts[3] === 'files'
      let more = false,
        visited = 0,
        scanned = 0
      try {
        for (let child = cursor.readSync(); child; child = cursor.readSync()) {
          const projection = desk && /^[FM]-\d+-/.test(child.name)
          if (++scanned > 65536 || (!projection && ++visited > 2048)) {
            more = true
            break
          }
          const name = child.name
          if (!visibleName(name) || !include(name)) continue
          let entry: CatalogEntry
          try {
            const path = join(dir, name)
            const stat = lstatSync(path, big)
            if (stat.isDirectory()) {
              // Linked worktrees have a regular .git marker. Never open it,
              // traverse the metadata directory or run a repository command.
              // Reference lookups may read working trees. Skip opening each
              // directory to classify it. Actual traversal still checks the chain.
              ensure(stat.dev === this.anchors.get(this.root)?.dev)
              const repo =
                mode !== 'reference' &&
                this.inside([...parts, name], false, (childDir) => {
                  const marker = lstatSync(join(childDir, '.git'), optional)
                  return (
                    marker &&
                    marker.dev === stat.dev &&
                    (marker.isDirectory() || (marker.isFile() && marker.nlink === 1n))
                  )
                })
              ensure(same(stat, lstatSync(path, big)))
              entry = { name, kind: repo ? 'repository' : 'folder' }
            } else {
              this.plain(stat)
              entry = { name, kind: 'file', size: Number(stat.size) }
            }
          } catch {
            continue
          } // A removed, linked or unreadable child is not a reference.
          if (entries.length === limit) {
            more = true
            break
          }
          entries.push(entry)
        }
      } finally {
        cursor.closeSync()
      }
      entries.sort(
        (a, b) =>
          Number(a.kind === 'file') - Number(b.kind === 'file') ||
          a.name.localeCompare(b.name, 'en', { numeric: true }),
      )
      return { entries, more }
    })
  }

  seed(parts: string[], text: string, expectedLibrary?: string, exclusive = false): void {
    const name = parts.at(-1)
    ensure(
      name && parts.length >= 2 && typeof text === 'string' && text.isWellFormed(),
      'Invalid company file.',
    )
    segment(name)
    this.inside(
      parts.slice(0, -1),
      true,
      (dir, verify) => {
        if (expectedLibrary)
          ensure(this.stamp(parts.slice(0, 3)) === expectedLibrary, 'Library folder changed.')
        const path = join(dir, name),
          existing = lstatSync(path, optional)
        ensure(!exclusive || !existing, 'An imported file already exists.')
        if (existing) return this.plain(existing)
        // Publish complete bytes with create-if-absent semantics. Rename could
        // overwrite a document the owner just created in another application.
        const temp = join(dir, `.${randomUUID()}.tmp`)
        const fd = openSync(temp, 'wx', 0o600)
        const created = fstatSync(fd, big)
        try {
          this.plain(created)
          writeFileSync(fd, text)
          fsyncSync(fd)
          verify()
          const ready = lstatSync(temp, big)
          ensure(same(created, ready))
          this.plain(ready)
          try {
            linkSync(temp, path)
          } catch (error) {
            if (exclusive) throw error
            alreadyExists(error)
          }
        } finally {
          closeSync(fd)
          ensure(same(created, lstatSync(temp, big)))
          unlinkSync(temp)
        }
        this.plain(lstatSync(path, big))
      },
      exclusive,
    )
  }

  read(parts: string[], maxBytes: number, portable = false): string {
    return this.readStamped(parts, maxBytes, portable).body
  }

  readStamped(parts: string[], maxBytes: number, portable = false) {
    const { bytes, modified } = this.readFile(parts, maxBytes, portable)
    const body = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
    return { body, modified }
  }

  readBytes(parts: string[], maxBytes: number, portable = false): Buffer {
    return this.readFile(parts, maxBytes, portable).bytes
  }

  private readFile(parts: string[], maxBytes: number, portable: boolean) {
    const name = parts.at(-1)
    ensure(
      name && parts.length >= 2 && Number.isSafeInteger(maxBytes) && maxBytes >= 0,
      'Invalid company file or byte limit.',
    )
    segment(name)
    return this.inside(
      parts.slice(0, -1),
      false,
      (dir) => {
        const path = join(dir, name),
          before = lstatSync(path, big)
        this.plain(before)
        ensure(before.size <= maxBytes, `File exceeds ${maxBytes} bytes.`)
        const unchanged = (stat: BigIntStats) => {
          this.plain(stat)
          ensure(
            same(before, stat) &&
              before.size === stat.size &&
              before.mtimeNs === stat.mtimeNs &&
              before.ctimeNs === stat.ctimeNs,
          )
        }
        const fd = openSync(path, readOnly)
        try {
          unchanged(fstatSync(fd, big))
          const bytes = Buffer.alloc(Number(before.size) + 1)
          let offset = 0
          while (offset < bytes.length) {
            const n = readSync(fd, bytes, offset, bytes.length - offset, null)
            if (!n) break
            offset += n
          }
          ensure(offset === Number(before.size))
          unchanged(fstatSync(fd, big))
          unchanged(lstatSync(path, big))
          // The timestamp belongs to these exact bytes, even if an editor replaces the path next.
          return { bytes: bytes.subarray(0, offset), modified: Number(before.mtimeMs) }
        } finally {
          closeSync(fd)
        }
      },
      portable,
    )
  }
}
