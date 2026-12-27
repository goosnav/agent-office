import { changeGuide, type Interview, type interviews, leadership, teamGuide } from '../core/interview'
import type { Company } from '../core/types'
import { Heading, useOffice, when } from './shared'

type InterviewRecord = ReturnType<typeof interviews>[number]
type Group = { title: string; rows: [string, string][]; option?: string }
const caption =
  'One AI employee’s account of this assignment. The manager may use these options or leave things as they are.'
const titleCase = (value: string) => value[0].toUpperCase() + value.slice(1)
const person = (c: Company, id: string) => c.employees.find((e) => e.id === id)?.name ?? id
const assignment = (c: Company, id: string) =>
  [id, c.jobs.find((j) => j.id === id)?.title].filter(Boolean).join(' · ')

// Use the same observations and optional guidance in the inspector and the downloaded report.
function groups(a: Interview): Group[] {
  const style = leadership(a)
  const result: Group[] = [
    {
      title: 'Experience',
      rows: [
        ['Task feelings', a.task],
        ['Relationship feelings', a.relationships],
      ],
    },
    {
      title: 'Conflict',
      rows: [
        ['Subject', a.conflict],
        ['Stance', a.approach],
        ['Expression', a.expression],
        ['Impact (valence)', a.impact],
      ],
    },
    {
      title: 'Task readiness',
      rows: [
        ['Ability', a.ability],
        ['Willingness', a.willingness],
      ],
    },
  ]
  if (style)
    result.push({
      title: 'Situational leadership',
      rows: [
        ['Possible style', style.name],
        ['Structure', style.structure],
        ['Support', style.support],
      ],
      option: style.suggestion,
    })
  return [
    ...result,
    { title: 'Tuckman', rows: [['Team impression', a.team]], option: teamGuide[a.team] },
    { title: 'ADKAR', rows: [['Change need', a.change]], option: changeGuide[a.change] },
  ]
}

export function InterviewDetails({ record }: { record: InterviewRecord }) {
  return (
    <details className="interview">
      <summary>Interview details</summary>
      <small>{caption}</small>
      {groups(record.answer).map(({ title, rows, option }) => (
        <div key={title}>
          <strong>{title}</strong>
          <dl>
            {rows.map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{titleCase(value)}</dd>
              </div>
            ))}
          </dl>
          {option && <small>One option · {option}</small>}
        </div>
      ))}
    </details>
  )
}

export function Interviews({ records }: { records: InterviewRecord[] }) {
  const { c, open } = useOffice()
  function entry(r: InterviewRecord) {
    return (
      <section key={r.id}>
        <strong>{assignment(c, r.work)}</strong>
        <small>
          {when(r.at)} · {r.id}
        </small>
        <p>
          <strong>{person(c, r.manager)} asked</strong> · {r.question}
        </p>
        <p>
          <strong>{person(c, r.employee)} answered</strong> · {r.answer.body}
        </p>
        <InterviewDetails record={r} />
        <button type="button" onClick={() => open(`assignment:${r.work}`)}>
          Open assignment
        </button>
      </section>
    )
  }
  return (
    <>
      <Heading>Interviews · {records.length}</Heading>
      {records.length ? entry(records[0]) : <section>No interview answers recorded.</section>}
      {records.length > 1 && (
        <details>
          <summary>Earlier interviews · {records.length - 1}</summary>
          {records.slice(1).map(entry)}
        </details>
      )}
    </>
  )
}

export function interviewText(c: Company, records: InterviewRecord[]) {
  if (!records.length) return ['No interview answers recorded.']
  return [
    caption,
    ...records.flatMap((r) => [
      '',
      [when(r.at), r.id, assignment(c, r.work)].join(' · '),
      `${person(c, r.manager)} (${r.manager}) asked · ${r.question}`,
      `${person(c, r.employee)} (${r.employee}) answered · ${r.answer.body}`,
      ...groups(r.answer).flatMap(({ title, rows, option }) => [
        title,
        ...rows.map(([label, value]) => `${label} · ${titleCase(value)}`),
        ...(option ? [`One option · ${option}`] : []),
      ]),
    ]),
  ]
}
