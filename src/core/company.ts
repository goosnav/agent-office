import { isHosted, planModel } from './source'
import { startBriefings } from './briefing'
import { assess, captureAttention } from './attention'
import { ingest, receiptLabel } from './eventWork'
import type { EventReceipt, Ingest } from './events'
import { approvalStep, cancelReview } from './approvals'
import type { ApprovalStep } from './approvalTypes'
import { applyBudget, configureBudget } from './budget'
import { checklistRecord, updateChecklist } from './checklist'
import { ask, cancelQuestions, developProfile, sendMail } from './conversation'
import { addFile, check, digest, file, inventory, report, sample } from './inventory'
import {
  cancelDispatches,
  configureManagement,
  observeAnswer,
  observeOutcome,
  reconcileManagement,
} from './management'
import { cancelMeetings, endMeeting, interject, meetingReceipt, startMeeting } from './meetings'
import { checkOrganization, configureSupervision, retireReporting, transferReporting } from './organization'
import { assignedRank, rankOf } from './ranks'
import { carryLocalWork, localModelChange } from './localResume'
import { outdatedAttempts, separateWork } from './taskHistory'
import { startHistory } from './profileHistory'
import { recordFollowUp } from './performance'
import { clearPlanWaits, recordPlanWait } from './planWait'
import { validatePortable } from './portable'
import { validateSnapshot } from './restore'
import { inspectionDigest } from './reviewEvidence'
import { controlSchedule, scheduleDescription, scheduleRun, schedules } from './schedule'
import type { ScheduleCommand, ScheduleEvent } from './scheduleTypes'
import { available, seats } from './seats'
import { teamLinks } from './starter'
import { acceptSource, runStock, sourceProblem, type StockRead } from './stockFlow'
import { taskEmployee } from './task'
import { item, recordTarget, reviseTarget, sameItem } from './targets'
import { analysts, ceo, checkTeam, colors, exampleOwner, hire, human, offline, person, roster } from './team'
import { type Command, type Company, CreateSchema, PurposeSchema, type WorkerCommand } from './types'
import { advance, assignTask, createJob, interrupt, isOpen, pair, stockAttempts } from './work'
import { admitWriting, checkWriters } from './writing'

