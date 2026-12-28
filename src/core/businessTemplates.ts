import comics from '../../templates/goosnav-comics.office-template.json'
import labs from '../../templates/goosnav-labs.office-template.json'
import master from '../../templates/goosnav-llc.office-template.json'
import marketing from '../../templates/marketing-firm.office-template.json'
import { importCompanyTemplate } from './companyTemplate'
import { templates } from './rosterTemplates'
import type { Starter } from './starter'
import type { Positions } from './types'

type Choice = {
  name: string
  description: string
  purpose: string
  people: Starter[]
  positions?: Positions
  handbook?: Record<string, string>
  companyName?: string
  zone?: string
  modelHint?: string
}

function company(data: unknown, focus: string): Choice {
  const { name, people, purpose, positions, zone, handbook } = importCompanyTemplate(JSON.stringify(data))
  return {
    name,
    people,
    positions,
    purpose,
    zone,
    handbook,
    companyName: name,
    description: `${people.length} employees · ${focus}`,
  }
}

// Keep specialist charters and business names out of the generic hiring pool.
export const choices: Choice[] = [
  ...templates,
  company(master, 'Run Comics, Labs, client delivery, marketing and shared operations together.'),
  company(comics, 'Prepare original work for the archive, print, the shop and delivery.'),
  company(labs, 'Take a customer problem through a trial, delivery and support.'),
  company(marketing, 'Plan, test and measure campaigns for clients across industries.'),
]
