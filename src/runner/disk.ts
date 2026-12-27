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
  openSync,
  readdirSync,
  readSync,
  realpathSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { join, resolve } from 'node:path'

const big = { bigint: true } as const
const optional = { bigint: true, throwIfNoEntry: false } as const
const readOnly = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0)
const device = /^(?:con|prn|aux|nul|conin\$|conout\$|com[0-9¹²³]|lpt[0-9¹²³]) *(?:\.|$)/i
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
function plain(file: BigIntStats) {
  ensure(file.isFile() && file.nlink === 1n, 'Use a regular file without links.')
}
function alreadyExists(error: unknown) {
  if ((error as NodeJS.ErrnoException)?.code !== 'EEXIST') throw error
}

/** The companies directory is provisioned by the runner. Only its numbered children are addressable. */
export class DeskDisk {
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

  // Pin each directory by descriptor on Linux. Native Node has no portable
  // openat, so also check the entire named chain before and after use.
  private inside<T>(parts: string[], make: boolean, use: (dir: string, verify: () => void) => T): T {
    if (parts.length) ensure(numbered.test(parts[0]), 'Invalid company folder.')
    parts.forEach(segment)
    const chain = new Map<string, BigIntStats>()
    const handles: number[] = []
    const verify = () => {
      for (const [path, stat] of chain) ensure(same(stat, lstatSync(path, big)))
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

  folder(name: string): string {
    return this.inside([name], false, () => join(this.root, name))
  }

  mkdir(...parts: string[]): void {
    ensure(parts.length, 'A company folder is required.')
    this.inside(parts, true, () => {})
  }

  seed(parts: string[], text: string): void {
    const name = parts.at(-1)
    ensure(
      name && parts.length >= 2 && typeof text === 'string' && text.isWellFormed(),
      'Invalid company file.',
    )
    segment(name)
    this.inside(parts.slice(0, -1), true, (dir, verify) => {
      const path = join(dir, name),
        existing = lstatSync(path, optional)
      if (existing) return plain(existing)
      // Publish complete bytes with create-if-absent semantics. Rename could
      // overwrite a document the owner just created in another application.
      const temp = join(dir, `.${randomUUID()}.tmp`)
      const fd = openSync(temp, 'wx', 0o600)
      const created = fstatSync(fd, big)
      try {
        plain(created)
        writeFileSync(fd, text)
        fsyncSync(fd)
        verify()
        const ready = lstatSync(temp, big)
        ensure(same(created, ready))
        plain(ready)
        try {
          linkSync(temp, path)
        } catch (error) {
          alreadyExists(error)
        }
      } finally {
        closeSync(fd)
        ensure(same(created, lstatSync(temp, big)))
        unlinkSync(temp)
      }
      plain(lstatSync(path, big))
    })
  }

  read(parts: string[], maxBytes: number): string {
    const name = parts.at(-1)
    ensure(
      name && parts.length >= 2 && Number.isSafeInteger(maxBytes) && maxBytes >= 0,
      'Invalid company file or byte limit.',
    )
    segment(name)
    return this.inside(parts.slice(0, -1), false, (dir) => {
      const path = join(dir, name),
        before = lstatSync(path, big)
      plain(before)
      ensure(before.size <= maxBytes, `File exceeds ${maxBytes} bytes.`)
      const unchanged = (stat: BigIntStats) => {
        plain(stat)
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
        return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes.subarray(0, offset))
      } finally {
        closeSync(fd)
      }
    })
  }
}
