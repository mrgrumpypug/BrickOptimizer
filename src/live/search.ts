import { catalog } from './catalog.ts'
import { looseStore, retail, repubrick, priceWatch } from './stores.ts'
import { defaults, validateProject, shippingDue } from '../core/project.ts'
import type { Offer } from '../core/project.ts'
import { normalizeSet, providers } from '../core/lookup.ts'
import type { Progress, Query } from '../core/lookup.ts'
import type { ReadSource } from './remote.ts'

/** Failure of a price source never converts an unquoted piece to a free one.
 * A catalog failure is fatal because there is then no reliable BOM. */
export async function search(
  query: Query,
  read: ReadSource,
  signal: AbortSignal,
  progress: Progress,
) {
  const request = { ...query, set: normalizeSet(query.set) }
  const shops = (['legenio', 'sparkys'] as const).filter(
    (s) => query.delivery !== 'inventory' && (s === 'legenio' || query.delivery === 'pickup'),
  )
  const reason = (name: string, error: unknown) => {
    signal.throwIfAborted()
    const detail = error instanceof Error ? error.message : 'Price check failed.'
    return name + ' unavailable. ' + detail.replace(/\s+/g, ' ')
  }
  const book = catalog(read, request, progress)
  const [{ build: inventory }, stores, extra, watch] = await Promise.all([
    book,
    Promise.all(
      shops.map(async (shop) => {
        try {
          return await retail(shop, request.delivery, read, progress)
        } catch (e) {
          return reason(providers[shop].name, e)
        }
      }),
    ),
    book.then(async ({ family }) => {
      if (query.delivery === 'inventory') return
      try {
        return await repubrick(family, request.delivery, read, progress)
      } catch (e) {
        return reason(providers.repubrick.name, e)
      }
    }),
    book.then(async ({ family }) => {
      if (query.delivery === 'inventory') return
      try {
        return await priceWatch(request.set, family, read)
      } catch {
        signal.throwIfAborted()
        return undefined
      }
    }),
  ])
  if (extra) stores.push(extra)
  signal.throwIfAborted()
  const quotes = stores.flatMap((result) => (typeof result === 'string' ? [] : result.sets))
  const { lookup, name, target, donors } = await inventory(
    new Set(quotes.map((q) => q.setNumber)),
    signal,
  )
  const offers: Offer[] = []
  for (const shop of stores) {
    if (typeof shop === 'string') lookup.warnings.push(shop)
    else lookup.sources.push(shop.source)
  }
  for (const q of quotes) {
    const bill = donors.get(q.setNumber)
    if (!bill) continue
    offers.push({
      ...q,
      id: q.seller + '-' + q.setNumber,
      name: bill.name,
      kind: 'set',
      condition: 'new',
      channel: q.seller,
      inventoryVersion: bill.version,
      items: bill.items,
    })
  }
  if (request.delivery !== 'inventory') {
    progress('Checking exact loose parts and stock')
    try {
      const match = await looseStore(target, request.delivery, read)
      offers.push(...match.offers)
      lookup.sources.push(match.source)
      if (match.skipped)
        lookup.warnings.push(
          match.skipped +
            (match.skipped === 1
              ? ' ambiguous match was excluded.'
              : ' ambiguous matches were excluded.'),
        )
    } catch (e) {
      lookup.warnings.push(reason(providers.kockar.name, e))
    }
  }
  signal.throwIfAborted()
  if (watch) lookup.sources.push(watch)
  progress('Checking the bill and prices')
  // An available complete set is both a competing route and a useful spend ceiling.
  // Never apply that ceiling silently to a lookup with no matching set quote.
  const originals = offers
    .filter((o) => o.setNumber === request.set && o.stock)
    .map((o) => o.price + shippingDue(o, o.price))
  const benchmark = originals.length
    ? { budget: Math.min(...originals), includeOriginal: true }
    : {}
  return validateProject({
    version: 1,
    name,
    catalog: 'rebrickable',
    currency: 'CZK',
    lookup,
    target,
    offers,
    owned: [],
    settings: { ...defaults(), ...benchmark, inventoryOnly: request.delivery === 'inventory' },
  })
}
