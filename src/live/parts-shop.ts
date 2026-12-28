import { createHash } from 'node:crypto'
import { domain, upload } from './guest.ts'
import type { Prices } from './guest.ts'
import { itemKey, money, integer } from '../core/project.ts'
import type { Item, Offer } from '../core/project.ts'
import { providers, storeLink } from '../core/lookup.ts'
import type { Crosswalk, Fixing, Lookup, Source } from '../core/lookup.ts'
import { toCZK } from '../core/europe.ts'
import { csv } from '../formats/tables.ts'
import type { ReadSource } from './remote.ts'
import { readText, quoteLife } from './remote.ts'

export function partsTariff(html: string) {
  const words = html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
  const zone = words.match(
    /Shipping - Europe \(Zone 2\) €(\d+\.\d{2}) (?:(?!Shipping - Europe).){1,230}?\bCzechia\b/i,
  )
  const small = words.match(
    /Minimum order value €(\d+\.\d{2})\. Smaller orders are possible; for them we add a €(\d+\.\d{2}) small-order surcharge to the shipping costs/i,
  )
  if (!zone || !small || !words.includes('All prices include 19 % VAT'))
    throw new Error('Unknown Czech shipping zone or small order fee.')
  return {
    shipping: integer(money(zone[1]), 'shipping', 1),
    service: integer(money(small[2]), 'surcharge', 1),
    waiveServiceAt: integer(money(small[1]), 'waiver', 1),
  }
}

/** The guest comparison returns a converted item number and color. Demand
 * agreement with an exact crosswalk, or an unchanged ID and an identical
 * catalog color name at the same row. Reject conflicts and shared stock. */
export function matchList(
  data: Prices,
  target: Item[],
  lookup: Pick<Lookup, 'colors' | 'mappings'>,
  rates: ReturnType<typeof partsTariff>,
  fx: Fixing,
) {
  if (!Array.isArray(data.list) || data.size !== target.length)
    throw new Error('Unexpected guest inventory size.')
  const refs = new Map(lookup.mappings?.map((m) => [itemKey(m), m.bricklink]))
  const name = providers.bricks24.name
  const offers: Offer[] = [],
    mappings: Crosswalk[] = []
  const frequency = new Map<string, number>(),
    seen = new Set<number>()
  const code = (part: string, color: string) => part.toLowerCase() + '/' + color
  const reverse = new Map(
    lookup.mappings?.flatMap((m) =>
      m.bricklink ? [[code(...m.bricklink), itemKey(m)] as const] : [],
    ),
  )
  const colorRefs = new Map(
    lookup.mappings?.flatMap((m) => (m.bricklink ? [[m.color, m.bricklink[1]] as const] : [])),
  )
  for (const row of data.list) {
    const id = code(row.part, row.color)
    frequency.set(id, (frequency.get(id) || 0) + 1)
  }
  let skipped = integer(data.skipped, 'omissions')
  for (const row of data.list) {
    const id = code(row.part, row.color)
    const t = target[row.index]
    const k = t && itemKey(t),
      ref = refs.get(k)
    const direct =
      t &&
      row.part === t.part &&
      lookup.colors[t.color]?.[0].toLowerCase() === row.label.toLowerCase()
    if (
      !t ||
      row.qty !== t.qty ||
      !['new', 'used'].includes(row.condition) ||
      !Number.isSafeInteger(row.index) ||
      seen.has(row.index) ||
      !/^[a-z0-9._-]+$/i.test(row.part) ||
      !/^(?:0|[1-9]\d*)$/.test(row.color) ||
      (row.color === '0') !== (t.color === '9999') ||
      frequency.get(id) !== 1 ||
      (ref ? code(...ref) !== id : !direct) ||
      (reverse.has(id) && reverse.get(id) !== k) ||
      (colorRefs.has(t.color) && colorRefs.get(t.color) !== row.color)
    ) {
      skipped++
      continue
    }
    seen.add(row.index)
    const { part, color } = t
    if (!ref) mappings.push({ part, color, bricklink: [row.part, row.color] })
    offers.push({
      id: 'B24-' + id,
      kind: 'loose',
      name: 'BL ' + row.part + ' / ' + row.color,
      channel: name,
      seller: name,
      origin: 'DE',
      condition: row.condition,
      items: [{ part, color, qty: 1 }],
      stock: integer(row.stock, 'stock', 1),
      price: toCZK(integer(row.unit, 'price', 1), 'EUR', fx),
      shipping: toCZK(rates.shipping, 'EUR', fx),
      service: toCZK(rates.service, 'EUR', fx),
      waiveServiceAt: toCZK(rates.waiveServiceAt, 'EUR', fx),
      native: { currency: 'EUR', price: row.unit, waiveServiceAt: rates.waiveServiceAt },
      url: storeLink(domain + '/en/p/' + row.part + '?c=' + row.color),
    })
  }
  return { offers, skipped, mappings }
}

export async function partsComparison(target: Item[], read: ReadSource) {
  const file = await read('bricks24-fees.html', providers.bricks24.url, quoteLife)
  const rates = partsTariff(await readText(file))
  const data = csv(
    ['Part', 'Color', 'Quantity'],
    target.map((t) => [t.part, t.color, t.qty]),
  )
  const key = 'bricks24-' + createHash('sha256').update(data).digest('hex') + '.json'
  const result = await read(key, upload, quoteLife, data)
  const prices: Prices = JSON.parse(await readText(result))
  return { rates, prices, at: new Date(Math.min(file.at, result.at)).toISOString() }
}

export function shopSource(
  result: Awaited<ReturnType<typeof partsComparison>>,
  matched: ReturnType<typeof matchList>,
): Source {
  const { rates, at } = result
  return {
    provider: 'bricks24',
    at,
    detail:
      'Germany · ' +
      matched.offers.length +
      ' matched loose listings. UPS to Czechia €' +
      (rates.shipping / 100).toFixed(2) +
      ' plus €' +
      (rates.service / 100).toFixed(2) +
      ' below €' +
      (rates.waiveServiceAt / 100).toFixed(2) +
      '. Lowest listed condition per row. ' +
      matched.skipped +
      ' uncertain matches omitted.',
  }
}
