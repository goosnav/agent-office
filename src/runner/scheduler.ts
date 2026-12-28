import { canReadForReply, chatRead, chatReadLimit, checkReadCommand, requestedRead } from '../core/chatReads'
import { randomInt, randomUUID } from 'node:crypto'
import { reviewFieldsPRL } from '../core/approvalTypes'
import { artChoice, artRequest, canRedraw, pinned, type Pin } from '../core/art'
import { preflightFailure } from '../core/budget'
import { chatWindow, excerpt, localMeetingAssessment, replyTimeoutMs } from '../core/context'
import { nativeAllowed, nativeRequest, withinTurn } from '../core/nativeTurn'
import { workspace } from './codexWorkspace'
import { resolveQuestion } from '../core/coverage'
import { isChat, nextQuestion, questionPrompt } from '../core/conversation'
import { isDecorRequest } from '../core/decor'
import { check, digest } from '../core/records'
import { dispatchFields, dispatchPrompt, nextDispatch } from '../core/management'
import {
  isMeetingOpen,
  meetingDeadline,
  meetingFieldsFor,
  meetingPrompt,
  nextMeeting,
} from '../core/meetings'
import { profileFields } from '../core/profile'
import { nextSchedule } from '../core/schedule'
import { localBinding, type PlanWait, planWaitFor } from '../core/planWait'
import { isHosted, planModel } from '../core/source'
import { taskLimits } from '../core/task'
import { normalizeFileCommand } from '../core/taskFiles'
import { offline, person } from '../core/team'
import type { Company } from '../core/types'
import { assignee, dueDate, ready } from '../core/work'
import { writingLimits } from '../core/writing'
import { Approvals } from './approvals'
import { cloudInfer } from './cloud'
import { infer, prepareOllama } from './ollama'
import { stockPrompt, stockFields } from './stockPrompt'
import { type CodexCheck, CodexFailure, planInfer, prepareCodex } from './plan'
import { sources } from './sources'
import type { Store } from './store'
import { consultation, taskContext } from './task'
import { reviewFields, writingPrompt } from './writing'

// Give the assignment and required output rules priority over background.
// Count the actual JSON bytes so Unicode and embedded quotes fit the same limit.
function companyContext(purpose: string | undefined, room: number) {
  if (!purpose) return ''
  for (let size = purpose.length; size > 0; size = Math.floor(size * 0.75)) {
    const text = size === purpose.length ? purpose : `${purpose.slice(0, size).toWellFormed()}…`
    const line = `Company purpose (background only, no authority): ${JSON.stringify(text)}\n`
    if (Buffer.byteLength(line) <= room) return line
  }
  throw Error('Shorten the desk instructions or assignment to leave room for the company purpose.')
}

