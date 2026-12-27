import type { Positions } from '../core/types'
import { plan } from '../views/spatialPlan'

export function Mini({ size }: { size: Positions }) {
  const layout = plan(size)
  return (
    <svg viewBox="-21 -21 42 42" width="82" height="82" aria-hidden="true">
      <rect
        x={-layout.half}
        y={-layout.half}
        width={2 * layout.half}
        height={2 * layout.half}
        fill="#fffbea"
        stroke="#555"
        strokeWidth=".65"
      />
      {layout.rooms.map((r) => (
        <rect
          key={r.name}
          x={r.x - r.w / 2}
          y={r.z - r.d / 2}
          width={r.w}
          height={r.d}
          fill={r.name.startsWith('Conference') ? '#b6d3e0' : '#c2dbce'}
          stroke="#777"
          strokeWidth=".25"
        />
      ))}
      {layout.stations.map((s) => (
        <rect
          key={s.id}
          x={s.x - 0.85}
          y={s.z - 0.65}
          width="1.7"
          height="1.3"
          fill={s.id === 'O01' ? '#ad3721' : '#5a6765'}
        />
      ))}
    </svg>
  )
}
