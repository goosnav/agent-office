import { useEffect, useRef, useState } from 'react'
import type { CatalogRoot, CatalogView, NativePluginSkill } from '../core/catalog'
import { catalog, desktop, openLibraryFolder } from './client'
import { Glyph } from './Glyph'
import { Icon, useOffice } from './shared'
import './catalog.css'

type Location = { company: string; root: CatalogRoot; parts: string[] }

function useCatalog({ company, root, parts }: Location, file?: string) {
  const panel = useRef<HTMLDivElement>(null)
  const [view, setView] = useState<CatalogView>()
  useEffect(() => {
    let closed = false
    let busy = false
    async function refresh() {
      // Office keeps the inspector mounted when the visitor goes back to walking.
      if (busy || document.hidden || !panel.current?.getClientRects().length) return
      busy = true
      const next = await catalog(company, root, file ? [...parts, file] : parts).catch((err) => ({
        entries: [],
        error: err instanceof Error ? err.message : 'Local files unavailable.',
      }))
      if (!closed) setView(next)
      busy = false
    }
    // Scan the native plugin stores only on request. A review is bound to
    // the selected digest, so it can't silently switch versions either.
    if (root === 'plugins') setView(undefined)
    void refresh()
    const timer = root === 'plugins' ? undefined : setInterval(refresh, 2000)
    return () => {
      closed = true
      clearInterval(timer)
    }
  }, [company, root, parts, file])
  return [panel, view] as const
}

function reference(path: string) {
  return `@${/\s/.test(path) ? JSON.stringify(path) : path}`
}

function PluginReview({ company, item }: { company: string; item: NativePluginSkill }) {
  const { e } = useOffice()
  const [parts] = useState([item.id, item.digest])
  const [panel, view] = useCatalog({ company, root: 'plugins', parts })
  const [copied, setCopied] = useState('')
  const grant = `plugin ${item.digest} ${item.id}`
  const desk = e.kind === 'ai' ? e.id : 'EMPLOYEE-ID'
  return (
    <div className="pluginReview" ref={panel}>
      <strong>{item.skill}</strong>
      <small>
        {item.marketplace} · {item.version} · {item.license ?? 'License unspecified'}
      </small>
      {view?.text ? (
        <>
          <textarea readOnly rows={9} aria-label="Skill instructions" value={view.text} />
          <p>
            Review the instructions and license before sharing. The employee’s model receives requested pages
            during Assign. Those pages enter company history.
          </p>
          <p>
            Add this line to <code>desks/{desk}/tools.txt</code> for one desk or{' '}
            <code>permissions/manager.txt</code> for all managers, including future hires. Remove the line to
            revoke access.
          </p>
          <code className="pluginGrant">{grant}</code>
          <div className="row">
            <button
              type="button"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(grant)
                  setCopied('Copied')
                } catch {
                  setCopied('Select and copy the line above.')
                }
              }}
            >
              <Icon name="copy" /> Copy grant
            </button>
            <small role="status">{copied}</small>
          </div>
        </>
      ) : (
        <small role="status">{view?.error ?? 'Reading skill…'}</small>
      )}
    </div>
  )
}

function Plugins({ company }: { company: string }) {
  const [parts, refresh] = useState<string[]>([])
  const [panel, view] = useCatalog({ company, root: 'plugins', parts })
  const [search, filter] = useState('')
  const [selected, select] = useState<NativePluginSkill>()
  const matches = view?.plugins?.filter((item) => item.id.toLowerCase().includes(search.trim().toLowerCase()))
  return (
    <div className="catalog pluginBrowser" ref={panel}>
      <p>
        Browse installed Codex and Claude skills. Only local instructions are available. Apps, hooks and
        native tools stay off.
      </p>
      <div className="row">
        <input
          type="search"
          aria-label="Search plugin skills"
          placeholder="Find a plugin or skill"
          value={search}
          onChange={(event) => {
            filter(event.target.value)
            select(undefined)
          }}
        />
        <button
          type="button"
          disabled={!view}
          onClick={() => {
            select(undefined)
            refresh([])
          }}
        >
          <Glyph name="refresh" /> Refresh
        </button>
      </div>
      <small role="status">
        {!view
          ? 'Looking for local skills…'
          : view.error ||
            (!view.plugins?.length
              ? 'No eligible skills found in the default plugin folders.'
              : !matches?.length
                ? 'No matching skills.'
                : `${matches.length} ${matches.length === 1 ? 'skill' : 'skills'} · Select to review`)}
      </small>
      {!!matches?.length && (
        <div className="catalogList">
          {matches.map((item) => (
            <button
              key={item.id}
              className="entry"
              type="button"
              aria-expanded={selected === item}
              onClick={() => select(selected === item ? undefined : item)}
            >
              <span>
                {item.skill}
                <small>
                  {item.provider === 'codex' ? 'Codex' : 'Claude'} · {item.plugin}
                </small>
              </span>
              <Icon name="preview" />
            </button>
          ))}
        </div>
      )}
      {selected && <PluginReview key={selected.id} company={company} item={selected} />}
    </div>
  )
}

