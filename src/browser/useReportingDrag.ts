import { type PointerEvent, useCallback, useEffect, useRef, useState } from 'react'
import { reportingIssue, supervisor } from '../core/organization'
import { teamAllowance } from '../core/ranks'
import { person } from '../core/team'
import type { Command, Company } from '../core/types'

export type SaveMove = (command: Extract<Command, { type: 'supervision' }>) => Promise<boolean>

// The owner can place people beyond an AI's delegated hiring limit. Make
// the consequences for pending hires visible before the owner commits.
export function moveWarning(c: Company, id: string, manager: string) {
  if (person(c, id).kind === 'human') return
  const lead = person(c, manager)
  if (lead.kind === 'human') return
  const team = teamAllowance(c, manager)
  if (team.free < 1)
    return `${lead.name} has reached the ${team.limit}-report hiring limit. Moving another employee here stops further hiring and may cancel pending proposals.`
}

type Drag = {
  pointer: number
  id: string
  from: string
  x: number
  y: number
  active: boolean
}
type Hover = { id: string; target?: string }

function at(frame: HTMLElement, x: number, y: number) {
  const card = document.elementFromPoint(x, y)?.closest<HTMLButtonElement>('button[data-employee]')
  return frame.contains(card ?? null) ? card?.dataset.employee : undefined
}

export function useReportingDrag(c: Company, save?: SaveMove) {
  const viewport = useRef<HTMLDivElement>(null)
  const drag = useRef<Drag | null>(null)
  const badge = useRef<HTMLSpanElement>(null)
  const [hover, setHover] = useState<Hover>()
  const [message, setMessage] = useState('')
  const suppressClick = useRef(false)

  const clear = useCallback(() => {
    drag.current = null
    setHover(undefined)
  }, [])

  // Scroll near an edge even when the pointer stops moving. The chart can
  // be larger than its viewport in either direction on a phone.
  useEffect(() => {
    if (!hover?.id) return
    function cancelWithEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') clear()
    }
    function tick() {
      const frame = viewport.current
      const point = drag.current
      if (!frame || !point?.active) return
      if (badge.current) badge.current.style.transform = `translate(${point.x + 12}px, ${point.y - 30}px)`
      const { left, top, right, bottom } = frame.getBoundingClientRect()
      const edge = (a: number, x: number, b: number) => (x < a + 28 ? -6 : x > b - 28 ? 6 : 0)
      const dx = edge(left, point.x, right)
      const dy = edge(top, point.y, bottom)
      if (dx || dy) {
        frame.scrollBy(dx, dy)
        const target = at(frame, point.x, point.y)
        setHover((prior) => (prior && prior.target !== target ? { ...prior, target } : prior))
      }
      timer = requestAnimationFrame(tick)
    }
    let timer = requestAnimationFrame(tick)
    window.addEventListener('keydown', cancelWithEscape)
    return () => {
      cancelAnimationFrame(timer)
      window.removeEventListener('keydown', cancelWithEscape)
    }
  }, [hover?.id, clear])

  const source = hover && c.employees.find((e) => !e.archived && e.id === hover.id)
  const target = hover && c.employees.find((e) => !e.archived && e.id === hover.target)
  function issue(id: string, manager: string) {
    return supervisor(c, id) === manager ? 'Already reports here.' : reportingIssue(c, id, manager)
  }

  async function drop(ev: PointerEvent<HTMLButtonElement>) {
    const point = drag.current
    if (!point || point.pointer !== ev.pointerId) return
    clear()
    if (!point.active || !save || !viewport.current || c.reviewOnly) return
    const manager = at(viewport.current, ev.clientX, ev.clientY)
    const { id, from } = point
    if (!manager || manager === id) return
    const employee = c.employees.find((e) => !e.archived && e.id === id)
    if (!employee || supervisor(c, id) !== from) {
      setMessage('Reporting changed. Check the chart and try again.')
      return
    }
    const blocked = issue(id, manager)
    if (blocked) {
      setMessage(blocked)
      return
    }
    const warning = moveWarning(c, id, manager)
    if (warning && !confirm(`${warning} Move ${employee.name} anyway?`)) return
    if (await save({ type: 'supervision', id, manager, staffing: c.staffing?.includes(id) ?? false }))
      setMessage(`${employee.name} now reports to ${person(c, manager).name}.`)
  }

  function bind(id: string) {
    if (!save || c.reviewOnly || !supervisor(c, id)) return {}
    return {
      'data-movable': true,
      onPointerDown(ev: PointerEvent<HTMLButtonElement>) {
        if (!ev.isPrimary || ev.button !== 0) return
        suppressClick.current = false
        setMessage('')
        drag.current = {
          id,
          pointer: ev.pointerId,
          from: supervisor(c, id),
          x: ev.clientX,
          y: ev.clientY,
          active: false,
        }
        ev.currentTarget.setPointerCapture(ev.pointerId)
      },
      onPointerMove(ev: PointerEvent<HTMLButtonElement>) {
        const point = drag.current
        if (!point || point.pointer !== ev.pointerId || !viewport.current) return
        const { clientX: x, clientY: y } = ev
        if (!point.active && Math.hypot(x - point.x, y - point.y) < 6) return
        suppressClick.current = true
        Object.assign(point, { active: true, x, y })
        const target = at(viewport.current, x, y)
        setHover((prior) => (prior && prior.target === target ? prior : { id, target }))
      },
      onPointerUp: drop,
      onLostPointerCapture: clear,
      onPointerCancel: clear,
    }
  }
  function state(id: string) {
    if (!source) return
    if (id === source.id) return 'moving'
    if (issue(source.id, id)) return hover?.target === id ? 'blocked' : 'disabled'
    return hover?.target === id ? 'target' : 'eligible'
  }
  const note =
    source && target && target !== source
      ? (issue(source.id, target.id) ?? `${source.name} → ${target.name}`)
      : source
        ? `Move ${source.name} to a highlighted supervisor.`
        : message
  return { viewport, bind, state, note, suppressClick, source, badge }
}
