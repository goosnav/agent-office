import { check, file, inventory } from './inventory'
import { human } from './team'
import type { Company, Job } from './types'

type Target = NonNullable<Company['targets']>[number]
type Key = Pick<Target, 'sku' | 'location'>
export const sameItem = (a: Key, b: Key) => a.sku === b.sku && a.location === b.location

// Never infer an item identity from a partial row. Invalid files follow the repair path.
export function item(csv: string): Key | undefined {
  try {
    const { sku, location } = inventory(csv, 0)
    return { sku, location }
  } catch {
    return undefined
  }
}
export function savedTarget(c: Company, csv: string) {
  if (!c.targets?.length) return
  const key = item(csv)
  if (!key) return
  const latest = c.targets.findLast((t) => sameItem(t, key))
  return latest?.units !== undefined ? latest : undefined
}
export function recordTarget(c: Company, j: Job, units: number, at: number) {
  const scope = item(file(c, j.source).body)
  check(scope, 'Correct the inventory before saving a reusable target.')
  check(!savedTarget(c, file(c, j.source).body), 'A default already exists. Review it in Library.')
  c.targets ??= []
  const version = c.targets.length + 1
  c.targets.push({ version, author: human(c).id, at, ...scope, work: j.id, source: j.source, units })
  return version
}
export function reviseTarget(c: Company, version: number, units: number | undefined, at: number) {
  const previous = c.targets?.[version - 1]
  check(
    c.targets &&
      previous &&
      previous.version === version &&
      previous.units !== undefined &&
      c.targets.findLast((t) => sameItem(t, previous)) === previous,
    'Review the latest target before changing it.',
  )
  check(units !== previous.units, 'Enter a different target.')
  const next = { ...previous, version: c.targets.length + 1, author: human(c).id, at, units }
  c.targets.push(next)
  return next
}
export function citation(c: Company, j: Job) {
  if (!j.targetVersion) return 'Target supplied for this assignment.'
  const t = c.targets?.[j.targetVersion - 1]
  const scope = item(file(c, j.source).body)
  check(t && t.units === j.target && scope && sameItem(t, scope), 'Target does not match the evidence.')
  return `Target v${t.version} · ${t.units} units · ${t.author} · ${t.work} · ${t.source} · ${new Date(t.at).toISOString()}`
}