function start(
  id: string,
  name: string,
  owner: string,
  positions: Company['positions'],
  zone: string,
): Company {
  new Intl.DateTimeFormat('en', { timeZone: zone })
  return {
    schema: 1,
    id,
    name,
    positions,
    zone,
    example: false,
    revision: 0,
    paused: false,
    reviewOnly: false,
    background: false,
    released: [],
    models: [],
    employees: [
      {
        id: 'E-01',
        name: owner,
        roles: ['CEO'],
        personality: 'Direct and thoughtful',
        charter: 'Set company objectives and resolve exceptions.',
        station: 'visitor',
        color: colors[0],
        paused: false,
        archived: false,
        kind: 'human',
        model: offline,
        revision: 1,
      },
    ],
    jobs: [],
    turns: [],
    files: [],
    events: [],
    workflows: [],
    memos: [],
    allHands: false,
    spent: 0,
    incoming: 0,
  }
}
function northstar(id: string, at: number) {
  const c = start(id, 'Northstar', exampleOwner, 64, 'America/Los_Angeles')
  c.example = true
  hire(c, { ...analysts[0], station: 'C16' }, 'E-17')
  hire(c, { ...analysts[1], station: 'O02', roles: ['Operations manager'] }, 'E-02')
  const source = addFile(c, 'inventory.csv', sample, 'E-01', at).id
  const slot = { owner: 'E-17', reviewer: 'E-02', source, target: 12 }
  c.workflows.push({ ...slot, revision: 5, weekdays: true, time: '09:00', published: at })
  const j = createJob(c, slot, at, 'S-4/2026-12-28T09:00:00-08:00', 'Carton stock', [], 5)
  j.id = 'W-42'
  j.report = addFile(c, 'stock.csv', report(inventory(sample, 12)), j.owner, at, j.id).id
  j.stage = 'approval'
  j.reason = '4 cartons short. Review the simulated purchase.'
  return c
}
function stop(c: Company, at: number, employee?: string, keepHuman = false) {
  for (const a of c.approvals ?? [])
    if (a.state === 'pending' && (!employee || a.approvers.some((v) => v.id === employee)))
      cancelReview(c, a, at, 'Work stopped. Request a fresh review.')
  if (c.attention) c.attention = c.attention.filter((p) => employee && p.recipient !== employee)
  cancelDispatches(c, at, employee)
  cancelQuestions(c, at, employee)
  cancelMeetings(c, at, employee)
  for (const j of c.jobs) {
    // Direct work stores the human requester in reviewer for compatibility.
    // Only an actual question to that person depends on their availability.
    if (
      employee &&
      ![j.owner, j.kind === 'task' ? undefined : j.reviewer, j.consult?.recipient].includes(employee)
    )
      continue
    if (j.lease) interrupt(c, j, 'Interrupted. Check the last attempt before retrying.', at)
    else if (j.consult) {
      if (keepHuman && j.consult.recipient === human(c).id) continue
      delete j.consult
      j.reason = 'Question canceled without an answer.'
      j.updated = at
    }
  }
}
function op(
  c: Company,
  x: Exclude<Command, ScheduleCommand>,
  at: number,
  request: string,
  read?: StockRead,
): string {
  const owner = human(c)
  if (
    (x.type === 'play' || (x.type === 'pause' && !x.value && !x.id)) &&
    x.bootstrap &&
    c.initiative === undefined &&
    !c.example &&
    c.models.length &&
    !c.models.some(isHosted) &&
    !roster(c).some((e) => isHosted(e.model))
  )
    c.initiative = true
  switch (x.type) {
    case 'create':
    case 'example':
    case 'importCompany':
    case 'restore':
      throw Error('That company already exists.')
    case 'checklist':
      return updateChecklist(c, x, at)
    case 'respond': {
      const d = c.dispatches?.find((item) => item.id === x.dispatch)
      check(
        d && d.action === 'escalate' && d.state === 'complete' && d.recipient === owner.id,
        'This decision was not assigned to the company owner.',
      )
      check(!c.responses?.some((n) => n.dispatch === d.id), 'A response has already been recorded.')
      check(x.body.trim() && at >= d.updated, 'Enter a response and check the local clock.')
      c.responses ??= []
      c.responses.push({ dispatch: d.id, author: owner.id, body: x.body.trim(), at })
      return `Answered ${d.employee} · ${d.id} · ${d.work}`
    }
    case 'management':
    case 'retryDispatch':
    case 'cancelDispatch':
      return configureManagement(c, x, at)
    case 'followUp':
      return recordFollowUp(c, x, at)
    case 'budget':
      return configureBudget(c, x, at)
    case 'rename': {
      const purpose = x.purpose === undefined ? c.purpose : PurposeSchema.parse(x.purpose) || undefined
      const changed = purpose !== c.purpose
      if (purpose) c.purpose = purpose
      else delete c.purpose
      c.name = x.name
      return changed ? `Updated company and purpose · ${x.name}` : `Renamed company to ${x.name}`
    }
    case 'shopify': {
      const e = person(c, x.id)
      const grants = new Set(c.shopify)
      if (x.enabled) {
        check(
          e.kind === 'ai' && planModel(e.model)?.source === 'codex' && c.models.includes(e.model),
          'Connect this employee to Codex first.',
        )
        grants.add(e.id)
      } else grants.delete(e.id)
      c.shopify = [...grants]
      if (!x.enabled) stop(c, at, e.id)
      return `${e.name} · Shopify read access ${x.enabled ? 'enabled' : 'removed'}`
    }
    case 'initiative':
      check(!c.example, 'A real company is required.')
      c.initiative = x.enabled
      if (!x.enabled)
        for (const m of c.memos)
          if (m.context && ['briefing', 'reflection'].includes(m.context.kind))
            cancelQuestions(c, at, undefined, m.id)
      return x.enabled ? 'Enabled independent work' : 'Disabled startup and idle reviews'
    case 'play':
      check(!c.example, 'Examples run only while open.')
      c.background = true
      c.paused = false
      return 'Started background work'
    case 'background':
      c.background = x.value
      return `Background work ${x.value ? 'enabled' : 'disabled'}`
    case 'bind':
      check(!c.example, 'Northstar is offline.')
      clearPlanWaits(c, [x.model])
      if (x.enabled) c.models = [...new Set([...c.models, x.model])]
      else {
        c.models = c.models.filter((m) => m !== x.model)
        for (const e of roster(c)) if (e.model === x.model) stop(c, at, e.id)
      }
      return (x.enabled ? 'Connected ' : 'Disconnected ') + x.model
    case 'supervision': {
      const previous = rankOf(c, x.id)
      const e = person(c, x.id)
      const model = x.model ?? e.model
      const changedModel = model !== e.model
      if (changedModel)
        check(e.kind === 'ai' && (model === offline || c.models.includes(model)), 'Model unavailable.')
      const description = configureSupervision(c, x)
      if (changedModel || rankOf(c, x.id) !== previous) {
        // A change of rank also changes the set of accessible tools. Fence
        // previous calls and observations before the next profile may run.
        stop(c, at, x.id)
        if (changedModel) e.model = model
        e.revision++
      }
      return changedModel ? `${description} · model ${e.model}` : description
    }
    case 'hire': {
      const names = x.people.map((p) => {
        const employee = hire(c, p, `E-${100 + c.employees.length}`)
        if (x.develop) developProfile(c, employee.id, at)
        return employee.name
      })
      const list = names.join(', ')
      return list.length <= 1000 ? `Hired ${list}` : `Hired ${names.length} employees`
    }
    case 'edit': {
      const e = person(c, x.id)
      check(
        x.roles.includes('CEO') === (e === ceo(c)) &&
          x.roles.every((r) => r === 'CEO' || r.toUpperCase() !== 'CEO'),
        'Use Transfer CEO for leadership changes.',
      )
      check(x.model === offline || (e.kind === 'ai' && c.models.includes(x.model)), 'Model unavailable.')
      const priorRank = rankOf(c, e.id)
      const line =
        x.supervision && configureSupervision(c, { type: 'supervision', id: e.id, ...x.supervision })
      const { name, roles, model, color, avatar, charter, personality } = x
      // A shirt or character change has no effect on the employee's work.
      if (
        e.kind === 'ai' &&
        (e.color !== color || e.avatar !== avatar) &&
        name === e.name &&
        model === e.model &&
        personality === e.personality &&
        charter === e.charter &&
        JSON.stringify(e.roles) === JSON.stringify(roles) &&
        rankOf(c, e.id) === priorRank
      ) {
        Object.assign(e, { color, avatar })
        return `Updated appearance · ${e.id}${line ? ` · ${line}` : ''}`
      }
      stop(c, at, e.id)
      Object.assign(e, { name, roles, model, color, avatar, charter, personality, revision: e.revision + 1 })
      return `Updated ${e.name} · ${e.id} · profile ${e.revision}${line ? ` · ${line}` : ''}`
    }
    case 'transfer': {
      const prev = ceo(c),
        next = person(c, x.id)
      check(!next.paused && next !== prev, 'Choose a different active successor.')
      stop(c, at)
      // Preserve legacy ranks before the transfer changes reporting and staffing.
      for (const employee of [prev, next])
        if (employee.kind === 'ai') employee.rank ??= assignedRank(c, employee)
      prev.roles = prev.roles.filter((r) => r !== 'CEO')
      if (!prev.roles.length) prev.roles = [prev === owner ? 'Owner' : 'Advisor']
      next.roles.unshift('CEO')
      if (x.swap && next.kind === 'ai' && prev.kind === 'ai')
        [next.station, prev.station] = [prev.station, next.station]
      prev.revision++
      next.revision++
      transferReporting(c, prev.id, next.id)
      return `${prev.name} transferred CEO to ${next.name}`
    }
    case 'pause': {
      const who = x.id ? person(c, x.id) : c
      if (x.value) stop(c, at, x.id, !x.id)
      who.paused = x.value
      return (x.value ? 'Paused ' : 'Resumed ') + who.name
    }
    case 'retire': {
      const e = person(c, x.id)
      check(e !== owner && e !== ceo(c), 'Transfer leadership first. Human roles cannot be retired.')
      check(
        !c.jobs.some(
          (j) => isOpen(j) && [j.owner, j.reviewer, j.consult?.recipient, ...j.collaborators].includes(e.id),
        ) && !c.workflows.slice(-1).some((w) => [w.owner, w.reviewer].includes(e.id)),
        'Reassign pending work and publish a replacement workflow first.',
      )
      check(
        !schedules(c).some((s) => s.owner === e.id),
        'Cancel the employee’s scheduled tasks before retiring them.',
      )
      cancelDispatches(c, at, e.id)
      cancelQuestions(c, at, e.id)
      cancelMeetings(c, at, e.id)
      retireReporting(c, e.id)
      e.archived = true
      return `Retired ${e.name}`
    }
    case 'release':
      check(
        seats(c.positions).some((s) => s.id === x.station && s.kind !== 'cubicle'),
        'Choose a reserved station.',
      )
      c.released = c.released.includes(x.station)
        ? c.released.filter((s) => s !== x.station)
        : [...c.released, x.station]
      return `Changed station reservation · ${x.station}`
    case 'resize':
      c.positions = x.positions
      c.released = c.released.filter((id) => seats(c.positions).some((s) => s.id === id))
      for (const e of roster(c)) {
        if (e.kind === 'human') continue
        const station = x.mapping[e.id]
        check(
          station === e.station || available({ ...c, employees: [] }, e.roles).some((s) => s.id === station),
          `Provide an eligible desk for ${e.name}`,
        )
        e.station = station
      }
      return `Changed plan to ${x.positions} positions`
    case 'move': {
      const e = person(c, x.id)
      check(e.kind === 'ai', 'You move freely without a desk.')
      check(
        available(c, e.roles).some((s) => s.id === x.station),
        'Choose a vacant eligible station.',
      )
      e.station = x.station
      return `Moved ${e.name} to ${e.station}`
    }
    case 'task': {
      const team = [x.owner, ...(x.others ?? [])]
      check(new Set(team).size === team.length, 'Choose each person once.')
      const assigned = team.map((id, i) => assignTask(c, id, x.brief, at, i ? `${request}-${i}` : request).id)
      return `Assigned task · ${assigned.join(', ')}`
    }
    case 'write': {
      checkWriters(c, x)
      check(x.brief.trim() && x.brief.length <= 4000, 'Write a brief of up to 4,000 characters.')
      const source = addFile(c, 'brief.txt', x.brief, owner.id, at)
      const j = createJob(
        c,
        { owner: x.owner, reviewer: x.reviewer, source: source.id, kind: 'writing' },
        at,
        request,
        x.title,
      )
      source.work = j.id
      return `Assigned writing and independent review · ${j.id}`
    }
    case 'assign':
    case 'publish': {
      pair(c, x.owner, x.reviewer)
      const linked = x.type === 'publish' && x.library
      if (linked) {
        check(!c.example && read, 'Choose a readable CSV in this desktop company’s Library.')
        check(read.csv === x.csv, 'The Library file changed. Preview the new count before publishing.')
        const problem = sourceProblem(x.csv, read, at)
        if (problem) throw Error(problem)
      }
      const source = addFile(c, 'inventory.csv', x.csv, owner.id, linked && read ? read.modified : at).id
      const slot = { owner: x.owner, reviewer: x.reviewer, target: x.target, source }
      if (x.type === 'publish') {
        inventory(x.csv, x.target ?? 0)
        const revision = (c.workflows.at(-1)?.revision ?? 0) + 1
        c.workflows.push({
          ...slot,
          revision,
          title: x.title,
          library: x.library,
          weekdays: x.weekdays,
          time: x.time,
          published: at,
        })
        return `Published stock check v${revision}`
      }
      const team = [...new Set(x.collaborators ?? [])].filter((id) => id !== x.owner && id !== x.reviewer)
      for (const id of team) pair(c, id, x.reviewer)
      const leads = x.copies ? [x.owner, ...team] : [x.owner]
      return (
        'Assigned ' +
        leads
          .map(
            (lead, i) =>
              createJob(c, { ...slot, owner: lead }, at, `${request}-${i}`, x.title, x.copies ? [] : team).id,
          )
          .join(', ')
      )
    }
    case 'run':
      return runStock(c, at, { revision: x.revision, request }, read).description
    case 'reviseTarget': {
      const next = reviseTarget(c, x.version, x.units, at)
      let affected = 0
      for (const j of c.jobs) {
        if (!isOpen(j) || j.targetVersion !== x.version) continue
        cancelDispatches(c, at, undefined, j.id)
        cancelMeetings(c, at, undefined, j.id)
        interrupt(c, j, 'Target changed', at)
        j.targetVersion = x.units === undefined ? undefined : next.version
        j.target = x.units
        j.report = undefined
        j.attempts = 0
        j.updated = at
        j.stage = x.units === undefined ? 'target' : 'prepare'
        j.reason =
          x.units === undefined
            ? 'Default removed. Supply the target in My work.'
            : 'Target corrected. Rechecking inventory.'
        affected++
      }
      return `${next.sku} · ${next.location} · target v${next.version} · ${x.units ?? 'removed'} · ${affected} pending checks reset`
    }
    case 'meet': {
      const m = startMeeting(
        c,
        { chair: x.chair, guests: x.guests, limit: x.limit, agenda: x.agenda, work: x.work },
        at,
      )
      return meetingReceipt(c, m)
    }
    case 'interject':
      return interject(c, x.id, x.body, at)
    case 'endMeeting':
      return endMeeting(c, x.id, at)
    case 'mail':
      return sendMail(c, x, at)
    case 'ask':
      ask(c, x.recipient, x.body, at)
      return `Asked ${person(c, x.recipient).name}`
    case 'cancelQuestion': {
      const m = c.memos.find((m) => m.id === x.id)
      check(
        m?.recipient && (m.state === 'waiting' || m.state === 'running'),
        'This question has already closed.',
      )
      cancelQuestions(c, at, m.recipient, m.id)
      return `Canceled question ${x.id}`
    }
    case 'memo':
      if (x.kind === 'message') person(c, x.recipient ?? '')
      if (x.kind === 'address') {
        stop(c, at, undefined, true)
        c.allHands = true
      }
      c.memos.push({
        id: `M-${c.memos.length + 1}`,
        author: owner.id,
        body: x.body,
        recipient: x.recipient,
        kind: x.kind,
        at,
      })
      return `Published ${x.kind}`
    case 'adjourn':
      check(c.allHands, 'No active address.')
      c.allHands = false
      return 'Adjourned all hands'
    default: {
      const j = c.jobs.find((j) => j.id === x.id)
      check(j && isOpen(j), 'This job has already closed or is unavailable.')
      if (['veto', 'repair', 'reassign', 'retryTask', 'retryWriting'].includes(x.type)) {
        cancelDispatches(c, at, undefined, j.id)
        cancelMeetings(c, at, undefined, j.id)
      }
      j.updated = at
      switch (x.type) {
        case 'reply':
          check(j.stage === 'target', 'This request has already been answered.')
          if (x.remember) j.targetVersion = recordTarget(c, j, x.target, at)
          j.target = x.target
          j.stage = 'prepare'
          j.reason = ''
          return `Set target to ${x.target} · ${j.id}${x.remember ? ' · saved in Library' : ''}`
        case 'veto':
          interrupt(c, j, 'Vetoed', at)
          delete j.consult
          j.stage = 'vetoed'
          j.reason = x.reason
          return `Vetoed ${j.id}`
        case 'retryTask':
          check(
            j.kind === 'task' && j.stage === 'blocked' && !j.report,
            'Only an unfinished, blocked task can be retried.',
          )
          taskEmployee(c, j.owner)
          if (outdatedAttempts(c, j)) separateWork(c, j, request)
          j.stage = 'prepare'
          j.reason = ''
          return `Retrying ${j.id}`
        case 'retryWriting':
          check(j.kind === 'writing' && j.stage === 'blocked', 'Only a blocked writing job can be retried.')
          j.stage = j.report ? 'review' : 'prepare'
          admitWriting(c, j)
          j.reason = ''
          return `Reopened writing · ${j.id}`
        case 'repair':
          check(!j.kind, 'Use Retry for this assignment.')
          check(j.stage === 'blocked', 'Only blocked work can be repaired.')
          if (j.awaitingSource) return acceptSource(c, j, { csv: x.csv, modified: at }, at)
          check(
            stockAttempts(c, j) < 3 || file(c, j.source).body !== x.csv,
            'Retry limit reached. Supply corrected evidence.',
          )
          if (x.csv !== file(c, j.source).body || at - file(c, j.source).at > 86400000) {
            const old = file(c, j.source)
            check(at - old.at <= 86400000 || x.observed, 'Confirm a new inventory observation first.')
            const before = item(old.body),
              after = item(x.csv)
            check(after, 'Supply a valid inventory count before retrying.')
            check(
              !before || sameItem(before, after),
              'Start another assignment for a different item or location.',
            )
            j.source = addFile(c, 'inventory.csv', x.csv, owner.id, at, j.id).id
            j.report = undefined
            j.attempts = 0
          }
          j.stage = j.report ? 'review' : 'prepare'
          j.reason = ''
          return `Reopened ${j.id}`
        case 'reassign':
          check(!j.report && !j.firstDraft, 'A checked report retains its author.')
          if (j.kind === 'writing') checkWriters(c, { owner: x.owner, reviewer: j.reviewer })
          if (j.kind === 'task') taskEmployee(c, x.owner)
          else pair(c, x.owner, j.reviewer)
          interrupt(c, j, 'Reassigned', at)
          if (j.consult) j.reason = 'Question canceled after reassignment.'
          delete j.consult
          separateWork(c, j, request)
          j.owner = x.owner
          return `Reassigned ${j.id} to ${person(c, j.owner).name}`
        case 'decide':
          check(
            c.example && j.stage === 'approval' && j.id === 'W-42' && !c.paused && !c.allHands,
            'No pending example decision.',
          )
          if (x.decision === 'approve') {
            check(c.incoming === 0 && c.spent === 0, 'Already ordered.')
            c.incoming = 4
            c.spent = 4800
            j.stage = 'ordered'
            j.reason = 'Sample order PO-90 · awaiting delivery.'
          } else {
            j.stage = 'declined'
            j.reason = x.decision === 'reject' ? 'Declined' : 'Changes requested. No order placed.'
          }
          return `Simulated decision · ${j.reason}`
      }
    }
  }
}
const isAutomaticTask = (j: Company['jobs'][number]) =>
  !!j.origin || j.occurrence.startsWith('schedule/') || j.occurrence.startsWith('event/')

