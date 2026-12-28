import { Activity, type ReactNode, useEffect, useState } from 'react'
import { directory, roster } from '../core/team'
import { preference, tabPreference } from './client'
import { Glyph } from './Glyph'
import { Inspector } from './Inspector'
import { briefingStatus, ClosePanel, Heading, Icon, OfficeContext, useOffice } from './shared'

const tabs = [
  ['directory', 'Directory', <Glyph name="list" key="directory" />],
  ['messages', 'Messages', <Glyph name="talk" key="messages" />],
  ['mail', 'Mail', <Glyph name="mail" key="mail" />],
  ['meetings', 'Meetings', <Glyph name="meeting" key="meetings" />],
  ['work', 'My work', <Icon name="check" key="work" />],
  ['library', 'Library', <Icon name="book" key="library" />],
  ['files', 'File Room', <Icon name="folder" key="files" />],
  ['management', 'Management', <Icon name="tree" key="management" />],
  ['controls', 'Controls', <Glyph name="manage" key="controls" />],
] as const
const slot = (id: string) => `${id}/commands`
export function savedWorkspace(id: string) {
  const key = tabPreference(slot(id)) || preference(slot(id))
  return tabs.find(([name]) => name === key)?.[0] ?? 'directory'
}

export function CommandDesk({ children }: { children: ReactNode }) {
  const office = useOffice()
  const { c, section, open } = office
  const active = section.startsWith('approvals')
    ? 'work'
    : section === 'talk'
      ? 'messages'
      : tabs.some(([key]) => key === section)
        ? section
        : 'directory'
  useEffect(() => {
    tabPreference(slot(c.id), active)
    preference(slot(c.id), active)
  }, [c.id, active])

  // Keep an unsent letter or meeting invitation intact while consulting a
  // different tab. Hidden forms neither poll nor participate in focus order.
  const draft = section === 'mail' || section === 'meetings'
  return (
    <div className="commandDesk">
      <nav aria-label="Office workspaces" className="workspaceNav">
        {tabs.map(([id, label, icon]) => (
          <button
            key={id}
            type="button"
            aria-label={label}
            title={label}
            aria-current={active === id ? 'page' : undefined}
            onClick={() => open(id)}
          >
            {icon}
            <span>{label}</span>
          </button>
        ))}
      </nav>
      <div className="workspacePane">
        {['mail', 'meetings'].map((key) => (
          <Activity key={key} mode={section === key ? 'visible' : 'hidden'}>
            <OfficeContext.Provider value={{ ...office, section: key }}>
              <Inspector inOffice embedded />
            </OfficeContext.Provider>
          </Activity>
        ))}
        {!draft &&
          (section === 'controls' ? (
            children
          ) : section === 'directory' ? (
            <Rail inOffice embedded />
          ) : (
            <Inspector inOffice embedded />
          ))}
      </div>
    </div>
  )
}

const places = [
  ['work', 'My work', 'check'],
  ['history', 'Assignments', 'copy'],
  ['performance', 'Performance', 'grid'],
  ['management', 'Management', 'tree'],
  ['files', 'File Room', 'folder'],
  ['library', 'Library', 'book'],
  ['mail', 'Mail', 'mail'],
  ['meetings', 'Meetings', 'monitor'],
  ['board', 'Corkboard', 'star'],
  ['connections', 'Server Rack', 'settings'],
  ['tools', 'Supply Corner', 'grid'],
  ['cases', 'Reception', 'home'],

  ['activity', 'Activity', 'file'],
  ['plan', 'Floor plan', 'tree'],
]
export function Rail({ inOffice, embedded = false }: { inOffice: boolean; embedded?: boolean }) {
  const { c, e, section, select, open } = useOffice()
  const [query, Q] = useState('')
  const shown = directory(c, query)
  const found = places.filter(
    ([key, label]) =>
      (!embedded || query || !tabs.some(([id]) => id === key)) &&
      label.toLowerCase().includes(query.toLowerCase()),
  )
  return (
    <nav className="panel rail" aria-label="Directory">
      <Heading>
        Directory · {roster(c).filter((p) => p.kind === 'ai').length}/{c.positions}
        {!embedded && <ClosePanel inOffice={inOffice} />}
      </Heading>
      <div className="find">
        <Icon name="search" />
        <input
          type="search"
          id="find"
          aria-label="Find"
          placeholder="Name, role or desk"
          value={query}
          onChange={(ev) => Q(ev.target.value)}
          onKeyDown={(ev) => {
            if (ev.key === 'Enter') {
              if (shown.length) select(shown[0].id)
              else if (found.length) open(found[0][0])
            }
          }}
        />
      </div>
      <div className="staff">
        {shown.map((p) => (
          <button
            className="entry"
            type="button"
            key={p.id}
            aria-current={p === e}
            onClick={() => select(p.id)}
          >
            {p.kind === 'human' ? (
              <Glyph name="locate" />
            ) : (
              <span className="shirt" style={{ backgroundColor: p.color }} />
            )}
            <span>
              {p.name}
              {shown.some((other) => other !== p && other.name === p.name) && ` · ${p.id}`}
              <small>{briefingStatus(c, p) ?? p.roles.join(', ')}</small>
            </span>
            <span>{p.kind === 'human' ? 'You' : p.station}</span>
          </button>
        ))}
        {!shown.length && <p>No employee found.</p>}
      </div>
      <div className="hire">
        <button type="button" title="Hire an employee" onClick={() => open('hire')}>
          <Glyph name="add" /> Hire employee…
        </button>
      </div>
      <Heading>{embedded ? 'Other services' : 'Company'}</Heading>
      <div className="places">
        {found.map(([k, label, icon]) => (
          <button
            type="button"
            className="entry"
            aria-current={section === k}
            key={k}
            onClick={() => open(k)}
          >
            {k === 'mail' ? (
              <Glyph name="mail" />
            ) : k === 'meetings' ? (
              <Glyph name="meeting" />
            ) : k === 'plan' ? (
              <Glyph name="map" />
            ) : (
              <Icon name={icon} />
            )}
            {label}
          </button>
        ))}
      </div>
    </nav>
  )
}