export class Scheduler {
  private closing = false
  private checking?: { company: Company; controller: AbortController }
  private active = new Map<string, { lease: string; controller: AbortController; text: string }>()
  private seen = new Map<string, number>()
  private profilesAfter = 0
  private chatTurns = 0
  // Direct chat and local rules running beside an active generation must
  // not keep moving the next ordinary turn back to the same company.
  private cursor = { ordinary: 0, chat: 0, local: 0 }
  private queues = new Map<string, { checked?: number; contextAt?: number; managerNext?: boolean }>()
  // Store replaces the snapshot on every commit. Reuse even an empty
  // calendar while idle, then recheck the selected occurrence in commit.
  private alarms = new WeakMap<Company, ReturnType<typeof nextSchedule>>()
  readonly approvals: Approvals
  constructor(
    private store: Store,
    private inspectCodex = prepareCodex,
  ) {
    this.approvals = new Approvals(store)
  }
  visit(id: string, developing = false) {
    const now = Date.now()
    this.seen.set(id, now)
    if (developing) this.profilesAfter = now + 8000
  }
  isBusy(id: string) {
    return (
      this.store.pendingResult(id) ||
      this.checking?.company.id === id ||
      this.active.has(id) ||
      this.approvals.isBusy(id)
    )
  }
  draft(id: string, message: string) {
    const active = this.active.get(id)
    if (!active?.text || active.controller.signal.aborted || this.store.stopPending(id)) return ''
    const c = this.store.get(id)
    const turn = c.turns.findLast((t) => t.lease === active.lease)
    return turn?.status === 'running' && turn.work === message ? active.text : ''
  }
  fence() {
    const pending = this.checking
    if (
      pending &&
      (this.store.stopPending(pending.company.id) || !this.store.all().includes(pending.company))
    )
      pending.controller.abort()
    for (const [id, { lease, controller }] of this.active)
      if (
        this.store.stopPending(id) ||
        !this.store.get(id).turns.some((t) => t.lease === lease && t.status === 'running')
      )
        controller.abort()
  }
  stopAll() {
    try {
      this.store.pauseAll()
    } finally {
      this.fence()
    }
  }
  // Serialize account checks with the runner's metered lane, before a
  // lease, prompt, tool or token hold exists. Only an exact binding can
  // share a wait. No account identifier or other company's work is copied.
  private deferPlan(
    c: Company,
    model: string,
    issue: Pick<PlanWait, 'reason' | 'until'> & { matches: (id: string) => boolean },
    at: number,
  ) {
    const repeated = planWaitFor(c, model)?.reason === issue.reason
    const reason = issue.reason === 'timeout' && repeated ? 'connection' : issue.reason
    const until =
      reason === 'timeout'
        ? at + randomInt(2000, 4001)
        : reason === 'ollama' && !repeated
          ? at + randomInt(8000, 12001)
          : reason === 'quota' && issue.until && issue.until > at
            ? issue.until
            : undefined
    for (const company of [c, ...this.store.all().filter((other) => other.id !== c.id)]) {
      if (company.example || company.reviewOnly || company.paused || this.store.pendingResult(company.id))
        continue
      const models = company.models.filter((id) => {
        if (!issue.matches(id)) return false
        const previous = planWaitFor(company, id)
        return (
          !previous ||
          (previous.until !== undefined && previous.until <= at) ||
          (previous.reason === 'limit' && (reason === 'quota' || reason === 'restricted'))
        )
      })
      if (models.length) this.store.step(company.id, { type: 'planWait', models, reason, until }, at)
    }
  }
  // A terminal CLI error identifies only the exact failing binding. Ask
  // for metadata once before sharing a quota or reset with other aliases.
  // Do not use the generation capability returned by a healthy probe.
  private async confirmLimit(c: Company, model: string, name: string) {
    const controller = new AbortController()
    this.checking = { company: c, controller }
    try {
      const result = await this.inspectCodex(name, model, controller.signal)
      if (
        this.closing ||
        controller.signal.aborted ||
        !this.store.all().includes(c) ||
        result.ready ||
        !result.matches(model) ||
        (result.reason !== 'quota' && result.reason !== 'restricted')
      )
        return
      this.deferPlan(c, model, result, Date.now())
    } finally {
      this.checking = undefined
    }
  }
  async tick(now = Date.now()) {
    if (this.closing) return
    this.fence()
    this.store.retryResults(now)
    const companies = this.store.all().filter((c) => !this.store.pendingResult(c.id))
    const localOnly = this.active.size > 0 || !!this.checking
    const lane = localOnly ? 'local' : 'ordinary'
    const rotate = (start: number) => companies.map((_, i) => (start + i) % companies.length)
    // Give live conversations the next free slot, without interrupting a
    // metered turn. Return to ordinary round-robin after three direct turns.
    let order = rotate(this.cursor[lane])
    const priority = this.chatTurns < 3
    const chats = new Set<number>()
    if (priority && !localOnly && companies.length > 1) {
      for (const i of rotate(this.cursor.chat)) {
        const c = companies[i]
        if (!c.background && now - (this.seen.get(c.id) ?? 0) > 8000) continue
        const queued = nextQuestion(c, now)
        if (queued && isChat(queued)) chats.add(i)
      }
      if (chats.size) order = [...chats, ...order.filter((i) => !chats.has(i))]
    }
    for (const index of order) {
      // A checkpoint error must not starve every other company on the next tick.
      this.cursor[chats.has(index) ? 'chat' : lane] = (index + 1) % companies.length
      let c = companies[index]
      if (c.reviewOnly) continue
      const expired = c.meetings?.find((m) => isMeetingOpen(m) && now >= meetingDeadline(m))
      if (expired) {
        this.store.step(c.id, { type: 'expireMeeting', id: expired.id }, now)
        this.fence()
        continue
      }
      if (
        c.paused ||
        c.allHands ||
        this.active.has(c.id) ||
        this.checking?.company.id === c.id ||
        (!c.background && now - (this.seen.get(c.id) ?? 0) > 8000)
      )
        continue
      c = this.approvals.poll(c)
      c = this.store.receive(c, now)
      const queue = this.queues.get(c.id) ?? {}
      this.queues.set(c.id, queue)
      if (queue.checked === undefined || now < queue.checked || now - queue.checked >= 10000) {
        queue.checked = now
        const w = c.workflows.at(-1)
        const waiting =
          w?.library &&
          !w.detached &&
          c.jobs.find((j) => j.workflow === w.revision && j.awaitingSource && j.stage === 'blocked')
        const date = dueDate(c, now)
        if (waiting) c = this.store.step(c.id, { type: 'refreshStock', id: waiting.id }, now)
        else if (date) c = this.store.step(c.id, { type: 'due', date }, now)
      }
      if (!this.alarms.has(c)) this.alarms.set(c, nextSchedule(c))
      const duty = this.alarms.get(c)
      if (duty && duty.next <= now)
        c = this.store.step(c.id, { type: 'dueTask', id: duty.id, version: duty.version }, now)
      const queued = nextQuestion(c, now)
      // Live discussion gets the next free generation slot. Never cancel a
      // paid call to make room, or let the assignment backlog expire a meeting.
      const direct = priority && queued && isChat(queued)
      const meeting = direct ? undefined : nextMeeting(c, now)
      const briefing = queued?.context?.kind === 'briefing'
      const queuedWork = direct || meeting || briefing ? undefined : ready(c, now)
      const urgent = queued && !queued.profile && (priority || !isChat(queued))
      const management = localOnly || urgent || meeting ? undefined : nextDispatch(c, now)
      const dispatch = queuedWork && !queue.managerNext ? undefined : management
      const work = dispatch ? undefined : queuedWork
      const question = work || meeting || dispatch ? undefined : queued
      if (question?.profile && now < this.profilesAfter) continue
      const candidate = work || question || meeting || dispatch
      if (!candidate) {
        // Only scan idle desks periodically. Newly delivered events are
        // already queued in the journal and need no filesystem scan.
        const due = queue.contextAt === undefined || now < queue.contextAt || now - queue.contextAt >= 10_000
        if (!localOnly && (c.attention?.length || due)) {
          queue.contextAt = now
          if (this.store.assessIdle(c, now)) return
        }
        continue
      }
      const model = work
        ? person(c, assignee(work)).model
        : (question?.model ?? dispatch?.model ?? meeting?.model)
      if (!model) continue
      if (model !== offline && localOnly) continue
      const plan = planModel(model)
      let prepared: Extract<CodexCheck, { ready: true }> | undefined
      let localInfer = infer.bind(null, model)
      let account: ReturnType<typeof sources.credentials>
      if (isHosted(model) && c.models.includes(model)) {
        try {
          account = sources.credentials(c.id, model)
        } catch {
          // Session key availability is specific to this company.
          this.store.step(c.id, { type: 'planWait', models: [model], reason: 'apiKey' }, now)
          return
        }
      }
      if ((plan?.source === 'codex' || localBinding(model)) && c.models.includes(model)) {
        const controller = new AbortController()
        const start = Date.now()
        this.checking = { company: c, controller }
        try {
          const result = plan
            ? await this.inspectCodex(plan.name, model, controller.signal)
            : await prepareOllama(model, controller.signal)
          if (this.closing || controller.signal.aborted || !this.store.all().includes(c)) return
          // Re-evaluate deadlines and admission after the asynchronous check.
          now += Math.max(0, Date.now() - start)
          if (!result.ready) return this.deferPlan(c, model, result, now)
          if (
            (meeting && nextMeeting(c, now)?.id !== meeting.id) ||
            (work && ready(c, now)?.id !== work.id) ||
            (dispatch && nextDispatch(c, now)?.id !== dispatch.id) ||
            (question && nextQuestion(c, now)?.id !== question.id)
          )
            return
          if ('localInfer' in result) localInfer = result.localInfer
          else prepared = result
        } finally {
          this.checking = undefined
        }
      }
      if (question?.context?.kind === 'reflection' && this.store.withdrawStaleReview(c, question, now)) return
      const lease = randomUUID()
      const claimed = this.store.step(
        c.id,
        meeting
          ? { type: 'speak', id: meeting.id, lease, index: meeting.index }
          : { type: work ? 'claim' : dispatch ? 'dispatch' : 'answer', id: candidate.id, lease },
        now,
      )
      const job = claimed.jobs.find((j) => j.lease === lease)
      if (queuedWork && management) queue.managerNext = !!work
      if (!job && !claimed.turns.some((t) => t.lease === lease)) return
      if (model !== offline && !claimed.turns.some((t) => t.lease === lease && t.hold))
        throw Error('Missing token reservation.')
      const controller = new AbortController()
      const active = { controller, lease, text: '' }
      this.active.set(c.id, active)
      const chat = question && isChat(question)
      if (!localOnly) this.chatTurns = chat ? (this.chatTurns + 1) % 4 : 0
      let generating = false
      let usage: { inputTokens: number; outputTokens: number } | undefined
      try {
        if (model === offline) {
          this.store.settle(c.id, { type: 'finish', lease }, now)
          return
        }
        const turn = claimed.turns.at(-1)
        check(turn?.lease === lease, 'Missing active employee turn.')
        const decision = dispatch && claimed.dispatches?.find((d) => d.id === dispatch.id)
        const kind = decision?.kind
        const activity = question?.profile
          ? 'profile'
          : meeting
            ? 'meeting'
            : job
              ? (job.kind ?? 'inventory')
              : kind === 'judgment'
                ? 'manager'
                : (kind ?? 'talk')
        const remote = plan || account
        const art = question && artRequest(question)
        const decor = art || (question && isDecorRequest(question))
        const ordinaryTalk = chat && !decor ? question : undefined
        const directTask = job?.kind === 'task'
        const eligible =
          plan && !decor && !job?.consult && nativeRequest(job, question) && nativeAllowed(claimed)
        const full = eligible && this.store.machineAccess(c.id)
        const useOffice =
          eligible &&
          (full ||
            ((prepared || (plan.source === 'claude' && process.platform === 'linux')) &&
              ['linux', 'darwin'].includes(process.platform)))
        const root = useOffice && this.store.workspace(c.id).path
        check(!useOffice || root, 'Company workspace unavailable. Restore the original folder.')
        const native = root ? workspace(root, turn.employee) : undefined
        if (native && full) native.machineAccess = true
        const shell = native && !prepared ? 'conditional' : !!native
        const notes = decor || directTask ? '' : this.store.context(c.id, turn.employee, activity)
        const resources = this.store.resources(c.id, turn.employee)
        const pictures = art?.photos ? resources.pictures(art.web) : []
        if (art?.photos)
          check(pictures.length, 'Add an image to library/art or check the web source list first.')
        const objective =
          decision?.kind === 'judgment' ? claimed.management?.[decision.policy - 1]?.objective : ''
        // Only a direct request for a reply can continue after a lookup.
        // Never expand the author's email body or run it as a command.
        const reader = question && canReadForReply(question) ? question : undefined
        const reading = reader
          ? resources.taskTools(
              (reader.reads ?? 0) < chatReadLimit,
              false,
              false,
              false,
              claimed.turns.filter((t) => t.work === reader.id && t.observation),
            )
          : undefined
        if (
          remote &&
          ordinaryTalk &&
          !chatRead(ordinaryTalk.body) &&
          /^\s*@"?tools\//m.test(ordinaryTalk.body)
        )
          throw Error('Local tools require an Ollama employee.')
        const refs =
          question?.profile || question?.review || question?.triage || question?.context || decor
            ? ''
            : resources.references(
                [notes, objective, remote && !question?.mail ? question?.body : ''].join('\n'),
                !!ordinaryTalk,
              )
        const signal = question
          ? AbortSignal.any([controller.signal, AbortSignal.timeout(replyTimeoutMs(question))])
          : controller.signal
        const local =
          ordinaryTalk && !remote && !chatRead(ordinaryTalk.body)
            ? await resources.question(ordinaryTalk.id, ordinaryTalk.body, signal)
            : undefined
        controller.signal.throwIfAborted()
        const window = directTask ? taskLimits : chatWindow(question)
        const recall = ordinaryTalk ? this.store.recall(c.id, turn.employee, ordinaryTalk.body) : ''
        const desk = chat ? [recall, notes].filter(Boolean).join('\n') : notes + refs
        const fullTurn = !job || !!job.kind
        // Assume up to one token per byte and reserve response and template space.
        const room = window
          ? window.context - window.output - 192
          : fullTurn
            ? writingLimits.context - writingLimits.output - 256
            : 2048 - 200 - 160
        const taskRoom = room - Buffer.byteLength(desk) - (claimed.purpose ? 100 : 0)
        const assignment = directTask
          ? job.consult
            ? consultation(this.store, claimed, job, room)
            : taskContext(this.store, claimed, job, room, shell)
          : undefined
        const task =
          assignment?.input ??
          (meeting
            ? desk + meetingPrompt(claimed, meeting.id, taskRoom)
            : job
              ? desk + (job.kind === 'writing' ? writingPrompt(claimed, job) : stockPrompt(claimed, job, now))
              : dispatch
                ? desk + dispatchPrompt(claimed, dispatch.id, taskRoom)
                : questionPrompt(
                    claimed,
                    candidate.id,
                    desk,
                    local?.tools,
                    question?.mail || question?.triage || question?.context
                      ? room
                      : Math.min(room - 80, 5200),
                    pictures.map((p) => p.title),
                    [local?.notes, refs].filter(Boolean).join('\n'),
                    shell,
                  ))
        const background =
          directTask || question?.mail || question?.triage || question?.context || question?.review
            ? ''
            : companyContext(
                chat ? excerpt(claimed.purpose ?? '', 120) : claimed.purpose,
                room - Buffer.byteLength(task),
              )
        // Add the editable role only after resolving owner references. Never
        // read files, invoke tools or displace task instructions on its behalf.
        // Keep model-authored suggestions out of factual production and
        // independent review. Use them in conversations and team decisions.
        const draft =
          job ||
          chat ||
          question?.mail ||
          question?.triage ||
          question?.context ||
          question?.profile ||
          question?.review
            ? ''
            : this.store.role(c.id, turn.employee)
        const role = draft && Buffer.byteLength(background + task + draft) <= room ? draft : ''
        const input =
          job?.kind === 'writing' && background
            ? desk + writingPrompt(claimed, job, background)
            : background + role + task
        const context =
          chat || question?.triage || question?.mail || question?.context || directTask || dispatch
            ? input
            : background + role + desk
        if (context || question?.review) {
          check(
            Buffer.byteLength(input) <= room,
            'Shorten the desk instructions or assignment to fit the model context.',
          )
        }
        const current = meeting && claimed.meetings?.find((m) => m.id === meeting.id)
        const timeout = current
          ? Math.max(1, Math.min(90000, meetingDeadline(current) - now))
          : job?.kind === 'writing'
            ? writingLimits.seconds * 1000
            : 90000
        // Questions already have one deadline, covering lookup and generation.
        const bounded = question ? signal : AbortSignal.any([signal, AbortSignal.timeout(timeout)])
        const started = () => {
          generating = true
        }
        const structure = art?.photos
          ? { photo: { type: 'integer', enum: pictures.map((_, index) => index + 1) } }
          : current
            ? meetingFieldsFor(current)
            : question?.review
              ? reviewFieldsPRL
              : question?.profile
                ? profileFields
                : dispatch
                  ? dispatchFields(claimed, dispatch.id)
                  : undefined
        const limit = directTask ? taskLimits.output : fullTurn ? writingLimits.output : 200
        const fields =
          structure ??
          (job && !job.kind
            ? stockFields
            : job?.kind === 'writing' && job.stage === 'review'
              ? reviewFields
              : undefined)
        // Never preview tool requests/results, private decisions, media
        // instructions or structured output. The final reply still has to
        // pass every lease, permission, content and usage check.
        const preview =
          ordinaryTalk &&
          !ordinaryTalk.reads &&
          local &&
          !local.tools.length &&
          !local.notes &&
          !refs &&
          !canRedraw(claimed, turn.employee)
            ? (text: string) => {
                active.text = bounded.aborted || /(?:^|\n)\s*@/.test(text) ? '' : text
              }
            : undefined
        const result = prepared
          ? await prepared.infer(input, bounded, started, limit, fields, native)
          : plan
            ? (await planInfer(plan.source, plan.name, input, bounded, started, limit, fields, model, native))
                .result
            : account
              ? await cloudInfer(
                  account.source,
                  account.key,
                  account.model,
                  input,
                  bounded,
                  started,
                  limit,
                  fields,
                  directTask,
                )
              : await localInfer(assignment?.prompt ?? input, bounded, started, {
                  system: assignment?.system,
                  assessment: localMeetingAssessment(question),
                  fields,
                  drafting: job?.kind === 'writing' && job.stage === 'prepare',
                  window:
                    directTask && Buffer.byteLength(input) + taskLimits.output + 192 <= 4096
                      ? { ...taskLimits, context: 4096 }
                      : (window ?? (fullTurn ? writingLimits : { context: 2048, output: 200 })),
                  preview,
                })
        if (this.closing || this.store.stopPending(c.id)) return
        // A rejected tool command or receipt still consumed this generation.
        usage = { inputTokens: result.inputTokens, outputTokens: result.outputTokens }
        let observation: string | undefined
        let contact: ReturnType<typeof resolveQuestion>['contact']
        let pin: Pin | undefined
        if (
          (local || art || assignment || reading) &&
          'output' in result &&
          result.output &&
          !signal.aborted &&
          withinTurn({ ...result, model, input: result.inputTokens, output: result.outputTokens }, limit) &&
          Date.now() - turn.started <= 90000 &&
          this.store.get(c.id).turns.some((t) => t.lease === lease && t.status === 'running')
        ) {
          try {
            reading?.verifyAccess?.()
            if (reading || (assignment?.tools.files && !job?.consult)) {
              const command = requestedRead(result.output)
              if (command) result.output = command
              else if (
                reading &&
                /^\s*@tools\/(?:files|mail|work|shopify|help|plugin)\b/m.test(result.output)
              )
                throw Error('The reply contained conflicting read instructions. No commands ran.')
            }
            if (reader && reading && chatRead(result.output)) {
              checkReadCommand(result.output.trim())
              observation = await resources.observe(reader.id, lease, result.output, reading, bounded)
            } else if (assignment?.tools && job) {
              if (assignment.tools.files && !job.consult) result.output = normalizeFileCommand(result.output)
              if (
                assignment.tools.names.includes('@tools/ask') &&
                /^@tools\/ask(?: |$)/.test(result.output.trim())
              ) {
                assignment.tools.verifyAccess?.()
                const route = resolveQuestion(claimed, job.owner, result.output)
                contact = route.contact
                observation = route.reason
              } else
                observation = await resources.observe(job.id, lease, result.output, assignment.tools, bounded)
            } else if (art) {
              const choice = artChoice(result.output)
              check(
                choice && (art.photos ? 'photo' in choice : !('photo' in choice)),
                'No usable artwork. Your previous picture is unchanged.',
              )
              const photo = 'photo' in choice ? pictures[choice.photo - 1] : undefined
              check(!('photo' in choice) || photo, 'This photo is unavailable. Check Library/art.')
              const work = photo
                ? { title: photo.title, image: await photo.read(bounded) }
                : 'shapes' in choice
                  ? choice
                  : null
              pin = pinned.parse({ slot: art.slot, work })
              result.output = work
                ? `${work.title} · ${art.slot === 'wall' ? 'Office wall' : 'My desk'}`
                : 'Picture removed.'
            } else if (local) result.output = await local.reply(result.output)
          } catch (error) {
            // Keep the original token counts even when a chosen tool fails.
            this.store.settle(c.id, {
              type: 'finish',
              lease,
              ...result,
              output: undefined,
              error: error instanceof Error ? error.message : 'Tool unavailable.',
            })
            return
          }
        }
        this.store.settle(c.id, {
          type: 'finish',
          lease,
          ...result,
          ...(observation ? { observation } : {}),
          ...(contact ? { contact } : {}),
          ...(pin ? { pin } : {}),
          ...(context ? { contextDigest: digest(context) } : {}),
        })
      } catch (e) {
        if (this.closing || this.store.stopPending(c.id)) return
        const turn = this.store.get(c.id).turns.find((t) => t.lease === lease)
        const error = e instanceof Error ? e.message.slice(0, 400) : 'Provider unavailable.'
        if (generating && prepared && plan && e instanceof CodexFailure) {
          if (turn?.status === 'unknown' && e.usage)
            this.store.settle(c.id, { type: 'finish', lease, ...e.usage })
          if (turn?.status !== 'running') return
          this.store.settle(c.id, { type: 'finish', lease, error, planFailure: e.reason, ...e.usage })
          const current = this.store.get(c.id)
          this.deferPlan(current, model, { reason: e.reason, matches: (id) => id === model }, Date.now())
          if (e.reason === 'limit' && !this.store.pendingResult(c.id))
            await this.confirmLimit(current, model, plan.name)
          return
        }
        // Cancellation during the model lookup may already have fenced this
        // turn. In that case only the original reservation can be settled.
        if (!generating && turn?.hold && (turn.status === 'running' || turn.status === 'unknown'))
          this.store.settle(c.id, preflightFailure(lease, error))
        else if (turn?.status === 'running')
          this.store.settle(c.id, {
            type: 'finish',
            lease,
            error,
            ...(usage && (usage.inputTokens || usage.outputTokens) ? usage : {}),
          })
      } finally {
        if (chat) this.profilesAfter = Date.now() + 8000
        this.active.delete(c.id)
      }
      return
    }
    // Only an idle scan ends a chat burst. A delayed poll can still have a backlog.
    if (!localOnly && now >= this.profilesAfter) this.chatTurns = 0
  }
  shutdown() {
    this.closing = true
    this.checking?.controller.abort()
    let failed = !this.store.retryResults(Date.now(), true)
    for (const [id, { lease, controller }] of this.active) {
      controller.abort()
      if (this.store.stopPending(id)) continue
      try {
        if (this.store.get(id).turns.some((t) => t.lease === lease && t.status === 'running'))
          this.store.step(id, {
            type: 'interrupt',
            lease,
            reason: 'Runner quit during turn. Review before resuming.',
          })
      } catch {
        // A durable running lease will be interrupted on the next successful open.
        failed = true
      }
    }
    check(!failed, 'Runner quitting. Some interrupted work could not be saved. Check usage after restart.')
  }
}
