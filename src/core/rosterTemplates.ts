import type { Rank } from './ranks'
import { analysts, colors, offline } from './team'
import type { Profile } from './types'
export const templates: { name: string; description: string; purpose: string; people: Profile[] }[] = [
  {
    name: 'Blank company',
    description: 'Add employees now or hire later.',
    purpose: '',
    people: [],
  },
  {
    name: 'Inventory team',
    description: 'Miles checks stock and Julian reviews the figures. Works with local rules.',
    purpose: 'Track stock against targets and flag shortages after accounting for incoming orders.',
    people: analysts,
  },
  {
    name: 'Writing team',
    description: 'Marco writes and Julian edits. Writing requires a connected model.',
    purpose: 'Prepare clear staff announcements and check each draft against the original brief.',
    people: [
      {
        ...analysts[0],
        name: 'Marco',
        roles: ['Writer'],
        charter: 'Write internal communications for the team.',
        personality: 'Friendly, concise and warm.',
      },
      {
        ...analysts[1],
        roles: ['Editor'],
        charter: 'Check staff communications against the supplied facts.',
        personality: 'Practical and concise.',
      },
    ],
  },
  {
    name: 'Small distributor',
    description: 'Four employees check stock, review shortages and draft warehouse updates.',
    purpose:
      'Keep warehouses supplied. Check incoming orders before flagging shortages and explain any gaps to staff.',
    people: [
      {
        name: 'Owen',
        roles: ['Inventory analyst'],
        charter:
          'Check one item at one location. Compare stock and incoming units with the target and flag any shortfall.',
        personality: 'Methodical and precise. Names the item and location before giving the figures.',
        color: colors[1],
        model: offline,
      },
      {
        name: 'Paul',
        roles: ['Stock reviewer'],
        charter:
          'Recheck the shortfall using the stock count, distinct incoming units and target. Explain any mismatch.',
        personality: 'Patient and skeptical. Shows the calculation behind a correction.',
        color: colors[2],
        model: offline,
      },
      {
        name: 'Thomas',
        roles: ['Operations manager'],
        rank: 'manager',
        charter:
          'Review unresolved shortages. Ask for missing counts and identify decisions that need the owner.',
        personality: 'Practical and decisive. Separates urgent stock problems from routine follow-up.',
        color: colors[3],
        model: offline,
      },
      {
        name: 'Henry',
        roles: ['Communications writer'],
        charter:
          'Draft warehouse updates from the brief. Distinguish confirmed stock from expected deliveries.',
        personality: 'Plainspoken and considerate. Leads with what the next shift needs to know.',
        color: colors[4],
        model: offline,
      },
    ],
  },
  {
    name: 'Service desk',
    description: 'A writer, reviewer and manager prepare support replies for your review.',
    purpose:
      'Draft accurate answers to customer questions, check each reply against the brief and flag policy gaps.',
    people: [
      {
        name: 'Isaac',
        roles: ['Support writer'],
        charter:
          'Draft a reply to the question in the brief. Explain the next step using only the supplied facts.',
        personality: 'Warm and direct. Acknowledges the concern before offering help.',
        color: colors[5],
        model: offline,
      },
      {
        name: 'Peter',
        roles: ['Support reviewer'],
        charter:
          'Check the draft against the question and supplied policy. Flag unsupported promises or dates.',
        personality: 'Thorough and tactful. Suggests a specific correction when wording is unclear.',
        color: colors[6],
        model: offline,
      },
      {
        name: 'Victor',
        roles: ['Service manager'],
        rank: 'manager',
        charter:
          'Review unresolved questions and identify which policy details or owner decisions would unblock a reply.',
        personality: 'Calm and curious. Asks focused questions and explains the customer impact.',
        color: colors[7],
        model: offline,
      },
    ],
  },
]

export type Job = Pick<Profile, 'roles' | 'charter' | 'personality' | 'rank'>

