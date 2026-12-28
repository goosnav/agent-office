import { type ChildProcess, type SpawnOptions, spawn } from 'node:child_process'
import { win32 } from 'node:path'
import { z } from 'zod'
import { check } from '../core/inventory'
import type { Store } from './store'

const request = z.strictObject({ path: z.string().max(4096) })
const failed = 'Could not open the file manager. Check your desktop session or copy the Library path.'

// Use a native file manager, never the user's shell, working directory or provider environment.
export function folderCommand(folder: string, platform: NodeJS.Platform, source: NodeJS.ProcessEnv) {
  const env: NodeJS.ProcessEnv = {}
  if (platform === 'win32') {
    const root = source.SystemRoot
    check(
      root && /^[a-z]:\\[\w -]+$/i.test(root) && /^[a-z]:\\/i.test(folder),
      'A local Windows installation and Library drive are required.',
    )
    env.SystemRoot = root
    env.WINDIR = root
    return { file: win32.join(root, 'explorer.exe'), args: [folder], cwd: root, env }
  }
  check(folder.startsWith('/') && !folder.startsWith('//'), 'Choose a local Library folder.')
  env.PATH = '/usr/bin:/bin'
  if (source.HOME) env.HOME = source.HOME
  if (platform === 'darwin') {
    check(
      !/\.(app|bundle|pkg|workflow|scptd)\/?$/i.test(folder),
      'Choose a folder outside an application package.',
    )
    return { file: '/usr/bin/open', args: ['-b', 'com.apple.finder', folder], cwd: '/', env }
  }
  check(platform === 'linux', 'Open the Library path manually on this platform.')
  for (const key of [
    'DISPLAY',
    'XAUTHORITY',
    'WAYLAND_DISPLAY',
    'DBUS_SESSION_BUS_ADDRESS',
    'XDG_RUNTIME_DIR',
    'XDG_CURRENT_DESKTOP',
    'LANG',
  ])
    if (source[key]) env[key] = source[key]
  return { file: '/usr/bin/gio', args: ['open', folder], cwd: '/', env }
}

type Launch = (program: string, args: string[], options: SpawnOptions) => ChildProcess
export async function openLibraryFolder(
  store: Store,
  company: string,
  input: unknown,
  launch: Launch = spawn,
): Promise<void> {
  const parsed = request.safeParse(input)
  check(parsed.success, 'Choose a folder in the current Library.')
  const folder = store.libraryFolder(company, parsed.data.path)
  const { file, args, cwd, env } = folderCommand(folder, process.platform, process.env)
  const explorer = process.platform === 'win32'
  await new Promise<void>((resolve, reject) => {
    const child = launch(file, args, {
      cwd,
      env,
      shell: false,
      stdio: 'ignore',
      timeout: explorer ? 0 : 5000,
      killSignal: 'SIGKILL',
    })
    child.once('error', reject)
    // Explorer can remain alive as the file manager. Only wait for the OS handoff.
    if (explorer)
      child.once('spawn', () => {
        child.unref()
        resolve()
      })
    else child.once('close', (code) => (code === 0 ? resolve() : reject()))
  }).catch(() => {
    throw Error(failed)
  })
}
