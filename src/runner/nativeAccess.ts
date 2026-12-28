import { closeSync, constants, fstatSync, lstatSync, openSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

// The local owner chooses the access level outside the company and the web
// protocol. Loading a company, editing its prompts or restoring a ZIP must
// never grant the desktop user's OS privileges.
function enabled(home: string) {
  let fd: number | undefined
  try {
    const dir = lstatSync(home)
    const path = join(home, 'native-access.txt')
    const file = lstatSync(path)
    if (!dir.isDirectory() || !file.isFile() || file.nlink !== 1 || file.size > 32) return false
    if (process.getuid) {
      const uid = process.getuid()
      if (dir.uid !== uid || file.uid !== uid || dir.mode & 0o022 || file.mode & 0o022) return false
    }
    fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))
    const actual = fstatSync(fd)
    if (actual.dev !== file.dev || actual.ino !== file.ino || actual.size !== file.size) return false
    return /^full(?:\r?\n)?$/.test(readFileSync(fd, 'utf8'))
  } catch {
    return false
  } finally {
    if (fd !== undefined) closeSync(fd)
  }
}

// A new grant needs a fresh runner. Revocation takes effect before the
// next eligible dispatch and stays in force for the rest of this process.
export function localNativeAccess(home: string) {
  let full = enabled(home)
  return () => {
    full = full && enabled(home)
    return full
  }
}
