import { useEffect, useRef, useState } from 'react'
import type { Command } from '../core/types'
import { analysts } from '../core/team'
import { attempt, Icon, useOffice } from './shared'
import { backup, download, unlock } from './backup'
import { preference } from './client'

type Setting = Record<string, (value: string | boolean) => void>
export function Appearance() {
  const [, rerender] = useState(0)
  const api = (window as unknown as { FieldworkAppearance: Setting }).FieldworkAppearance
  const choices = [
    ['Density', 'Size', 'compact', 'large'],
    ['Workspace', 'Workspace', 'web', 'computer'],
    ['Wallpaper', 'Wallpaper', 'on', 'off'],
    ['Background', 'Palette', 'gray', 'white', 'vellum'],
    ['Texture', 'Texture', 'plain', 'dots', 'crosses'],
    ['Top accent', 'Tone', 'phthalo', 'spruce', 'pine', 'ink', 'oxblood'],
    ['Header', 'Popup', 'gray', 'accent'],
    ['Cursor', 'Cursor', 'red-arrow', 'fieldwork', 'system'],
    ['Pointer', 'PointerMark', 'x', 'half-x', 'ring'],
    ['Device', 'Device', 'auto', 'desktop', 'mobile'],
  ]
  return (
    <>
      {choices.map(([label, k, ...args]) => (
        <label key={k}>
          {label}
          <select
            value={document.documentElement.dataset[k === 'Tone' ? 'theme' : k[0].toLowerCase() + k.slice(1)]}
            onChange={(ev) => {
              api[`set${k}`](k === 'Wallpaper' ? ev.target.value === 'on' : ev.target.value)
              rerender((v) => v + 1)
            }}
          >
            {args.map((a) => (
              <option key={a}>{a}</option>
            ))}
          </select>
        </label>
      ))}
    </>
  )
}
export function Dialogs({
  dialog,
  close,
  create,
}: {
  dialog: string
  close: () => void
  create: (command: Command) => Promise<boolean>
}) {
  const { c, stop, send } = useOffice()
  const ref = useRef<HTMLDialogElement>(null)
  const [err, error] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    ref.current?.showModal()
  }, [])
  const save = dialog === 'Back up company'
  const restore = dialog === 'Open backup'
  return (
    <dialog ref={ref} aria-label={dialog} onClose={close}>
      <div className="titlebar">
        <Icon name="home" />
        {dialog}
        <button className="fw-close" aria-label="Close" type="button" onClick={() => ref.current?.close()}>
          ×
        </button>
      </div>
      <form
        className="dialogBody"
        onSubmit={async (ev) => {
          ev.preventDefault()
          const data = new FormData(ev.currentTarget)
          const get = (k: string) => String(data.get(k) ?? '')
          setBusy(true)
          await attempt(async () => {
            if (dialog === 'Company details') {
              if (!(await send({ type: 'rename', name: get('name'), purpose: get('purpose') })))
                throw Error('Could not save company details. Please retry.')
            } else if (save) {
              if (get('password') !== get('confirm')) throw Error('Passphrases do not match.')
              download(`${c.name}.office`, await backup(c, get('password')))
            } else if (restore) {
              const snapshot = await unlock(data.get('file') as File, get('password'))
              if (!(await create({ type: 'restore', snapshot })))
                throw Error('Backup failed validation. Existing records were kept.')
            }
            close()
          }, error)
          setBusy(false)
        }}
      >
        {dialog === 'Company details' && (
          <>
            <label>
              Company name
              <input required name="name" maxLength={180} defaultValue={c.name} />
            </label>
            <label>
              Company purpose
              <textarea name="purpose" maxLength={800} rows={4} defaultValue={c.purpose ?? ''} />
            </label>
            <p>Employees receive this context on their next AI turn.</p>
          </>
        )}
        {(restore || save) && (
          <>
            <p>
              {save
                ? 'Save an encrypted, read-only recovery copy. Keep this passphrase safe. There is no reset.'
                : 'Open a separate read-only copy. This leaves all other companies unchanged.'}
            </p>
            {restore && (
              <label>
                Company file
                <input name="file" type="file" required accept=".office" />
              </label>
            )}
            <label>
              Passphrase · at least 12 characters
              <input required type="password" name="password" minLength={12} />
            </label>
            {save && (
              <label>
                Confirm passphrase
                <input required type="password" name="confirm" />
              </label>
            )}
          </>
        )}
        {dialog === 'Appearance' && <Appearance />}
        {dialog === 'Help' && (
          <>
            <h2>Agent Office</h2>
            <p>
              Use 1 for Office, 2 for Floor and 3 for Logic. Select a desk or find someone by name or role.
              Shift+F10 opens employee commands.
            </p>
            <p>
              Northstar runs offline. Select {analysts[0].name} to inspect stock.csv and review a simulated
              purchase. No supplier receives it.
            </p>
            <p>
              Create a company, then connect an installed Ollama model in Server Rack for AI work on desktop.
              Hire {analysts[0].name} and {analysts[1].name}, assign a stock check and upload inventory. Leave
              Target empty to answer it in My work. Local rules require no model.
            </p>
            <p>
              Changes save automatically. File → Back up company saves an encrypted copy. Download individual
              files in the File Room.
            </p>
            <p>Keyboard shortcuts are {preference('keys') === 'off' ? 'off' : 'on'}.</p>
            <button
              type="button"
              onClick={() => {
                preference('keys', preference('keys') === 'off' ? 'on' : 'off')
                close()
              }}
            >
              Toggle view shortcuts
            </button>
          </>
        )}
        {err && <p role="alert">{err}</p>}
        <div className="row">
          <button type="button" className="danger" onClick={stop}>
            Stop all
          </button>
          <span className="space" />
          <button type="button" onClick={close}>
            Cancel
          </button>
          <button className="primary" disabled={busy} type="submit">
            {busy ? 'Working…' : save ? 'Save backup' : restore ? 'Open read-only' : 'Done'}
          </button>
        </div>
      </form>
    </dialog>
  )
}
