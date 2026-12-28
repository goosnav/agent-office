import { zipSync } from 'fflate'
import { check, digest } from '../core/records'
import { maximumSteps } from '../core/adaptivePlan'
import { latestTaskFiles, taskFileName, validTaskBody, validTaskFile } from '../core/taskFiles'
import type { Company, Job } from '../core/types'

type Records = Pick<Company, 'files'>

export function bundleFiles(c: Records, j: Job) {
  if (j.kind !== 'task' || j.stage !== 'complete' || !j.report || j.lease || j.consult) return []
  return latestTaskFiles(c, j)
}

export function taskBundle(c: Records, j: Job) {
  const files = bundleFiles(c, j)
  check(files.length > 0 && files.length <= maximumSteps, 'No completed set of task files to download.')
  const report = c.files.find((f) => f.id === j.report)
  check(
    report?.name === 'result.md' &&
      !report.taskFile &&
      report.work === j.id &&
      report.author === j.owner &&
      digest(report.body) === report.digest,
    'Missing or altered task result.',
  )
  const entries: Record<string, Uint8Array> = Object.create(null)
  const names = new Set<string>()
  const utf8 = new TextEncoder()
  for (const f of files) {
    const name = f.taskFile
    check(
      name &&
        validTaskFile(name) &&
        f.name === taskFileName(name) &&
        validTaskBody(f.body) &&
        digest(f.body) === f.digest,
      'Missing or altered task file.',
    )
    check(!names.has(name.toLowerCase()), 'Two task files have the same name.')
    names.add(name.toLowerCase())
    entries[name] = utf8.encode(f.body)
  }
  const zip = zipSync(entries, { mtime: new Date(2000, 0, 1, 12) })
  return new Blob([zip], { type: 'application/zip' })
}
