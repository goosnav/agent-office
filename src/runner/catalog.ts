import { createHash } from 'node:crypto'
import { join } from 'node:path'
import type { CatalogRoot, CatalogView } from '../core/catalog'
import { type DeskDisk, visibleName } from './disk'

const maxBytes = 128 * 1024
const toolBytes = 32 * 1024
const textFile =
  /^(?:readme|license|changelog|authors|contributors|notice|copying|makefile|dockerfile|.+\.(?:md|mdx|markdown|txt|rst|adoc|org|csv|tsv|json|jsonc|jsonl|xml|toml|ya?ml|ini|properties|html?|css|scss|less|[cm]?[jt]sx?|svelte|vue|pyi?|rb|rs|go|swift|java|kts?|cs|c|cc|cpp|h|hpp|sql|graphql|lua|php|sh|bash|ps1|bat|r|dart|zig))$/i
const keyBlock =
  /-----BEGIN [A-Z0-9 -]*(?:PRIVATE|SECRET) KEY(?: BLOCK)?-----|PuTTY-User-Key-File-\d+:|openssh-key-v1/i
const assignment =
  /(?:^|[^a-z0-9])(?:password|passwd|passphrase|credentials?|authorization|(?:api|private|signing|secret|access)[ _.-]?key|(?:client|api)?[ _.-]?secret|(?:access|refresh|auth|api|session|bearer)?[ _.-]?token)["']?\s*[:=]/i
const credential =
  /\b(?:bearer\s+[\w./+=-]{8,}|basic\s+[A-Za-z\d+/]{12,}={0,2}|(?:AKIA|ASIA)[A-Z0-9]{16}|github_pat_[\w-]{16,}|gh[pousr]_[\w-]{16,}|(?:sk-|glpat-|xox[baprs]-|AIza)[\w-]{16,}|eyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]{8,}|[a-z]{1,20}:\/\/[^/\s@:]{1,200}:[^/\s@]{1,200}@)/i
const unavailable =
  'Choose a regular file or folder in this company. Hidden, private and linked items are excluded.'
const invalidText = 'Choose a UTF-8 text or source file up to 128 KiB without credentials or private keys.'

function location(company: string, root: CatalogRoot, parts: string[]) {
  if (!Array.isArray(parts) || parts.length > 32 || !parts.every(visibleName)) throw Error(unavailable)
  if (root === 'desk' && /^E-\d+$/.test(parts[0])) {
    return [company, 'desks', parts[0], 'files', ...parts.slice(1)]
  }
  if (root === 'library' || root === 'tools') return [company, root, ...parts]
  throw Error(unavailable)
}

/** Also check names separately. This rejects recognizable secrets in otherwise ordinary text files. */
export function checkReference(text: string): string {
  if (
    Buffer.byteLength(text) > maxBytes ||
    !text.isWellFormed() ||
    /[^\P{Cc}\t\r\n]/u.test(text) ||
    keyBlock.test(text) ||
    assignment.test(text) ||
    credential.test(text)
  )
    throw Error(invalidText)
  return text
}

/** All previews, model references and tool fingerprints use the same complete, unmodified text. */
export function readReference(
  disk: DeskDisk,
  companyFolder: string,
  root: CatalogRoot,
  parts: string[],
): string {
  const path = location(companyFolder, root, parts)
  const name = parts.at(-1)
  if (!name || !textFile.test(name)) throw Error(invalidText)
  try {
    return checkReference(disk.read(path, maxBytes))
  } catch {
    throw Error(invalidText)
  }
}

/** Resolve by file type: even a directory named "example.js" must use its own office-tool.js. */
export function readTool(disk: DeskDisk, companyFolder: string, name: string): string {
  try {
    const path = location(companyFolder, 'tools', [name])
    if (!disk.isFile(path)) path.push('office-tool.js')
    else if (!name.endsWith('.js')) throw Error()
    const source = checkReference(disk.read(path, toolBytes))
    if (!source.trim()) throw Error()
    return source
  } catch {
    throw Error('Choose a readable JavaScript tool up to 32 KiB without credentials or private keys.')
  }
}

/** Browse one level on demand. No indexing, Git invocation, module import or evaluation. */
export function catalog(
  disk: DeskDisk,
  companyFolder: string,
  root: CatalogRoot,
  parts: string[],
): CatalogView {
  try {
    const path = location(companyFolder, root, parts)
    const absolute = join(disk.folder(companyFolder), ...path.slice(1))
    if (parts.length > (root === 'desk' ? 1 : 0) && disk.isFile(path)) {
      return { path: absolute, entries: [], text: readReference(disk, companyFolder, root, parts) }
    }
    const listing = disk.list(path)
    if (root === 'tools' && !parts.length) {
      for (const entry of listing.entries) {
        if (entry.kind === 'file' && !entry.name.endsWith('.js')) continue
        try {
          const text = readTool(disk, companyFolder, entry.name)
          entry.digest = createHash('sha256').update(text, 'utf8').digest('hex')
        } catch {
          // A directory without an eligible tool remains available for browsing.
        }
      }
    }
    return { path: absolute, ...listing }
  } catch (error) {
    return {
      entries: [],
      error: error instanceof Error && error.message === invalidText ? invalidText : unavailable,
    }
  }
}
