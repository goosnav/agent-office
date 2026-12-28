import { useEffect, useRef, useState } from 'react'
import { analysts } from '../core/team'
import { backup, download, saveZip } from './backup'
import { portableDocuments, preference } from './client'
import { attempt, Icon, useOffice } from './shared'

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
    ['Cursor', 'Cursor', 'classic', 'system'],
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
export function Dialogs({ dialog, close }: { dialog: string; close: () => void }) {
  const { c, stop, send } = useOffice()
  const ref = useRef<HTMLDialogElement>(null)
  const [err, error] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    ref.current?.showModal()
  }, [])
  const save = dialog === 'Back up company'
  const zip = dialog === 'Save company'
  return (
    <dialog
      aria-busy={busy}
      onCancel={(e) => {
        if (busy) e.preventDefault()
      }}
      ref={ref}
      aria-label={dialog}
      onClose={close}
    >
      <div className="titlebar">
        <Icon name="chimera" />
        {dialog}
        <button
          className="fw-close"
          disabled={busy}
          aria-label="Close"
          type="button"
          onClick={() => ref.current?.close()}
        >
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
            } else if (save || zip) {
              if (get('password') !== get('confirm')) throw Error('Passphrases do not match.')
              if (zip) {
                const docs = await portableDocuments(c)
                const blob = await saveZip(c, get('password'), docs)
                const safeName =
                  c.name
                    .replace(/[^\p{L}\p{N}_ -]/gu, '_')
                    .slice(0, 64)
                    .trim() || 'Company'
                download(`${safeName}.office.zip`, blob)
              } else download(`${c.name}.office`, await backup(c, get('password')))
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
        {(zip || save) && (
          <>
            <p>
              {zip
                ? c.example || c.reviewOnly
                  ? 'This ZIP will open as a read-only copy.'
                  : 'Encrypted ZIP with company records, prompts and supported desk and library notes. Accounts, code tools and repositories stay on this computer. Open the ZIP as a new, paused company.'
                : 'Save an encrypted, read-only recovery copy.'}{' '}
              Keep your passphrase safe. There is no reset.
            </p>
            <label>
              Passphrase · at least 12 characters
              <input required type="password" name="password" minLength={12} />
            </label>
            {(save || zip) && (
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
              Press 1 for 3D office, 2 for 2D office or 3 for Logic. Select a desk or find someone by name or
              role. In the 3D office, click the room for mouse look. Walk with WASD or the arrow keys and hold
              Shift to run. Press E to interact and Esc for commands. Shift+F10 opens employee actions.
            </p>
            {c.example ? (
              <p>
                Northstar runs offline. Select {analysts[0].name} to inspect stock.csv and review a simulated
                purchase. No supplier receives it.
              </p>
            ) : (
              <p>
                Choose a model during setup or connect one in Server Rack and select it in Manage. Choose an
                employee, click Assign and describe the task. Request a review if you need a second opinion.
                Check Progress for results. Shift-click desks in the 2D office to give each person the same
                task.
              </p>
            )}
            <p>
              Changes save automatically. Ctrl+S saves a portable company ZIP. File → Back up company saves a
              read-only copy. Download individual files in the File Room.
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
          <button type="button" disabled={busy} onClick={close}>
            Cancel
          </button>
          <button className="primary" disabled={busy} type="submit">
            {busy ? 'Working…' : save ? 'Save backup' : zip ? 'Save ZIP' : 'Done'}
          </button>
        </div>
      </form>
    </dialog>
  )
}
