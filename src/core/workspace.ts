import type { Project } from './project.ts'
import { itemKey, sameContents, shippingDue, validateProject } from './project.ts'

/** Intern repeated (part,color) pairs for browser storage and loopback transport.
 * Portable project files always keep their explicit rows for external tools. */
export function pack(project: Project) {
  const variants: [string, string][] = []
  const indices = new Map<string, number>()
  const offers = project.offers.map((o) => {
    const items: number[] = []
    for (const row of o.items) {
      const key = itemKey(row)
      let index = indices.get(key)
      if (index === undefined) {
        index = variants.push([row.part, row.color]) - 1
        indices.set(key, index)
      }
      items.push(index, row.qty)
    }
    return { ...o, items }
  })
  return { project: { ...project, offers }, variants }
}

export function unpack(raw: unknown) {
  const { project, variants } = raw as ReturnType<typeof pack>
  if (variants === undefined) return validateProject(project)
  if (!Array.isArray(variants) || !variants.every((x) => Array.isArray(x) && x.length === 2))
    throw new Error('Invalid catalog dictionary.')
  const offers = project.offers.map((o) => {
    const items = []
    if (!Array.isArray(o.items) || o.items.length % 2)
      throw new Error('Incomplete packed inventory.')
    for (let i = 0; i < o.items.length; i += 2) {
      const index = o.items[i]
      if (!Number.isSafeInteger(index) || !variants[index])
        throw new Error('Invalid inventory reference.')
      const [part, color] = variants[index]
      items.push({ part, color, qty: o.items[i + 1] })
    }
    return { ...o, items }
  })
  return validateProject({ ...project, offers })
}

/** A refresh replaces public stock and prices. Keep local preferences separate
 * from the request and from a new set's default whole-kit spending limit. */
export function applyLookup(previous: Project, fresh: Project): Project {
  if (!fresh.lookup) throw new Error('Missing catalog details.')
  const settings = { ...fresh.settings }
  const next = { ...fresh, settings }
  const prior = previous.settings
  if (previous.catalog === fresh.catalog) {
    next.owned = previous.owned
    settings.useOwned = prior.useOwned
    if (sameContents(previous.target, fresh.target)) {
      next.target = previous.target
      settings.allowHiddenColors = prior.allowHiddenColors
    }
  }
  if (prior.newOnly) settings.newOnly = true
  if (!previous.lookup) return next
  settings.disabledChannels = [...prior.disabledChannels]
  if (previous.lookup.setNumber !== fresh.lookup.setNumber) return next
  if (prior.buildOnly && sameContents(previous.target, fresh.target)) settings.buildOnly = true
  settings.useSets = prior.useSets
  settings.useLoose = prior.useLoose
  if (prior.includeOriginal !== undefined) settings.includeOriginal = prior.includeOriginal
  if (
    previous.lookup.delivery === 'home' &&
    fresh.lookup.delivery === 'home' &&
    previous.lookup.inventoryVersion === fresh.lookup.inventoryVersion &&
    sameContents(previous.target, fresh.target)
  ) {
    if (previous.lookup.estimates?.length)
      next.lookup = { ...fresh.lookup, estimates: previous.lookup.estimates }
    const local = previous.offers.filter((o) => o.quotedAt)
    if (local.length) {
      next.offers = [...fresh.offers, ...local]
      for (const row of local) {
        if (
          row.stock &&
          row.setNumber === fresh.lookup.setNumber &&
          sameContents(row.items, fresh.target) &&
          row.price >= (row.minimum || 0)
        ) {
          const value = row.price + shippingDue(row, row.price)
          settings.budget = Math.min(settings.budget ?? value, value)
        }
      }
    }
  }
  if (previous.lookup.delivery !== 'inventory' && fresh.lookup.delivery !== 'inventory') {
    // When the previous amount was the automatic benchmark, use the new
    // delivered price. Keep an edited amount or a deliberately removed limit.
    const prices = previous.offers
      .filter(
        (o) =>
          o.stock &&
          o.setNumber === previous.lookup!.setNumber &&
          o.price >= (o.minimum || 0) &&
          sameContents(o.items, previous.target),
      )
      .map((o) => o.price + shippingDue(o, o.price))
    if (prices.length ? prior.budget !== Math.min(...prices) : prior.budget !== undefined)
      settings.budget = prior.budget
  }
  return next
}
