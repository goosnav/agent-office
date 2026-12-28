import { bytes } from './context'
import { notePart, privateContent } from './portable'
import { addFile, check, file } from './records'
import type { Artifact, Company, Job } from './types'

// One flat basename inside an explicitly downloaded archive. No path from a
// model is ever passed to a file operation. Keep code inert at the desk.
const extensions = /\.(?:txt|md|csv|tsv|json|jsonl|yaml|yml|toml|xml|html|css|js|mjs|ts|tsx|jsx|py|sql)$/i
export function validTaskFile(name: string) {
  return name.length <= 64 && notePart(name) && !name.includes('..') && extensions.test(name)
}

export function validTaskBody(body: string) {
  return (
    !!body.trim() &&
    body.isWellFormed() &&
    !/[^\P{Cc}\t\r\n]/u.test(body) &&
    bytes(body) <= 96 * 1024 &&
    !privateContent(body)
  )
}

export function taskFileName(name: string) {
  check(validTaskFile(name), 'Choose a simple text or source filename, without folders.')
  return `output-${name}${/\.(?:md|txt)$/i.test(name) ? '' : '.txt'}`
}

// Reserve unquoted names for built-ins. A pre-existing custom script with
// the same name can still be called with its quoted form.
export function isTaskFileCommand(text: string) {
  return /^@tools\/(?:save|append)(?:\s|$)/.test(text.trimStart())
}

// Compact models also return a single JSON string or bare word on the command line.
// Normalize only an entire, unambiguous command at the provider boundary.
// The journal and replay still use the original multiline file protocol.
export function normalizeFileCommand(text: string) {
  const m = /^(@tools\/(?:save|append)) +([^\s"]+) +("[^\r\n]*"|[\p{L}\p{N}][\p{L}\p{N}._-]{0,127})$/u.exec(
    text.trim(),
  )
  if (!m || !validTaskFile(m[2])) return text
  let body: unknown
  try {
    body = m[3].startsWith('"') ? JSON.parse(m[3]) : m[3]
  } catch {
    // Keep malformed requests on the existing file correction path.
    return text
  }
  if (typeof body !== 'string') return text
  check(!privateContent(body), 'Keep credentials out of employee files.')
  return validTaskBody(body) ? `${m[1]} ${m[2]}\n${body}` : text
}

// These problems are safe to describe to the employee on its next bounded
// turn. Credential, integrity and authorization failures remain hard stops.
export class TaskFileProblem extends Error {}

export function latestTaskFiles(c: Pick<Company, 'files'>, j: Pick<Job, 'id' | 'owner' | 'contextBreaks'>) {
  const latest = new Map<string, Artifact>()
  let skip = j.contextBreaks?.at(-1)?.files ?? 0
  for (const f of c.files) {
    if (!f.taskFile || f.work !== j.id) continue
    if (skip > 0) {
      skip--
      continue
    }
    if (f.author === j.owner) latest.set(f.taskFile, f)
  }
  return [...latest.values()]
}

export function taskFileReceipt(f: Artifact) {
  // A fresh turn can read the file or continue from the end. A short
  // quoted tail avoids resending the whole project on every continuation.
  const receipt = {
    saved: f.taskFile,
    bytes: bytes(f.body),
    desk: `files/${f.id}-${f.name}`,
  }
  const full = JSON.stringify({ ...receipt, end: [...f.body].slice(-100).join('') })
  // A cut through an identifier can turn a harmless suffix into a
  // credential-like field that blocks a future company transfer.
  return privateContent(full) ? JSON.stringify(receipt) : full
}

// Called inside the same transition as the usage receipt. Never read back
// a mutable desk copy as the base of an append.
export function saveTaskFile(c: Company, j: Job, response: string, at: number) {
  const text = response.trimStart()
  const header = /^@tools\/(save|append)(?:[ \t]*\r?\n|[ \t]+)([^\r\n]+)\r?\n/.exec(text)
  check(!privateContent(text), 'Keep credentials out of employee files.')
  if (!header) throw new TaskFileProblem('Put the filename on the first line and raw contents below.')
  const name = header[2].trim()
  if (!validTaskFile(name))
    throw new TaskFileProblem('Use a simple text or source filename without folders, such as notes.txt.')
  const copy = taskFileName(name)
  const prior = latestTaskFiles(c, j).find((f) => f.taskFile?.toLowerCase() === name.toLowerCase())
  if (prior && prior.taskFile !== name)
    throw new TaskFileProblem('Match the spelling of the original filename.')
  const append = header[1] === 'append'
  if (append && !prior) throw new TaskFileProblem('Save the file on this assignment before appending.')
  const part = text.slice(header[0].length)
  const body = (append && prior ? file(c, prior.id).body : '') + part
  check(part.trim() && validTaskBody(body), 'Use nonempty UTF-8 text up to 96 KiB without credentials.')
  const f = addFile(c, copy, body, j.owner, at, j.id)
  f.taskFile = name
  return f
}
