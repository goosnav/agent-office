import { DatabaseSync } from 'node:sqlite'
import { mkdirSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { commit } from '../core/company'
import { check } from '../core/inventory'
import { CompanySchema, type Company, type Envelope, type WorkerCommand } from '../core/types'
import { summary, transact, type Receipt } from '../core/transaction'

class Database {
  db: DatabaseSync
  current?: Company
  constructor(
    root: string,
    readonly id: string,
  ) {
    check(/^[a-f0-9-]{36}$/.test(id), 'Invalid company identifier.')
    this.db = new DatabaseSync(join(root, `${id}.sqlite`))
    this.db.exec('PRAGMA locking_mode=EXCLUSIVE; PRAGMA synchronous=FULL; BEGIN EXCLUSIVE;')
    const schema = this.db.prepare('PRAGMA user_version').get()
    check(schema && Number(schema.user_version) <= 1, 'Newer database. Update Agent Office before opening.')
    this.db.exec(`
  CREATE TABLE IF NOT EXISTS state (k INTEGER PRIMARY KEY CHECK(k=1), snapshot TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS events (seq INTEGER PRIMARY KEY, body TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS receipts (id TEXT PRIMARY KEY,binding TEXT NOT NULL,revision INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS evidence (digest TEXT PRIMARY KEY, body TEXT NOT NULL);
  PRAGMA user_version=1; COMMIT;`)
    const row = this.db.prepare('SELECT snapshot FROM state').get()
    if (row) {
      this.current = CompanySchema.parse(JSON.parse(String(row.snapshot)))
      check(this.current.id === id, 'Company identity mismatch.')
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
  constructor(private root: string) {
    mkdirSync(root, { recursive: true, mode: 0o700 })
    for (const path of readdirSync(root))
      if (/^[a-f0-9-]{36}\.sqlite$/.test(path)) {
        const id = path.slice(0, -7)
        const db = new Database(root, id)
        this.companies.set(id, db)
        for (const j of db.current?.turns ?? [])
          if (j.status === 'running')
            this.step(id, {
              type: 'interrupt',
              lease: j.lease,
              reason: 'Runner restarted during a turn. Check usage and retry from the saved checkpoint.',
            })
      }
  }
  all() {
    return Array.from(this.companies.values()).flatMap((d) => (d.current ? [d.current] : []))
  }
  list() {
    return this.all().map(summary)
  }
  get(id: string) {
    const c = this.companies.get(id)?.current
    check(c, 'Company not found.')
    return c
  }
  apply(input: Envelope, at = Date.now()) {
    const id = input.company
    let db = this.companies.get(id)
    const receipt = db?.db.prepare('SELECT binding, revision FROM receipts WHERE id=?').get(input.request) as
      | Receipt
      | undefined
    const out = transact(db?.current, receipt, input, at)
    if (!db) {
      db = new Database(this.root, id)
      this.companies.set(id, db)
    }
    if (!out.replay) db.save(out.snapshot, out.receipt)
    return out
  }
  step(id: string, cmd: WorkerCommand, at = Date.now()) {
    const db = this.companies.get(id)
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
