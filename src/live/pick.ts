import { readFile } from 'node:fs/promises'
import { gunzipSync } from 'node:zlib'
import Papa from 'papaparse'
import { integer, itemKey, money } from '../core/project.ts'
import type { Item, Offer } from '../core/project.ts'
import { providers } from '../core/lookup.ts'
import type { Crosswalk, Source, Progress } from '../core/lookup.ts'
import type { ReadSource } from './remote.ts'
import { day, quoteLife, readText } from './remote.ts'

/** Many dated element numbers can denote one exact part/color. A single
 * element that denotes multiple different variants cannot be used safely. */
export function elementIndex(csv: string, target: Item[]) {
  const wanted = new Map(target.map((t) => [itemKey(t), t]))
  const ids = new Map<string, string>()
  const rows = Papa.parse<{ element_id: string; part_num: string; color_id: string }>(csv, {
    header: true,
    delimiter: ',',
    skipEmptyLines: true,
  })
  if (
    rows.errors.length ||
    !['element_id', 'part_num', 'color_id'].every((f) => rows.meta.fields?.includes(f))
  )
    throw new Error('Unrecognized element table.')
  for (const { element_id: id, part_num: part, color_id: color } of rows.data) {
    if (!/^[1-9]\d{0,14}$/.test(id)) continue
    const key = itemKey({ part, color })
    ids.set(id, ids.has(id) && ids.get(id) !== key ? '' : key)
  }
  const exact = new Map<string, Item>()
  const mapped = new Map<string, Crosswalk>()
  for (const [id, key] of ids) {
    const t = wanted.get(key)
    if (!t) continue
    exact.set(id, t)
    if (Number(mapped.get(key)?.element || 0) < Number(id))
      mapped.set(key, { part: t.part, color: t.color, element: id })
  }
  return { exact, mapped }
}

export async function identifiers(read: ReadSource, target: Item[]) {
  const key = 'elements.csv.gz'
  const file = await read(key, 'https://cdn.rebrickable.com/media/downloads/' + key, day)
  return elementIndex(gunzipSync(await readFile(file.path)).toString('utf8'), target)
}

export function pickRates(html: string) {
  const words = html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
  const ship = words.match(
    /Orders up to ([\d,]+) Kč have a delivery cost of ([\d,]+) Kč\. Orders of ([\d,]+) Kč or more are delivered free/i,
  )
  const service = words.match(
    /We charge a service fee of ([\d,]+) Kč for Pick a Brick.{0,160}?minimum amount of ([\d,]+) Kč, the service fee will be removed/i,
  )
  if (!ship || !service || ship[1] !== ship[3])
    throw new Error('Czech delivery and service charges could not be confirmed.')
  const whole = (s: string) => {
    if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(s)) throw new Error('Unexpected delivery tariff.')
    return integer(money(s.replaceAll(',', '')), 'Tariff', 1)
  }
  return {
    shipping: whole(ship[2]),
    threshold: whole(ship[1]),
    service: whole(service[1]),
    waiveServiceAt: whole(service[2]),
    maxLines: 200,
  }
}

