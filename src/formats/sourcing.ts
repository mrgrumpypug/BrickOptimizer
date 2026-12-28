import type { Item, Offer, Project } from '../core/project.ts'
import {
  count,
  itemKey,
  mergeRows,
  money,
  nameField,
  numberField,
  sameContents,
  shippingDue,
  validateProject,
} from '../core/project.ts'
import { euCurrencies, memberStates, toCZK } from '../core/europe.ts'
import { storeLink } from '../core/lookup.ts'
import { csv, readTable } from './tables.ts'
import { wantedXML } from './wanted.ts'
import type { Plan } from '../core/plan.ts'

export const markets = ['BrickLink', 'Brick Owl'] as const
export type Market = (typeof markets)[number]
export type PricedList = 'rebrickable' | 'bricklink' | 'element'
export const uploadURL = (p: Project) =>
  'https://www.lego.com/cs-cz/pick-and-build/pick-a-brick' +
  (p.lookup?.setNumber.endsWith('-1') ? '?appearsIn=' + p.lookup.setNumber.slice(0, -2) : '')
export function catalogURL(p: Project, market: Market) {
  const id = p.lookup?.setNumber
  if (!id) throw new Error('Find a set first.')
  return market === 'BrickLink'
    ? 'https://www.bricklink.com/v2/catalog/catalogitem.page?S=' + id
    : 'https://www.brickowl.com/search/catalog?query=' + id + '&jump=1&cat=3'
}
export function elementCSV(rows: { element: string; qty: number }[]) {
  return csv(
    ['elementId', 'quantity'],
    rows.map((r) => [r.element, r.qty]),
  )
}
export function batches(plan: Plan) {
  return plan.orders
    .filter(
      (o) =>
        o.channel === 'Pick a Brick' && o.purchases.length && o.purchases.every((q) => q.elementId),
    )
    .map((o) => {
      if (o.purchases.length > 200 || o.purchases.some((q) => q.units > 999))
        throw new Error('Order exceeds Pick a Brick limits.')
      return {
        batch: o.batch || 1,
        lines: o.purchases.length,
        total: o.subtotal + o.shipping,
        data: elementCSV(o.purchases.map((q) => ({ element: q.elementId!, qty: q.units }))),
      }
    })
    .sort((a, b) => a.batch - b.batch)
}

/** No ID guessing. Report every omitted row and count. BrickLink 0 means
 * no specific color and cannot stand in for a known catalog color. */
export function sourcing(p: Project, items: Item[]) {
  const map = new Map(p.lookup?.mappings?.map((m) => [itemKey(m), m]))
  const brick: Item[] = [],
    blMissing: Item[] = [],
    noElement: Item[] = []
  const elements: { element: string; qty: number }[] = []
  for (const row of mergeRows(items, p.catalog, true)) {
    const ref = map.get(itemKey(row))
    if (ref?.element) elements.push({ element: ref.element, qty: row.qty })
    else noElement.push(row)
    if (ref?.bricklink && ref.bricklink[1] !== '0')
      brick.push({ part: ref.bricklink[0], color: ref.bricklink[1], qty: row.qty })
    else if (p.catalog === 'bricklink') brick.push(row)
    else blMissing.push(row)
  }
  const check: { data: string; qty: number; lines: number }[] = []
  for (let i = 0; i < elements.length; i += 300) {
    const rows = elements.slice(i, i + 300)
    check.push({
      data: elementCSV(rows),
      qty: rows.reduce((n, r) => n + r.qty, 0),
      lines: rows.length,
    })
  }
  const wishlist = csv(
    ['Part', 'Color', 'Quantity'],
    items.map((x) => [x.part, x.color, x.qty]),
  )
  return {
    check,
    wishlist,
    noElement,
    blMissing,
    xml: brick.length ? wantedXML(brick, 'bricklink') : '',
    qty: count(brick),
  }
}

