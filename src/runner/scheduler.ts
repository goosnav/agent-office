import { randomUUID } from 'node:crypto'
import { reviewFieldsPRL } from '../core/approvalTypes'
import { artChoice, artRequest, pinned, type Pin } from '../core/art'
import { admission, budgetState, preflightFailure, replyTokens } from '../core/budget'
import { chatWindow, excerpt } from '../core/context'
import { nextQuestion, questionPrompt } from '../core/conversation'
import { isDecorRequest } from '../core/decor'
import { check, digest } from '../core/inventory'
import { dispatchFields, dispatchPrompt, nextDispatch } from '../core/management'
import {
  isMeetingOpen,
  meetingDeadline,
  meetingFieldsFor,
  meetingPrompt,
  nextMeeting,
} from '../core/meetings'
import { profileFields } from '../core/profile'
import { planModel } from '../core/source'
import { offline, person } from '../core/team'
import { assignee, dueDate, ready } from '../core/work'
import { writingLimits } from '../core/writing'
import { Approvals } from './approvals'
import { cloudInfer } from './cloud'
import { infer, prompt, stockFields } from './ollama'
import { planInfer } from './plan'
import { sources } from './sources'
import type { Store } from './store'
import { reviewFields } from './writing'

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
  private active = new Map<string, { lease: string; controller: AbortController }>()
  private seen = new Map<string, number>()
  private cursor = 0
  private lastCheck = 0
  readonly approvals: Approvals
  constructor(private store: Store) {
    this.approvals = new Approvals(store)
  }
  visit(id: string) {
    this.seen.set(id, Date.now())
  }
  fence() {
    for (const [id, { lease, controller }] of this.active)
      if (!this.store.get(id).turns.some((t) => t.lease === lease && t.status === 'running'))
        controller.abort()
  }
  async tick(now = Date.now()) {
    this.fence()
    const companies = this.store.all()
    const checkSchedule = now - this.lastCheck >= 10000
    if (checkSchedule) this.lastCheck = now
    const first = this.cursor
    for (let i = 0; i < companies.length; i++) {
      const index = (first + i) % companies.length
      // A checkpoint error must not starve every other company on the next tick.
      this.cursor = (index + 1) % companies.length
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
        (!c.background && now - (this.seen.get(c.id) ?? 0) > 8000)
      )
        continue
      c = this.approvals.poll(c)
      c = this.store.receive(c, now)
      if (checkSchedule) {
        const w = c.workflows.at(-1)
        const waiting =
          w?.library &&
          !w.detached &&
          c.jobs.find((j) => j.workflow === w.revision && j.awaitingSource && j.stage === 'blocked')
        const date = dueDate(c, now)
        if (waiting) c = this.store.step(c.id, { type: 'refreshStock', id: waiting.id }, now)
        else if (date) c = this.store.step(c.id, { type: 'due', date }, now)
      }
      const work = ready(c, now)
      const queued = work ? undefined : nextQuestion(c)
      const urgent = queued && !queued.profile
      const meeting = work || urgent ? undefined : nextMeeting(c, now)
      const dispatch = work || urgent || meeting ? undefined : nextDispatch(c, now)
      const question = meeting || dispatch ? undefined : queued
      if (question && !admission(budgetState(c, now), replyTokens(question)).ok) continue
      const candidate = work || question || meeting || dispatch
      if (!candidate) continue
      const model = work
        ? person(c, assignee(work)).model
        : (question?.model ?? dispatch?.model ?? meeting?.model)
      if (!model) continue
      if (model !== offline && this.active.size) continue
      const lease = randomUUID()
      const claimed = this.store.step(
        c.id,
        meeting
          ? { type: 'speak', id: meeting.id, lease, index: meeting.index }
          : { type: work ? 'claim' : dispatch ? 'dispatch' : 'answer', id: candidate.id, lease },
        now,
      )
      const job = claimed.jobs.find((j) => j.lease === lease)
      if (!job && !claimed.turns.some((t) => t.lease === lease)) return
      if (model !== offline && !claimed.turns.some((t) => t.lease === lease && t.hold))
        throw Error('Missing token reservation.')
      const controller = new AbortController()
      this.active.set(c.id, { controller, lease })
      let generating = false
      try {
        if (model === offline) {
          this.store.step(c.id, { type: 'finish', lease }, now)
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
        const account = sources.credentials(c.id, model)
        const plan = planModel(model)
        const remote = plan || account
        const art = question && artRequest(question)
        const decor = art || (question && isDecorRequest(question))
        const chat = question && !question.profile && !question.review && !question.mail
        const ordinaryTalk = chat && !decor ? question : undefined
        const notes = decor ? '' : this.store.context(c.id, turn.employee, activity)
        const resources = this.store.resources(c.id, turn.employee)
        const pictures = art?.photos ? resources.pictures(art.web) : []
        if (art?.photos)
          check(pictures.length, 'Add an image to library/art or check the web source list first.')
        const objective =
          decision?.kind === 'judgment' ? claimed.management?.[decision.policy - 1]?.objective : ''
        if (remote && ordinaryTalk && /^\s*@"?tools\//m.test(ordinaryTalk.body))
          throw Error('Local tools require an Ollama employee.')
        const refs =
          question?.profile || question?.review || decor
            ? ''
            : resources.references(
                [notes, objective, remote && !question?.mail ? question?.body : ''].join('\n'),
              )
        const signal = question
          ? AbortSignal.any([controller.signal, AbortSignal.timeout(90000)])
          : controller.signal
        const local =
          ordinaryTalk && !remote
            ? await resources.question(ordinaryTalk.id, ordinaryTalk.body, signal)
            : undefined
        controller.signal.throwIfAborted()
        const window = chatWindow(question)
        const recall = ordinaryTalk ? this.store.recall(c.id, turn.employee, ordinaryTalk.body) : ''
        const desk = chat ? [local?.notes, refs, recall, notes].filter(Boolean).join('\n') : notes + refs
        const writing = !job || job.kind === 'writing'
        // Assume up to one token per byte and reserve response and template space.
        const room = window
          ? window.context - window.output - 192
          : writing
            ? writingLimits.context - writingLimits.output - 256
            : 2048 - 200 - 160
        const taskRoom = room - Buffer.byteLength(desk) - (claimed.purpose ? 100 : 0)
        const task = meeting
          ? desk + meetingPrompt(claimed, meeting.id, taskRoom)
          : job
            ? desk + prompt(claimed, job, now)
            : dispatch
              ? desk + dispatchPrompt(claimed, dispatch.id, taskRoom)
              : questionPrompt(
                  claimed,
                  candidate.id,
                  desk,
                  local?.tools,
                  Math.min(room - 80, 5200),
                  pictures.map((p) => p.title),
                )
        const background =
          question?.mail || question?.review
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
          job || chat || question?.mail || question?.profile || question?.review
            ? ''
            : this.store.role(c.id, turn.employee)
        const role = draft && Buffer.byteLength(background + task + draft) <= room ? draft : ''
        const input =
          job?.kind === 'writing' && background
            ? desk + prompt(claimed, job, now, background)
            : background + role + task
        const context = chat ? input : background + role + desk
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
        const bounded = AbortSignal.any([signal, AbortSignal.timeout(timeout)])
        const started = () => {
          generating = true
        }
        const stage = !job ? 'prepare' : job.kind === 'writing' ? job.stage : undefined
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
        const limit = writing ? writingLimits.output : 200
        const fields =
          structure ?? (stage === 'prepare' ? undefined : stage === 'review' ? reviewFields : stockFields)
        const result = plan
          ? (await planInfer(plan.source, plan.name, input, bounded, started, limit, fields, model)).result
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
              )
            : await infer(
                model,
                input,
                bounded,
                started,
                stage,
                structure,
                job?.kind === 'writing' && job.stage === 'prepare',
                window,
              )
        let pin: Pin | undefined
        if (
          (local || art) &&
          'output' in result &&
          result.output &&
          !signal.aborted &&
          result.inputTokens > 0 &&
          result.inputTokens <= writingLimits.context &&
          result.outputTokens > 0 &&
          result.outputTokens <= writingLimits.output &&
          Date.now() - turn.started <= 90000 &&
          this.store.get(c.id).turns.some((t) => t.lease === lease && t.status === 'running')
        ) {
          try {
            if (art) {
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
            this.store.step(c.id, {
              type: 'finish',
              lease,
              ...result,
              output: undefined,
              error: error instanceof Error ? error.message : 'Tool unavailable.',
            })
            return
          }
        }
        this.store.step(c.id, {
          type: 'finish',
          lease,
          ...result,
          ...(pin ? { pin } : {}),
          ...(context ? { contextDigest: digest(context) } : {}),
        })
      } catch (e) {
        const turn = this.store.get(c.id).turns.find((t) => t.lease === lease)
        const error = e instanceof Error ? e.message.slice(0, 400) : 'Provider unavailable.'
        // Cancellation during the model lookup may already have fenced this
        // turn. In that case only the original reservation can be settled.
        if (!generating && turn?.hold && (turn.status === 'running' || turn.status === 'unknown'))
          this.store.step(c.id, preflightFailure(lease, error))
        else if (turn?.status === 'running') this.store.step(c.id, { type: 'finish', lease, error })
      } finally {
        this.active.delete(c.id)
      }
      return
    }
  }
  shutdown() {
    for (const [id, { lease, controller }] of this.active) {
      if (this.store.get(id).turns.some((t) => t.lease === lease && t.status === 'running'))
        this.store.step(id, {
          type: 'interrupt',
          lease,
          reason: 'Runner quit during turn. Review before resuming.',
        })
      controller.abort()
    }
  }
}
