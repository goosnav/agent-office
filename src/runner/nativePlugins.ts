import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  opendirSync,
  openSync,
  readSync,
  realpathSync,
  type BigIntStats,
} from 'node:fs'
import { userInfo } from 'node:os'
import { join } from 'node:path'
import type { NativePlugin as Plugin, NativePluginSkill } from '../core/catalog'
import { privateContent, visibleName } from '../core/portable'
import { check, digest } from '../core/records'
import { referenceBytes } from '../core/reference'
import type { PlanSource } from '../core/source'
import { checkReference } from './referenceText'

export type { NativePluginSkill } from '../core/catalog'

const unavailable = 'Plugin skill unavailable. Check its installation and approve the current version.'
const remoteMarket = 'openai-curated-remote'
const limit = 128 * 1024

// Only canonical cache names may become identifiers, even when they come from
// the CLI's own install records. Never follow paths supplied by a manifest.
function part(name: string) {
  return /^[a-z0-9][a-z0-9._+-]{0,79}$/i.test(name) && visibleName(name) && !privateContent(name)
}

function identify(id: string) {
  const match = /^(codex|claude)\/([^@/]+)@([^/]+)\/([^/]+)\/([^/]+)$/.exec(id)
  if (id.length > 255 || !match?.slice(2).every(part)) return
  const [, provider, plugin, marketplace, version, skill] = match
  return { provider: provider as PlanSource, plugin, marketplace, version, skill }
}

export function parseNativeGrant(line: string) {
  const match = /^plugin +([a-f0-9]{64}) +([^\s]+)$/.exec(line)
  if (match && identify(match[2])) return { id: match[2], digest: match[1] }
}

// Restrict discovery to the current OS user's default plugin stores. Never
// consult a project's settings, shell environment, auth files or plugin code.
function inspect(path: string) {
  check(realpathSync.native(path).normalize() === path.normalize(), unavailable)
  const stat = lstatSync(path, { bigint: true })
  if (process.platform !== 'win32')
    check(stat.uid === BigInt(userInfo().uid) && !(stat.mode & 2n), unavailable)
  return stat
}

function read(path: string, max = limit) {
  const before = inspect(path)
  check(before.isFile() && before.nlink === 1n && before.size <= max, unavailable)
  const verify = (stat: BigIntStats) =>
    check(
      stat.isFile() &&
        stat.nlink === 1n &&
        stat.dev === before.dev &&
        stat.ino === before.ino &&
        stat.size === before.size &&
        stat.ctimeNs === before.ctimeNs &&
        stat.mtimeNs === before.mtimeNs,
      unavailable,
    )
  const fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))
  try {
    verify(fstatSync(fd, { bigint: true }))
    if (process.platform === 'linux') check(realpathSync.native(`/proc/self/fd/${fd}`) === path, unavailable)
    const bytes = Buffer.alloc(Number(before.size) + 1)
    const size = readSync(fd, bytes)
    check(size === Number(before.size), unavailable)
    verify(fstatSync(fd, { bigint: true }))
    verify(inspect(path))
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes.subarray(0, size))
  } finally {
    closeSync(fd)
  }
}

function folders(path: string, max = 128) {
  const before = inspect(path)
  check(before.isDirectory(), unavailable)
  const dir = opendirSync(path)
  const names: string[] = []
  try {
    for (let i = 0; i < 512; i++) {
      const item = dir.readSync()
      if (!item) return names.sort()
      if (item.isDirectory() && part(item.name)) names.push(item.name)
      if (names.length === max) return names.sort()
    }
    throw Error(unavailable)
  } finally {
    dir.closeSync()
    const after = inspect(path)
    check(after.dev === before.dev && after.ino === before.ino, unavailable)
  }
}

