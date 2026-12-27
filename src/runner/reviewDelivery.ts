import type { DatabaseSync } from 'node:sqlite'
import { z } from 'zod'
import { check, file } from '../core/inventory'
import { person } from '../core/team'
import type { Company } from '../core/types'
import type { DeskDisk } from './disk'
import { pushReview, type ReviewUpdate, verifyReview } from './gitReview'
import { deliveryPath, destination } from './library'

export const Approval = z.strictObject({
  company: z.string().regex(/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/),
  work: z.string().regex(/^W-[1-9]\d{0,10}$/),
  employee: z.string().regex(/^E-\d{1,10}$/),
  library: z.string().min(1).max(255),
  repository: z.string().min(3).max(140),
  base: z.string().regex(/^[a-f0-9]{40}$/),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
})
type Permission = z.infer<typeof Approval>
const unavailable = 'Review the completed assignment, employee access, Library copy and exact draft digest.'
const uncertain = 'Push outcome unknown. Check the branch or repeat the identical approval to verify it.'

function prepare(disk: DeskDisk, folder: string, c: Company, p: Permission): ReviewUpdate {
  check(c.id === p.company && !c.example && !c.reviewOnly && !c.paused && !c.allHands, unavailable)
  const job = c.jobs.find((j) => j.id === p.work)
  check(
    job?.kind === 'writing' &&
      job.stage === 'complete' &&
      job.owner === p.employee &&
      job.result &&
      job.report,
    unavailable,
  )
  const draft = file(c, job.report)
  const review = file(c, job.result)
  const target = destination(disk, folder, file(c, job.source).body)
  check(
    target?.name === p.library && target.stamp === disk.read(deliveryPath(folder, job.occurrence), 256),
    unavailable,
  )
  const path = `agent-office/${p.employee}-${p.work}.md`
  const employee = person(c, p.employee)
  check(
    employee.kind === 'ai' &&
      !employee.paused &&
      c.models.includes(employee.model) &&
      draft.work === p.work &&
      draft.author === p.employee &&
      draft.digest === p.sha256 &&
      review.author === job.reviewer &&
      review.author !== draft.author &&
      review.work === p.work &&
      review.body.endsWith(`Draft ${draft.id} · SHA-256 ${draft.digest}`) &&
      disk.read([folder, 'library', p.library, ...path.split('/')], 16000) === draft.body,
    unavailable,
  )
  return {
    repository: p.repository,
    base: p.base,
    branch: `agent-office/${p.company}/${p.work}`,
    path,
    body: draft.body,
  }
}

// This is an explicit owner action. It is unreachable from inbox commands,
// prompts, model responses and cloned packages. Every company owns its ledger.
export async function deliverReview(
  db: DatabaseSync,
  disk: DeskDisk,
  folder: string,
  current: () => Company,
  p: Permission,
  signal: AbortSignal,
  transport = { pushReview, verifyReview },
) {
  const update = prepare(disk, folder, current(), p)
  const { branch, path } = update
  const binding = JSON.stringify(p)
  db.exec(
    'CREATE TABLE IF NOT EXISTS git_delivery(work TEXT PRIMARY KEY, approval TEXT NOT NULL, oid TEXT NOT NULL, attempted INTEGER NOT NULL, verified INTEGER)',
  )
  const read = () => db.prepare('SELECT * FROM git_delivery WHERE work=?').get(p.work)
  const prior = read()
  const receipt = (commit: string, verified: boolean) => {
    const details = { ...p, branch, path, commit, verified }
    const name = `${p.work}-git-${verified ? 'verified' : 'attempt'}.json`
    const filename = [folder, 'receipts', name]
    const text = JSON.stringify(details, null, 2)
    disk.seed(filename, text)
    check(disk.read(filename, 4096) === text, 'Git receipt changed on disk.')
    return { branch, commit, verified }
  }
  if (prior) {
    check(prior.approval === binding, 'Only the original Git delivery can be verified for this work.')
    const commit = String(prior.oid)
    if (prior.verified) return receipt(commit, true)
    // A prior dispatch may have reached the remote. Read only, never resend.
    check(await transport.verifyReview(update, commit, signal), uncertain)
  } else {
    const pushed = await transport.pushReview(update, signal, (commit) => {
      signal.throwIfAborted()
      prepare(disk, folder, current(), p)
      // Commit the intent synchronously before permitting the subprocess.
      db.exec('BEGIN IMMEDIATE')
      try {
        db.prepare('INSERT INTO git_delivery(work,approval,oid,attempted) VALUES(?,?,?,?)').run(
          p.work,
          binding,
          commit,
          Date.now(),
        )
        receipt(commit, false)
        db.exec('COMMIT')
      } catch (err) {
        if (db.isTransaction) db.exec('ROLLBACK')
        throw err
      }
    })
    check(read()?.oid === pushed, uncertain)
  }
  signal.throwIfAborted()
  const row = read()
  check(row?.approval === binding, uncertain)
  db.prepare('UPDATE git_delivery SET verified=? WHERE work=? AND oid=?').run(Date.now(), p.work, row.oid)
  return receipt(String(row.oid), true)
}
