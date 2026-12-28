// Take a UTF-8 prefix without turning a cut-off @desk, @guide or @library
// path into a different reference. Only complete paths may request files.
function excerpt(text: string, bytes: number) {
  const buffer = Buffer.from(text)
  if (buffer.length <= bytes) return text
  const marker = '\n[…]'
  const end = bytes - Buffer.byteLength(marker)
  const head = new TextDecoder().decode(buffer.subarray(0, end), { stream: true })
  const at = head.indexOf('@', head.lastIndexOf('\n') + 1)
  return (at === -1 ? head : head.slice(0, at)).trimEnd() + marker
}

// Budget headings and separators too. Short instructions use only what
// they need, then the remaining documents share the available space.
export function deskContext(
  documents: Record<string, string>,
  profile: boolean,
  limit: number,
  optional?: string,
) {
  const notes = { ...documents }
  const keys = Object.keys(notes)
  if (!keys.length) return ''
  const render = () => {
    if (profile) return Object.values(notes).join('\n')
    const rows = keys.map((key) => `## ${key}\n${notes[key]}`).join('\n\n')
    return `Local notes for this task. Existing permissions, output requirements and checked facts take precedence.\n${rows}\n`
  }
  const full = render()
  const excess = Buffer.byteLength(full) - limit
  if (excess <= 0) return full
  if (optional) {
    delete notes[optional]
    return deskContext(notes, profile, limit)
  }
  let remaining = keys.reduce((n, key) => n + Buffer.byteLength(notes[key]), 0) - excess
  if (remaining < 8 * keys.length) return ''
  const order = keys.toSorted((a, b) => Buffer.byteLength(notes[a]) - Buffer.byteLength(notes[b]))
  for (const [i, key] of order.entries()) {
    notes[key] = excerpt(notes[key], Math.floor(remaining / (keys.length - i)))
    remaining -= Buffer.byteLength(notes[key])
  }
  return render()
}
