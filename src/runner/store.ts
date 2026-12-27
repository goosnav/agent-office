import { randomUUID } from 'node:crypto'
import { closeSync, lstatSync, mkdirSync, openSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { commit } from '../core/company'
import { check, digest } from '../core/inventory'
import { checkTeam } from '../core/team'
import { type Receipt, summary, transact } from '../core/transaction'
import { type Company, CompanySchema, type Envelope, type WorkerCommand } from '../core/types'

const newer = 'A newer version of Agent Office saved this company. Update the app before opening it.'
const damaged =
  'Company data could not be verified. Keep the original file and open a verified backup for review.'
function unavailable(error: unknown) {
  if (error instanceof Error && error.message === newer) return newer
  const code = Number((error as { errcode?: number })?.errcode) & 255
  if (code === 5 || code === 6) return 'Company is locked. Quit the other runner and reopen Agent Office.'
  if (code === 8 || code === 10 || code === 13 || code === 14)
    return 'Company storage unavailable. Check permissions and free disk space, then reopen Agent Office.'
  return damaged
}

// Verify the snapshot against the independent journal before scheduling work.
// Imported review copies retain events, but have only the local restore receipt.
function load(db: DatabaseSync, id: string): Company {
  const integrity = db.prepare('PRAGMA quick_check').get()
  check(integrity?.quick_check === 'ok', damaged)
  const row = db.prepare('SELECT snapshot FROM state WHERE k=1').get()
  check(row, damaged)
  const c = CompanySchema.parse(JSON.parse(String(row.snapshot)))
  checkTeam(c)
  check(c.id === id && c.revision === c.events.length && c.revision > 0, damaged)
  let seq = 0
  const expected = new Map<string, number>()
  for (const event of db.prepare('SELECT seq,body FROM events ORDER BY seq').iterate()) {
    const saved = c.events[seq++]
    check(saved && event.seq === seq && saved.seq === seq && JSON.stringify(saved) === event.body, damaged)
    if (saved.actor !== 'runner' && (!c.reviewOnly || seq === c.revision)) {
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
  save(next: Company, receipt?: Receipt) {
    this.db.exec('BEGIN IMMEDIATE')
    try {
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
  private failures = new Map<string, string>()
  constructor(private root: string) {
    mkdirSync(root, { recursive: true, mode: 0o700 })
    for (const path of readdirSync(root)) {
      if (!/^[a-f0-9-]{36}\.sqlite$/.test(path)) continue
      const id = path.slice(0, -7)
      let db: Database | undefined
      try {
        db = new Database(root, id)
        this.companies.set(id, db)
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
  issues() {
    return Array.from(this.failures, ([id, message]) => ({ id, message }))
  }
  private available(id: string) {
    const message = this.failures.get(id)
    if (message) throw Error(message)
    return this.companies.get(id)
  }
  all() {
    return Array.from(this.companies.values()).flatMap((d) => (d.current ? [d.current] : []))
  }
  list() {
    return this.all().map(summary)
  }
  get(id: string) {
    const c = this.available(id)?.current
    check(c, 'Company not found.')
    return c
  }
  apply(input: Envelope, at = Date.now()) {
    const id = input.company
    let db = this.available(id)
    const receipt = db?.db.prepare('SELECT binding, revision FROM receipts WHERE id=?').get(input.request) as
      | Receipt
      | undefined
    const out = transact(db?.current, receipt, input, at)
    if (!db) {
      db = new Database(this.root, id, true)
      this.companies.set(id, db)
    }
    if (!out.replay) db.save(out.snapshot, out.receipt)
    return out
  }
  step(id: string, cmd: WorkerCommand, at = Date.now()) {
    const db = this.available(id)
    check(db, 'Missing company.')
    return db.save(commit(this.get(id), id, cmd, at, randomUUID()))
  }
  pauseAll() {
    for (const c of this.all())
      if (!c.reviewOnly && !c.paused)
        this.apply({
          company: c.id,
          expected: c.revision,
          request: randomUUID(),
          command: { type: 'pause', value: true },
        })
  }
  close() {
    for (const db of this.companies.values()) db.db.close()
  }
}
