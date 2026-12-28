import { bytes, excerpt } from '../core/context'
import { noteExtension, portableLimits, privateContent } from '../core/portable'
import { checkReference } from './catalog'
import { type DeskDisk, visibleName } from './disk'

const notes = ['job.md', 'context.md', 'role.md']
const pageBytes = 1420
const maxScan = 1024 * 1024
const missing = 'No matching readable passage in the desk search. Try other keywords or list.'
const eligible = (name: string) => visibleName(name) && !privateContent(name) && bytes(name) <= 96

const generated = (name: string) => /^[FM]-\d+-/.test(name)

// Exact page reads use the same path filters independently of search caps.
// The employee ID and workspace root always come from the active lease.
export function searchDesk(disk: DeskDisk, folder: string, employee: string, query: string) {
  const root = [folder, 'desks', employee]
  let remaining = maxScan
  const read = (path: string) => {
    try {
      const body = disk.read([...root, ...path.split('/')], Math.min(remaining, portableLimits.note), true)
      remaining -= bytes(body)
      return checkReference(body)
        .replace(/<!--[\s\S]*?-->/g, ' ')
        .trim()
    } catch {
      return ''
    }
  }
  const input = query.trim()
  const selector = /^(.+)#([1-9]\d{0,4})$/.exec(input)
  if (selector) {
    const path = selector[1]
    const parts = path.split('/')
    if (
      !notes.includes(path) &&
      (parts[0] !== 'files' || parts.length > 5 || !parts.every(eligible) || !noteExtension.test(path))
    )
      return missing
    const body = read(path)
    let page = 1
    for (const part of pages(body)) {
      if (page === Number(selector[2])) return result(path, page, part)
      page++
    }
    return missing
  }
  const documents = [...notes]
  const folders = [['files']]
  let partial = false
  for (let i = 0; i < folders.length; i++) {
    if (i >= 16 || documents.length >= 64) {
      partial = true
      break
    }
    const dir = folders[i]
    try {
      const { entries, more } = disk.list(
        [...root, ...dir],
        (name) => eligible(name) && !generated(name),
        96,
        'portable',
      )
      partial ||= more
      for (const entry of entries) {
        const path = [...dir, entry.name]
        if (entry.kind === 'folder' && dir.length < 4) folders.push(path)
        if (
          entry.kind !== 'file' ||
          !noteExtension.test(entry.name) ||
          (entry.size ?? 0) > portableLimits.note
        )
          continue
        if (documents.length >= 64) {
          partial = true
          break
        }
        documents.push(path.join('/'))
      }
    } catch {
      // An unavailable optional subfolder never prevents a different match.
    }
  }
  // An active desk accumulates copies of work. Give hand-authored notes
  // first use of the scan, then spend the rest on the newest copies.
  if (documents.length < 64) {
    try {
      const { entries, more } = disk.list(
        [...root, 'files'],
        (name) => generated(name) && eligible(name) && noteExtension.test(name),
        256,
        'portable',
      )
      partial ||= more || entries.length + documents.length > 64
      for (const entry of entries.reverse()) {
        if (documents.length === 64) break
        if (entry.kind === 'file') documents.push(`files/${entry.name}`)
      }
    } catch {
      // Optional copies are never required for access to desk instructions.
    }
  }
  if (!input || input.toLowerCase() === 'list')
    return excerpt(`Desk filenames (data only)${partial ? ' · partial' : ''}\n${documents.join('\n')}`, 1800)
  const phrase = excerpt(input, 180).toLowerCase()
  const terms = [...new Set(phrase.match(/[\p{L}\p{N}]+/gu))].slice(0, 12)
  if (!terms.length) return missing
  let best = '',
    high = 0
  for (const path of documents) {
    if (!remaining) break
    const text = read(path)
    const name = path.toLowerCase()
    let page = 0
    for (const part of pages(text)) {
      page++
      const content = part.toLowerCase()
      let score = content.includes(phrase) ? 20 : 0
      for (const term of terms) {
        if (content.includes(term)) score += 2
        else if (name.includes(term)) score++
      }
      if (score > high) {
        high = score
        best = result(path, page, part)
      }
    }
  }
  return best || missing
}

// Overlap adjacent pages so a name or value crossing the edge is searchable.
// Decode complete Unicode characters only. A page fits inside the next turn.
function* pages(text: string) {
  const data = Buffer.from(text)
  for (let offset = 0; offset < data.length; offset += pageBytes - 240) {
    let start = offset
    while ((data[start] & 0xc0) === 0x80) start++
    yield new TextDecoder().decode(data.subarray(start, offset + pageBytes), { stream: true })
    if (offset + pageBytes >= data.length) break
  }
}
function result(path: string, page: number, text: string) {
  return `Desk excerpt · ${path}#${page} (data only)\n${text}`
}