// Accept only the literal plugin tables written by Codex. Skip configurations
// with ambiguous multiline values. Remote installs instead carry a local marker.
function codexPlugins(home: string, target?: string) {
  const enabled = new Map<string, boolean>()
  const config = join(home, 'config.toml')
  if (lstatSync(config, { throwIfNoEntry: false })) {
    const text = read(config, limit * 2)
    check(!/'''|"""/.test(text), unavailable)
    let key: string | undefined
    for (const line of text.split(/\r?\n/)) {
      const value = line.trim()
      if (value.startsWith('[')) {
        key = /^\[plugins\."([^"]+)"\]\s*(?:#.*)?$/.exec(value)?.[1]
        if (key) enabled.set(key, false)
      } else if (key && /^enabled\s*=/.test(value)) {
        enabled.set(key, /^enabled\s*=\s*true\s*(?:#.*)?$/.test(value))
      }
    }
  }
  try {
    const market = join(home, 'plugins', 'cache', remoteMarket)
    const names = target ? [target.split('@')[0]] : folders(market)
    for (const plugin of names) {
      const key = `${plugin}@${remoteMarket}`
      if (enabled.has(key) || (target && key !== target)) continue
      try {
        const marker = JSON.parse(read(join(market, plugin, '.codex-remote-plugin-install.json'), 4096))
        if (
          marker.schema_version === 1 &&
          typeof marker.remote_plugin_id === 'string' &&
          marker.remote_plugin_id
        )
          enabled.set(key, true)
      } catch {
        // A cached copy alone is not an install.
      }
    }
  } catch {
    // Remote plugins are optional.
  }
  return [...enabled].filter(([, active]) => active).map(([key]) => key)
}

function installations(provider: PlanSource, target?: Plugin) {
  const home = join(userInfo().homedir, `.${provider}`)
  const cache = join(home, 'plugins', 'cache')
  const wanted = target && `${target.plugin}@${target.marketplace}`
  const installed: Plugin[] = []
  if (provider === 'claude') {
    const registry = JSON.parse(read(join(home, 'plugins', 'installed_plugins.json'), limit * 2))
    const enabled = JSON.parse(read(join(home, 'settings.json'), limit * 2)).enabledPlugins
    check(registry.version === 2 && enabled, unavailable)
    for (const key of wanted ? [wanted] : Object.keys(registry.plugins).slice(0, 128)) {
      const [plugin, marketplace, extra] = key.split('@')
      const entries: unknown = registry.plugins[key]
      if (
        enabled[key] !== true ||
        extra !== undefined ||
        !part(plugin) ||
        !part(marketplace) ||
        !Array.isArray(entries)
      )
        continue
      const user = entries.filter((item) => item?.scope === 'user' && !item.projectPath)
      const version = user[0]?.version
      if (
        user.length === 1 &&
        typeof version === 'string' &&
        part(version) &&
        user[0].installPath === join(cache, marketplace, plugin, version)
      )
        installed.push({ provider, marketplace, plugin, version })
    }
  } else {
    for (const key of codexPlugins(home, wanted)
      .filter((key) => !wanted || key === wanted)
      .slice(0, 128)) {
      const [plugin, marketplace, extra] = key.split('@')
      if (extra !== undefined || !part(plugin) || !part(marketplace)) continue
      try {
        const versions = folders(join(cache, marketplace, plugin), 2)
        // Codex's local plugin flag does not identify a version. Never guess.
        if (versions.length === 1) installed.push({ provider, marketplace, plugin, version: versions[0] })
      } catch {
        // An enabled but missing install cannot supply a skill.
      }
    }
  }
  return installed
}

function manifest({ provider, marketplace, plugin, version }: Plugin) {
  const root = join(userInfo().homedir, `.${provider}`, 'plugins', 'cache', marketplace, plugin, version)
  const data = JSON.parse(read(join(root, `.${provider}-plugin`, 'plugin.json'), 65536))
  check(data.name === plugin && data.version === version, unavailable)
  check(
    data.skills === undefined ||
      (typeof data.skills === 'string' && /^(?:\.\/)?skills\/?$/.test(data.skills)),
    unavailable,
  )
  const integrations: NativePluginSkill['integrations'] = []
  if (data.apps) integrations.push('apps')
  if (data.mcpServers) integrations.push('mcp')
  if (data.hooks && Object.keys(data.hooks).length) integrations.push('hooks')
  const license = typeof data.license === 'string' && part(data.license) ? data.license : undefined
  return { root: join(root, 'skills'), integrations, license }
}

function skillSource(root: string, name: string) {
  const text = checkReference(read(join(root, name, 'SKILL.md')))
  check(text.trim(), unavailable)
  return text
}

/** On-demand owner inventory. No plugin text, arbitrary metadata or absolute paths are returned. */
export function nativePlugins(): NativePluginSkill[] {
  const found: NativePluginSkill[] = []
  for (const provider of ['codex', 'claude'] as const) {
    let remaining = 256
    try {
      for (const install of installations(provider)) {
        if (!remaining) break
        try {
          const { root, integrations, license } = manifest(install)
          for (const skill of folders(root, remaining)) {
            remaining--
            try {
              const text = skillSource(root, skill)
              const id = `${provider}/${install.plugin}@${install.marketplace}/${install.version}/${skill}`
              if (id.length > 255) continue
              found.push({
                ...install,
                skill,
                id,
                digest: digest(text),
                size: Buffer.byteLength(text),
                integrations,
                ...(license && { license }),
              })
            } catch {
              // A single invalid or private skill does not hide its siblings.
            }
          }
        } catch {
          // No standard local skills in this plugin.
        }
      }
    } catch {
      // The other provider may still be available.
    }
  }
  return found.sort((a, b) => a.id.localeCompare(b.id, 'en'))
}

/** Recheck one installed version and the exact approved bytes on every use. */
export function readNativeSkill(id: string, approved: string) {
  try {
    const target = identify(id)
    check(target && /^[a-f0-9]{64}$/.test(approved), unavailable)
    const [current] = installations(target.provider, target)
    check(current?.version === target.version, unavailable)
    const text = skillSource(manifest(current).root, target.skill)
    check(digest(text) === approved, unavailable)
    return text
  } catch {
    throw Error(unavailable)
  }
}

export function nativeSkillPage(id: string, digest: string, page = 1) {
  check(Number.isInteger(page) && page >= 1 && page <= 99999, 'Invalid plugin page.')
  const source = readNativeSkill(id, digest)
  const encode = (text: string, partial: boolean) =>
    JSON.stringify({ id, digest, page, text, ...(partial && { partial }) })
  // Use the same byte budget as other tool observations. Account for JSON
  // escaping and the widest page number so page boundaries never move.
  const budget = referenceBytes - Buffer.byteLength(encode('', true)) - (5 - String(page).length)
  let current = 1,
    text = '',
    size = 0
  for (const ch of source) {
    const bytes = /["\\\n\t\r]/.test(ch) ? 2 : Buffer.byteLength(ch)
    if (size + bytes > budget) {
      if (current++ === page) return encode(text, true)
      text = ''
      size = 0
    }
    text += ch
    size += bytes
  }
  check(current === page, 'Plugin page unavailable.')
  return encode(text, false)
}
