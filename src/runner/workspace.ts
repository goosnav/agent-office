import { questionText } from '../core/consult'
import { delegatedWork, taskBlocker } from '../core/delegatedResults'
import { meetingTranscript } from '../core/meetings'
import {
  noteExtension,
  notePart,
  portableLimits,
  activities as purposes,
  validatePortable,
} from '../core/portable'
import { defaultPRL } from '../core/prl'
import { rankLabel, ranks } from '../core/ranks'
import { check } from '../core/records'
import { taskFileName } from '../core/taskFiles'
import { availableForInternalWork } from '../core/team'
import type { Company, Employee } from '../core/types'
import profile from '../prompts/profile.json'
import sustainability from '../prompts/sustainability.json'
import { commandGuide } from './commandGuide'
import { deskContext } from './deskContext'
import type { DeskDisk } from './disk'
import { folderGuide } from './folderGuide'
import { recordOutcome } from './library'
import { initiativeTemplate } from './reflection'

export type Purpose = (typeof purposes)[number]
const advice = sustainability.join('\n')
const activityDefaults: Partial<Record<Purpose | 'company', string>> = {
  manager: advice,
  analysis: advice,
  profile: profile.join('\n'),
}

function readme(c: Company) {
  return `# Agent Office workspace

Company at setup · ${c.name.replace(/[^\p{L}\p{N} .,&_-]/gu, ' ')}
This folder belongs to company ${c.id}. Its owner is ${c.employees.find((e) => e.kind === 'human')?.id}.
Keep .company-id unchanged. The app stores the official records separately.
Read FOLDERS.md for inbox requests, Library references, tools and results.
${c.handbook?.['START.md'] ? 'Open library/templates/START.md for the first assignment and working documents.\n' : ''}

## Edit instructions

Write plain UTF-8 Markdown below the comments or replace the file. For each
model turn the app reads four instruction files. Put essentials first. The
app shares at most 800 UTF-8 bytes for Talk or 1,450 bytes for other tasks,
including labels. Long files get excerpts. Files over 128 KiB are skipped.
Use separate files in your desk's files/ folder for longer references.

- prompts/company.md applies to every employee.
- prompts/profile.md guides one-time AI role briefs on setup or hire.
  Successful drafts appear in desks/E-101/role.md for the respective desk.
  It informs conversations, meetings and management. Edit it or empty the file
  to remove it from those turns. Use up to 2048 UTF-8 bytes. It never grants tools or loads references.
- One file in prompts/ applies to the current activity. Use inventory.md for
  stock checks, task.md for open assignments, writing.md for reviewed drafts, talk.md for questions,
  manager.md for decisions, interview.md for answers, analysis.md for
  delegated work and meeting.md for meetings. Manager and analysis prompts
  start with guidance on people, resource use and profit. Edit or clear
  that text to suit your company.
- desks/E-101/job.md adds instructions for employee E-101. Manage saves
  each new profile as profile-1.md, profile-2.md and so on. An employee
  keeps their folder when they move.
- desks/E-101/context.md adds background for that employee. Use the
  employee ID shown in the app to find another person's folder.

Save before the next model turn. Keep sensitive data out of these files.
Instructions guide authorized work only. They cannot change permissions,
spending limits or verified evidence. Local rules do not use these files.

## Find work

Each desk has files/ for the author's work and messages/ for correspondence.
These are local copies. Changes here do not update the official record or
become instructions. Existing files stay untouched. Restart Agent Office to
restore missing files. For private observations and personal accounts, use
Performance → Download report in the app.

For shared assignments, look in messages/ for W-numbered handoff notes.
Each note records one point in time. Open Assignments for the current
status and original files. A desk copy may have been edited.
`
}