export function sellerTemplate(items: Item[]) {
  return csv(
    ['part', 'color', 'stock', 'price', 'condition', 'needed'],
    items.map((x) => [x.part, x.color, '', '', '', x.qty]),
  )
}
export interface Quote {
  channel: Market
  seller: string
  origin: string
  destination: string
  currency: string
  shipping: string
  service: string
  minimum: string
  condition: 'new' | 'used'
  url?: string
  confirmed: boolean
  purchase:
    | { kind: 'whole' | 'figure'; number: string; price: string }
    | { kind: 'parts'; format: PricedList; text: string }
}
const sellerID = (s: string) =>
  s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s._-]/g, '')
function list(
  p: Project,
  data: Extract<Quote['purchase'], { kind: 'parts' }>,
  base: Omit<Offer, 'items' | 'price' | 'name' | 'id' | 'kind' | 'stock'>,
  price: (s: string) => number,
  currency: string,
) {
  const mapping = p.lookup!.mappings || []
  const keys = new Map(p.target.map((item) => [itemKey(item), item]))
  const byElement = new Map(mapping.filter((m) => m.element).map((m) => [m.element, m]))
  const byBL = new Map(
    mapping.filter((m) => m.bricklink).map((m) => [JSON.stringify(m.bricklink), m]),
  )
  const result: Offer[] = []
  const table = readTable(data.text)
  if (
    !table.has('stock') ||
    !table.has('price') ||
    (data.format === 'element'
      ? !table.has('element_id')
      : !table.has('part') || !table.has('color'))
  )
    throw new Error('Supply stock and price for each elementId or part and color.')
  const seen = new Set<string>()
  for (const { field, line } of table.rows) {
    if (!field('price') && !field('stock')) continue
    const condition = field('condition').toLowerCase() || base.condition
    if (condition !== 'new' && condition !== 'used')
      throw new Error('Use new or used on line ' + line + '.')
    const part = field('part'),
      color = field('color')
    const match =
      data.format === 'element'
        ? byElement.get(field('element_id'))
        : data.format === 'bricklink'
          ? byBL.get(JSON.stringify([part, color]))
          : keys.get(itemKey({ part, color }))
    if (!match)
      throw new Error('No exact match for row ' + line + '. Check the catalog, part and color.')
    if (field('currency') && field('currency') !== currency)
      throw new Error('Use the selected currency in every row.')
    const key = itemKey(match) + condition
    if (seen.has(key)) throw new Error('Duplicate seller stock on line ' + line + '.')
    seen.add(key)
    const stock = numberField(field('stock'), 'available quantity', 1)
    result.push({
      ...base,
      kind: 'loose',
      name: match.part + ' · ' + match.color,
      id: 'EU-' + sellerID(base.seller) + '-' + key,
      price: price(field('price')),
      stock,
      condition,
      items: [{ part: match.part, color: match.color, qty: 1 }],
    })
  }
  if (!result.length) throw new Error('Fill in at least one price and its available stock.')
  return result
}

export function automaticBudget(p: Project) {
  const totals = p.offers
    .filter(
      (o) =>
        o.setNumber &&
        o.setNumber === p.lookup?.setNumber &&
        o.stock &&
        o.price >= (o.minimum || 0) &&
        sameContents(o.items, p.target),
    )
    .map((o) => o.price + shippingDue(o, o.price))
  return totals.length ? Math.min(...totals) : undefined
}

export function removeQuote(p: Project, channel: Market, seller: string) {
  const next = {
    ...p,
    offers: p.offers.filter((o) => !o.quotedAt || o.channel !== channel || o.seller !== seller),
    settings: { ...p.settings },
  }
  if (next.settings.budget === automaticBudget(p)) next.settings.budget = automaticBudget(next)
  return validateProject(next)
}

/** One seller snapshot is replaced as a unit. Names shared across marketplaces
 * cannot contribute two copies of the same physical stock. Never contact a shop. */
