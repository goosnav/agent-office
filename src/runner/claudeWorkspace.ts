import { lstatSync, opendirSync, realpathSync } from 'node:fs'
import { release, userInfo } from 'node:os'
import { join } from 'node:path'
import { privateContent, visibleName } from '../core/portable'
import { type OfficeWorkspace, workspace } from './codexWorkspace'

type Scoped = OfficeWorkspace & { machineAccess?: never; denyRead: string[] }
export type ClaudeWorkspace = Scoped | (OfficeWorkspace & { machineAccess: true })

// Linux sandbox paths are literal. Never interpret a host directory or
// company filename as a pattern, variable or a multi-line CLI setting.
const unsafe = /[\p{Cc}\uFFFD$?*{}[\]\\]|\s$/u

// Only personal subscriptions reach this check. Managed policies take
// precedence even over --settings and can silently turn sandboxing off.
export function claudeWorkspace(w: OfficeWorkspace, version: string): ClaudeWorkspace | undefined {
  try {
    // Explicit owner grant on a personal plan. Claude still enforces any
    // mandatory policy and the receipt must confirm the requested mode.
    if (w.machineAccess) return { ...workspace(w.root, w.employee), machineAccess: true }
    if (
      process.platform !== 'linux' ||
      /microsoft/i.test(release()) ||
      version !== '2.1.321' ||
      unsafe.test(w.root) ||
      privateContent(w.root) ||
      lstatSync('/etc/claude-code', { throwIfNoEntry: false }) ||
      lstatSync(join(userInfo().homedir, '.claude/remote-settings.json'), { throwIfNoEntry: false })
    )
      return
    for (const name of ['bwrap', 'socat', 'bash']) {
      const path = realpathSync.native(`/usr/bin/${name}`)
      const info = lstatSync(path)
      if (!path.startsWith('/usr/bin/') || !info.isFile() || info.uid !== 0 || info.mode & 0o022) return
    }
    workspace(w.root, w.employee)
    // Never mount individual allowed files. A changed leaf could otherwise
    // redirect an allowed bind mount outside this company. The single read-only
    // company mount keeps symlink resolution inside the sandbox.
    const denyRead = ['/']
    const device = lstatSync(w.root).dev
    let remaining = 8192
    function inspect(dir: string, depth: number): boolean {
      if (depth > 36 || realpathSync.native(dir) !== dir) return false
      const folder = opendirSync(dir)
      try {
        for (let entry = folder.readSync(); entry; entry = folder.readSync()) {
          if (--remaining < 0) return false
          const name = entry.name
          const path = join(dir, name)
          const info = lstatSync(path)
          if (info.dev !== device || unsafe.test(name) || privateContent(name)) return false
          if (
            name === 'permissions' ||
            !visibleName(name) ||
            (!info.isDirectory() && (!info.isFile() || info.nlink !== 1))
          ) {
            denyRead.push(path)
            if (denyRead.length > 256) return false
          } else if (info.isDirectory() && !inspect(path, depth + 1)) return false
        }
        return true
      } finally {
        folder.closeSync()
      }
    }
    if (inspect(w.root, 0) && Buffer.byteLength(JSON.stringify(denyRead)) < 64000)
      return { root: w.root, employee: w.employee, denyRead }
  } catch {
    // Unreadable or changing trees keep the existing office reader.
  }
}

export function claudeSandbox(w: Scoped) {
  return {
    enabled: true,
    failIfUnavailable: true,
    allowUnsandboxedCommands: false,
    autoAllowBashIfSandboxed: true,
    network: { strictAllowlist: true, allowedDomains: [] },
    filesystem: {
      denyRead: w.denyRead,
      allowRead: [w.root, '/usr/bin', '/usr/lib', '/usr/lib64', '/bin', '/lib', '/lib64', '/etc/ld.so.cache'],
    },
  }
}
