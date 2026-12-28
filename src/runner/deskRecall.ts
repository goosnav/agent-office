import { excerpt } from '../core/context'
import type { Employee } from '../core/types'
import { checkReference } from './catalog'
import type { DeskDisk } from './disk'

// Only this employee's four named text files, without expanding references
// found in their contents. Never select other desks or credentials.
const names = ['profile', 'role', 'job', 'context']
export function recall(disk: DeskDisk, folder: string, e: Employee, question: string, supplied?: string) {
  const terms = new Set(
    question
      .toLowerCase()
      .match(/[\p{L}\p{N}]{4,}/gu)
      ?.slice(0, 24),
  )
  const choices: { text: string; score: number }[] = []
  for (const key of names) {
    const name = key === 'profile' ? `profile-${e.revision}.md` : `${key}.md`
    const explicit = question.includes(`@self/${key}.md`)
    let text = ''
    try {
      text = checkReference(disk.read([folder, 'desks', e.id, name], 128 * 1024))
        .replace(/<!--[\s\S]*?-->/g, ' ')
        .trim()
    } catch {
      if (explicit)
        throw Error(`Cannot read ${name}. Choose a safe UTF-8 document on your desk up to 128 KiB.`)
      continue
    }
    if (!text) continue
    // Score short passages, including the ends of long paragraphs.
    let best = '',
      score = 0
    for (const chunk of text.split(/\n+/).flatMap((line) => line.match(/.{1,260}/gu) ?? [])) {
      const tokens = new Set(chunk.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu))
      let hits = 0
      for (const term of terms) if (tokens.has(term)) hits++
      if (hits > score || !best) {
        best = chunk
        score = hits
      }
    }
    if (!explicit && supplied?.includes(best)) continue
    const label = explicit || supplied === undefined ? name : key
    if (explicit || score || (key === 'role' && text.length <= 280))
      choices.push({ score: score + (explicit ? 100 : 0), text: `${label}: ${JSON.stringify(best)}` })
  }
  return choices
    .sort((a, b) => b.score - a.score)
    .slice(0, 2)
    .map((x) => excerpt(x.text, 320))
    .join('\n')
}
