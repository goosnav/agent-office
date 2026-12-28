// Suggestions only. Each value is an actual model in this one listing, never a
// substitute for the model saved on an employee or a different billing route.
export type Recommendations = Partial<Record<'high' | 'regular' | 'low', string>>

type Candidate = { id: string; description?: string }
function described(text: string) {
  if (/\b(most capable|flagship|strongest|hardest|advanced|complex|most powerful)\b/i.test(text))
    return 'high'
  if (/\b(fastest|cheapest|lightweight|affordable|simpler|easier|quick answers|low.cost)\b/i.test(text))
    return 'low'
  if (/\b(everyday|go-to|balanced|general.purpose|efficient|routine|standard)\b/i.test(text)) return 'regular'
}

function named(id: string, hasNano: boolean, hasMini: boolean) {
  if (/\b(nano|haiku|luna|lite|small|flash|fast|instant|tiny)\b/i.test(id)) return 'low'
  if (/\bmini\b/i.test(id)) return hasNano ? 'regular' : 'low'
  if (/\b(opus|fable|astra|pro|max|ultra|large|flagship)\b/i.test(id)) return 'high'
  if (/\b(sonnet|sol|terra|medium|standard|balanced)\b/i.test(id)) return 'regular'
  if (/^(gpt-|o\d)/.test(id)) return hasMini && hasNano ? 'high' : 'regular'
}

// Prefer the provider's descriptions over family names. A catalog without
// ranking signals still offers every model in the picker.
export function recommendModels(ordered: Candidate[]): Recommendations {
  const hasNano = ordered.some(({ id }) => /\bnano\b/i.test(id))
  const hasMini = ordered.some(({ id }) => /\bmini\b/i.test(id))
  const picks: Recommendations = {}
  const priority = (item: Candidate) =>
    (/\b(legacy|previous generation|deprecated)\b/i.test(item.description ?? '') ? 2 : 0) +
    (described(item.description ?? '') ? 0 : 1)
  for (const { id, description } of [...ordered].sort((a, b) => priority(a) - priority(b))) {
    const tier = described(description ?? '') ?? named(id, hasNano, hasMini)
    if (tier) picks[tier] ??= id
  }
  return picks
}

// Local catalogs report file sizes even when tags contain no version or
// parameter count. Compare sizes within this installation, without guessing cost.
export function recommendLocal(installed: { model: string; bytes: number }[]): Recommendations {
  const sorted = installed.toSorted((a, b) => a.bytes - b.bytes)
  const small = sorted[0]
  const large = sorted.at(-1)
  if (!small || !large) return {}
  if (small.bytes === large.bytes) return { regular: small.model }
  const picks: Recommendations = { low: small.model, high: large.model }
  const middle = (small.bytes + large.bytes) / 2
  const typical = sorted
    .filter(({ bytes }) => bytes > small.bytes && bytes < large.bytes)
    .sort((a, b) => Math.abs(a.bytes - middle) - Math.abs(b.bytes - middle))[0]
  if (typical) picks.regular = typical.model
  return picks
}
