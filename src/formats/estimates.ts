import type { Estimate } from '../core/lookup.ts'
import type { Project } from '../core/project.ts'
import { activeBill, count, money, numberField, validateProject } from '../core/project.ts'

export const multibuy = 'https://brickonomics.net/multibuy'

export const estimateKey = (q: Estimate) => [q.source, q.buildOnly, q.euOnly, q.newOnly].join('/')

export function setEstimate(p: Project, entry: Estimate, remove = false) {
  if (!p.lookup || p.lookup.delivery !== 'home')
    throw new Error('Choose a Czech home delivery lookup first.')
  const estimates = (p.lookup.estimates || []).filter((q) => estimateKey(q) !== estimateKey(entry))
  if (!remove) estimates.push(entry)
  return validateProject({ ...p, lookup: { ...p.lookup, estimates } })
}

/** Locally parse only the visible order summary supplied by the user. Never
 * infer a seller country, condition, unpriced stock or bill from the total. */
export function readBasket(text: string, p: Project) {
  const clean = text.replace(/\s+/g, ' ').trim()
  const assignments = [
    ...clean.matchAll(/Assigned ([\d,]+)\/([\d,]+) part types?, ([\d,]+)\/([\d,]+) items?\b/gi),
  ]
  const stores = [...clean.matchAll(/incl\. shipping\s*[·•]\s*(\d+) stores?\b/gi)]
  const amounts = [
    ...clean.matchAll(
      /Total cost of parts Kč\s*([\d,]+\.\d{2}) Estimated shipping cost Kč\s*([\d,]+\.\d{2}) Total cost Kč\s*([\d,]+\.\d{2})\b/gi,
    ),
  ]
  if (assignments.length !== 1 || stores.length !== 1 || amounts.length !== 1)
    throw new Error(
      'Paste one CZK result from “incl. shipping” through “Assigned”, or fill the fields below.',
    )
  function digits(s: string) {
    if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{2})?$/.test(s))
      throw new Error('Unrecognized number format.')
    return s.replaceAll(',', '')
  }
  const [lines, variants, covered, required] = assignments[0]
    .slice(1)
    .map((s) => numberField(digits(s), 'pieces', 1))
  const [parts, shipping, total] = amounts[0].slice(1).map((s) => money(digits(s)))
  const target = activeBill(p)
  if (
    variants !== target.length ||
    required !== count(target) ||
    lines > variants ||
    covered > required ||
    covered < lines ||
    required - covered < variants - lines
  )
    throw new Error('The counts do not match this bill. Check the set and scope.')
  // Displayed totals and components can be rounded independently by one haler.
  if (Math.abs(parts + shipping - total) > 1 || shipping >= total)
    throw new Error('The displayed prices do not add up.')
  return { required, covered, shipping, total, stores: numberField(stores[0][1], 'stores', 1) }
}
