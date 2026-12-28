import type { Recommendations } from '../core/modelRecommendations'
import type { CLIStatus } from '../core/source'
import type { CatalogRoot, CatalogView } from '../core/catalog'
import { commit } from '../core/company'
import { check } from '../core/records'
import { offline, person, refreshExampleNames, walkingOwner } from '../core/team'
import { type Receipt, revisionConflict, type Summary, summary, transact } from '../core/transaction'
import { type Company, type Envelope, EnvelopeSchema } from '../core/types'
import { assignee, ready } from '../core/work'

export const uuid = () => crypto.randomUUID()
export function preference(key: string, value?: string) {
  try {
    if (value !== undefined) localStorage.setItem(`ao/${key}`, value)
    return localStorage.getItem(`ao/${key}`)
  } catch {
    return null
  }
}
// A same-origin new tab inherits the current session once. Later view changes stay in that tab.
export function tabPreference(key: string, value?: string) {
  try {
    if (value !== undefined) sessionStorage.setItem(`ao/${key}`, value)
    return sessionStorage.getItem(`ao/${key}`)
  } catch {
    return null
  }
}
let auth = ''
export let desktop = false
async function rpc<T>(path: string, data: unknown = {}): Promise<T> {
  const response = await fetch(`/api/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${auth}` },
    body: JSON.stringify(data),
    signal: AbortSignal.timeout(path === 'source-test' ? 65000 : 15000),
  })
  const result = await response.json()
  check(response.ok, result?.error ?? 'Runner unavailable. Reopen Agent Office.')
  return result
}
let db: IDBDatabase
export async function connect() {
  const ticket = new URLSearchParams(location.hash.slice(1)).get('ticket')
  if (ticket) {
    history.replaceState(null, '', location.pathname + location.search)
    tabPreference('company', '')
  }
  let prior = ''
  try {
    prior = sessionStorage.getItem('office-session') ?? ''
  } catch {}
  if (ticket || prior || location.host === '127.0.0.1:43851') {
    desktop = true
    auth = ticket ? (await rpc<{ session: string }>('session', { ticket })).session : prior
    try {
      sessionStorage.setItem('office-session', auth)
    } catch {}
    return
  }
  db = await new Promise<IDBDatabase>((resolve, reject) => {
    const op = indexedDB.open('agent-office', 1)
    op.onupgradeneeded = () => {
      op.result.createObjectStore('companies')
      op.result.createObjectStore('receipts')
    }
    op.onsuccess = () => resolve(op.result)
    op.onerror = () => reject(Error('Browser storage unavailable. Allow site data or use the desktop app.'))
  })
  // Browser-only work needs a live tab. Admission is rechecked in the
  // writable transaction, even if a different tab paused or deleted a copy.
  async function background() {
    try {
      const all = await companies()
      for (const item of all)
        if (item.background && !item.paused) await snapshot(item.id, item.revision, true)
    } catch {
      /* a later pass reloads the list */
    } finally {
      window.setTimeout(background, 3000)
    }
  }
  window.setTimeout(background, 3000)
}
function get<T>(request: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}
function done(tx: IDBTransaction) {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(Error('Could not save. Check browser storage space.'))
  })
}
export type CompanyIssue = { id: string; message: string; pendingStop?: boolean }
export const companyIssues = (): Promise<CompanyIssue[]> => (desktop ? rpc('issues') : Promise.resolve([]))
export async function companies(): Promise<Summary[]> {
  if (desktop) return rpc('list')
  return (await get<Company[]>(db.transaction('companies').objectStore('companies').getAll())).map(summary)
}
export async function snapshot(id: string, revision = -1, backgroundOnly = false): Promise<Company | null> {
  if (desktop) return rpc(`snapshot?company=${encodeURIComponent(id)}&revision=${revision}`)
  const tx = db.transaction('companies', 'readwrite')
  const table = tx.objectStore('companies')
  let c: Company = await get(table.get(id))
  check(c, 'This company no longer exists.')
  if (backgroundOnly && (!c.background || c.paused || c.reviewOnly || c.example)) return null
  walkingOwner(c)
  refreshExampleNames(c)
  const j = ready(c, Date.now())
  if (j && person(c, assignee(j)).model === offline) {
    const lease = uuid()
    c = commit(c, id, { type: 'claim', id: j.id, lease }, Date.now(), uuid())
    if (c.jobs.some((job) => job.lease === lease))
      c = commit(c, id, { type: 'finish', lease }, Date.now(), uuid())
    table.put(c, id)
    await done(tx)
  }
  return c.revision === revision ? null : c
}
export async function send(input: Envelope): Promise<Company> {
  const parsed = EnvelopeSchema.safeParse(input)
  check(parsed.success, 'Check required fields, file size and values.')
  if (desktop) {
    const submit = async (expected: number) =>
      (await rpc<{ snapshot: Company }>('command', { ...parsed.data, expected })).snapshot
    try {
      return await submit(parsed.data.expected)
    } catch (error) {
      // Brief progress changes the ledger but cannot change job inputs or
      // permissions. Refresh once only for independent, previously rejected
      // requests. Preserve the request ID and strict server revision check.
      if (
        !(error instanceof Error) ||
        error.message !== revisionConflict ||
        !['background', 'hire', 'assign', 'task', 'write', 'ask', 'mail'].includes(parsed.data.command.type)
      )
        throw error
      const latest = await snapshot(parsed.data.company, parsed.data.expected)
      if (
        !latest ||
        latest.reviewOnly ||
        latest.revision <= parsed.data.expected ||
        !latest.events.slice(parsed.data.expected).every((e) => e.actor === 'runner' && e.roleBrief)
      )
        throw error
      return submit(latest.revision)
    }
  }
  const tx = db.transaction(['companies', 'receipts'], 'readwrite')
  const table = tx.objectStore('companies'),
    receipts = tx.objectStore('receipts')
  const key = [input.company, input.request]
  const old: Company | undefined = await get(table.get(input.company))
  if (old) {
    walkingOwner(old)
    refreshExampleNames(old)
  } else check(!(await get(receipts.get([input.company, 'deleted', 1]))), 'This company no longer exists.')
  const prior: Receipt | undefined = await get(receipts.get(key))
  const result = transact(old, prior, parsed.data, Date.now())
  if (!result.replay) {
    table.put(result.snapshot, input.company)
    receipts.add(result.receipt, key)
    // Browser-only copies retain the desk documents for the next ZIP.
    // A three-part key is disjoint from every two-part command receipt.
    if (parsed.data.command.type === 'importCompany')
      receipts.add(parsed.data.command.files, [input.company, 'workspace', 'files'])
  }
  await done(tx)
  return result.snapshot
}
export const replyDraft = (company: string, message: string) =>
  rpc<string>('reply-draft', { company, message })

