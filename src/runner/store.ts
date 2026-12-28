import { nativeAllowed } from '../core/nativeTurn'
import { personnelSource } from '../core/personnel'
import { validateLocalResume } from '../core/localResume'
import { validateHistory } from '../core/profileHistory'
import { validateBreaks } from '../core/taskHistory'
import { checkAttention } from '../core/attention'
import { nextReflection } from './reflection'
import { nextContext } from './contextInbox'
import { randomUUID } from 'node:crypto'
import {
  closeSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  renameSync,
  rmdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { isDeepStrictEqual } from 'node:util'
import { EventPayload, eventSlug, EventSource } from '../core/events'
import { admitEvent, verifyEvents } from '../core/eventWork'
import { schedules } from '../core/schedule'
import { validateChecklist } from '../core/checklist'
import { pendingConsult } from '../core/consult'
import { approvalStep } from '../core/approvals'
import type { ApprovalStep } from '../core/approvalTypes'
import { type CatalogRoot, type CatalogView, taskToolName } from '../core/catalog'
import { commit } from '../core/company'
import { check, digest, file } from '../core/records'
import { sourceProblem } from '../core/stockFlow'
import { checkOrganization } from '../core/organization'
import { staffingReview } from '../core/staffing'
import { checkTeam, refreshExampleNames, walkingOwner } from '../core/team'
import { type Receipt, summary, transact } from '../core/transaction'
import { type Company, CompanySchema, type Envelope, type WorkerCommand } from '../core/types'
import { catalog, checkReference, readTool } from './catalog'
import { recall } from './deskRecall'
import { DeskDisk } from './disk'
import { PendingTurn, pendingMessage } from './pendingTurn'
import { Inbox } from './inbox'
import { deliveryPath, destination } from './library'
import { readMetrics } from './metrics'
import { Resources } from './resources'
import { retryAccessChanged } from './task'
import { Approval, deliverReview } from './reviewDelivery'
import { readStock } from './stockSource'
import { type Purpose, Workspace } from './workspace'

const newer = 'A newer version of Agent Office saved this company. Update the app before opening it.'
const damaged =
  'Company data could not be verified. Keep the original file and open a verified backup for review.'
const pendingStop =
  'Work is blocked, but the pause could not be saved. Check disk space and permissions, then retry Stop all before restarting.'
function unavailable(error: unknown) {
  if (error instanceof Error && error.message === newer) return newer
  const code = Number((error as { errcode?: number })?.errcode) & 255
  if (code === 5 || code === 6) return 'Company is locked. Quit the other runner and reopen Agent Office.'
  if (code === 8 || code === 10 || code === 13 || code === 14)
    return 'Company storage unavailable. Check permissions and free disk space, then reopen Agent Office.'
  return damaged
}

// JSON preserves lone surrogates, but SQLite TEXT replaces them. Reject that
// mismatch before staging a folder or saving a receipt that cannot be reopened.
const invalidEvidence = 'File contents must be valid Unicode. Check the source text.'
function validNewEvidence(next: Company, previous?: Company) {
  for (let i = previous?.files.length ?? 0; i < next.files.length; i++)
    if (!next.files[i].body.isWellFormed()) return false
  return true
}

// Verify the snapshot against the independent journal before scheduling work.
// Imports retain old events, but receipts apply only to requests issued here.
function firstLocal(db: DatabaseSync, c: Company) {
  const imported = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='local_origin'").get()
  if (!imported) return c.reviewOnly ? c.revision : 1
  const origin = db.prepare('SELECT seq,request FROM local_origin WHERE k=1').get()
  const seq = Number(origin?.seq)
  check(
    !c.reviewOnly &&
      !c.example &&
      Number.isSafeInteger(seq) &&
      seq > 1 &&
      seq <= c.revision &&
      c.events[seq - 1].request === origin?.request &&
      c.events[seq - 1].actor !== 'runner',
    damaged,
  )
  return seq
}

function load(db: DatabaseSync, id: string): Company {
  const integrity = db.prepare('PRAGMA quick_check').get()
  check(integrity?.quick_check === 'ok', damaged)
  const row = db.prepare('SELECT snapshot FROM state WHERE k=1').get()
  check(row, damaged)
  const c = CompanySchema.parse(JSON.parse(String(row.snapshot)))
  walkingOwner(c)
  checkTeam(c)
  checkOrganization(c)
  check(c.id === id && c.revision === c.events.length && c.revision > 0, damaged)
  let seq = 0
  const local = firstLocal(db, c)
  const expected = new Map<string, number>()
  for (const event of db.prepare('SELECT seq,body FROM events ORDER BY seq').iterate()) {
    const saved = c.events[seq++]
    // Schema parsing can reorder nested fields, including checklist hashes
    // and memo IDs in existing databases. Compare all names, values and
    // array positions while still rejecting malformed or duplicate JSON.
    const body = JSON.parse(String(event.body))
    check(
      saved &&
        event.seq === seq &&
        saved.seq === seq &&
        JSON.stringify(body) === event.body &&
        isDeepStrictEqual(saved, body),
      damaged,
    )
    if (saved.actor !== 'runner' && seq >= local) {
      check(!expected.has(saved.request), damaged)
      expected.set(saved.request, seq)
    }
  }
  check(seq === c.revision, damaged)
  for (const receipt of db.prepare('SELECT id,binding,revision FROM receipts').iterate()) {
    const key = String(receipt.id)
    check(
      expected.get(key) === receipt.revision && /^(v2:)?[a-f0-9]{64}$/.test(String(receipt.binding)),
      damaged,
    )
    expected.delete(key)
  }
  check(!expected.size, damaged)
  const evidence = db.prepare('SELECT body FROM evidence WHERE digest=?')
  for (const f of c.files)
    check(digest(f.body) === f.digest && evidence.get(f.digest)?.body === f.body, damaged)
  validateChecklist(c)
  validateHistory(c)
  checkAttention(c)
  schedules(c, true)
  verifyEvents(c)
  for (const job of c.jobs) {
    if (job.contextBreaks)
      validateBreaks(
        c,
        job,
        c.turns.filter((t) => t.work === job.id),
        c.files.filter((f) => f.work === job.id && f.taskFile),
      )
    if (job.consult) pendingConsult(c, job)
    if (job.localResume) {
      const writer = c.employees.find((e) => e.id === job.owner)
      check(writer?.kind === 'ai', damaged)
      validateLocalResume(
        c,
        job,
        writer,
        c.turns.filter((t) => t.work === job.id),
        c.files.filter((f) => f.work === job.id),
      )
    }
  }
  refreshExampleNames(c)
  return c
}

class Database {
  db: DatabaseSync
  current?: Company
  constructor(
    root: string,
    readonly id: string,
    create = false,
  ) {
    check(/^[a-f0-9-]{36}$/.test(id), 'Invalid company identifier.')
    const path = join(root, `${id}.sqlite`)
    if (create) closeSync(openSync(path, 'wx', 0o600))
    check(lstatSync(path).isFile(), damaged)
    this.db = new DatabaseSync(path)
    try {
      this.db.exec(
        'PRAGMA trusted_schema=OFF; PRAGMA locking_mode=EXCLUSIVE; PRAGMA synchronous=FULL; BEGIN EXCLUSIVE;',
      )
      if (create) {
        this.db.exec(`
          CREATE TABLE state (k INTEGER PRIMARY KEY CHECK(k=1), snapshot TEXT NOT NULL);
          CREATE TABLE events (seq INTEGER PRIMARY KEY, body TEXT NOT NULL);
          CREATE TABLE receipts (id TEXT PRIMARY KEY,binding TEXT NOT NULL,revision INTEGER NOT NULL);
          CREATE TABLE evidence (digest TEXT PRIMARY KEY, body TEXT NOT NULL);
          PRAGMA user_version=1;`)
      } else {
        const schema = Number(this.db.prepare('PRAGMA user_version').get()?.user_version)
        check(schema <= 1, newer)
        check(schema === 1, damaged)
        this.current = load(this.db, id)
      }
      this.db.exec('COMMIT')
    } catch (error) {
      this.db.close()
      throw error
    }
  }
  // Machine-local binding. Never trust an imported snapshot to select a directory.
  folderName(): string | undefined {
    this.db.exec('CREATE TABLE IF NOT EXISTS desk_root(k INTEGER PRIMARY KEY CHECK(k=1), name TEXT NOT NULL)')
    const existing = this.db.prepare('SELECT name FROM desk_root WHERE k=1').get()
    return existing && String(existing.name)
  }
  bind(disk: DeskDisk): string {
    const current = this.folderName()
    if (current) return current
    const name = disk.allocate()
    disk.seed([name, '.company-id'], `${this.id}\n`)
    // Install the original sheets exactly once, before binding the new folder.
    // A restart must preserve edits and deletions. ZIP imports supply their own files.
    for (const [file, body] of Object.entries(this.current?.handbook ?? {}))
      disk.seed([name, 'library', 'templates', file], body, undefined, true)
    this.db.prepare('INSERT INTO desk_root VALUES (1,?)').run(name)
    return name
  }
  save(next: Company, receipt?: Receipt, importedFolder?: string) {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      if (importedFolder) {
        check(!this.current && receipt && next.revision === receipt.revision, damaged)
        this.db.exec(`
          CREATE TABLE desk_root(k INTEGER PRIMARY KEY CHECK(k=1), name TEXT NOT NULL);
          CREATE TABLE local_origin(k INTEGER PRIMARY KEY CHECK(k=1),seq INTEGER NOT NULL, request TEXT NOT NULL);`)
        this.db.prepare('INSERT INTO desk_root VALUES (1,?)').run(importedFolder)
        this.db
          .prepare('INSERT INTO local_origin VALUES (1,?,?)')
          .run(next.revision, next.events[next.revision - 1].request)
      }
      const ev = this.db.prepare('INSERT INTO events VALUES (?,?)')
      for (const event of next.events.slice(this.current?.events.length ?? 0))
        ev.run(event.seq, JSON.stringify(event))
      const artifact = this.db.prepare('INSERT OR IGNORE INTO evidence VALUES (?,?)')
      for (const f of next.files.slice(this.current?.files.length ?? 0)) artifact.run(f.digest, f.body)
      if (receipt)
        this.db
          .prepare('INSERT INTO receipts VALUES (?,?,?)')
          .run(next.events[next.events.length - 1].request, receipt.binding, receipt.revision)
      this.db.prepare('INSERT OR REPLACE INTO state VALUES (1,?)').run(JSON.stringify(next))
      this.db.exec('COMMIT')
      this.current = next
    } catch (e) {
      if (this.db.isTransaction) this.db.exec('ROLLBACK')
      throw e
    }
    return next
  }
}
export class Store {
  private companies = new Map<string, Database>()
  private stopHolds = new Set<string>()
  private deleted = new Set<string>()
  private failures = new Map<string, string>()
  private inbox = new Inbox()
  private publishing = new Map<string, AbortController>()
  private disk: DeskDisk
  private folders = new Map<string, string>()
  private results = new Map<string, PendingTurn>()
  private pendingProjection = new Set<string>()
  constructor(
    private root: string,
    private readonly hostAccess = () => false,
  ) {
    mkdirSync(root, { recursive: true, mode: 0o700 })
    this.disk = new DeskDisk(root)
    const entries = new Set(readdirSync(root))
    for (const path of entries) {
      const tomb = /^\.deleted-([a-f0-9-]{36})(?:-(company-\d{3,}))?$/.exec(path)
      if (tomb && lstatSync(join(root, path)).isDirectory()) {
        if (tomb[2] && DeskDisk.numbered(tomb[2])) this.disk.reserve(tomb[2])
        if (lstatSync(join(root, path, `${tomb[1]}.sqlite`), { throwIfNoEntry: false })?.isFile())
          this.deleted.add(tomb[1])
      }
      if (!/^[a-f0-9-]{36}\.sqlite$/.test(path)) continue
      const id = path.slice(0, -7)
      let db: Database | undefined
      try {
        db = new Database(root, id)
        this.companies.set(id, db)
        // Reserve numbers even when the corresponding folder is temporarily missing.
        if (db.current && !db.current.example && !db.current.reviewOnly) {
          const name = db.folderName()
          if (name) {
            this.disk.reserve(name)
            this.folders.set(id, name)
          }
        }
      } catch (error) {
        this.companies.delete(id)
        db?.db.close()
        this.failures.set(id, unavailable(error))
      }
    }
    for (const [id, db] of this.companies) {
      try {
        if (db.current && entries.has(`.pause-${id}`)) {
          this.stopHolds.add(id)
          this.pauseCompany(db.current)
          if (this.stopHolds.has(id)) continue
        }
        if (db.current) this.project(db.current)
        for (const j of db.current?.turns ?? []) {
          if (j.status === 'running')
            this.step(id, {
              type: 'interrupt',
              lease: j.lease,
              reason: 'Runner restarted during a turn. Check usage and retry from the saved checkpoint.',
            })
        }
      } catch (error) {
        this.companies.delete(id)
        db?.db.close()
        this.failures.set(id, unavailable(error))
      }
    }
  }
  private location(id: string) {
    const name = this.folders.get(id)
    check(name, 'Company workspace unavailable.')
    check(this.disk.read([name, '.company-id'], 64).trim() === id, 'Company workspace identity mismatch.')
    return name
  }
  private stock(c: Company, path: string) {
    try {
      const folder = this.location(c.id)
      const read = readStock(this.disk, folder, path)
      check(this.location(c.id) === folder, 'Company workspace changed.')
      return read
    } catch {
      return undefined
    }
  }
  // Commit the company first. Write-once copies are recoverable on the next
  // sync after a disk failure, without ever replaying the work or the model.
  private project(c: Company, previous?: Company) {
    if (c.reviewOnly || c.example) return
    try {
      if (!this.folders.has(c.id)) {
        const db = this.available(c.id)
        check(db, 'Company unavailable.')
        this.folders.set(c.id, db.bind(this.disk))
      }
      const desk = new Workspace(this.disk, this.location(c.id))
      desk.sync(c, this.pendingProjection.has(c.id) ? undefined : previous, previous)
      this.pendingProjection.delete(c.id)
    } catch {
      this.pendingProjection.add(c.id)
    }
  }
  libraryFolder(id: string, relative: string) {
    const c = this.get(id)
    check(!c.example && !c.reviewOnly, 'Open a working desktop company to browse its Library.')
    try {
      const name = this.location(id)
      const folder = this.disk.libraryFolder(name, relative)
      check(name === this.location(id), 'Company folder changed.')
      return folder
    } catch {
      throw Error(
        'Library folder unavailable. Check the company folder, permissions and links, then refresh.',
      )
    }
  }
  machineAccess(id: string) {
    if (!this.hostAccess()) return false
    const database = this.available(id)
    const c = database?.current
    return !!(
      database &&
      c &&
      !c.reviewOnly &&
      !c.example &&
      nativeAllowed(c) &&
      firstLocal(database.db, c) === 1
    )
  }
  workspace(id: string): { path?: string; error?: string } {
    const c = this.get(id)
    if (c.example || c.reviewOnly) return {}
    try {
      const path = this.disk.folder(this.location(id))
      if (this.pendingResult(id)) return { path, error: pendingMessage }
      return this.pendingProjection.has(id)
        ? {
            path,
            error:
              'Some desk files could not be saved. Check disk space, permissions and links. Restart to retry.',
          }
        : { path }
    } catch {
      return {
        error:
          'Company folder missing or mismatched. Restore the original folder and .company-id before continuing.',
      }
    }
  }
  assessIdle(c: Company, at: number) {
    if (c.example || c.paused || c.allHands || c.reviewOnly || this.get(c.id) !== c) return false
    if (c.turns.some((t) => t.status === 'running')) return false
    if (c.attention?.length) {
      this.step(c.id, { type: 'assess' }, at)
      return true
    }
    let folder: string
    try {
      folder = this.location(c.id)
    } catch {
      // An unavailable desk must not block work for other companies.
      return false
    }
    const input = nextContext(this.disk, folder, c) ?? nextReflection(this.disk, folder, c, at)
    if (!input) return false
    this.step(c.id, { type: 'assess', input }, at)
    return true
  }
  withdrawStaleReview(c: Company, m: Company['memos'][number], at: number) {
    if (m.context?.kind !== 'reflection' || this.get(c.id) !== c) return false
    try {
      const input = nextReflection(this.disk, this.location(c.id), c, at, m)
      if (input && input.digest === m.context.source) return false
    } catch {
      // Do not submit a queued review if the desk is missing or invalid.
    }
    this.step(c.id, { type: 'assess', withdraw: m.id }, at)
    return true
  }
  receive(c: Company, at: number) {
    if (c.example || c.reviewOnly || c.paused || c.allHands || !this.inbox.due(c.id, at)) return c
    try {
      return (
        this.inbox.poll(this.disk, this.location(c.id), c, at, (input) => this.apply(input, at).snapshot) ?? c
      )
    } catch {
      // Missing or inaccessible inboxes must not block other scheduled work.
      return this.get(c.id)
    }
  }
  eventSource(id: string, source: string): EventSource | undefined {
    if (!eventSlug.safeParse(source).success) return
    try {
      const folder = this.location(id)
      const raw = this.disk.read([folder, 'permissions', 'events', `${source}.json`], 131072, true)
      const config = EventSource.parse(JSON.parse(raw))
      if (config.company === id && config.source === source && this.location(id) === folder) return config
    } catch {
      // Revoked, moved or malformed permissions fail closed.
    }
  }
  acceptEvent(config: EventSource, payload: EventPayload, at = Date.now()) {
    // Recheck the local grant before committing, even if a sender authenticated earlier.
    const grant = this.eventSource(config.company, config.source)
    if (!grant || !isDeepStrictEqual(grant, config)) return { status: 403, body: {} }
    const parsed = EventPayload.safeParse(payload)
    if (!parsed.success) return { status: 400, body: {} }
    const db = this.available(grant.company)
    if (!db?.current) return { status: 403, body: {} }
    const previous = db.current
    const decision = admitEvent(previous, grant, parsed.data)
    if (decision.status !== 201) return decision
    const next = commit(
      previous,
      grant.company,
      { type: 'ingest', config: grant, payload: parsed.data },
      at,
      randomUUID(),
    )
    check(validNewEvidence(next, previous), invalidEvidence)
    db.save(next)
    this.project(next, previous)
    return decision
  }
  policy(id: string) {
    const name = this.location(id)
    const csv = this.disk.read([name, 'PRL.csv'], 131072)
    check(name === this.location(id), 'Company folder changed. Review PRL.csv again.')
    return csv
  }
  portable(id: string, revision: number): Record<string, string> {
    const c = this.get(id)
    check(c.revision === revision, 'Company changed during export. Save the ZIP again.')
    if (c.example || c.reviewOnly) return {}
    const name = this.location(id)
    const files = new Workspace(this.disk, name).portable(c)
    check(name === this.location(id), 'Company folder changed during export.')
    return files
  }
  metrics(id: string) {
    const c = this.get(id)
    check(!c.reviewOnly && !c.example, 'Open a working company for business data.')
    const folder = this.location(id)
    const view = readMetrics(this.disk, folder, c)
    check(this.location(id) === folder, 'Company workspace changed.')
    return view
  }
  catalog(id: string, root: CatalogRoot, parts: string[]): CatalogView {
    const c = this.get(id)
    check(!c.reviewOnly && !c.example, 'Open a working company for local files.')
    check(
      root === 'library' || root === 'tools' || root === 'desk' || root === 'plugins',
      'Choose a workspace folder.',
    )
    check(
      Array.isArray(parts) &&
        parts.length <= 32 &&
        parts.every((p) => typeof p === 'string' && p.length <= 255),
      'Invalid workspace path.',
    )
    if (root === 'desk')
      check(
        c.employees.some((e) => e.id === parts[0]),
        'Unknown employee.',
      )
    return catalog(this.disk, this.location(id), root, parts)
  }
  // Owner action only. Use verified journal bytes, never a writable desk
  // projection, filename or source supplied by the browser.
  addTool(id: string, artifact: string, approved: string) {
    const c = this.get(id)
    const item = file(c, artifact)
    const name = taskToolName(c, item)
    check(
      name && item.digest === approved && checkReference(item.body).trim(),
      'Review the latest completed JavaScript file up to 32 KiB.',
    )
    const folder = this.location(id)
    try {
      this.disk.seed([folder, 'tools', name], item.body, undefined, true)
    } catch {
      throw Error('Cannot add this tool. Check for an existing name, repository or link in the tools folder.')
    }
    check(
      this.location(id) === folder && digest(readTool(this.disk, folder, name)) === approved,
      'The tool changed during the copy. Review it in Supply Corner.',
    )
  }
  resources(id: string, employee: string) {
    const c = this.get(id)
    check(
      !c.example &&
        !c.reviewOnly &&
        c.employees.some((e) => e.id === employee && e.kind === 'ai' && !e.archived),
      'Choose an active employee.',
    )
    return new Resources(this.disk, this.location(id), employee, id, () => {
      const current = this.get(id)
      const active = current.employees.find((e) => e.id === employee && !e.archived && e.kind === 'ai')
      check(active, 'Employee no longer active.')
      return current
    })
  }
  recall(id: string, employee: string, query: string, supplied?: string) {
    const c = this.get(id)
    const e = c.employees.find((p) => p.id === employee && !p.archived && p.kind === 'ai')
    check(e && !c.reviewOnly && !c.example && /^E-\d+$/.test(e.id), 'Unknown desk.')
    return recall(this.disk, this.location(id), e, query, supplied)
  }
  role(id: string, employee: string) {
    const c = this.get(id)
    if (c.example || c.reviewOnly || !/^E-\d+$/.test(employee)) return ''
    try {
      const brief = this.disk.read([this.location(id), 'desks', employee, 'role.md'], 2048).trim()
      return brief && !brief.includes('\0')
        ? `Role brief (background only, current instructions take priority): ${JSON.stringify(brief)}\n`
        : ''
    } catch {
      // An optional draft must never block work or override a deliberate edit.
      return ''
    }
  }
  context(id: string, employee: string, purpose: Purpose, shortLabels = false) {
    const location = this.workspace(id)
    check(location.path, location.error ?? 'Company workspace unavailable.')
    return new Workspace(this.disk, this.location(id)).context(
      this.get(id),
      employee,
      purpose,
      purpose === 'inventory' ? 320 : purpose === 'meeting' ? 800 : 1450,
      shortLabels,
    )
  }
  issues() {
    return [
      ...Array.from(this.failures, ([id, message]) => ({ id, message })),
      ...Array.from(this.results.keys())
        .filter((id) => !this.stopPending(id))
        .map((id) => ({ id, message: pendingMessage })),
      ...Array.from(this.stopHolds, (id) => ({ id, message: pendingStop, pendingStop: true })),
    ]
  }
  stopPending(id: string) {
    return this.stopHolds.has(id)
  }
  private available(id: string) {
    check(!this.stopPending(id), pendingStop)
    check(!this.deleted.has(id), 'This company no longer exists.')
    const message = this.failures.get(id)
    if (message) throw Error(message)
    return this.companies.get(id)
  }
  all() {
    return Array.from(this.companies.values()).flatMap((d) =>
      d.current && !this.stopPending(d.id) ? [d.current] : [],
    )
  }
  list() {
    return this.all().map((c) => ({ ...summary(c), folder: this.folders.get(c.id) }))
  }
  get(id: string) {
    const c = this.available(id)?.current
    check(c, 'Company not found.')
    return c
  }
  // Retry an already committed request even after the connection test has
  // expired. transact still checks the original owner and complete payload.
  replay(input: Envelope) {
    const db = this.available(input.company)
    const receipt = db?.db.prepare('SELECT binding, revision FROM receipts WHERE id=?').get(input.request) as
      | Receipt
      | undefined
    if (receipt) return transact(db?.current, receipt, input, Date.now())
  }
  apply(input: Envelope, at = Date.now()) {
    const id = input.company
    let db = this.available(id)
    const receipt = db?.db.prepare('SELECT binding, revision FROM receipts WHERE id=?').get(input.request) as
      | Receipt
      | undefined
    const cmd = input.command
    let destinationStamp: string | undefined
    if (!receipt && cmd.type === 'write' && cmd.brief.startsWith('@save/')) {
      destinationStamp = destination(this.disk, this.location(id), cmd.brief)?.stamp
      check(
        cmd.brief.split(/\r?\n/).slice(1).join('').trim(),
        'Write the instructions below the @save/ line.',
      )
    }
    const attachments =
      !receipt && cmd.type === 'write' && cmd.brief.includes('@')
        ? this.resources(id, cmd.owner).references(cmd.brief)
        : ''
    const c = db?.current
    const workflow = c?.workflows.at(-1)
    const path =
      cmd.type === 'publish'
        ? cmd.library
        : cmd.type === 'run' && !workflow?.detached && workflow?.revision === cmd.revision
          ? workflow.library
          : undefined
    const read =
      !receipt && path && c && !c.example && !c.reviewOnly && c.revision === input.expected
        ? this.stock(c, path)
        : undefined
    // Never re-evaluate local permissions for an already committed request.
    const retry =
      !receipt && cmd.type === 'retryTask' && c && !c.reviewOnly && c.revision === input.expected
        ? c.jobs.find((j) => j.id === cmd.id && j.kind === 'task' && j.stage === 'blocked')
        : undefined
    const changed = !!(c && retry && retryAccessChanged(this, c, retry))
    const out = transact(c, receipt, input, at, attachments, read, changed)
    check(out.replay || validNewEvidence(out.snapshot, c), invalidEvidence)
    if (!out.replay && cmd.type === 'importCompany') {
      check(!db && /^[a-f0-9-]{36}$/.test(id), 'Open the ZIP as a new company.')
      // Stage the editable files before publishing a database or acknowledging
      // the command. A retry must never reuse a partially written folder.
      const name = this.disk.allocate()
      new Workspace(this.disk, name).importText(out.snapshot, cmd.files)
      db = new Database(this.root, id, true)
      try {
        db.save(out.snapshot, out.receipt, name)
      } catch (error) {
        db.db.close()
        throw error
      }
      this.companies.set(id, db)
      this.folders.set(id, name)
      return out
    }
    if (!db) {
      db = new Database(this.root, id, true)
      this.companies.set(id, db)
    }
    if (!out.replay) {
      const previous = db.current
      if (destinationStamp) {
        const path = deliveryPath(this.location(id), input.request)
        this.disk.seed(path, destinationStamp)
        check(this.disk.read(path, 256) === destinationStamp, 'Destination changed. Submit a new request.')
      }
      db.save(out.snapshot, out.receipt)
      // An owner command can change the approved authority while Git is in flight.
      this.publishing.get(id)?.abort()
      this.project(out.snapshot, previous)
    }
    return out
  }
  pendingResult(id: string) {
    return this.results.has(id)
  }
  retryResults(now: number, force = false) {
    for (const [id, pending] of this.results) {
      if (this.stopPending(id) || (!force && !pending.due(now))) continue
      const db = this.companies.get(id)
      const previous = db?.current
      if (!db || !previous) continue
      try {
        const next = pending.reconcile(previous, now)
        if (next !== previous) db.save(next)
        this.results.delete(id)
        if (next !== previous) this.project(next, previous)
      } catch {
        pending.backoff(now)
      }
    }
    return !this.results.size
  }
  // Only the scheduler can defer a completed turn. Other writes must return
  // the committed snapshot or fail synchronously without acknowledgement.
  settle(id: string, cmd: Extract<WorkerCommand, { type: 'finish' }>, at = Date.now()) {
    check(!this.pendingResult(id), pendingMessage)
    this.recordStep(id, cmd, at, true)
  }
  step(id: string, cmd: WorkerCommand | ApprovalStep, at = Date.now()) {
    return this.recordStep(id, cmd, at, false)
  }
  private recordStep(id: string, cmd: WorkerCommand | ApprovalStep, at: number, defer: boolean) {
    const db = this.available(id)
    check(db, 'Missing company.')
    const previous = this.get(id)
    const w = previous.workflows.at(-1)
    const read =
      (cmd.type === 'due' || cmd.type === 'refreshStock') &&
      w?.library &&
      !w.detached &&
      !previous.paused &&
      !previous.reviewOnly &&
      !previous.allHands
        ? this.stock(previous, w.library)
        : undefined
    // Rechecking a still-missing source must not append events or repeat notifications.
    if (cmd.type === 'refreshStock' && w && sourceProblem(file(previous, w.source).body, read, at))
      return previous
    const request = randomUUID()
    let next = commit(previous, id, cmd, at, request, read)
    if (!validNewEvidence(next, previous)) {
      // Discard the proposed output while settling the same lease and usage.
      check(cmd.type === 'finish', invalidEvidence)
      next = commit(previous, id, { ...cmd, output: undefined, error: invalidEvidence }, at, request)
    }
    // Only a freshly verified manager response can originate a staffing
    // request. Never scan historical messages, imported decisions or drafts.
    if (cmd.type === 'finish') {
      const t = next.turns.find((t) => t.lease === cmd.lease && t.status === 'verified')
      const d = t && personnelSource(next, t.staffing ? `S-${t.lease}` : t.work)
      if (
        d &&
        (d.action === 'hire' || d.action === 'dismiss') &&
        previous.turns.some((t) => t.lease === cmd.lease && t.status === 'running')
      ) {
        try {
          const review = staffingReview(next, d, this.policy(id), at)
          const staged = structuredClone(next)
          const event = staged.events.at(-1)
          check(event, 'Missing review event.')
          event.description += ` · ${approvalStep(staged, { type: 'requestApproval', review }, at)}`
          next = staged
        } catch (error) {
          const issue =
            error instanceof Error && !('code' in error) ? error.message.slice(0, 400) : 'Review PRL.csv.'
          if (d.kind === 'direct' && t?.staffing) t.staffing.error = issue
          else if (d.kind !== 'direct') d.staffingError = issue
        }
      }
    }
    try {
      db.save(next)
    } catch (error) {
      if (!defer || cmd.type !== 'finish') throw error
      this.results.set(id, new PendingTurn(previous, next, cmd.lease, at))
      return previous
    }
    this.project(next, previous)
    return next
  }
  async pushReview(input: unknown) {
    const parsed = Approval.safeParse(input)
    check(parsed.success, 'Invalid Git review approval.')
    const p = parsed.data
    const db = this.available(p.company)
    check(db && !this.publishing.has(p.company), 'Company unavailable or already submitting a review.')
    const folder = this.location(p.company)
    const controller = new AbortController()
    this.publishing.set(p.company, controller)
    try {
      return await deliverReview(
        db.db,
        this.disk,
        folder,
        () => {
          check(folder === this.location(p.company), 'Company directory changed.')
          return this.get(p.company)
        },
        p,
        controller.signal,
      )
    } finally {
      this.publishing.delete(p.company)
    }
  }
  cancelReviews() {
    for (const controller of this.publishing.values()) controller.abort()
  }
  // Retire the database first. A crash can leave the old workspace in place,
  // but a stale request can never recreate the company or start its workers.
  remove(id: string, expected: number) {
    const db = this.available(id)
    const c = db?.current
    check(db && c && c.revision === expected, 'Company changed. Review it before deleting.')
    check(!this.pendingResult(id), pendingMessage)
    check(c.paused || c.reviewOnly, 'Pause the company before deleting.')
    check(
      !this.publishing.has(id) && !c.turns.some((t) => t.status === 'running'),
      'Wait for active work to stop before deleting.',
    )
    const name = this.folders.get(id)
    const workspace = name && this.disk.folder(this.location(id))
    const file = `${id}.sqlite`
    check(lstatSync(join(this.root, file)).isFile(), damaged)
    const trash = join(this.root, `.deleted-${id}${name ? `-${name}` : ''}`)
    // A crash after mkdir can leave an empty archive beside the live DB.
    // Never follow a link or overwrite an existing archive on retry.
    const previous = lstatSync(trash, { throwIfNoEntry: false })
    if (previous)
      check(
        previous.isDirectory() && !readdirSync(trash).length,
        'Check the existing deletion archive first.',
      )
    else mkdirSync(trash, { mode: 0o700 })
    try {
      db.db.close()
      renameSync(join(this.root, file), join(trash, file))
    } catch (err) {
      if (!db.db.isOpen) {
        this.companies.delete(id)
        try {
          this.companies.set(id, new Database(this.root, id))
        } catch (error) {
          this.failures.set(id, unavailable(error))
        }
      }
      rmdirSync(trash)
      throw err
    }
    this.deleted.add(id)
    this.companies.delete(id)
    this.folders.delete(id)
    this.pendingProjection.delete(id)
    if (name && workspace) {
      try {
        renameSync(workspace, join(trash, name))
      } catch {
        return `The database was removed. The workspace remains in ${name}.`
      }
    }
    return ''
  }
  // Stop each company independently. If SQLite cannot commit, exclude it from
  // both owner actions and scheduling. A local marker lets the next runner
  // complete the stop before it can resume a background company.
  private pauseCompany(c: Company) {
    const retry = this.stopHolds.delete(c.id)
    const marker = join(this.root, `.pause-${c.id}`)
    try {
      if (!c.paused && !c.reviewOnly)
        this.apply({
          company: c.id,
          expected: c.revision,
          request: randomUUID(),
          command: { type: 'pause', value: true },
        })
      if (retry) rmSync(marker, { force: true })
    } catch {
      this.stopHolds.add(c.id)
      try {
        writeFileSync(marker, '', { flag: 'wx', mode: 0o600, flush: true })
      } catch {
        // A marker may already exist, or even the fallback disk write failed.
        // Keep the in-memory stop and report the unresolved pause either way.
      }
    }
  }
  pauseAll() {
    this.cancelReviews()
    for (const db of this.companies.values()) if (db.current) this.pauseCompany(db.current)
    check(!this.stopHolds.size, pendingStop)
  }
  close() {
    this.retryResults(Date.now(), true)
    this.cancelReviews()
    for (const db of this.companies.values()) if (db.db.isOpen) db.db.close()
  }
}
