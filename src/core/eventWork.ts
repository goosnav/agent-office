import type { EventPayload, EventReceipt, EventSource } from './events'
import { check, digest } from './records'
import { availableForInternalWork, human } from './team'
import type { Company, Job } from './types'
import { assignTask, isOpen } from './work'

const invalid = 'Inconsistent event history. Open a verified copy.'
// One durable intake per source and external ID. Duty names, trigger topics
// and exact requests belong to that intake even after a routing edit.
const deliveryKey = (source: string, payload: EventPayload, duty: string) =>
  `event/${digest(JSON.stringify([source, payload.id, payload.topic, duty]))}`

function checksum(r: Omit<EventReceipt, 'checksum'>) {
  const { source, signer, payload, deliveries } = r
  return digest(
    JSON.stringify([
      source,
      signer,
      payload.id,
      payload.topic,
      payload.text,
      deliveries.map((d) => [d.id, d.owner, d.profile, d.work, d.instructions]),
    ]),
  )
}

export function receiptLabel(r: EventReceipt) {
  return `${r.source} · ${r.payload.topic} · ${r.payload.id} → ${r.deliveries.map((d) => d.work).join(', ')}`
}

export function eventFor(c: Company, job: Job) {
  if (!job.occurrence.startsWith('event/')) return
  for (const e of c.events) {
    const receipt = e.incoming
    const delivery = receipt?.deliveries.find((d) => d.work === job.id)
    if (receipt && delivery) return { receipt, delivery }
  }
  throw Error(invalid)
}

export function admitEvent(c: Company, config: EventSource, payload: EventPayload) {
  if (config.company !== c.id || c.reviewOnly || c.example) return { status: 403, body: {} }
  const pending = new Set<string>()
  for (const event of c.events) {
    const r = event.incoming
    if (!r || r.source !== config.source) continue
    if (r.payload.id === payload.id) {
      if (r.payload.topic !== payload.topic || r.payload.text !== payload.text)
        return { status: 409, body: { error: 'Event ID already used with different content.' } }
      return { status: 200, body: { replay: true, deliveries: r.deliveries.length } }
    }
    for (const d of r.deliveries) pending.add(d.work)
  }
  const matching = config.duties.filter((d) => d.topic === payload.topic)
  if (!matching.length) return { status: 422, body: { error: 'No duty for this topic.' } }
  if (
    c.paused ||
    c.allHands ||
    matching.some((d) => {
      const e = c.employees.find((p) => p.id === d.owner)
      return !e || e.revision !== d.profile || !availableForInternalWork(c, e)
    })
  )
    return { status: 409, body: { error: 'Check company availability, employee profiles and connections.' } }
  const open = c.jobs.filter((j) => pending.has(j.id) && isOpen(j)).length
  if (open + matching.length > (config.maxPending ?? 64))
    return { status: 429, body: { error: 'Source queue full. Retry this event later.' } }
  return { status: 201, body: { replay: false, deliveries: matching.length } }
}

// Called on the transaction's private working copy. One failure rolls back
// every delivery. No model, outgoing message or tool is started here.
export function ingest(c: Company, config: EventSource, payload: EventPayload, at: number): EventReceipt {
  const decision = admitEvent(c, config, payload)
  check(decision.status === 201, 'This event cannot be delivered.')
  const deliveries = config.duties
    .filter((d) => d.topic === payload.topic)
    .map(({ id, owner, profile, brief }) => {
      const job = assignTask(c, owner, brief, at, deliveryKey(config.source, payload, id))
      return { id, owner, profile, work: job.id, instructions: digest(brief) }
    })
  const record = {
    source: config.source,
    payload: { ...payload },
    signer: digest(config.publicKey),
    deliveries,
  }
  return { ...record, checksum: checksum(record) }
}

export function verifyEvents(c: Company) {
  const keys = new Set<string>()
  const jobs = new Map(c.jobs.filter((j) => j.occurrence.startsWith('event/')).map((j) => [j.id, j]))
  const requester = human(c).id
  for (const e of c.events) {
    const r = e.incoming
    if (!r) continue
    const key = `${r.source}/${r.payload.id}`
    check(
      !c.example &&
        e.actor === 'runner' &&
        !e.schedule &&
        !e.unchanged &&
        !e.roleBrief &&
        !e.followUp &&
        !e.checklist &&
        !keys.has(key) &&
        e.description === receiptLabel(r) &&
        r.checksum === checksum(r),
      invalid,
    )
    keys.add(key)
    const duties = new Set<string>()
    for (const d of r.deliveries) {
      const job = jobs.get(d.work)
      const source = job && c.files[Number(job.source.slice(2)) - 1]
      const employee = c.employees.find((p) => p.id === d.owner)
      check(
        !duties.has(d.id) &&
          employee?.kind === 'ai' &&
          d.profile <= employee.revision &&
          job?.kind === 'task' &&
          job.reviewer === requester &&
          job.created === e.at &&
          job.occurrence === deliveryKey(r.source, r.payload, d.id) &&
          source?.id === job.source &&
          source.name === 'task.txt' &&
          source.work === job.id &&
          source.author === requester &&
          source.at === e.at &&
          source.digest === d.instructions &&
          (job.owner === d.owner ||
            c.events.some(
              (later) => later.seq > e.seq && later.description.startsWith(`Reassigned ${job.id} to `),
            )),
        invalid,
      )
      duties.add(d.id)
      jobs.delete(d.work)
    }
  }
  check(!jobs.size, invalid)
}
