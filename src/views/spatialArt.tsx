import type { Station, Rect, Fixture } from './spatialPlan'

export const translate = (p: { x: number; z: number }) => `translate(${p.x} ${p.z})`
export const box = (r: Rect) => ({ x: r.x - r.w / 2, y: r.z - r.d / 2, width: r.w, height: r.d })

/** The plan is a cutaway. Symbols have the same footprint and direction as the GLB furniture. */
export function Symbols() {
  return (
    <defs>
      <pattern id="ao-tile" patternUnits="userSpaceOnUse" width="1" height="1">
        <rect width="1" height="1" fill="#f4f1e7" />
        <path d="M0 1V0H1" fill="none" stroke="#d9d7ca" strokeWidth=".05" />
      </pattern>
      <pattern id="ao-oak" patternUnits="userSpaceOnUse" width="2" height=".8">
        <rect width="2" height=".8" fill="#f8dea9" />
        <path d="M0 0H2M0 .4H2M1 .4V.8M0 0V.4" fill="none" stroke="#dbb77b" strokeWidth=".045" />
      </pattern>
      <g id="ao-plant" transform="scale(.78)">
        <circle r=".46" fill="#23362832" cy=".1" cx=".04" />
        <circle r=".37" fill="#f7f5ce" stroke="#715540" strokeWidth=".06" />
        {[0, 65, 125, 180, 238, 301].map((angle) => (
          <path
            key={angle}
            transform={`rotate(${angle})`}
            d="M0 0Q-.33-.26 .07-.55Q.34-.22 0 0"
            fill={angle % 2 ? '#87b849' : '#3d834a'}
            stroke="#2e6437"
            strokeWidth=".035"
          />
        ))}
        <circle r=".12" fill="#c6d961" />
      </g>
      <g id="ao-planter">
        <use href="#ao-plant" transform="rotate(29) scale(.82)" />
        <use href="#ao-plant" transform="scale(.54)" />
      </g>
      <g id="ao-table" stroke="#5e615c" strokeWidth=".052">
        {[-1, 1].flatMap((side) =>
          [-0.73, 0, 0.73].map((x) => (
            <rect
              key={`${side}/${x}`}
              x={x - 0.27}
              y={side * 0.72 - 0.22}
              width=".54"
              height=".44"
              rx=".12"
              fill="#6589a5"
            />
          )),
        )}
        <rect x="-1.34" y="-.41" width="2.68" height="1.12" rx=".38" fill="#142a4440" stroke="none" />
        <rect x="-1.34" y="-.56" width="2.68" height="1.12" rx=".38" fill="#fff9e8" />
        <path d="M-.44 .27h.88M0 .27v-.46" stroke="#a9a795" />
        <path d="M-.9-.14l.32-.05 .06.41-.32.05zM.6-.1l.4.05-.05.33-.4-.05z" fill="#dceef1" />
      </g>
      <g id="ao-rack" stroke="#283747" strokeWidth=".06">
        <rect x="-.65" y="-.65" width="1.3" height="1.3" fill="#495561" />
        {[-0.4, 0, 0.4].map((y) => (
          <g key={y} transform={`translate(0 ${y})`}>
            <rect x="-.53" y="-.14" width="1.06" height=".28" fill="#25323c" />
            <path d="M-.43 0h.5" stroke="#bae2e6" />
            <circle cx=".36" r=".08" fill="#b4f060" stroke="none" />
          </g>
        ))}
      </g>
      <g id="ao-shelf" transform="scale(.91 .72)">
        <rect x="-.86" y="-.49" width="1.72" height=".98" fill="#734d35" />
        {['#e39b4d', '#d3583c', '#faf3d3', '#5caaa6', '#477884', '#f9efd8', '#d24a31'].map((color, i) => (
          <path
            key={color}
            d={`M${-0.66 + i * 0.22} .34v-${0.72 - (i % 3) * 0.09}`}
            strokeWidth=".18"
            stroke={color}
          />
        ))}
        <path d="M-.8 .2H.8" stroke="#fff7" strokeWidth=".08" />
      </g>
      <g id="ao-board">
        <rect x="-.87" y="-.53" width="1.74" height="1.06" fill="#b28047" stroke="#71402e" strokeWidth=".1" />
        <path d="M-.66-.36l.55.04-.06.55-.53-.06zM.11-.33l.46-.05.09.66-.49.08z" fill="#fffddc" />
        <path d="M.02.02h.42v.36H.02z" fill="#ffe27d" />
        <path d="M-.5-.27h.12M.31-.26h.12" stroke="#ad3e27" strokeWidth=".12" />
      </g>
      <g id="ao-desk">
        <rect x="-.76" y=".14" width="1.58" height=".70" rx=".05" fill="#2a2e3240" />
        <rect x="-.76" y=".05" width="1.52" height=".74" fill="#cb9469" stroke="#716654" strokeWidth=".058" />
        <path d="M-.73.69H.73" stroke="#815038" strokeWidth=".12" />
        <rect x="-.52" y=".37" width=".78" height=".25" fill="#323f48" rx=".04" />
        <path d="M-.43.32h.61" stroke="#97c0bc" strokeWidth=".065" />
        <path d="M-.34.18H.07M.31.19h.1" stroke="#9a968c" strokeWidth=".1" />
        <path d="M.4.34h.18v.26H.4z" fill="#c6ab7c" />
        <path d="M-.49-.7h.98v.69h-.98z" fill="#2a2e3220" />
        <rect
          x="-.36"
          y="-.75"
          width=".72"
          height=".6"
          rx=".14"
          stroke="#4b5e65"
          strokeWidth=".07"
          fill="#b96450"
        />
        <path d="M-.28-.64h.56" stroke="#864438" strokeWidth=".1" />
      </g>
    </defs>
  )
}

