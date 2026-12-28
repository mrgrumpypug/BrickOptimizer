import { matchList, partsComparison, shopSource } from './parts-shop.ts'
import { baustein, exchange } from './europe.ts'
import { identifiers, pickStore, pickListings } from './pick.ts'
import { catalog } from './catalog.ts'
import { looseStore, retail, repubrick, priceWatch } from './stores.ts'
import { defaults, validateProject, shippingDue, itemKey, count } from '../core/project.ts'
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
  const rates = async () => {
    if (query.delivery !== 'home') return
    try {
      return await exchange(read)
    } catch (e) {
      return reason(providers.cnb.name, e)
    }
  }
  const bank = rates()
  const [{ build: inventory }, stores, extra, watch, europe, fx, listed] = await Promise.all([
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
    bank.then(async (result) => {
      if (!result || typeof result === 'string') return
      try {
        return await baustein(read, result.fixing, progress)
      } catch (e) {
        return reason(providers.baustein.name, e)
      }
    }),
    bank,
    book.then(async () => {
      if (query.delivery !== 'home' || !request.set.endsWith('-1')) return
      try {
        return await pickListings(request.set, read, progress)
      } catch (e) {
        return reason(providers.pab.name, e)
      }
    }),
  ])
  if (extra) stores.push(extra)
  if (europe) stores.push(europe)
  signal.throwIfAborted()
  const quotes = stores.flatMap((result) => (typeof result === 'string' ? [] : result.sets))
  const { lookup, name, target, donors } = await inventory(
    new Set(quotes.map((q) => q.setNumber)),
    signal,
  )
  const offers: Offer[] = []
  if (typeof fx === 'string') lookup.warnings.push(fx)
  else if (fx) {
    lookup.fixing = fx.fixing
    lookup.sources.push(fx.source)
  }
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
    const links = new Map<string, NonNullable<typeof lookup.mappings>[number]>()
    const identify = async () => {
      try {
        const ids = await identifiers(read, target)
        try {
          if (typeof listed === 'string') return listed
          if (listed) {
            const pick = pickStore(listed, ids)
            lookup.officialCount = pick.pieces
            if (pick.pieces !== count(target))
              lookup.warnings.push(
                'Box count ' +
                  pick.pieces +
                  ' differs from ' +
                  count(target) +
                  ' components. Coverage uses the expanded catalog inventory.',
              )
            return pick
          }
        } finally {
          for (const [key, value] of ids.mapped) links.set(key, { ...links.get(key), ...value })
        }
      } catch (e) {
        return reason('Manufacturer elements', e)
      }
    }
    const german = async () => {
      if (!lookup.fixing || request.delivery !== 'home') return
      try {
        progress('Germany · checking loose stock at bricks24')
        return await partsComparison(target, read)
      } catch (e) {
        return reason(providers.bricks24.name, e)
      }
    }
    const parts = german()
    const elements = identify()
    progress('Checking exact loose parts and stock')
    try {
      const match = await looseStore(target, request.delivery, read)
      offers.push(...match.offers)
      for (const link of match.mappings)
        links.set(itemKey(link), { ...links.get(itemKey(link)), ...link })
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
    const pick = await elements
    if (typeof pick === 'string') lookup.warnings.push(pick)
    else if (pick) {
      offers.push(...pick.offers)
      lookup.sources.push(pick.source)
    }
    const shop = await parts
    if (typeof shop === 'string') lookup.warnings.push(shop)
    else if (shop && lookup.fixing) {
      try {
        const matched = matchList(
          shop.prices,
          target,
          { ...lookup, mappings: [...links.values()] },
          shop.rates,
          lookup.fixing,
        )
        for (const m of matched.mappings) links.set(itemKey(m), { ...links.get(itemKey(m)), ...m })
        offers.push(...matched.offers)
        lookup.sources.push(shopSource(shop, matched))
      } catch (e) {
        lookup.warnings.push(reason(providers.bricks24.name, e))
      }
    }
    lookup.mappings = target.flatMap((row) =>
      links.has(itemKey(row)) ? [links.get(itemKey(row))!] : [],
    )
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
