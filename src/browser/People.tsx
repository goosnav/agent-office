import { lazy, Suspense, useState } from 'react'
import { canStaff } from '../core/ranks'
import { available, seats } from '../core/seats'
import { callType, isHosted, isPlan, planModel } from '../core/source'
import { ceo, colors, offline, roster } from '../core/team'
import type { Positions, Profile } from '../core/types'
import { desktop } from './client'
import { EmployeePicker } from './EmployeePicker'
import { Glyph } from './Glyph'
import { EmployeeModel, SupervisionFields, useSupervision } from './Organization'
import { newEmployee, RankPicker, RoleTemplate, StaffingChoice } from './StarterTeam'
import { attempt, Heading, useOffice } from './shared'

const Preview = lazy(() => import('../views/spatialPreview'))

function ShopifyAccess({ model, rankChanged }: { model: string; rankChanged: boolean }) {
  const { c, e, send } = useOffice()
  const [saving, setSaving] = useState(false)
  const granted = !!c.shopify?.includes(e.id)
  const codex = planModel(model)?.source === 'codex' && c.models.includes(model)
  const changing = model !== e.model || rankChanged
  if (!desktop || c.example || c.reviewOnly || (!granted && !codex)) return null
  return (
    <>
      <label>
        <input
          type="checkbox"
          checked={granted}
          disabled={saving || (!granted && changing)}
          onChange={async (ev) => {
            setSaving(true)
            try {
              await send({ type: 'shopify', id: e.id, enabled: ev.target.checked })
            } finally {
              setSaving(false)
            }
          }}
        />{' '}
        Shopify · Read only
      </label>
      <small>
        Codex can read your store name, product titles, inventory, catalog counts and aggregate sales through
        ChatGPT’s Shopify connection.{' '}
        {changing
          ? granted
            ? 'Saving this rank or model removes access.'
            : 'Save the profile before enabling access.'
          : granted
            ? 'Removing access stops active work.'
            : 'Access starts immediately.'}
      </small>
    </>
  )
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
  const { c, e, send, select, switchEmployee, open, section, error } = useOffice()
  const people = roster(c)
  const initialStation = hire ? (section.split(':')[1] ?? '') : e.station
  const [initial] = useState<Profile>(() =>
    hire
      ? {
          ...newEmployee(people, initialStation),
          model: c.models.find(isPlan) ?? c.models.find((m) => !isHosted(m)) ?? offline,
        }
      : e,
  )
  const [name, N] = useState(initial.name),
    [roles, R] = useState(initial.roles.join(', ')),
    [charter, C] = useState(initial.charter),
    [personality, P] = useState(initial.personality)
  const [color, setColor] = useState(initial.color),
    [model, M] = useState(initial.model),
    [avatar, A] = useState(initial.avatar)
  const [station, S] = useState(initialStation)
  const [rank, setRank] = useState(initial.rank ?? 'specialist')
  const [staffing, grant] = useState(canStaff(rank))
  const [develop, setDevelop] = useState(true)
  const [swap, setSwap] = useState(false)
  const [busy, setBusy] = useState(false)
  const [revision] = useState(e.revision)
  const draft = useSupervision(c, e)
  const roleList = roles
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
  const options = available(c, roleList)
  const unavailable = hire && !!station && !options.some((seat) => seat.id === station)
  const manager = ceo(c)
  const field = { name, roles: roleList, color, model, avatar, charter, personality }
  const canDevelop =
    hire &&
    desktop &&
    !c.example &&
    !c.reviewOnly &&
    !c.paused &&
    !c.allHands &&
    model !== offline &&
    c.models.includes(model)
  const request = !hire && c.memos.find((m) => m.profile && m.recipient === e.id)
  const brief = request && c.memos.find((m) => m.replyTo === request.id)
  const profileEdited =
    name !== initial.name ||
    roles !== initial.roles.join(', ') ||
    charter !== initial.charter ||
    personality !== initial.personality ||
    color !== initial.color ||
    avatar !== initial.avatar
  const edited =
    profileEdited ||
    model !== initial.model ||
    (hire ? rank !== (initial.rank ?? 'specialist') || staffing !== canStaff(rank) : draft.changed)
  function leave() {
    return (
      !busy &&
      ((!edited && station === initialStation && !swap) ||
        confirm(`Discard the unsaved changes to ${name.trim() || initial.name}?`))
    )
  }
  async function add(people: (Profile & { station?: string; staffing?: boolean })[]) {
    if (await send({ type: 'hire', people, ...(canDevelop && develop ? { develop: true } : {}) }))
      select(`E-${100 + c.employees.length}`)
  }
  return (
    <>
      <Heading>{hire ? 'New employee' : 'My job and profile'}</Heading>
      <form
        aria-busy={busy}
        onSubmit={async (ev) => {
          ev.preventDefault()
          if (hire)
            await add([{ ...field, rank, ...(staffing ? { staffing } : {}), station: station || undefined }])
          else if (e.revision !== revision || draft.stale)
            error(
              'The employee profile changed in another view. Return to Progress and reopen Manage to compare.',
            )
          else if (!draft.blocked && edited) {
            const saved = profileEdited
              ? await send({
                  type: 'edit',
                  id: e.id,
                  ...field,
                  ...(draft.changed ? { supervision: draft.fields } : {}),
                })
              : await send({
                  type: 'supervision',
                  id: e.id,
                  ...draft.fields,
                  ...(model !== initial.model ? { model } : {}),
                })
            if (saved) open('progress')
          }
        }}
      >
        <EmployeePicker
          people={people}
          index={hire ? -1 : people.indexOf(e)}
          disabled={busy}
          allowHire={hire || people.length <= c.positions}
          pick={(index) => {
            if (!leave()) return
            if (index < 0) open('hire')
            else switchEmployee(people[index].id)
          }}
        />
        {!hire && <SupervisionFields employee={e} draft={draft} model={model} />}
        {(hire || e.kind === 'ai') && (
          <>
            <EmployeeModel
              value={model}
              change={(next) => {
                M(next)
                setDevelop(!isHosted(next))
              }}
            />
            {!hire && <ShopifyAccess model={model} rankChanged={draft.rank !== draft.initial.rank} />}
            {canDevelop && (
              <>
                <label>
                  <input type="checkbox" checked={develop} onChange={(ev) => setDevelop(ev.target.checked)} />{' '}
                  Develop profile with AI
                </label>
                <small>One {callType(model)} call per new employee drafts an editable role brief.</small>
              </>
            )}
          </>
        )}
        <div className="row profileActions">
          {!hire && (
            <button className="primary" type="submit" disabled={busy || draft.blocked || !edited}>
              Save profile
            </button>
          )}
          {desktop && !c.example && (hire || e.kind === 'ai') && (
            <button type="button" onClick={() => leave() && open('connections')}>
              Server Rack…
            </button>
          )}
        </div>
        <div className="row">
          <RoleTemplate
            profile={field}
            apply={(job) => {
              if (!name.trim()) N(initial.name)
              R(job.roles.join(', '))
              C(job.charter)
              P(job.personality)
            }}
          />
          {hire && (
            <RankPicker
              value={rank}
              change={(next) => {
                setRank(next)
                grant(canStaff(next))
              }}
            />
          )}
        </div>
        {hire && canStaff(rank) && <StaffingChoice enabled={staffing} change={grant} />}
        {request && !brief && <small role="status">AI role brief · {request.failure || request.state}</small>}
        {brief && (
          <details>
            <summary>AI role brief</summary>
            <p>Initial draft. Edit the copy in desks/{e.id}/role.md.</p>
            <pre>{brief.body}</pre>
          </details>
        )}
        <label>
          Name
          <input required maxLength={180} value={name} onChange={(ev) => N(ev.target.value)} />
        </label>
        <label>
          Roles, separated by commas
          <input
            required
            value={roles}
            onChange={(ev) => R(ev.target.value)}
            title={
              !hire && e.kind === 'human'
                ? 'Add a business role to receive questions in My work.'
                : 'The first job after CEO is primary. Other jobs provide backup coverage.'
            }
          />
          {!hire && e.kind === 'human' && (
            <small>Additional job titles accept employee questions in My work.</small>
          )}
        </label>
        <label>
          Job description
          <textarea
            aria-label="Job description"
            required
            maxLength={4000}
            rows={3}
            value={charter}
            onChange={(ev) => C(ev.target.value)}
          />
        </label>
        <label>
          Personality
          <textarea
            aria-label="Personality"
            required
            maxLength={4000}
            rows={3}
            value={personality}
            onChange={(ev) => P(ev.target.value)}
          />
        </label>
        {(hire || e.kind === 'ai') && (
          <>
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
          </>
        )}
        {hire && (
          <label>
            Station · {options.length} eligible
            <select value={station} onChange={(ev) => S(ev.target.value)}>
              <option value="">First available</option>
              {unavailable && (
                <option value={station} disabled>
                  {station} · Unavailable
                </option>
              )}
              {options.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.id} · {s.label}
                </option>
              ))}
            </select>
          </label>
        )}
        {unavailable && <small>Choose another station or a role eligible for {station}.</small>}
        {hire && (
          <button className="primary" type="submit" disabled={busy || unavailable || c.reviewOnly}>
            {!busy && <Glyph name="add" />} {busy ? 'Checking GLB…' : 'Hire employee'}
          </button>
        )}
      </form>
      {!hire && (e.kind === 'ai' || manager !== e) && (
        <>
          <Heading>{e.kind === 'ai' ? 'Placement and authority' : 'Leadership'}</Heading>
          <section>
            {e.kind === 'ai' && (
              <>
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
                  disabled={c.reviewOnly || station === e.station}
                  onClick={() => send({ type: 'move', id: e.id, station })}
                >
                  Move to {station}
                </button>
              </>
            )}
            {manager !== e && (
              <>
                <p>{manager.name} will give up the CEO role. The human owner keeps account control.</p>
                {manager.kind === 'ai' && e.kind === 'ai' && (
                  <label>
                    <input type="checkbox" checked={swap} onChange={(ev) => setSwap(ev.target.checked)} />{' '}
                    Swap {manager.station} and {e.station}
                  </label>
                )}
                <button
                  type="button"
                  disabled={c.reviewOnly || e.paused}
                  onClick={async () => {
                    if (await send({ type: 'transfer', id: e.id, swap })) open('progress')
                  }}
                >
                  Transfer CEO to {e.name}
                </button>
                {e.kind === 'ai' && (
                  <button
                    type="button"
                    disabled={c.reviewOnly}
                    onClick={async () => {
                      if (
                        confirm(
                          `Archive ${e.name} and release the desk? Direct reports move to the next supervisor.`,
                        ) &&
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
  const seated = roster(c).filter((p) => p.kind === 'ai')
  const [mapping, map] = useState(Object.fromEntries(seated.map((e) => [e.id, e.station])))
  const options = seats(size)
  return (
    <>
      <Heading>Floor plan</Heading>
      <section>
        <p>
          {seated.length} staffed · {c.positions - seated.length} vacant · {available(c, []).length} general
          seats
        </p>
        <label>
          Preview plan
          <select value={size} onChange={(ev) => setSize(Number(ev.target.value) as Positions)}>
            {[16, 32, 64].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
        {seated.map((e) => (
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
