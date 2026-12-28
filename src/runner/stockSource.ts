import { inventoryPath, portableLimits } from '../core/portable'
import { checkReference } from './catalog'
import { type DeskDisk, visibleName } from './disk'

const unavailable =
  'Choose a regular UTF-8 CSV in this company’s Library, up to 128 KiB. Keep it outside repositories and remove links or credentials.'

export function readStock(disk: DeskDisk, folder: string, path: string) {
  if (!inventoryPath.safeParse(path).success) throw Error(unavailable)
  const parts = path.split('/')
  if (!parts.every(visibleName)) throw Error(unavailable)
  try {
    const { body, modified } = disk.readStamped([folder, 'library', ...parts], portableLimits.note, true)
    return { csv: checkReference(body), modified }
  } catch {
    throw Error(unavailable)
  }
}