interface Listing {
  id: string
  availability: string
  deliveryChannel: string
  maxOrderQuantity: number | null
  price: { centAmount: number; currencyCode: string }
}
export function pickPage(html: string, sku: string) {
  const content = html.match(/<script\b[^>]*\bid="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/i)?.[1]
  if (!content) throw new Error('Set catalog not available.')
  // Read only the rendered search results. Similar elements, other colors,
  // recommendation tiles and suggested replacements are deliberately excluded.
  const data = JSON.parse(content).props?.pageProps?.__APOLLO_STATE__
  const matches = Object.keys(data?.ROOT_QUERY || {}).filter((k) => k.startsWith('searchElements('))
  const query = matches.length === 1 ? data.ROOT_QUERY[matches[0]] : undefined
  const set = data?.['SetMetadata:' + sku]
  if (
    query?.set?.__ref !== 'SetMetadata:' + sku ||
    set?.id !== sku ||
    set.type !== 'SET' ||
    !Array.isArray(query.results) ||
    query.count !== query.results.length ||
    !query.count
  )
    throw new Error('No matching Pick a Brick list for this edition.')
  const total = integer(query.total, 'Catalog count', query.count)
  const pieces = integer(set.pieces, 'Box count', 1)
  const rows: Listing[] = query.results.map((ref: { __ref: string }) => {
    const row: Listing = data[ref.__ref]
    if (
      !row ||
      !/^SearchResultElement:/.test(ref.__ref) ||
      !/^[1-9]\d*$/.test(row.id) ||
      typeof row.id !== 'string'
    )
      throw new Error('Invalid element result.')
    return row
  })
  return { rows, total, pieces }
}

export function pickQuotes(
  rows: Listing[],
  map: ReturnType<typeof elementIndex>,
  rates: ReturnType<typeof pickRates>,
) {
  const offers: Offer[] = []
  const chosen = new Map<string, Offer>()
  const seen = new Set<string>()
  const name = providers.pab.name
  for (const row of rows) {
    if (seen.has(row.id)) throw new Error('Repeated Pick a Brick element. Refresh the list.')
    seen.add(row.id)
    const target = map.exact.get(row.id)
    if (!target) continue
    const { part, color, qty } = target
    const key = itemKey(target)
    if (!chosen.has(key)) map.mapped.set(key, { part, color, element: row.id })
    if (
      row.availability !== 'AVAILABLE' ||
      row.deliveryChannel !== 'pab' ||
      row.price?.currencyCode !== 'CZK'
    )
      continue
    const price = integer(row.price.centAmount, 'Pick a Brick price', 1)
    // An availability flag is not an unlimited stock commitment. Bound each
    // element by the request and its published checkout maximum.
    const stock = Math.min(qty, 999, integer(row.maxOrderQuantity ?? 999, 'Order limit'))
    if (!stock) continue
    const offer: Offer = {
      id: 'PAB-' + row.id,
      elementId: row.id,
      kind: 'loose',
      name: 'Element ' + row.id,
      condition: 'new',
      price,
      stock,
      ...rates,
      channel: name,
      seller: name,
      items: [{ part, color, qty: 1 }],
    }
    offers.push(offer)
    const prev = chosen.get(key)
    if (!prev || prev.price > price) {
      chosen.set(key, offer)
      map.mapped.set(key, { part, color, element: row.id })
    }
  }
  return offers
}

export async function pickListings(set: string, read: ReadSource, progress: Progress) {
  if (!set.endsWith('-1')) throw new Error('Set suffix not supported by this catalog.')
  const sku = set.slice(0, -2)
  const ship = await read('pab-rates.html', providers.pab.url, quoteLife)
  const rates = pickRates(await readText(ship))
  const root =
    'https://www.lego.com/cs-cz/pick-and-build/pick-a-brick?appearsIn=' + sku + '&perPage=100'
  let oldest = ship.at
  let pieces = 0,
    total = 0
  const rows: Listing[] = []
  for (let page = 1; page === 1 || rows.length < total; page++) {
    progress('Pick a Brick · ' + sku + ' · page ' + page)
    const file = await read(
      'pab-' + sku + '-' + page + '.html',
      root + (page === 1 ? '' : '&page=' + page),
      quoteLife,
    )
    oldest = Math.min(oldest, file.at)
    const data = pickPage(await readText(file), sku)
    if (
      (page > 1 && (total !== data.total || pieces !== data.pieces)) ||
      data.rows.length !== Math.min(100, data.total - rows.length)
    )
      throw new Error('Pick a Brick pages changed while loading.')
    total = data.total
    pieces = data.pieces
    rows.push(...data.rows)
  }
  return { rows, rates, pieces, total, oldest }
}
export function pickStore(
  data: Awaited<ReturnType<typeof pickListings>>,
  map: ReturnType<typeof elementIndex>,
) {
  const { rows, rates, pieces, total, oldest } = data
  const offers = pickQuotes(rows, map, rates)
  const source: Source = {
    provider: 'pab',
    at: new Date(oldest).toISOString(),
    detail:
      offers.length +
      ' exact, available CZK listings from ' +
      total +
      ' results. Up to 200 lines per order. Delivery ' +
      rates.shipping / 100 +
      ' Kč below ' +
      rates.threshold / 100 +
      ' Kč, service ' +
      rates.service / 100 +
      ' Kč below ' +
      rates.waiveServiceAt / 100 +
      ' Kč. Quantities use published limits, confirm stock.',
  }
  return { source, offers, pieces }
}