export function addQuote(p: Project, q: Quote, at = new Date().toISOString()) {
  if (!p.lookup || p.currency !== 'CZK' || p.lookup.delivery !== 'home')
    throw new Error('Choose a Czech home-delivery lookup first.')
  const { channel, origin, currency, destination, purchase } = q
  if (
    q.confirmed !== true ||
    destination !== 'CZ' ||
    !memberStates.includes(origin) ||
    !markets.includes(channel) ||
    !euCurrencies.some((c) => c === currency) ||
    !['new', 'used'].includes(q.condition)
  )
    throw new Error('Confirm an EU seller, stock and delivery to Czechia including tax and fees.')
  if (
    !purchase ||
    !['whole', 'figure', 'parts'].includes(purchase.kind) ||
    (purchase.kind === 'parts' &&
      !['rebrickable', 'bricklink', 'element'].includes(purchase.format))
  )
    throw new Error('Unsupported purchase type or catalog.')
  const seller = nameField(q.seller, 'seller')
  const sid = sellerID(seller)
  if (
    !sid ||
    p.offers.some((o) => sellerID(o.seller) === sid && (o.channel !== channel || !o.quotedAt))
  )
    throw new Error(
      'This seller already supplies stock through another listing. Avoid counting it twice.',
    )
  const convert = (v: string) => toCZK(money(v), currency, p.lookup?.fixing)
  const price = (v: string) => {
    const amount = convert(v)
    if (!amount) throw new Error('Enter a positive price for each listing.')
    return amount
  }
  const shipping = convert(q.shipping)
  const service = convert(q.service || '0') || undefined
  const minimum = convert(q.minimum || '0') || undefined
  const url = q.url?.trim() ? storeLink(q.url.trim()) : undefined
  if (
    url &&
    !(channel === 'BrickLink'
      ? url.startsWith('https://store.bricklink.com/')
      : new URL(url).hostname.endsWith('.brickowl.com'))
  )
    throw new Error('Use a shop link for the selected marketplace or leave it empty.')
  const base = {
    seller,
    channel,
    origin,
    shipping,
    service,
    minimum,
    url,
    condition: q.condition,
    quotedAt: at,
  }
  const offers = p.offers.filter((o) => sellerID(o.seller) !== sid)
  if (purchase.kind === 'parts') {
    const foreign = currency !== 'CZK'
    const lots = list(p, purchase, base, foreign ? money : price, currency)
    for (const o of lots) {
      if (foreign) {
        o.native = { currency, price: o.price, ...(minimum ? { minimum: money(q.minimum) } : {}) }
        o.price = toCZK(o.price, currency, p.lookup.fixing)
      }
      offers.push(o)
    }
  } else {
    const whole = purchase.kind === 'whole'
    const figure = p.lookup.assemblies?.find((a) => a.number === purchase.number)
    if (whole ? purchase.number !== p.lookup.setNumber : !figure)
      throw new Error('This quote does not match the catalog set or figure.')
    const cents = price(purchase.price)
    if (minimum && money(purchase.price) < money(q.minimum))
      throw new Error('This offer alone does not meet the seller minimum.')
    offers.push({
      ...base,
      kind: 'set',
      id: 'EU-' + sid + '-' + purchase.number,
      name: whole ? p.name : 'Complete figure ' + purchase.number,
      ...(whole
        ? { setNumber: p.lookup.setNumber, inventoryVersion: p.lookup.inventoryVersion }
        : {}),
      items: whole ? p.target.map(({ part, color, qty }) => ({ part, color, qty })) : figure!.items,
      stock: 1,
      price: cents,
    })
  }
  const settings = {
    ...p.settings,
    disabledChannels: p.settings.disabledChannels.filter((s) => s !== channel),
  }
  const next = { ...p, offers, settings }
  if (settings.budget === automaticBudget(p)) {
    settings.budget = automaticBudget(next)
    if (settings.budget !== undefined && settings.includeOriginal === undefined)
      settings.includeOriginal = true
  }
  return validateProject(next)
}
