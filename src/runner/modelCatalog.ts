import { constants } from 'node:fs'
import { open, realpath } from 'node:fs/promises'
import { userInfo } from 'node:os'
import { join } from 'node:path'
import { recommendModels } from '../core/modelRecommendations'
import type { PlanSource } from '../core/source'

export const catalogCommands = {
  codex: {
    args: [
      ...[
        'features.hooks=false',
        'features.plugins=false',
        'features.apps=false',
        'analytics.enabled=false',
        'model_provider="openai"',
      ].flatMap((setting) => ['-c', setting]),
      'debug',
      'models',
      '--bundled',
    ],
    input: undefined,
  },
  claude: {
    args: [
      '-p',
      '--input-format',
      'stream-json',
      '--output-format',
      'stream-json',
      '--verbose',
      '--tools',
      '',
      '--permission-mode',
      'dontAsk',
      '--safe-mode',
      '--no-session-persistence',
      '--no-chrome',
      '--setting-sources',
      '',
      '--settings',
      '{"disableAllHooks":true}',
      '--strict-mcp-config',
      '--disable-slash-commands',
    ],
    // One control message followed by EOF. No user turn or inference.
    input: '{"type":"control_request","request_id":"models","request":{"subtype":"initialize"}}\n',
  },
}

function claudeModels(stdout: string) {
  for (const line of stdout.trim().split('\n')) {
    if (!line.trim()) continue
    const msg = JSON.parse(line)
    if (
      msg?.type === 'control_response' &&
      msg.response?.request_id === 'models' &&
      msg.response.subtype === 'success'
    )
      return msg.response.response?.models
  }
}

function validName(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,89}$/.test(value) &&
    !/^(?:sk-|default$)/i.test(value)
  )
}

// Neither CLI's full reply is safe for display. Forward model IDs and our
// picks only, never instructions, account fields or arbitrary CLI text.
export function parseCatalog(source: PlanSource, stdout: string, cached = false) {
  const codex = source === 'codex'
  const catalog = codex ? JSON.parse(stdout) : undefined
  if (cached && !(Math.abs(Date.now() - Date.parse(catalog?.fetched_at)) < 7 * 86400000)) return
  const rows = codex ? catalog?.models : claudeModels(stdout)
  if (!Array.isArray(rows)) return
  const choices = []
  for (const item of rows) {
    if (
      !item ||
      item.hidden ||
      item.available === false ||
      item.disabled ||
      (codex && item.visibility !== 'list')
    )
      continue
    // Some Claude aliases include a context modifier such as [1m] that
    // existing plan IDs cannot store. Use its reported base model in that case.
    const id = codex
      ? item.slug
      : typeof item.value === 'string' && /\[\d+[km]\]$/i.test(item.value)
        ? item.resolvedModel
        : item.value
    if (!validName(id)) continue
    choices.push({
      id,
      description: typeof item.description === 'string' ? item.description.slice(0, 512) : '',
      priority: Number.isSafeInteger(item.priority) ? item.priority : Number.MAX_SAFE_INTEGER,
    })
  }
  choices.sort((a, b) => a.priority - b.priority)
  const models = [...new Set(choices.map(({ id }) => id))].slice(0, 256)
  if (models.length)
    return { models, recommendations: recommendModels(choices.filter(({ id }) => models.includes(id))) }
}

// Read only the CLI's bounded catalog file after a verified plan login. Do
// not consult auth files or user-supplied paths. The sandbox denies network
// refresh, so use the installed catalog when a recent cache is unavailable.
export async function cachedCodexModels() {
  const { homedir, uid } = userInfo()
  const path = join(homedir, '.codex', 'models_cache.json')
  if ((await realpath(path)) !== path) return
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const info = await file.stat()
    if (
      !info.isFile() ||
      info.nlink !== 1 ||
      info.size > 4 * 1024 * 1024 ||
      (process.platform !== 'win32' && (info.uid !== uid || info.mode & 2))
    )
      return
    const data = Buffer.alloc(info.size)
    if ((await file.read(data)).bytesRead !== data.length) return
    return parseCatalog('codex', data.toString('utf8'), true)
  } finally {
    await file.close()
  }
}
