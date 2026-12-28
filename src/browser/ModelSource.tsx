import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { type Recommendations, recommendLocal, recommendModels } from '../core/modelRecommendations'
import { hostedModel, type PlanSource, planModel } from '../core/source'
import { offline } from '../core/team'
import { desktop, listCloud, listModels, probeCLI, testSource } from './client'
import { Glyph } from './Glyph'
import { Icon, modelName } from './shared'
import './modelSource.css'

const sources = {
  ollama: 'Local rules & Ollama',
  codex: 'Codex CLI',
  claude: 'Claude Code',
  openai: 'OpenAI API',
  anthropic: 'Anthropic API (Claude)',
}
type Source = keyof typeof sources
type Status = Awaited<ReturnType<typeof probeCLI>>

const canUsePlan = (status: Status) => status.installed && status.signedIn && status.plan
async function probe(source: PlanSource): Promise<Status> {
  try {
    return await probeCLI(source)
  } catch {
    return { installed: false, signedIn: null, detail: 'Check the desktop runner and try again.' }
  }
}

type Props = {
  value: string
  onChange: (model: string) => void
  onBusy?: (busy: boolean) => void
  rack?: boolean
}

export function ModelSource({ value, onChange, onBusy, rack }: Props) {
  const [source, choose] = useState<Source | ''>(() =>
    value !== offline
      ? (planModel(value)?.source ?? hostedModel(value)?.source ?? 'ollama')
      : desktop
        ? ''
        : 'ollama',
  )
  const [detected, setDetected] = useState<Status>()
  // Metadata only. A manual choice while discovery is pending always wins.
  useEffect(() => {
    if (source) return
    let active = true
    async function detect() {
      for (const cli of ['codex', 'claude'] as const) {
        const result = await probe(cli)
        if (!active) return
        if (canUsePlan(result)) {
          setDetected(result)
          choose(cli)
          return
        }
      }
      choose('ollama')
    }
    void detect()
    return () => {
      active = false
    }
  }, [source])
  const [checking, check] = useState(false)
  const blocked = !source || checking || (source !== 'ollama' && value === offline)
  useEffect(() => {
    onBusy?.(blocked)
  }, [blocked, onBusy])
  useEffect(() => () => onBusy?.(false), [onBusy])
  function switchSource(next: Source) {
    onChange(offline)
    setDetected(undefined)
    check(false)
    choose(next)
  }
  return (
    <div className="modelSource">
      <label>
        AI source
        <select
          aria-label="AI source"
          value={source}
          onChange={(ev) => switchSource(ev.target.value as Source)}
        >
          {!source && (
            <option value="" disabled>
              Checking CLI sign-ins…
            </option>
          )}
          {Object.entries(sources).map(([id, label]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </select>
      </label>
      {!source ? null : !desktop && source !== 'ollama' ? (
        <p>Open the desktop app to check {sources[source]}, or switch back to Local rules &amp; Ollama.</p>
      ) : source === 'claude' || source === 'codex' ? (
        <CommandLine
          key={source}
          source={source}
          value={value}
          onChange={onChange}
          initial={detected}
          switchSource={switchSource}
        />
      ) : (
        <ChooseModel
          key={source}
          source={source}
          value={value}
          onChange={onChange}
          onBusy={check}
          rack={rack}
        />
      )}
    </div>
  )
}

function Suggestions({
  picks,
  value,
  onChange,
  busy,
  local,
}: {
  picks: Recommendations
  value: string
  onChange: (model: string) => void
  busy: boolean
  local?: boolean
}) {
  if (!Object.keys(picks).length) return null
  return (
    <div className="modelPicks">
      <span>{local ? 'Suggestions by installed size' : 'Suggested model classes'}</span>
      <div>
        {(['high', 'regular', 'low'] as const).map((tier) => {
          const id = picks[tier]
          if (!id) return null
          const label = tier === 'high' ? 'High' : tier === 'regular' ? 'Regular' : 'Low'
          return (
            <button
              type="button"
              key={tier}
              disabled={busy}
              aria-pressed={value === id}
              title={modelName(id)}
              onClick={() => {
                if (value !== id) onChange(id)
              }}
            >
              <strong>{label}</strong>
              <span>{modelName(id)}</span>
            </button>
          )
        })}
      </div>
    </div>
  )
}

function CommandLine({
  source,
  value,
  onChange,
  initial,
  switchSource,
}: Props & {
  source: PlanSource
  initial?: Status
  switchSource: (next: Source) => void
}) {
  const codex = source === 'codex'
  const [result, set] = useState(initial)
  const original = planModel(value)?.name
  const [model, select] = useState(original === 'default' ? '' : (original ?? ''))
  const [custom, setCustom] = useState('')
  const other = model === '*'
  const choice = other ? custom.trim() : model || 'default'
  const valid = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,89}$/.test(choice)
  const models = result?.models ?? []
  const catalog =
    result?.catalog === 'cache'
      ? 'Recent Codex catalog'
      : result?.catalog === 'bundled'
        ? 'Installed Codex catalog'
        : 'CLI catalog'
  const [busy, wait] = useState(false)
  const [status, show] = useState('')
  const live = useRef(false)
  useEffect(() => {
    live.current = true
    if (!result)
      void probe(source).then((data) => {
        if (live.current) set(data)
      })
    return () => {
      live.current = false
    }
  }, [source, result])

  function clear() {
    show('')
    onChange(offline)
  }
  function pick(id: string) {
    clear()
    select(id)
  }
  async function test() {
    if (!valid || busy || !result || !canUsePlan(result)) return
    wait(true)
    show('Testing the CLI with one short prompt…')
    try {
      const reply = await testSource(source, choice)
      if (!live.current) return
      const pinned = planModel(reply.model)
      if (pinned?.source !== source || pinned.name !== choice) throw Error()
      onChange(reply.model)
      show(`Test passed. ${modelName(reply.model)} is ready.`)
    } catch {
      if (live.current) show('Test failed. Check the model name, sign-in and remaining plan usage.')
    } finally {
      if (live.current) wait(false)
    }
  }

  return (
    <>
      <p role="status" title={result && canUsePlan(result) ? result.detail : undefined}>
        {!result ? (
          'Checking installation and sign-in…'
        ) : canUsePlan(result) ? (
          <strong>
            Signed in with {codex ? 'ChatGPT · Codex' : 'Claude.ai · Claude Code'} {result.version}
          </strong>
        ) : (
          <>
            <strong>
              {result.installed
                ? result.version
                  ? `Installed · ${result.version}`
                  : 'Installed'
                : 'Unavailable'}
            </strong>
            {result.installed &&
              (result.signedIn === null
                ? ' · Sign-in unknown'
                : result.signedIn
                  ? ' · Signed in'
                  : ' · Signed out')}
            <br />
            {result.detail}
          </>
        )}
      </p>
      {result &&
        (canUsePlan(result) ? (
          <>
            <label>
              AI model
              <select
                aria-label="AI model"
                value={model}
                disabled={busy}
                onChange={(ev) => pick(ev.target.value)}
              >
                <option value="">CLI default</option>
                {models.map((id) => (
                  <option key={id} value={id}>
                    {id}
                  </option>
                ))}
                {model && !other && !models.includes(model) && <option value={model}>{model} · Saved</option>}
                <option value="*">Other model…</option>
              </select>
            </label>
            {other && (
              <label>
                Model ID
                <input
                  aria-label="Model ID"
                  value={custom}
                  autoComplete="off"
                  maxLength={90}
                  disabled={busy}
                  onChange={(ev) => {
                    clear()
                    setCustom(ev.target.value)
                  }}
                />
              </label>
            )}
            <Suggestions
              picks={result.recommendations ?? recommendModels(models.map((id) => ({ id })))}
              value={model}
              onChange={pick}
              busy={busy}
            />
            <p>
              {models.length
                ? `${catalog} · Test to confirm access.`
                : 'Model list unavailable. Use the CLI default or check again.'}
            </p>
            <p>
              {value === offline && 'Testing sends one synthetic prompt. '}
              {codex ? 'ChatGPT' : 'Claude'} plan limits apply and extra usage may cost more. Employee work
              can send instructions and assigned files to {codex ? 'OpenAI' : 'Anthropic'}.
            </p>
            {status && <p role="status">{status}</p>}
          </>
        ) : (
          <p>
            {codex
              ? 'Use codex login with ChatGPT to verify your plan.'
              : 'Use claude auth login with your Claude plan.'}{' '}
            API keys are separate.{codex && ' Codex models may also be listed by the OpenAI API.'}
          </p>
        ))}
      <div className="cliActions">
        {result && canUsePlan(result) && value === offline && (
          <button type="button" disabled={busy || !valid} onClick={test}>
            <Icon name="check" /> Test and use
          </button>
        )}
        <button
          type="button"
          disabled={!result || busy}
          onClick={() => {
            pick('')
            set(undefined)
          }}
        >
          <Glyph name="refresh" /> Check again
        </button>
        {result && !canUsePlan(result) && (
          <button type="button" onClick={() => switchSource(codex ? 'openai' : 'anthropic')}>
            <Glyph name="next" /> Use {codex ? 'OpenAI' : 'Anthropic'} API
          </button>
        )}
      </div>
    </>
  )
}

function takeKey(input: HTMLInputElement | null) {
  if (!input) throw Error('Missing key')
  const value = input.value.trim()
  input.value = ''
  return value
}

type Route = 'ollama' | 'openai' | 'anthropic'
function ChooseModel({ source, value, onChange, onBusy, rack }: Props & { source: Route }) {
  const local = source === 'ollama'
  const [installed, setInstalled] = useState<Awaited<ReturnType<typeof listModels>>>([])
  const [cloud, setCloud] = useState<Awaited<ReturnType<typeof listCloud>>>()
  const [choice, select] = useState('')
  const [session, paste] = useState(hostedModel(value)?.session ?? false)
  const password = useRef<HTMLInputElement>(null)
  // Keep the unnamed credential out of the surrounding wizard form.
  const detached = useId()
  const attachKey = useCallback((field: HTMLInputElement | null) => {
    password.current = field
    return () => {
      if (field) field.value = ''
      password.current = null
    }
  }, [])
  const [status, show] = useState('')
  const [busy, wait] = useState(desktop && local)
  const live = useRef(false)
  const unavailable = local && value !== offline && !installed.some((entry) => entry.model === value)
  useEffect(() => {
    onBusy?.(busy || unavailable)
  }, [busy, unavailable, onBusy])
  const refresh = useCallback(async () => {
    wait(true)
    show('')
    try {
      const items = await listModels()
      if (!live.current) return
      setInstalled(items)
      if (!items.length)
        show('No local models found. Install one in Ollama and refresh, or choose Local rules.')
    } catch {
      if (!live.current) return
      setInstalled([])
      show('Could not reach Ollama. Start it on this computer and refresh, or choose Local rules.')
    } finally {
      if (live.current) wait(false)
    }
  }, [])
  useEffect(() => {
    live.current = true
    if (desktop && local) void refresh()
    return () => {
      live.current = false
    }
  }, [local, refresh])

  function clearCloud() {
    onChange(offline)
    setCloud(undefined)
    select('')
    show('')
  }
  function pick(id: string) {
    show('')
    if (local) onChange(id)
    else {
      select(id)
      onChange(offline)
    }
  }
  async function list() {
    if (local || busy) return
    if (session && !password.current?.value.trim()) return show('Enter an API key for this session.')
    clearCloud()
    wait(true)
    try {
      const data = await listCloud(source, session ? takeKey(password.current) : undefined)
      if (!live.current) return
      if (data.models.length) setCloud(data)
      else show('No supported models found. Check account access or choose another source.')
    } catch {
      if (live.current) show('Could not list models. Check the API key, account access and connection.')
    } finally {
      if (live.current) wait(false)
    }
  }
  async function test() {
    if (busy || unavailable || (local ? value === offline : !choice || !cloud)) return
    wait(true)
    show('Testing one short prompt…')
    try {
      const result = await testSource(source, local ? value : choice, cloud?.ticket)
      if (!live.current) return
      onChange(result.model)
      show(`Test passed. ${modelName(result.model)} is ready.`)
    } catch {
      if (live.current)
        show(
          local
            ? 'Test failed. Check Ollama and refresh models.'
            : 'Test failed. Check access and list models again if the 10-minute session expired.',
        )
    } finally {
      if (live.current) wait(false)
    }
  }

  return (
    <>
      {!local && (
        <>
          <div className="sourceControls">
            <label>
              Credentials
              <select
                aria-label="Credentials"
                disabled={busy}
                value={session ? 'session' : 'env'}
                onChange={(ev) => {
                  clearCloud()
                  paste(ev.target.value === 'session')
                }}
              >
                <option value="env">Runner environment</option>
                <option value="session">Session key</option>
              </select>
            </label>
            {!session && <ListModels busy={busy} list={list} />}
          </div>
          {session ? (
            <>
              <div className="sourceControls">
                <label>
                  API key
                  <input
                    type="password"
                    ref={attachKey}
                    form={detached}
                    autoComplete="off"
                    placeholder={cloud ? 'Key received' : undefined}
                    disabled={busy}
                    onChange={clearCloud}
                  />
                </label>
                <ListModels busy={busy} list={list} />
              </div>
              <p>The runner forgets a pasted key when it quits.</p>
            </>
          ) : (
            <p>Uses {source === 'openai' ? 'OPENAI_API_KEY' : 'ANTHROPIC_API_KEY'} on the runner.</p>
          )}
        </>
      )}
      {(local || cloud) && (
        <div className="sourceControls">
          <label>
            AI model
            <select
              aria-label="AI model"
              title={local ? modelName(value) : choice}
              disabled={busy}
              value={local ? value : choice}
              onChange={(ev) => pick(ev.target.value)}
            >
              {local ? (
                <>
                  <option value={offline}>Local rules · No AI</option>
                  {installed.map(({ model, bytes }) => (
                    <option key={model} value={model}>
                      {modelName(model)}
                      {rack && ` · ${(bytes / 1e9).toFixed(1)} GB`}
                    </option>
                  ))}
                  {unavailable && (
                    <option value={value} disabled>
                      {modelName(value)} · Unavailable
                    </option>
                  )}
                </>
              ) : (
                <>
                  <option value="">Choose a model</option>
                  {cloud?.models.map((id) => (
                    <option key={id} value={id}>
                      {id}
                    </option>
                  ))}
                </>
              )}
            </select>
          </label>
          {desktop && local && (
            <button
              type="button"
              className="iconButton"
              aria-label="Refresh models"
              title="Refresh models"
              aria-busy={busy}
              disabled={busy}
              onClick={refresh}
            >
              <Glyph name="refresh" />
            </button>
          )}
          {local && value !== offline && (
            <button type="button" disabled={busy || unavailable} onClick={test}>
              <Icon name="check" /> Test
            </button>
          )}
        </div>
      )}
      {(local || cloud) && (
        <Suggestions
          picks={
            local
              ? recommendLocal(installed)
              : (cloud?.recommendations ?? recommendModels((cloud?.models ?? []).map((id) => ({ id }))))
          }
          value={local ? value : choice}
          onChange={pick}
          busy={busy}
          local={local}
        />
      )}
      {!local && !cloud && value !== offline && <p>Tested · {modelName(value)}</p>}
      {local ? (
        <p>
          {!desktop
            ? 'Open the desktop app to use AI.'
            : unavailable
              ? 'Choose an installed model or Local rules.'
              : value === offline
                ? 'Choose a model now or connect one later in Server Rack to enable tasks and replies.'
                : 'Test sends one short prompt to Ollama on this computer.'}
        </p>
      ) : (
        <>
          <p>
            {value === offline && 'Testing sends one billed cloud request with synthetic data. '}
            Employee work can send instructions and assigned files to{' '}
            {source === 'openai' ? 'OpenAI' : 'Anthropic'}.
          </p>
          {cloud && value === offline && (
            <button type="button" disabled={busy || !choice} onClick={test}>
              <Icon name="check" /> Test and use
            </button>
          )}
        </>
      )}
      {status && <p role="status">{status}</p>}
    </>
  )
}

function ListModels({ busy, list }: { busy: boolean; list: () => void }) {
  return (
    <button type="button" disabled={busy} aria-busy={busy} onClick={list}>
      <Glyph name="list" /> List models
    </button>
  )
}
