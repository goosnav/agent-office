import type { Company, Positions } from './types'

export function seats(size: Positions) {
  const perIsland = (size * 3) / 16
  return Array.from({ length: size }, (_, i) => {
    const kind: 'office' | 'cubicle' | 'reception' =
      i === size - 1 ? 'reception' : i < size / 4 - 1 ? 'office' : 'cubicle'
    const n = kind === 'office' ? i + 1 : kind === 'cubicle' ? i - size / 4 + 2 : 1
    const id = kind[0].toUpperCase() + String(n).padStart(2, '0')
    const label =
      kind === 'cubicle' ? 'ABCD'[Math.floor((n - 1) / perIsland)] + (((n - 1) % perIsland) + 1) : id
    return { kind, id, label }
  })
}

export function available(
  c: Pick<Company, 'positions' | 'employees' | 'released'>,
  roles: string[],
  except?: string,
) {
  const used = new Set(c.employees.filter((e) => !e.archived && e.id !== except).map((e) => e.station))
  const manager = roles.some((r) => /\b(ceo|executive|manager|director|chief|cmo|cto|cfo)\b/i.test(r))
  const front = roles.some((r) => /reception|customer service/i.test(r))
  return seats(c.positions)
    .filter(
      (s) =>
        !used.has(s.id) &&
        (c.released.includes(s.id) || s.kind === 'cubicle' || (s.kind === 'office' ? manager : front)),
    )
    .sort((a, b) => Number(b.kind === 'reception' && front) - Number(a.kind === 'reception' && front))
}