export function commit(
  previous: Company | undefined,
  id: string,
  x: Command | WorkerCommand | ApprovalStep | Ingest,
  at: number,
  request: string,
  read?: StockRead,
): Company {
  let c: Company, description: string, actor: string
  let schedule: ScheduleEvent | undefined
  let incoming: EventReceipt | undefined
  let unchanged: Company['events'][number]['unchanged']
  if (!previous) {
    if (x.type === 'create') {
      // Build the complete roster before the single create receipt is persisted.
      const setup = CreateSchema.parse(x)
      c = start(id, setup.name, setup.owner, setup.positions, setup.zone)
      if (setup.initiative !== undefined) c.initiative = setup.initiative
      if (setup.purpose) c.purpose = setup.purpose
      if (setup.model) c.models.push(setup.model)
      if (setup.handbook) c.handbook = setup.handbook
      const people = setup.people ?? []
      const managers = teamLinks(people)
      const supervisors = new Set(managers)
      for (const [index, { reportsTo: _reportsTo, objective, ...employee }] of people.entries()) {
        // Version-one templates recorded lines of supervision without ranks.
        employee.rank ??= supervisors.has(index) ? 'manager' : 'specialist'
        // A chosen seat can preserve an existing office assignment. No
        // ongoing reservation changes carry over to subsequent hires.
        if (employee.station) c.released = [employee.station]
        const e = hire(c, employee, `E-${100 + c.employees.length}`)
        if (objective) {
          c.teamBriefs ??= {}
          c.teamBriefs[e.id] = objective
        }
        c.released = []
      }
      const staff = c.employees.slice(1)
      for (const [i, manager] of managers.entries()) {
        if (manager === undefined) continue
        c.reporting ??= {}
        c.reporting[staff[i].id] = staff[manager].id
      }
      if (setup.manageTeams) {
        check(c.teamBriefs, 'Choose a template with team objectives.')
        for (const [manager, objective] of Object.entries(c.teamBriefs))
          configureManagement(c, { type: 'management', scope: 'team', manager, objective, enabled: true }, at)
      }
      if (setup.develop) for (const e of staff) developProfile(c, e.id, at)
    } else if (x.type === 'example') c = northstar(id, at)
    else if (x.type === 'restore' || x.type === 'importCompany') {
      c = validateSnapshot(x.snapshot, request)
      if (x.type === 'importCompany') {
        check(!c.example && !c.reviewOnly && id !== c.id, 'Open a working company ZIP as a new company.')
        validatePortable(c, x.files)
      }
      if (schedules(c).length) schedule = { action: 'suspend' }
      c.id = id
      c.reviewOnly = x.type === 'restore'
      c.paused = true
      c.background = false
      c.models = []
      delete c.shopify
      delete c.initiative
      delete c.planWaits
      if (!c.reviewOnly) {
        c.staffing = []
        for (const w of c.workflows) if (w.library) w.detached = true
      }
      stop(c, at, undefined, true)
      // A dispatch may already exist even if its first turn never started.
      // Reconnecting a model on another machine must not run that copy.
      if (!c.reviewOnly) {
        for (const job of c.jobs) {
          if (job.stage !== 'prepare' || !isAutomaticTask(job) || job.consult) continue
          job.stage = 'blocked'
          job.updated = at
          job.reason = job.origin
            ? 'Review this employee assignment and retry to run it here.'
            : job.occurrence.startsWith('event/')
              ? 'Review this imported event task and retry to run it here.'
              : 'Review this imported scheduled task and retry to run it here.'
        }
      }
    } else throw Error('Company not found.')
    actor = human(c).id
    description = c.reviewOnly
      ? 'Opened a read-only backup'
      : x.type === 'importCompany'
        ? 'Opened a paused company from ZIP. Reconnect models before resuming.'
        : `Created ${c.name}`
  } else {
    check(previous.id === id && !previous.reviewOnly, 'Backups open in review mode.')
    c = structuredClone(previous)
    switch (x.type) {
      case 'planWait':
        actor = 'runner'
        description = recordPlanWait(c, x, at)
        break
      case 'requestApproval':
      case 'vote':
      case 'advanceApproval':
      case 'submitMail':
      case 'acceptMail':
        actor = 'runner'
        description = approvalStep(c, x, at)
        break
      case 'scheduleTask':
      case 'scheduleControl':
        actor = human(c).id
        schedule = controlSchedule(c, x, at)
        description = scheduleDescription(schedule)
        break
      case 'assess':
        actor = 'runner'
        description = assess(c, x, at)
        break
      case 'ingest': {
        actor = 'runner'
        incoming = ingest(c, x.config, x.payload, at)
        description = receiptLabel(incoming)
        break
      }
      case 'dueTask': {
        actor = 'runner'
        const { s, due, occurrence } = scheduleRun(c, x.id, x.version, at)
        const job = assignTask(c, s.owner, s.brief, at, occurrence)
        schedule = { action: 'run', id: s.id, first: s.next, ...due, work: job.id }
        description = scheduleDescription(schedule)
        break
      }
      case 'due': {
        actor = 'runner'
        const event = runStock(c, at, x, read)
        description = event.description
        unchanged = event.unchanged
        break
      }
      case 'refreshStock': {
        actor = 'runner'
        const w = c.workflows.at(-1)
        const job = c.jobs.find((j) => j.id === x.id)
        check(
          read &&
            w?.library &&
            !w.detached &&
            job &&
            job.workflow === w.revision &&
            !c.paused &&
            !c.allHands &&
            !c.example,
          'Refresh unavailable.',
        )
        description = acceptSource(c, job, read, at)
        break
      }
      case 'speak':
      case 'expireMeeting':
      case 'dispatch':
      case 'answer':
      case 'claim':
      case 'finish':
      case 'interrupt':
        actor = 'runner'
        description = advance(c, x, at)
        applyBudget(c, x, at)
        if (x.type === 'finish' && x.planFailure) {
          const failed = previous.turns.find((t) => t.lease === x.lease)
          check(
            failed?.status === 'running' && failed.hold && x.error && !x.output && !x.observation,
            'Invalid Codex failure.',
          )
          // Fence the failing binding in the same transaction as the
          // receipt, even if the runner quits before checking the account.
          recordPlanWait(c, { type: 'planWait', reason: x.planFailure, models: [failed.model] }, at)
        }
        if (x.type === 'finish' || x.type === 'claim') {
          const updated = x.type === 'claim' ? x.id : previous.jobs.find((j) => j.lease === x.lease)?.id
          const job = updated && c.jobs.find((j) => j.id === updated)
          if (
            job &&
            !job.awaitingSource &&
            (job.stage === 'complete' || job.stage === 'blocked') &&
            !outdatedAttempts(c, job)
          ) {
            const skipped = observeOutcome(c, job, at)
            if (skipped) description += ` · ${skipped}`
          }
        }
        break
      default:
        actor = human(c).id
        description = op(c, x, at, request, read)
        if (x.type === 'respond' || (x.type === 'checklist' && x.action === 'respond')) {
          const reply = c.responses?.at(previous.responses?.length ?? 0)
          if (reply) {
            const skipped = observeAnswer(c, reply.dispatch, at)
            if (skipped) description += ` · ${skipped}`
          }
        }
    }
  }
  if (previous) startHistory(previous, c, request)
  if (previous && (x.type === 'edit' || x.type === 'supervision')) {
    const carried = carryLocalWork(previous, c, x.id, request)
    if (carried) description += ` · Kept local progress on ${carried} ${carried === 1 ? 'task' : 'tasks'}`
  }
  if (previous && (x.type === 'edit' || x.type === 'supervision' || x.type === 'transfer')) {
    for (const j of c.jobs) {
      if (j.kind !== 'task' || (j.stage !== 'prepare' && j.stage !== 'blocked')) continue
      if (person(c, j.owner).revision === person(previous, j.owner).revision) continue
      if (localModelChange(previous, c, j.owner)) {
        // A local switch with only lookups has no transferable receipts.
        // Leave those behind without treating it as an unknown old profile.
        if (!j.localResume) separateWork(c, j, request)
        if (!isAutomaticTask(j)) continue
      } else separateWork(c, j, request)
      if (j.stage === 'blocked') continue
      delete j.consult
      j.stage = 'blocked'
      j.reason = 'The employee profile changed. Review the assignment before retrying.'
      j.updated = at
    }
  }
  if (c.shopify && x.type !== 'shopify')
    c.shopify = c.shopify.filter((id) => {
      const e = c.employees.find((e) => e.id === id && !e.archived)
      if (!previous) return false
      const old = previous.employees.find((e) => e.id === id)
      return (
        e &&
        old &&
        old.model === e.model &&
        c.models.includes(e.model) &&
        rankOf(c, id) === rankOf(previous, id)
      )
    })
  checkTeam(c)
  checkOrganization(c)
  if (['edit', 'supervision', 'transfer', 'retire', 'vote', 'advanceApproval'].includes(x.type))
    reconcileManagement(c, at)
  if (previous)
    captureAttention(
      c,
      previous,
      x.type === 'checklist' && x.action === 'respond' ? 'feedback' : x.type,
      x.type === 'finish' ? x.lease : undefined,
    )
  if (
    [
      'create',
      'play',
      'initiative',
      'transfer',
      'adjourn',
      'edit',
      'supervision',
      'hire',
      'bind',
      'pause',
      'vote',
      'advanceApproval',
    ].includes(x.type)
  )
    startBriefings(c, at, previous, x.type === 'play')
  const followUp =
    x.type === 'followUp'
      ? {
          employee: x.employee,
          work: x.work,
          source: x.source,
          observed: x.observed,
          digest: digest(x.body.trim()),
        }
      : undefined
  const finished = x.type === 'finish' ? c.turns.find((t) => t.lease === x.lease) : undefined
  const work = x.type === 'answer' ? x.id : finished?.work
  const roleBrief = work?.startsWith('M-') && c.memos[Number(work.slice(2)) - 1]?.profile ? work : undefined
  c.events.push({
    seq: ++c.revision,
    at,
    request,
    actor,
    description,
    ...(schedule ? { schedule } : {}),
    ...(incoming ? { incoming } : {}),
    ...(finished?.work.startsWith('D-') && finished.observation
      ? { inspection: { lease: finished.lease, digest: inspectionDigest(finished) } }
      : {}),
    ...(unchanged ? { unchanged } : {}),
    ...(roleBrief ? { roleBrief } : {}),
    ...(followUp ? { followUp } : {}),
    ...(x.type === 'checklist' ? { checklist: checklistRecord(c, x, at, previous) } : {}),
  })
  return c
}
