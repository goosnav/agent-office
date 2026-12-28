export type MetricRow = {
  period: string
  metric: string
  value: number
  unit: string
  source: string
  file: string
  modified: number
  author?: string
  work?: string
}

export type MetricsView = { rows: MetricRow[]; errors: string[] }