const descriptions: [string, string, string, Rank?][] = [
  ['Assistant', 'Summarize requests and identify the next step.', 'Calm, helpful and direct.'],
  ['Reviewer', 'Verify claims against the source and flag gaps.', 'Careful and fair.'],
  ['Coordinator', 'Turn a brief into a plan with clear handoffs.', 'Organized and encouraging.'],
  ['Analyst', 'Compare figures and explain what changed.', 'Curious and precise.'],
  ['Planner', 'Identify dependencies and suggest an order of work.', 'Patient and practical.'],
  ['Researcher', 'Compare the supplied sources and note uncertainties.', 'Inquisitive and candid.'],
  ['Support specialist', 'Draft clear replies to common questions.', 'Friendly and reassuring.'],
  [
    'Operations manager',
    'Coordinate work across teams. Resolve bottlenecks and flag decisions that need the owner.',
    'Practical and decisive. Checks priorities and follows up on handoffs.',
    'manager',
  ],
  [
    'Communications writer',
    'Write clear updates for the intended audience. Separate confirmed facts from open questions.',
    'Plainspoken and considerate. Leads with what readers need to know.',
  ],
  ['Technical writer', 'Turn process notes into step-by-step guides.', 'Logical and specific.'],
  ['Proofreader', 'Check names, dates and wording before review.', 'Attentive and tactful.', 'operator'],
  [
    'Manager',
    'Review team reports, ask about blockers and flag decisions for the owner.',
    'Practical and fair. Asks for evidence and makes trade-offs clear.',
    'manager',
  ],
  [
    'HR manager',
    'Prepare onboarding plans and draft check-in questions based on the employee’s role.',
    'Discreet and patient. Invites the employee’s perspective.',
    'manager',
  ],
  [
    'HR specialist',
    'Turn supplied policies into staff guidance. Mark questions that need HR review.',
    'Approachable and precise. Uses examples to clarify policy.',
  ],
  [
    'Recruiter',
    'Draft job descriptions and structured interview questions from hiring briefs.',
    'Curious and inclusive. Focuses on the work and relevant skills.',
  ],
  [
    'Project manager',
    'Turn status reports into milestones, dependencies and decisions for the owner.',
    'Organized and candid. Flags schedule risks early.',
    'manager',
  ],
  [
    'Finance analyst',
    'Compare supplied costs with budgets. Show calculations and identify missing figures.',
    'Measured and careful. Distinguishes estimates from recorded amounts.',
  ],
  [
    'Marketing writer',
    'Turn product briefs into short campaign drafts. Use only supported claims.',
    'Imaginative and direct. Writes from the customer’s perspective.',
  ],
  [
    'Receptionist',
    'Summarize queries, flag urgent requests and suggest who should respond.',
    'Welcoming and attentive. Confirms details before suggesting a handoff.',
    'operator',
  ],
]
const general: Job[] = descriptions.map(([role, charter, personality, rank = 'specialist']) => ({
  roles: [role],
  charter,
  personality,
  rank,
}))

// Keep specialist profiles recognizable in existing teams. Where a company
// template customizes a general role, use the general charter for new hires
// from either the role picker or a manager's staffing proposal.
export const jobs: Job[] = [
  ...templates.flatMap((t) => t.people),
  {
    roles: ['Stock clerk'],
    rank: 'operator',
    charter: 'Check quantities against inventory records.',
    personality: 'Methodical and observant.',
  },
  ...general,
]
export const options = [...new Map(jobs.map((p) => [p.roles[0], p])).values()].sort((a, b) =>
  a.roles[0].localeCompare(b.roles[0]),
)
export const names = (
  'Ben Noah Arthur Oscar Daniel Felix Theo Hugo Simon Ethan Victor Lucas Aaron Ali Amir Andre Antonio Arjun ' +
  'Caleb Carlos Charles Chen Connor David Diego Elias Emir Eric Finn Gabriel George Hassan Ian Ivan Jack ' +
  'James Javier Jonah Joseph Kai Karim Leo Liam Luis Marcus Mateo Max Miguel Nathan Nico Omar Patrick ' +
  'Rafael Raj Ravi Richard Robert Ryan Samuel Sebastian Stefan Tariq Timothy Tom Vincent William Yusuf Zack'
).split(' ')

export function freeColor(used: string[]) {
  const occupied = new Set(used.map((v) => v.toLowerCase()))
  const palette = colors.find((color) => !occupied.has(color))
  if (palette) return palette
  const hue = crypto.getRandomValues(new Uint8Array(3))
  // Prefer a visible shade against the bright desk. Avoid repeating another employee's shirt.
  for (let i = 0; i <= used.length; i++) {
    const hex = Array.from(hue, (v, channel) =>
      (43 + ((v + (channel === 0 ? i : 0)) % 166)).toString(16).padStart(2, '0'),
    ).join('')
    if (!occupied.has(`#${hex}`)) return `#${hex}`
  }
  return colors[0]
}

export function newEmployee(people: Profile[], station = ''): Profile {
  const taken = new Set(people.map((p) => p.name.trim().toLowerCase()))
  const index = names.findIndex((name) => !taken.has(name.toLowerCase()))
  const name = names[index] ?? `Ben ${people.length + 1}`
  const role = station.startsWith('O') ? 'Operations manager' : station.startsWith('R') ? 'Receptionist' : ''
  const { roles, charter, personality, rank } =
    general.find((job) => job.roles[0] === role) ?? general[Math.max(index, 0) % general.length]
  const color = freeColor([colors[0], ...people.map((p) => p.color)])
  return { name, roles: [...roles], rank, charter, personality, color, model: offline }
}
