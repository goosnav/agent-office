import Papa from 'papaparse'
import { z } from 'zod'

import { check, file } from '../core/records'
import type { MetricRow, MetricsView } from '../core/metrics'
import { notePart } from '../core/portable'
import { human } from '../core/team'
import type { Company } from '../core/types'
import { checkReference } from './catalog'
import type { DeskDisk } from './disk'
import { deliveryPath } from './library'

const maxFiles = 32
const maxRows = 1000

const date = z.iso.date()
const header = 'period,metric,value,unit,source'
const label = /^[\p{L}\p{N}%$£€¥][\p{L}\p{M}\p{N} %$£€¥+#.,&()'’_:/-]{0,79}$/u

function metricRows(text: string, draft = false) {
  const csv = draft ? (/^`{3}csv\r?\n([\s\S]*?)\r?\n`{3}$/i.exec(text)?.[1] ?? text) : text
  const { data, errors } = Papa.parse<string[]>(csv, { delimiter: ',', skipEmptyLines: true })
  const [columns, ...records] = data
  if (
    errors.length ||
    columns?.length !== 5 ||
    columns.map((s) => s.trim().toLowerCase()).join(',') !== header ||
    !records.length
  )
    throw Error(`Use ${header} and at least one row.`)
  if (records.length > 366) throw Error('Use up to 366 rows per file.')
  const seen = new Set<string>()
  return records.map((row, index) => {
    const [period, metric, raw, unit, source] = row.map((field) => field.trim())
    if (
      row.length !== 5 ||
      !date.safeParse(period.length === 7 ? `${period}-01` : period).success ||
      ![metric, unit, source].every((field) => label.test(field)) ||
      !/^-?\d{1,12}(?:\.\d{1,6})?$/.test(raw) ||
      raw.replace(/\D/g, '').length > 15
    )
      throw Error(`Check data row ${index + 1}. Use YYYY-MM or YYYY-MM-DD, plain labels and a decimal value.`)
    const key = [period, metric, unit, source].join('\n')
    if (seen.has(key)) throw Error(`Check duplicate data row ${index + 1}.`)
    seen.add(key)
    return { period, metric, value: Number(raw), unit, source }
  })
}

// A filename alone grants no authorship. Check the local delivery binding,
// the owner's brief and the exact independently accepted company evidence.
function provenance(disk: DeskDisk, folder: string, c: Company, name: string, body: string) {
  const job = c.jobs.find((j) => name === `${j.owner}-${j.id}.md`)
  check(job?.kind === 'writing' && job.stage === 'complete' && job.reviewer !== job.owner, 'Review missing.')
  const brief = file(c, job.source)
  const draft = file(c, job.report)
  const review = file(c, job.result)
  check(
    brief.author === human(c).id &&
      brief.work === job.id &&
      /^@save\/metrics\r?\n/.test(brief.body) &&
      draft.author === job.owner &&
      draft.work === job.id &&
      draft.body === body &&
      review.author === job.reviewer &&
      review.work === job.id &&
      review.body.endsWith(
        `Brief ${brief.id} · SHA-256 ${brief.digest}\nDraft ${draft.id} · SHA-256 ${draft.digest}`,
      ) &&
      disk.read(deliveryPath(folder, job.occurrence), 256) === disk.stamp([folder, 'library', 'metrics']),
    'Review mismatch.',
  )
  return { author: job.owner, work: job.id }
}

export function readMetrics(disk: DeskDisk, folder: string, company: Company): MetricsView {
  const rows: MetricRow[] = []
  const errors: string[] = []
  const root = [folder, 'library', 'metrics']
  function readGroup(agent: boolean) {
    const path = agent ? [...root, 'agent-office'] : root
    const accept = (name: string) =>
      agent
        ? /^E-\d{1,16}-W-\d{1,16}\.md$/.test(name)
        : name === 'agent-office' || (notePart(name) && /\.csv$/i.test(name))
    const { entries, more } = disk.list(path, accept, maxFiles + (agent ? 0 : 1), 'portable')
    const files = entries.filter((e) => e.kind === 'file' && e.name !== 'agent-office')
    if (more || files.length > maxFiles)
      errors.push(`Keep up to ${maxFiles} files in ${path.slice(2).join('/')}.`)
    for (const { name } of files.slice(0, maxFiles)) {
      const relative = [...path.slice(2), name].join('/')
      let problem = 'Use regular UTF-8 files up to 32 KiB without credentials.'
      try {
        const { body, modified } = disk.readStamped([...path, name], 32 * 1024, true)
        checkReference(body)
        problem = 'This file does not match a reviewed @save/metrics draft for this company.'
        const verified = agent && provenance(disk, folder, company, name, body)
        try {
          const batch = metricRows(body, agent)
          if (rows.length + batch.length > maxRows) throw Error(`Keep up to ${maxRows} rows in total.`)
          for (const row of batch) rows.push({ ...row, file: relative, modified, ...verified })
        } catch (error) {
          errors.push(`${relative} · ${(error as Error).message}`)
        }
      } catch {
        errors.push(`${relative} · ${problem}`)
      }
    }
    if (!agent && entries.some((e) => e.name === 'agent-office' && e.kind === 'folder')) readGroup(true)
  }
  try {
    readGroup(false)
  } catch {
    errors.push('Check the Library metrics folder and permissions.')
  }
  rows.sort((a, b) => b.period.localeCompare(a.period) || b.modified - a.modified)
  return { rows, errors }
}