export function profileText(e: Employee) {
  return `${[
    `# ${e.name} · ${e.id} · profile ${e.revision}`,
    'Update the live profile in Manage. Add desk instructions in job.md and background in context.md.',
    ...(e.rank ? ['## Rank', rankLabel[e.rank]] : []),
    '## Roles',
    e.roles.join(', '),
    '## Personality',
    e.personality,
    '## Charter',
    e.charter,
  ].join('\n\n')}\n`
}

function hint(text: string) {
  return `<!-- ${text.replace(/[<>\r\n]/g, ' ')} -->\n\n`
}

// The display name is never a path. Only retain simple document names.
function documentName(name: string) {
  return /^[a-z0-9][a-z0-9_-]{0,100}\.(txt|csv|md)$/i.test(name) ? name : 'document.txt'
}

export class Workspace {
  constructor(
    private disk: DeskDisk,
    private name: string,
  ) {
    check(/^company-\d{3,}$/.test(name), 'Invalid company folder.')
  }

  // These are immutable index entries, never prompts or inbox requests.
  // Use the same current sender, recipient and verified evidence as Talk.
  private handoffs(c: Company, previous?: Company) {
    if (c.paused || c.allHands) return
    // Stopping the office can block a task at the same time delivery
    // becomes unavailable. Recheck only the current state on resume.
    const resumed = new Set<string>()
    if (previous)
      for (const [index, e] of c.employees.entries()) {
        const prior = previous.employees[index]
        if (
          prior &&
          availableForInternalWork(c, e) &&
          (previous.paused || previous.allHands || !availableForInternalWork(previous, prior))
        )
          resumed.add(e.id)
      }
    const pending = new Set<string>()
    const senders = new Set<string>()
    for (const [index, j] of c.jobs.entries()) {
      if (!j.origin?.access) continue
      if (j.stage === previous?.jobs[index]?.stage && !resumed.has(j.owner) && !resumed.has(j.origin.by))
        continue
      if (j.stage === 'prepare' && (j.lease || j.reason)) continue
      pending.add(j.id)
      senders.add(j.origin.by)
    }
    for (const sender of senders) {
      for (const j of delegatedWork(c, sender)) {
        if (!pending.has(j.id) || !j.origin) continue
        check(
          /^W-\d+$/.test(j.id) &&
            /^[WM]-\d+$/.test(j.origin.work) &&
            /^E-\d+$/.test(sender) &&
            /^E-\d+$/.test(j.owner),
          'Invalid handoff record.',
        )
        const state =
          j.stage === 'complete'
            ? 'Complete'
            : j.stage === 'blocked'
              ? 'Blocked'
              : j.attempts
                ? 'Retry queued'
                : 'Assigned'
        const rows = [
          `${new Date(j.updated).toISOString()} · ${j.id} · ${state}`,
          `From ${sender} to ${j.owner} · Source ${j.origin.work}`,
        ]
        for (const id of [j.source, j.report]) {
          if (!id) continue
          const f = c.files[Number(id.slice(2)) - 1]
          check(/^F-\d+$/.test(id) && f?.id === id && f.work === j.id, 'Invalid handoff file.')
          const path = ['desks', f.author, 'files', `${id}-${f.name}`]
          let matches = false
          try {
            matches = this.disk.read([this.name, ...path], Buffer.byteLength(f.body)) === f.body
          } catch {
            // A local edit, deletion or replacement cannot alter the journal.
          }
          rows.push(`${id === j.source ? 'Brief' : 'Result'} ${id} · ${path.join('/')}`)
          if (!matches) rows.push('Desk copy differs or is unavailable. Use the original in Assignments.')
        }
        if (j.stage === 'blocked') rows.push(taskBlocker(j))
        rows.push('Desk copies can change. Check Assignments for the current record.', '')
        const filename = `${j.id}-handoff-${j.updated}-${j.attempts}-${j.stage}.txt`
        for (const id of [sender, j.owner])
          this.disk.seed([this.name, 'desks', id, 'messages', filename], rows.join('\n'))
      }
    }
  }

  sync(c: Company, previous?: Company, before = previous) {
    if (c.example || c.reviewOnly) return
    check(!previous || c.id === previous.id, 'Workspace company mismatch.')
    const { disk, name } = this
    if (!previous) {
      // Keep private desks out of a surrounding checkout even if the owner
      // moves the folder. Nested repositories still control their own files.
      disk.seed([name, '.gitignore'], '# Private Agent Office workspace\n*\n')
      disk.seed([name, 'README.md'], readme(c))
      disk.seed([name, 'FOLDERS.md'], folderGuide)
      disk.seed([name, 'PRL.csv'], defaultPRL)
      for (const dir of ['tools', 'inbox', 'receipts']) disk.mkdir(name, dir)
      try {
        disk.mkdir(name, 'permissions', 'events')
      } catch {
        // A damaged optional connector folder cannot prevent desk updates.
      }
      for (const rank of ranks)
        disk.seed(
          [name, 'permissions', `${rank}.txt`],
          `# Optional shared grants for every ${rankLabel[rank]}, including future hires. Same format as desks/E-101/tools.txt.
