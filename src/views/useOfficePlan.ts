import { useMemo } from 'react'
import { officeDecor } from '../core/decor'
import type { Company } from '../core/types'
import { plan } from './spatialPlan'

// Keep the same collision map and camera when an unrelated message arrives.
export function useOfficePlan(company: Company) {
  const { plants, cubicles, prints } = useMemo(() => officeDecor(company), [company])
  const size = company.positions
  return useMemo(() => plan(size, { plants, cubicles, prints }), [size, plants, cubicles, prints])
}