function Preview({ location, name }: { location: Location; name: string }) {
  const [panel, view] = useCatalog(location, name)
  const { root, parts } = location
  const folders = root === 'desk' ? parts.slice(1) : parts
  return (
    <div ref={panel}>
      {view?.text !== undefined ? (
        <>
          <small>
            In Talk or an assignment, use{' '}
            <code>{reference([root === 'tools' ? 'guide' : root, ...folders, name].join('/'))}</code>
          </small>

          <pre>{view.text || 'Empty file.'}</pre>
        </>
      ) : (
        <small>{view ? view.error || 'No text preview available.' : 'Reading…'}</small>
      )}
    </div>
  )
}

function Folder({ location, go }: { location: Location; go: (parts: string[]) => void }) {
  const [panel, view] = useCatalog(location)
  const [selected, select] = useState('')
  const [opening, setOpening] = useState(false)
  const [plugins, showPlugins] = useState(false)
  const [openError, setOpenError] = useState('')
  const { root, parts } = location
  const nested = parts.length > (root === 'desk' ? 1 : 0)
  const label = { desk: 'Desk files', library: 'Library folder', tools: 'Tools folder', plugins: 'Plugins' }[
    root
  ]
  async function openFolder(path: string[]) {
    setOpening(true)
    setOpenError('')
    try {
      await openLibraryFolder(location.company, path.join('/'))
    } catch {
      setOpenError('Could not open the file manager. Browse here or copy the folder path.')
    } finally {
      setOpening(false)
    }
  }
  return (
    <div className="catalog" ref={panel}>
      <div className="row">
        {nested && (
          <button
            type="button"
            className="iconButton"
            aria-label="Up one folder"
            title="Up one folder"
            onClick={() => go(parts.slice(0, -1))}
          >
            <Glyph name="back" />
          </button>
        )}
        <strong>{nested ? parts.at(-1) : label}</strong>
        {root === 'tools' && !nested && (
          <button
            type="button"
            className="catalogOpen"
            aria-expanded={plugins}
            onClick={() => showPlugins(!plugins)}
          >
            <Icon name="circuit" /> Plugins
          </button>
        )}
        {root === 'library' && view?.path && (
          <button
            className="catalogOpen"
            type="button"
            title="Open this folder in your file manager"
            disabled={opening}
            onClick={() => openFolder(parts)}
          >
            <Icon name="folder-open" /> Open folder
          </button>
        )}
      </div>
      {plugins && <Plugins company={location.company} />}
      {root !== 'desk' && view?.path && (
        <input
          readOnly
          aria-label={label}
          title={view.path}
          value={view.path}
          onFocus={(ev) => ev.currentTarget.select()}
          onClick={(ev) => ev.currentTarget.select()}
        />
      )}
      {!view && <small>Reading…</small>}
      {openError && <small role="status">{openError}</small>}
      {view?.error && <small role="status">{view.error}</small>}
      {view && !view.entries.length && !view.error && (
        <small>
          {root === 'desk' && !nested
            ? 'Add files to the files folder inside this desk.'
            : 'Files added to this folder appear here.'}
        </small>
      )}
      {!!view?.entries.length && (
        <div className="catalogList">
          {view.entries.map(({ name, kind, digest }) => (
            <div key={name} className={root === 'library' && kind !== 'file' ? 'catalogFolder' : undefined}>
              <button
                type="button"
                className="entry"
                aria-label={name}
                title={
                  root === 'library' && kind !== 'file' ? `Open ${name} in your file manager` : undefined
                }
                disabled={kind !== 'file' && opening}
                aria-expanded={kind === 'file' ? selected === name : undefined}
                onClick={() => {
                  if (kind === 'file') select(selected === name ? '' : name)
                  else if (root === 'library') void openFolder([...parts, name])
                  else go([...parts, name])
                }}
              >
                <Icon name={kind === 'file' ? 'file' : 'folder'} />
                <span>{name}</span>
                {kind === 'repository' && <small>Repository</small>}
              </button>
              {root === 'library' && kind !== 'file' && (
                <button
                  type="button"
                  className="catalogBrowse"
                  aria-label={`Browse ${name}`}
                  title={`Browse ${name} in Agent Office`}
                  onClick={() => go([...parts, name])}
                >
                  Browse <Icon name="forward" />
                </button>
              )}
              {root === 'tools' && digest && (
                <details key={digest}>
                  <summary>Approval for {name}</summary>
                  <p>
                    After reviewing the code, add this line to one desk’s tools.txt or a rank file such as
                    permissions/manager.txt. Rank access includes future hires.
                  </p>
                  <pre>
                    {digest} {name}
                  </pre>
                  <small>
                    In Assign, employees can choose approved tools. In Ollama Talk, start a line with{' '}
                    <code>{reference(`tools/${name}`)}</code> followed by a space and input.
                  </small>
                </details>
              )}
              {kind === 'file' && selected === name && <Preview location={location} name={name} />}
            </div>
          ))}
        </div>
      )}
      {view?.more && <small>Only part of this folder is shown.</small>}
    </div>
  )
}

function Browser({ company, root, employee }: { company: string; root: CatalogRoot; employee: string }) {
  const [parts, go] = useState<string[]>(root === 'desk' ? [employee] : [])
  return <Folder key={parts.join('/')} location={{ company, root, parts }} go={go} />
}

export default function Catalog({ root }: { root: CatalogRoot }) {
  const { c, e } = useOffice()
  if (!desktop || c.example || c.reviewOnly) return null
  if (root === 'plugins') return <Plugins key={c.id} company={c.id} />
  return <Browser key={`${c.id}/${root}/${e.id}`} company={c.id} root={root} employee={e.id} />
}