`,
        )
      for (const folder of ['templates', 'branding', 'metrics', 'policies', 'reference', 'art']) {
        try {
          disk.seedLibraryFolder(name, folder)
          if (folder === 'reference')
            disk.seed([name, 'library', folder, 'Agent Office.md'], commandGuide, undefined, true)
        } catch {
          // Optional folders never displace owner files or block startup for a checkout.
        }
      }
      for (const key of ['company', ...purposes] as const) {
        const initial = activityDefaults[key]
        const text = initial
          ? `${hint(`Edit or clear the ${key} guidance below.`)}${initial}\n`
          : hint(`Add ${key} instructions below.`)
        disk.seed([name, 'prompts', `${key}.md`], text)
      }
    }
    const people = new Set(c.employees.map((e) => e.id))
    function desk(id: string) {
      check(/^E-\d+$/.test(id) && people.has(id), 'Invalid workspace employee.')
      return [name, 'desks', id]
    }
    // Versioned records preserve owner annotations across edits and leadership transfers.
    for (const [i, e] of c.employees.entries()) {
      if (e.revision === previous?.employees[i]?.revision) continue
      check(Number.isSafeInteger(e.revision) && e.revision >= 0, 'Invalid profile revision.')
      disk.seed([...desk(e.id), `profile-${e.revision}.md`], profileText(e))
    }
    // Staff, files, memos and owner responses are append-only.
    for (const e of c.employees.slice(previous?.employees.length ?? 0)) {
      const parts = desk(e.id)
      disk.mkdir(...parts, 'files')
      disk.mkdir(...parts, 'messages')
      if (e.kind === 'ai') {
        try {
          disk.mkdir(...parts, 'inbox')
          disk.seed([...parts, 'initiative.md'], initiativeTemplate)
        } catch {
          // An unavailable optional inbox must not block other desk updates.
        }
        disk.seed(
          [...parts, 'tools.txt'],
          '# One SHA-256 and tool name per line. See FOLDERS.md for read-only access during assignments.\n# read library/branding/voice.md\n# browse library/brain\n',
        )
      }
      disk.seed([...parts, 'job.md'], hint(`${e.name} · ${e.roles[0]} at setup. Add job instructions below.`))
      disk.seed([...parts, 'context.md'], hint('Add background for this employee below.'))
    }
    for (const f of c.files.slice(previous?.files.length ?? 0)) {
      check(/^F-\d+$/.test(f.id), 'Invalid workspace file ID.')
      const name = f.taskFile ? taskFileName(f.taskFile) : documentName(f.name)
      disk.seed([...desk(f.author), 'files', `${f.id}-${name}`], f.body)
    }
    this.handoffs(c, previous)
    function deliver(
      id: string,
      from: string,
      to: string | undefined,
      at: number,
      body: string,
      topic: string,
      mail?: Company['memos'][number]['mail'],
    ) {
      check(/^(M-\d+|D-\d+(-reply)?|W-\d+-Q-\d+(-reply)?)$/.test(id), 'Invalid workspace message ID.')
      const text = [
        new Date(at).toISOString(),
        mail ? 'Internal email' : topic,
        `From ${from}`,
        to && (mail?.everyone ? `To Everyone · ${[to, ...mail.cc].join(', ')}` : `To ${to}`),
        !mail?.everyone && mail?.cc.length && `Cc ${mail.cc.join(', ')}`,
        mail?.parent && `Reply to ${mail.parent}`,
        mail && `Subject: ${mail.subject}`,
      ]
        .filter(Boolean)
        .join(' · ')
      for (const participant of new Set(to ? [from, to, ...(mail?.cc ?? [])] : [from])) {
        disk.seed([...desk(participant), 'messages', `${id}.txt`], `${text}\n\n${body}\n`)
      }
    }
    for (const entry of c.events.slice(previous?.events.length ?? 0)) {
      const event = entry.incoming
      if (!event) continue
      for (const d of event.deliveries) {
        disk.seed(
          [...desk(d.owner), 'messages', `${d.work}-event.json`],
          `${JSON.stringify(
            {
              work: d.work,
              received: new Date(entry.at).toISOString(),
              source: event.source,
              duty: d.id,
              data: event.payload,
            },
            null,
            2,
          )}\n`,
        )
      }
    }
    for (const m of c.memos.slice(previous?.memos.length ?? 0)) {
      if (m.triage || m.context) continue
      if (m.replyTo && c.memos[Number(m.replyTo.slice(2)) - 1]?.profile)
        disk.seed([...desk(m.author), 'role.md'], m.body)
      deliver(
        m.id,
        m.author,
        m.kind === 'message' ? m.recipient : undefined,
        m.at,
        m.body,
        m.replyTo ? `Reply to ${m.replyTo}` : m.kind,
        m.mail,
      )
      if (m.pin?.work)
        disk.seed([...desk(m.author), 'files', `${m.id}-art.json`], JSON.stringify(m.pin, null, 2))
      if (m.attachment && m.recipient) {
        disk.seed([...desk(m.recipient), 'files', `${m.id}-${m.attachment.name}`], m.attachment.text)
      }
    }
    for (const [i, m] of c.memos.entries()) {
      if (!['failed', 'canceled'].includes(m.state ?? '') || previous?.memos[i]?.state === m.state) continue
      check(/^M-\d+$/.test(m.id), 'Invalid message ID.')
      disk.seed([name, 'receipts', `${m.id}.txt`], `${[m.state, m.failure].filter(Boolean).join(' · ')}\n`)
    }
    // Only deliver a question when the recipient actually takes it. Canceled
    // requests must not surface on another desk, even on startup or ZIP import.
    let indices: Map<string, number> | undefined
    for (const [i, turn] of c.turns.entries()) {
      const prior = previous?.turns[i]
      if (
        turn.contact?.route === 'human' &&
        turn.status === 'verified' &&
        prior?.status !== 'verified' &&
        turn.response &&
        turn.ended !== undefined
      ) {
        const question = questionText(turn.response, turn.contact)
        if (question)
          deliver(
            `${turn.work}-Q-${i + 1}`,
            turn.employee,
            turn.contact.recipient,
            turn.ended,
            question,
            `Question · ${turn.work} · ${turn.contact.role}`,
          )
      }
      if (!turn.replyTo) continue
      if (prior && prior.status === turn.status) continue
      indices ??= new Map(c.turns.map((item, index) => [item.lease, index]))
      const at = indices.get(turn.replyTo)
      if (at === undefined) continue
      const asked = c.turns[at]
      if (asked.work !== turn.work || asked.contact?.recipient !== turn.employee) continue
      const id = `${turn.work}-Q-${at + 1}`
      if (!prior && asked.response) {
        const question = questionText(asked.response, asked.contact)
        if (question)
          deliver(id, asked.employee, turn.employee, turn.started, question, `Question · ${turn.work}`)
      }
      if (turn.status === 'verified' && !turn.observation && turn.ended !== undefined && turn.response)
        deliver(
          `${id}-reply`,
          turn.employee,
          asked.employee,
          turn.ended,
          turn.response,
          `Answer · ${turn.work}`,
        )
    }
    // Only a new transition may write into a Library checkout. Never replay
    // an old delivery into a different repository after restarting.
    if (before)
      for (const [i, j] of c.jobs.entries()) {
        if (
          j.kind === 'writing' &&
          before.jobs[i]?.stage !== j.stage &&
          ['complete', 'blocked', 'vetoed'].includes(j.stage)
        )
          recordOutcome(disk, name, c, j)
      }
    // A dispatch can finish well after its creation. Project its public body
    // once, never a raw turn (which may contain a private report).
    for (const [i, d] of (c.dispatches ?? []).entries()) {
      if (d.state !== 'complete' || !d.body || previous?.dispatches?.[i]?.state === 'complete') continue
      deliver(
        d.id,
        d.employee,
        d.action === 'hire' || d.action === 'dismiss' ? undefined : d.recipient,
        d.updated,
        d.body,
        `${d.action ?? d.kind} · ${d.work}`,
      )
    }
    // Publish the closed record only to original participants. A private
    // review must never be projected as a bulletin or a general assignment.
    for (const [i, m] of (c.meetings ?? []).entries()) {
      if (m.state !== 'complete' || previous?.meetings?.[i]?.state === 'complete') continue
      check(/^R-\d+$/.test(m.id), 'Invalid meeting ID.')
      const text = [
        [m.id, m.work, m.agenda].filter(Boolean).join(' · '),
        ...meetingTranscript(m).map((line) =>
          [
            new Date(line.at).toISOString(),
            line.employee,
            ...(line === m.lines.at(-1) ? ['Draft minutes · AI'] : []),
            line.body,
          ].join(' · '),
        ),
      ].join('\n\n')
      for (const participant of [m.chair, ...m.guests])
        disk.seed([...desk(participant), 'messages', `${m.id}.txt`], `${text}\n`)
    }
    const replies = c.responses?.slice(previous?.responses?.length ?? 0)
    if (!replies?.length) return
    const decisions = new Map(c.dispatches?.map((d) => [d.id, d]))
    for (const r of replies) {
      const d = decisions.get(r.dispatch)
      check(d?.action === 'escalate' && d.recipient === r.author, 'Invalid manager response.')
      deliver(`${d.id}-reply`, r.author, d.employee, r.at, r.body, `Reply to ${d.id} · ${d.work}`)
    }
  }

  portable(c: Company) {
    const files: Record<string, string> = {}
    const { disk, name } = this
    let bytes = 0,
      count = 0,
      dirs = 0
    function add(path: string, max: number, optional = false) {
      let text: string
      try {
        text = disk.read([name, ...path.split('/')], max, true)
      } catch (error) {
        if (optional && (error as NodeJS.ErrnoException).code === 'ENOENT') return
        throw Error(`Check ${path}. A transfer requires regular UTF-8 files within the size limit.`)
      }
      if (path === 'library/reference/Agent Office.md' && text === commandGuide) return
      bytes += path.length + Buffer.byteLength(text)
      check(
        ++count <= portableLimits.count && bytes <= portableLimits.bytes,
        'Transfer up to 512 files or 2 MiB of editable text.',
      )
      files[path] = text
    }
    function notes(path: string, depth = 0) {
      check(++dirs <= 2048, 'Too many folders to transfer.')
      const list = disk.list([name, ...path.split('/')], notePart, portableLimits.count, 'portable')
      check(!list.more, 'Too many entries in a transfer folder.')
      for (const entry of list.entries) {
        const file = `${path}/${entry.name}`
        if (entry.kind === 'folder' && depth < 3) notes(file, depth + 1)
        if (entry.kind === 'file' && noteExtension.test(entry.name)) add(file, portableLimits.note)
      }
    }
    for (const key of ['company', ...purposes]) add(`prompts/${key}.md`, portableLimits.prompt)
    for (const e of c.employees) {
      check(/^E-\d+$/.test(e.id), 'Invalid transfer employee.')
      const path = `desks/${e.id}`
      add(`${path}/job.md`, portableLimits.prompt)
      add(`${path}/context.md`, portableLimits.prompt)
      if (e.kind === 'ai') add(`${path}/role.md`, portableLimits.role, true)
      notes(`${path}/files`)
    }
    notes('library')
    validatePortable(c, files)
    return files
  }

  // Only for an exclusively allocated empty folder. Seed edits first so
  // standard defaults and regenerated role briefs can never replace them.
  importText(c: Company, files: Record<string, string>) {
    validatePortable(c, files)
    const put = (path: string, text: string) =>
      this.disk.seed([this.name, ...path.split('/')], text, undefined, true)
    put('.company-id', `${c.id}\n`)
    put('.gitignore', '# Private Agent Office workspace\n*\n')
    for (const [path, text] of Object.entries(files)) put(path, text)
    this.sync(c)
    for (const [path, text] of Object.entries(files))
      check(
        this.disk.read([this.name, ...path.split('/')], Buffer.byteLength(text), true) === text,
        'Imported file changed.',
      )
  }

  context(c: Company, employee: string, purpose: Purpose, maxBytes = 4096, shortLabels = false): string {
    if (c.example || c.reviewOnly) return ''
    const e = c.employees.find((p) => p.id === employee)
    check(/^E-\d+$/.test(employee) && e?.kind === 'ai' && !e.archived, 'Invalid workspace employee.')
    check(purposes.includes(purpose), 'Invalid workspace activity.')
    const inputs = [
      ['prompts', 'company.md'],
      ['prompts', `${purpose}.md`],
      ['desks', employee, 'job.md'],
      ['desks', employee, 'context.md'],
    ]
    const notes: Record<string, string> = {}
    const activity = shortLabels ? purpose : `prompts/${purpose}.md`
    for (const parts of inputs) {
      const path = parts.join('/')
      const key = shortLabels ? parts[parts.length - 1].slice(0, -3) : path
      let text: string
      try {
        text = this.disk.read([this.name, ...parts], portableLimits.note)
        check(!text.includes('\0'), 'Expected text.')
      } catch (error) {
        // DeskDisk checks directory identity, links and file type before size.
        if (error instanceof Error && error.message === `File exceeds ${portableLimits.note} bytes.`) continue
        throw Error(
          `Check ${this.name}/${path}. Use a regular UTF-8 file. Restart to restore a missing file.`,
        )
      }
      // Recognize only the untouched comment shipped before activity templates.
      // An edited or deliberately emptied file always wins, including on restart.
      if (key === activity && text === hint(`Add ${purpose} instructions below.`))
        text = activityDefaults[purpose] ?? text
      const body = text.replace(/<!--[\s\S]*?-->/g, '').trim()
      if (body) notes[key] = body
    }
    const limit = Math.min(maxBytes, purpose === 'talk' ? 800 : 4096)
    const optional = notes[activity] && notes[activity] === activityDefaults[purpose] ? activity : undefined
    return deskContext(notes, purpose === 'profile', limit, optional)
  }
}
