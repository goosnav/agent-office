import { check, digest, file } from '../core/inventory'
import type { Company, Job } from '../core/types'
import { checkReference } from './catalog'
import { type DeskDisk, visibleName } from './disk'

// A destination may occur only on the very first line of the owner's brief.
// Replies, editor feedback and the references appended below it cannot opt in.
export function destination(disk: DeskDisk, folder: string, brief: string) {
  if (!brief.startsWith('@save/')) return
  const name = brief.split(/\r?\n/, 1)[0].slice(6)
  check(visibleName(name), 'After @save/ name one existing top-level Library folder.')
  try {
    return { name, stamp: disk.stamp([folder, 'library', name]) }
  } catch {
    throw Error('Create the named Library folder before submitting this brief.')
  }
}

// Bind to the specific checkout observed at submission, including across
// runner restarts. The machine binding is never taken from a portable backup.
export function deliveryPath(folder: string, request: string) {
  return [folder, 'receipts', `.save-${digest(request)}`]
}

export function recordOutcome(disk: DeskDisk, folder: string, c: Company, job: Job) {
  check(/^W-\d+$/.test(job.id) && /^E-\d+$/.test(job.owner), 'Invalid delivery.')
  const record = [job.stage, job.reason]
  if (job.report) record.push(`Draft · ${job.report}`)
  if (job.result) record.push(`Review · ${job.result}`)
  if (job.stage === 'complete' && job.report && job.result) {
    const brief = file(c, job.source)
    const draft = file(c, job.report)
    try {
      const target = destination(disk, folder, brief.body)
      if (target) {
        const { name, stamp } = target
        check(stamp === disk.read(deliveryPath(folder, job.occurrence), 256), 'Destination changed.')
        check(
          brief.author === c.employees.find((e) => e.kind === 'human')?.id &&
            draft.author === job.owner &&
            draft.work === job.id,
          'Wrong source.',
        )
        const path = ['library', name, 'agent-office', `${job.owner}-${job.id}.md`]
        disk.seed([folder, ...path], checkReference(draft.body), stamp)
        check(disk.read([folder, ...path], 16000) === draft.body, 'A different file exists.')
        record.push(`Saved locally · ${path.join('/')} · SHA-256 ${draft.digest}`)
      }
    } catch {
      record.push('Library copy failed. Review the folder, existing files and draft before copying manually.')
    }
  }
  disk.seed([folder, 'receipts', `${job.id}-${job.updated}.txt`], `${record.join('\n')}\n`)
}
