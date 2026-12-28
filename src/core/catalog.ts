import type { PlanSource } from './source'
import { bytes } from './context'
import { visibleName } from './portable'
import { latestTaskFiles, taskFileName, validTaskFile } from './taskFiles'
import type { Artifact, Company } from './types'

export const toolBytes = 32 * 1024

// An owner may copy only the final version of a completed employee deliverable.
export function taskToolName(c: Company, item: Artifact) {
  const name = item.taskFile
  if (
    !name?.endsWith('.js') ||
    !validTaskFile(name) ||
    !visibleName(name) ||
    c.example ||
    c.reviewOnly ||
    item.name !== taskFileName(name) ||
    bytes(item.body) > toolBytes
  )
    return
  const job = c.jobs.find((j) => j.id === item.work)
  if (
    job?.kind === 'task' &&
    job.stage === 'complete' &&
    job.report &&
    !job.lease &&
    !job.consult &&
    latestTaskFiles(c, job).includes(item)
  )
    return name
}

export type NativePlugin = { provider: PlanSource; plugin: string; marketplace: string; version: string }
export type NativePluginSkill = NativePlugin & {
  id: string
  skill: string
  digest: string
  size: number
  license?: string
  integrations: ('apps' | 'mcp' | 'hooks')[]
}

export type CatalogRoot = 'library' | 'tools' | 'desk' | 'plugins'

export type CatalogEntry = {
  name: string
  kind: 'folder' | 'repository' | 'file'
  size?: number
  digest?: string
}

export type CatalogView = {
  path?: string
  entries: CatalogEntry[]
  plugins?: NativePluginSkill[]
  text?: string
  more?: boolean
  error?: string
}