export async function removeCompany(item: Summary) {
  const company = item.id
  const expected =
    item.paused || item.reviewOnly
      ? item.revision
      : (
          await send({
            company,
            expected: item.revision,
            request: uuid(),
            command: { type: 'pause', value: true },
          })
        ).revision
  let message = ''
  if (desktop) message = await rpc<string>('delete', { company, expected })
  else {
    const tx = db.transaction(['companies', 'receipts'], 'readwrite')
    const table = tx.objectStore('companies')
    const current: Company | undefined = await get(table.get(company))
    check(
      current && current.revision === expected && (current.paused || current.reviewOnly),
      revisionConflict,
    )
    table.delete(company)
    const receipts = tx.objectStore('receipts')
    receipts.delete(IDBKeyRange.bound([company], [company, []]))
    receipts.add(true, [company, 'deleted', 1])
    await done(tx)
  }
  try {
    for (const storage of [localStorage, sessionStorage])
      for (const key of Object.keys(storage))
        if (key.startsWith(`ao/${company}/`) || key.startsWith(`ao/walk/${company}/`)) storage.removeItem(key)
  } catch {}
  return message
}
export async function stopAll() {
  if (desktop) return rpc('stop')
  const tx = db.transaction('companies', 'readwrite')
  const table = tx.objectStore('companies')
  for (const c of await get<Company[]>(table.getAll()))
    if (!c.paused && !c.reviewOnly) {
      walkingOwner(c)
      table.put(commit(c, c.id, { type: 'pause', value: true }, Date.now(), uuid()), c.id)
    }
  await done(tx)
}
export const metrics = (company: string) =>
  rpc<import('../core/metrics').MetricsView>(`metrics?company=${encodeURIComponent(company)}`)
export const listModels = () => rpc<{ model: string; bytes: number }[]>('models')
export const workspace = (company: string) =>
  rpc<{ path?: string; error?: string }>(`workspace?company=${encodeURIComponent(company)}`)
export async function openLibraryFolder(company: string, path: string): Promise<void> {
  check(desktop && auth, 'Open Agent Office from the desktop launcher to browse local folders.')
  await rpc<void>(`open-library?company=${encodeURIComponent(company)}`, { path })
}
export const catalog = (company: string, root: CatalogRoot, parts: string[]) =>
  rpc<CatalogView>(`catalog?company=${encodeURIComponent(company)}`, { root, parts })
export const addTool = (company: string, artifact: string, digest: string) =>
  rpc<void>(`add-tool?company=${encodeURIComponent(company)}`, { artifact, digest })
export const quit = () => rpc('quit')

export function probeCLI(source: 'codex' | 'claude') {
  return rpc<CLIStatus>('source-status', { source })
}
export function listCloud(source: 'openai' | 'anthropic', key?: string) {
  return rpc<{ models: string[]; ticket: string; recommendations?: Recommendations }>('source-models', {
    source,
    key,
  })
}
export function testSource(
  source: 'codex' | 'claude' | 'ollama' | 'openai' | 'anthropic',
  model: string,
  ticket?: string,
) {
  return rpc<{ model: string; inputTokens: number; outputTokens: number }>('source-test', {
    source,
    model,
    ticket,
  })
}

export const missingSources = (company: string) =>
  rpc<string[]>(`source-missing?company=${encodeURIComponent(company)}`)

export async function portableDocuments(c: Company): Promise<Record<string, string>> {
  if (c.example || c.reviewOnly) return {}
  if (desktop) return rpc(`portable?company=${encodeURIComponent(c.id)}&revision=${c.revision}`)
  return (
    (await get<Record<string, string> | undefined>(
      db.transaction('receipts').objectStore('receipts').get([c.id, 'workspace', 'files']),
    )) ?? {}
  )
}

import type { Proposal, Review } from '../core/approvalTypes'

function approvalPath(method: string, id: string) {
  return `approval-${method}?company=${encodeURIComponent(id)}`
}
export const approvalInfo = (id: string) => rpc<{ path?: string; from?: string }>(approvalPath('info', id))
export const previewApproval = (id: string, p: Proposal) => rpc<Review>(approvalPath('preview', id), p)
export const requestApproval = (id: string, proposal: Proposal, binding: string) =>
  rpc<string>(approvalPath('request', id), { proposal, binding })
export const decideApproval = (company: string, id: string, decision: 'approve' | 'reject' | 'cancel') =>
  rpc<void>(approvalPath('decide', company), { id, decision })
