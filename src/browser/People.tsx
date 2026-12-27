import { lazy, Suspense, useState } from 'react'
import { available, seats } from '../core/seats'
import { analysts, ceo, colors, offline, roster } from '../core/team'
import type { Positions, Profile } from '../core/types'
import { desktop } from './client'
import { Glyph } from './Glyph'
import { attempt, Heading, modelName, useOffice } from './shared'

const Preview = lazy(() => import('../views/spatialPreview'))
function freeColor(used: string[]) {
  const palette = colors.find((color) => !used.includes(color))
  if (palette) return palette
  const hue = crypto.getRandomValues(new Uint8Array(3))
  // Prefer a visible shade against the bright desk. Avoid repeating another employee's shirt.
  const occupied = new Set(used.map((v) => v.toLowerCase()))
  for (let i = 0; i <= used.length; i++) {
    const hex = Array.from(hue, (v, channel) =>
      (43 + ((v + (channel === 0 ? i : 0)) % 166)).toString(16).padStart(2, '0'),
    ).join('')
    if (!occupied.has(`#${hex}`)) return `#${hex}`
  }
  return colors[0]
}
function avatarURI(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(Error('Could not read the character file.'))
    reader.onload = () =>
      resolve(String(reader.result).replace(/^data:[^,]*,/, 'data:model/gltf-binary;base64,'))
    reader.readAsDataURL(file)
  })
}
export function People({ hire }: { hire: boolean }) {
  const { c, e, send, select, open, section, error } = useOffice()
  const initial = hire
    ? {
        ...analysts[0],
        name: '',
        roles: [''],
        model: c.models[0] ?? offline,
        color: freeColor(roster(c).map((p) => p.color)),
      }
    : e
  const [name, N] = useState(initial.name),
    [roles, R] = useState(initial.roles.join(', ')),
    [charter, C] = useState(hire ? '' : initial.charter),
    [personality, P] = useState(hire ? '' : initial.personality)
  const [color, setColor] = useState(initial.color),
    [model, M] = useState(initial.model),
    [avatar, A] = useState(initial.avatar)
  const [station, S] = useState(hire ? (section.split(':')[1] ?? '') : e.station)
  const [swap, setSwap] = useState(false)
  const [busy, setBusy] = useState(false)
  const [revision] = useState(e.revision)
  const roleList = roles
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
  const options = available(c, roleList)
  const manager = ceo(c)
  const field = { name, roles: roleList, color, model, avatar, charter, personality }
  async function add(people: (Profile & { station?: string })[]) {
    if (await send({ type: 'hire', people })) select(`E-${100 + c.employees.length}`)
  }
  function preset(p: Profile) {
    N(p.name)
    R(p.roles.join(', '))
    C(p.charter)
    P(p.personality)
  }
  return (
    <>
      {hire && (
        <>
          <Heading>New employee</Heading>
          <section>
            <div className="row">
              {analysts.map((p) => (
                <button type="button" key={p.name} onClick={() => preset(p)}>
                  {p.name} preset
                </button>
              ))}
            </div>
            {roster(c).length === 1 && (
              <>
                <p>
                  For a stock check, {analysts[0].name} prepares the file and {analysts[1].name} independently
                  reviews it.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    const used = roster(c).map((p) => p.color)
                    void add(
                      analysts.map((p) => {
                        const shade = used.includes(p.color) ? freeColor(used) : p.color
                        used.push(shade)
                        return { ...p, model, color: shade }
                      }),
                    )
                  }}
                >
                  <Glyph name="add" /> Hire {analysts[0].name} and {analysts[1].name}
                </button>
              </>
            )}
          </section>
        </>
      )}
      <Heading>{hire ? 'Profile' : 'My job and profile'}</Heading>
      <form
        aria-busy={busy}
        onSubmit={async (ev) => {
          ev.preventDefault()
          if (hire) await add([{ ...field, station: station || undefined }])
          else if (e.revision !== revision)
            error(
              'The employee profile changed in another view. Return to Progress and reopen Manage to compare.',
            )
          else if (await send({ type: 'edit', id: e.id, ...field })) open('progress')
        }}
      >
        <label>
          Name
          <input required value={name} onChange={(ev) => N(ev.target.value)} />
        </label>
        <label>
          Roles, separated by commas
          <input required value={roles} onChange={(ev) => R(ev.target.value)} />
        </label>
        <label>
          Job description
          <textarea required rows={3} value={charter} onChange={(ev) => C(ev.target.value)} />
        </label>
        <label>
          Personality
          <textarea required rows={3} value={personality} onChange={(ev) => P(ev.target.value)} />
        </label>
        <Suspense fallback={<span aria-busy="true">Loading preview…</span>}>
          <Preview employee={{ ...e, ...field }} />
        </Suspense>
        <label>
          Clothing color
          <input type="color" value={color} onChange={(ev) => setColor(ev.target.value)} />
        </label>
        <div className="row">
          {colors.map((v) => (
            <button
              type="button"
              aria-label={`Wear ${v}`}
              aria-pressed={v === color}
              key={v}
              className="swatch"
              style={{ backgroundColor: v }}
              onClick={() => setColor(v)}
            />
          ))}
        </div>
        <label>
          Custom character · GLB
          <input
            type="file"
            accept=".glb"
            onChange={(ev) => {
              const f = ev.target.files?.[0]
              if (!f) return
              setBusy(true)
              attempt(async () => {
                if (f.size > 8500000) throw Error('Use a GLB smaller than 8.5 MB.')
                const data = await avatarURI(f)
                const { validateAvatar } = await import('../views/spatialAvatar')
                await validateAvatar(data)
                A(data)
              }, error).finally(() => setBusy(false))
            }}
          />
        </label>
        {avatar && (
          <button type="button" onClick={() => A(undefined)}>
            Use office character
          </button>
        )}
        {(hire || e.kind === 'ai') && (
          <>
            <label>
              Execution profile
              <select value={model} onChange={(ev) => M(ev.target.value)}>
                {[offline, ...c.models].map((m) => (
                  <option key={m} value={m}>
                    {modelName(m)}
                  </option>
                ))}
              </select>
            </label>
            <p>{model === offline ? 'Local rules use no AI.' : 'Local Ollama · no external actions'}</p>
            {desktop && !c.example && (
              <button type="button" onClick={() => open('connections')}>
                Server Rack…
              </button>
            )}
          </>
        )}
        {hire && (
          <label>
            Station · {options.length} eligible
            <select value={station} onChange={(ev) => S(ev.target.value)}>
              <option value="">First available</option>
              {options.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.id} · {s.label}
                </option>
              ))}
            </select>
          </label>
        )}
        <button className="primary" type="submit" disabled={busy}>
          {hire && !busy && <Glyph name="add" />}{' '}
          {busy ? 'Checking GLB…' : hire ? 'Hire employee' : 'Save profile'}
        </button>
      </form>
      {!hire && (
        <>
          <Heading>Placement and authority</Heading>
          <section>
            <label>
              Move desk
              <select value={station} onChange={(ev) => S(ev.target.value)}>
                {[e.station, ...available(c, e.roles).map((s) => s.id)].map((id) => (
                  <option key={id}>{id}</option>
                ))}
              </select>
            </label>
            <button
              type="button"
              disabled={station === e.station}
              onClick={() => send({ type: 'move', id: e.id, station })}
            >
              Move to {station}
            </button>
            {manager !== e && (
              <>
                <p>{manager.name} will give up the CEO role. The human owner keeps account control.</p>
                <label>
                  <input type="checkbox" checked={swap} onChange={(ev) => setSwap(ev.target.checked)} /> Swap{' '}
                  {manager.station} and {e.station}
                </label>
                <button type="button" onClick={() => send({ type: 'transfer', id: e.id, swap })}>
                  Transfer CEO to {e.name}
                </button>
                {e.kind === 'ai' && (
                  <button
                    type="button"
                    onClick={async () => {
                      if (
                        confirm('Archive this role and release the desk?') &&
                        (await send({ type: 'retire', id: e.id }))
                      )
                        select(manager.id)
                    }}
                  >
                    Retire employee…
                  </button>
                )}
              </>
            )}
          </section>
        </>
      )}
    </>
  )
}
export function Plan() {
  const { c, send } = useOffice()
  const [size, setSize] = useState<Positions>(c.positions)
  const [mapping, map] = useState(Object.fromEntries(roster(c).map((e) => [e.id, e.station])))
  const options = seats(size)
  return (
    <>
      <Heading>Floor plan</Heading>
      <section>
        <p>
          {roster(c).length} staffed · {c.positions - roster(c).length} vacant · {available(c, []).length}{' '}
          general seats
        </p>
        <label>
          Preview plan
          <select value={size} onChange={(ev) => setSize(Number(ev.target.value) as Positions)}>
            {[16, 32, 64].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
        {roster(c).map((e) => (
          <label key={e.id}>
            {e.name}
            <select value={mapping[e.id]} onChange={(ev) => map({ ...mapping, [e.id]: ev.target.value })}>
              <option value="">Choose desk</option>
              {options.map((s) => (
                <option key={s.id}>{s.id}</option>
              ))}
            </select>
          </label>
        ))}
        <button type="button" onClick={() => send({ type: 'resize', positions: size, mapping })}>
          Apply desk map
        </button>
      </section>
      <Heading>Reserved stations</Heading>
      <section>
        {seats(c.positions)
          .filter((s) => s.kind !== 'cubicle')
          .map((s) => (
            <div className="row" key={s.id}>
              {s.id} · {s.kind}
              <button type="button" onClick={() => send({ type: 'release', station: s.id })}>
                {c.released.includes(s.id) ? 'Reserve' : 'Release'}
              </button>
            </div>
          ))}
      </section>
    </>
  )
}