export function Furniture({ item }: { item: Fixture }) {
  return (
    <use href={`#ao-${item.kit}`} transform={`${translate(item)} rotate(${(-item.yaw * 180) / Math.PI})`} />
  )
}

export function hashFace(id: string) {
  return [...id].reduce((a, ch) => (31 * a + ch.charCodeAt(0)) >>> 0, 0) % 3
}

export function Desk({ station, person }: { station: Station; person?: { color: string; id: string } }) {
  return (
    <g transform={`rotate(${(-station.yaw * 180) / Math.PI})`}>
      {station.partition && (
        <path
          data-partition={station.partition}
          d={station.partition === 'walled' ? 'M-.74-.73H.74V.69' : 'M-.74-.73H.74V-.25'}
          fill="none"
          stroke={station.partition === 'walled' ? '#7d6047' : '#495d76'}
          strokeWidth={station.partition === 'walled' ? '.16' : '.09'}
        />
      )}
      <use href="#ao-desk" />
      {person && (
        <g data-seated={person.id}>
          <Sprite person={person} />
        </g>
      )}
    </g>
  )
}

export function Sprite({ person }: { person: { id: string; color: string } }) {
  const face = hashFace(person.id)
  return (
    <g stroke="#343d40" strokeWidth=".06">
      <path
        d="M-.61.07L-.59-.32Q-.53-.76 0-.73Q.53-.76.59-.32L.61.07H.31L.24-.18H-.24L-.31.07Z"
        fill={person.color}
      />
      <path d="M-.58.09q.01.21.25.1V.05H-.58zM.58.09q-.01.21-.25.1V.05H.58z" fill="#f8e8ce" />
      <circle cy="-.46" r=".4" fill="#f8e8ce" />
      {[-0.15, 0.15].map((x) => (
        <g key={x}>
          {face !== 2 && (
            <circle cx={x} cy="-.31" r=".14" fill="white" strokeWidth={face === 1 ? 0.085 : 0.04} />
          )}
          <circle cx={x} cy="-.27" r=".06" fill="#222" stroke="none" />
        </g>
      ))}
      <path d="M-.1-.2Q-.14.14 0 .13Q.14.14.1-.2" fill="#f4debc" />
    </g>
  )
}
