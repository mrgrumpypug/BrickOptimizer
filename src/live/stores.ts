import { createHash } from 'node:crypto'
import { money, integer, numberField } from '../core/project.ts'
import type { Item, Offer } from '../core/project.ts'
import { looseTerms, providers, storeLink } from '../core/lookup.ts'
import type { Delivery, Source, Progress, Crosswalk } from '../core/lookup.ts'
import { day, quoteLife, readText } from './remote.ts'
import type { ReadSource } from './remote.ts'

export type SetPrice = Pick<
  Offer,
  'price' | 'stock' | 'shipping' | 'threshold' | 'reducedShipping' | 'url' | 'seller' | 'origin'
> & { setNumber: string }
type Shop = 'legenio' | 'sparkys'
const clean = (s: string) =>
  s
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replaceAll('&nbsp;', ' ')
    .replaceAll('&aacute;', 'á')
const stamp = (time: number) => new Date(time).toISOString()
const price = (x: unknown) => {
  if (typeof x !== 'number' || !(x > 0)) throw new Error('Invalid item price.')
  return money(String(x))
}

/** A carrier and its free-delivery threshold must refer to the same tariff.
 * The Czech table says "above", so an order at the boundary still pays. */
export function legenioRates(html: string, pickup: boolean) {
  const page = clean(html.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ')
  const table = page.match(/CENA DO (\d+) Kč CENA NAD (\d+) Kč (.{1,650}?)OSOBNÍ ODBĚR/i)
  const fee = table?.[3].match(
    pickup ? /BALÍKOVNA (\d+) Kč ZDARMA/i : /BALÍKOVNA NA ADRESU (\d+) Kč ZDARMA/i,
  )
  if (!table || table[1] !== table[2] || !fee)
    throw new Error('Could not confirm domestic delivery rates.')
  return { shipping: money(fee[1]), threshold: money(table[2]) + 1 }
}

export function legenioPage(html: string, rates: ReturnType<typeof legenioRates>) {
  const page = Array.from(
    html.matchAll(/<script\b[^>]*type=['"]application\/ld\+json['"][^>]*>([\s\S]*?)<\/script>/gi),
    (m) => JSON.parse(m[1]),
  ).find((x) => x['@type'] === 'ItemList')
  if (!Array.isArray(page?.itemListElement)) throw new Error('Missing product list.')
  const stock = new Map<string, number>()
  for (const card of html.split('data-clipboard="').slice(1)) {
    const sku = card.split('"', 1)[0].toLowerCase()
    const label = clean(card.split('class="AddToCartView', 1)[0]).match(
      /aria-label="Dostupnost: Skladem ihned (?:více než )?(\d+) ks/,
    )
    // For "more than N", keep only N confirmed on hand. Ignore external warehouses.
    if (label) stock.set(sku, numberField(label[1], 'set stock'))
  }
  const sets: SetPrice[] = []
  for (const { item } of page.itemListElement) {
    const code = /^lego(\d{3,10})$/i.exec(item?.sku)
    const quote = item?.offers
    if (
      !code ||
      item?.itemCondition !== 'https://schema.org/NewCondition' ||
      quote?.availability !== 'https://schema.org/InStock' ||
      quote?.priceCurrency !== 'CZK' ||
      !item?.name?.includes(code[1]) ||
      quote?.eligibleQuantity?.value !== 1
    )
      continue
    const available = stock.get(code[0].toLowerCase())
    if (!available) continue
    const url = new URL(quote.url)
    if (url.origin !== 'https://www.legenio.cz' || !url.pathname.includes(code[1])) continue
    sets.push({
      seller: providers.legenio.name,
      setNumber: code[1] + '-1',
      price: price(quote.price),
      stock: available,
      url: storeLink(url.origin + url.pathname),
      ...rates,
    })
  }
  const offsets = Array.from(html.matchAll(/href="\/lego\/\?f=(\d+)"/g), (m) => Number(m[1]))
  return { sets, pages: 1 + Math.max(0, ...offsets) / 30 }
}

/** Sparkys lists a public pickup rate. Exclude courier quotes that require checkout. */
export function sparkysPickup(html: string) {
  const page = clean(html.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ')
  return /Doprava zdarma při odběru na prodejnách/i.test(page)
}

export function sparkysPage(html: string) {
  const source = Array.from(
    html.matchAll(/<script\b[^>]*type="application\/json"[^>]*>([\s\S]*?)<\/script>/gi),
    (m) => m[1],
  ).find((s) => s.includes('"products_view"'))
  const list = source && JSON.parse(source)
  if (
    list?.event !== 'products_view' ||
    list?.product_list_id !== 'catalog' ||
    !Array.isArray(list.products)
  )
    throw new Error('Missing product list.')
  const links = new Map(
    Array.from(html.matchAll(/<a href="(\/[a-z0-9-]+\/)"[^>]*js-product-id-(\d+)\b/gi), (m) => [
      m[2],
      m[1],
    ]),
  )
  const sets: SetPrice[] = []
  for (const p of list.products) {
    const code = /^5122-(\d{3,10})$/.exec(p?.code)
    if (
      !code ||
      p.stock_name !== 'in_stock' ||
      !p.stock_cnt ||
      p.is_gift ||
      p.type !== 'standard' ||
      !p.name?.includes(code[1])
    )
      continue
    const link = links.get(String(p.id))
    if (!link || !link.includes(code[1])) continue
    sets.push({
      seller: providers.sparkys.name,
      setNumber: code[1] + '-1',
      stock: integer(p.stock_cnt, 'store stock', 1),
      price: price(p.price_with_vat),
      shipping: 0,
      url: storeLink('https://www.sparkys.cz' + link),
    })
  }
  const pages = Math.max(
    1,
    ...Array.from(html.matchAll(/href="\/lego\/\?page=(\d+)/g), (m) => Number(m[1])),
  )
  return { sets, pages }
}

export async function retail(shop: Shop, delivery: Delivery, read: ReadSource, progress: Progress) {
  const { name, url } = providers[shop]
  const pickup = delivery === 'pickup'
  if (delivery === 'inventory' || (!pickup && shop === 'sparkys'))
    throw new Error('Unavailable for this delivery method.')
  progress('Checking ' + name + ' delivery')
  const deliveryFile = await read(shop + '-delivery.html', url, quoteLife)
  let oldest = deliveryFile.at
  const ratesPage = await readText(deliveryFile)
  const rates = shop === 'legenio' ? legenioRates(ratesPage, pickup) : undefined
  if (shop === 'sparkys' && !sparkysPickup(ratesPage))
    throw new Error('Could not confirm pickup terms.')
  const quotes = new Map<string, SetPrice>()
  const origin = new URL(url).origin + '/lego/'
  let pages = 1
  for (let page = 1; page <= pages; page++) {
    progress(name + ' · checking set prices, page ' + page + (page === 1 ? '' : ' of ' + pages))
    const path = page === 1 ? '' : shop === 'legenio' ? '?f=' + (page - 1) * 30 : '?page=' + page
    const file = await read(shop + '-' + page + '.html', origin + path, quoteLife)
    oldest = Math.min(file.at, oldest)
    const html = await readText(file)
    const parsed = rates ? legenioPage(html, rates) : sparkysPage(html)
    if (page === 1) {
      pages = parsed.pages
      if (!Number.isInteger(pages) || pages < 1 || pages > 200)
        throw new Error('Invalid catalog pagination.')
    }
    for (const q of parsed.sets) {
      // Unstable pagination can repeat a listing. Never multiply its stock.
      const prior = quotes.get(q.setNumber)
      if (!prior || q.price < prior.price) quotes.set(q.setNumber, q)
      else if (q.price === prior.price) prior.stock = Math.min(prior.stock, q.stock)
    }
  }
  if (!quotes.size) throw new Error('No confirmed in-stock prices.')
  const carrier = rates
    ? 'Balíkovna ' +
      (pickup ? 'pickup' : 'home') +
      ' ' +
      rates.shipping / 100 +
      ' Kč, free above ' +
      (rates.threshold - 1) / 100 +
      ' Kč'
    : 'Free store pickup only'
  const source: Source = {
    provider: shop,
    at: stamp(oldest),
    detail: quotes.size + ' set prices. ' + carrier + '.',
  }
  return { sets: [...quotes.values()], source }
}

export function czechRates(html: string, pickup: boolean) {
  const page = clean(html.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ')
  const table = page.match(
    /Dopravce \/ Platba Česká republika Slovensko Objednávka do (\d+) Kč \(včetně\) Objednávka nad (\d+) Kč .{1,100}?PPL předem (\d+) Kč (\d+) Kč .{1,200}?PPL Parcelshop předem (\d+) Kč ZDARMA/i,
  )
  if (!table || Number(table[1]) + 1 !== Number(table[2]))
    throw new Error('Could not confirm domestic delivery rates.')
  return {
    threshold: money(table[2]) + 1,
    shipping: money(pickup ? table[5] : table[3]),
    reducedShipping: pickup ? 0 : money(table[4]),
  }
}

export function czechPage(html: string, rates: ReturnType<typeof czechRates>) {
  const pages = Math.max(
    1,
    ...Array.from(
      html.matchAll(
        /href="https:\/\/eshop\.czechrepubrick\.cz\/vsechny-kategorie\/[a-z0-9-]+\/\?page=(\d+)"/gi,
      ),
      (m) => Number(m[1]),
    ),
  )
  const sets: SetPrice[] = []
  for (const [card] of html.matchAll(
    /<article\b[^>]*data-id-product=[^>]+>[\s\S]*?<\/article>/gi,
  )) {
    const link = card.match(
      /href="(https:\/\/eshop\.czechrepubrick\.cz\/[a-z0-9-]+\/(\d{3,10})\/[a-z0-9-]+\.html)"/i,
    )
    const shown = clean(card).match(
      /<span class="price" aria-label="Cena">\s*([\d\s]+)\s*Kč\s*<\/span>/,
    )
    const button = card.match(/<button[^>]*data-button-action="add-to-cart"[^>]*>/i)
    if (!link || !shown || !button || /\bdisabled\b/i.test(button[0])) continue
    // "All products in stock" and an active listing confirm one copy, not a bulk quantity.
    sets.push({
      seller: providers.repubrick.name,
      setNumber: link[2] + '-1',
      price: money(shown[1].replace(/\s/g, '')),
      stock: 1,
      url: storeLink(link[1]),
      ...rates,
    })
  }
  return { pages, sets }
}

/** Supplement the all-set retailer with the active theme's category, including older stock. */
export async function repubrick(
  family: string[],
  delivery: Delivery,
  read: ReadSource,
  progress: Progress,
) {
  const origin = 'https://eshop.czechrepubrick.cz/vsechny-kategorie/'
  const index = await read('cr-index.html', origin, quoteLife)
  const categories = new Set(
    Array.from(
      (await readText(index)).matchAll(
        /href="(?:https:\/\/eshop\.czechrepubrick\.cz)?\/vsechny-kategorie\/(lego-[a-z0-9-]+)\/"/g,
      ),
      (x) => x[1],
    ),
  )
  const slug = family
    .map(
      (name) =>
        'lego-' +
        name
          .normalize('NFKD')
          .toLowerCase()
          .replace(/^lego /, '')
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/-$/, ''),
    )
    .reverse()
    .find((s) => categories.has(s))
  if (!slug) return
  const pickup = delivery === 'pickup'
  const pageFile = async (page: number) => {
    const path = origin + slug + '/' + (page === 1 ? '' : '?page=' + page)
    const file = await read('cr-' + slug + '-' + page + '.html', path, quoteLife)
    return { html: await readText(file), at: file.at }
  }
  progress(providers.repubrick.name + ' · checking themed sets and delivery')
  const [rateFile, first] = await Promise.all([
    read('cr-delivery.html', providers.repubrick.url, quoteLife),
    pageFile(1),
  ])
  const rates = czechRates(await readText(rateFile), pickup)
  const offers = new Map<string, SetPrice>()
  let oldest = rateFile.at
  const add = (file: typeof first) => {
    oldest = Math.min(oldest, file.at)
    const result = czechPage(file.html, rates)
    for (const q of result.sets) if (q.price > 0) offers.set(q.setNumber, q)
    return result.pages
  }
  const pages = add(first)
  if (!Number.isInteger(pages) || pages < 1 || pages > 200)
    throw new Error('Invalid category pagination.')
  // The host can take many seconds to respond. Keep two rate-spaced reads
  // in flight, committing the results in page order for reproducible stock.
  for (let page = 2; page <= pages; page += 2) {
    const index = page < pages ? [page, page + 1] : [page]
    progress(
      providers.repubrick.name + ' · comparing themed sets, ' + index.join('–') + ' of ' + pages,
    )
    for (const result of await Promise.all(index.map(pageFile))) add(result)
  }
  if (!offers.size) throw new Error('No confirmed prices in the category.')
  const source: Source = {
    provider: 'repubrick',
    at: stamp(oldest),
    detail:
      offers.size +
      ' themed listings, one copy each. ' +
      (pickup ? 'PPL pickup ' : 'PPL home ') +
      rates.shipping / 100 +
      ' Kč, then ' +
      rates.reducedShipping / 100 +
      ' Kč above ' +
      (rates.threshold - 1) / 100 +
      ' Kč with prepayment.',
  }
  return { sets: [...offers.values()], source }
}

/** A comparison site can advertise "shipping from" or omit checkout fees.
 * Report these as leads only. Never pass them to the optimizer as offers. */
export function marketReference(html: string, url: string, at: number): Source | undefined {
  const product = Array.from(
    html.matchAll(/<script\b[^>]*type=['"]application\/ld\+json['"][^>]*>([\s\S]*?)<\/script>/gi),
    (m) => JSON.parse(m[1]),
  ).find((x) => x['@type'] === 'Product')
  const rows = product?.offers?.offers
  if (product?.offers?.url !== url || !Array.isArray(rows)) return
  const offers = rows
    .filter(
      (o) =>
        o?.priceCurrency === 'CZK' &&
        o?.availability === 'https://schema.org/InStock' &&
        o?.itemCondition === 'https://schema.org/NewCondition' &&
        typeof o.price === 'number' &&
        o.price > 0 &&
        typeof o.seller?.name === 'string' &&
        /^[\p{L}\d ._-]+$/u.test(o.seller.name),
    )
    .sort((a, b) => a.price - b.price)
  if (!offers.length) return
  const lowest = offers[0]
  return {
    provider: 'brickuj',
    url: storeLink(url),
    at: stamp(at),
    detail:
      offers.length +
      ' advertised prices from ' +
      lowest.price.toLocaleString('en-US') +
      ' Kč at ' +
      lowest.seller.name +
      '. Delivery and fees unverified. Excluded from the plan.',
  }
}

export async function priceWatch(set: string, family: string[], read: ReadSource) {
  if (!set.endsWith('-1')) return
  const root = providers.brickuj.url
  const map = await readText(await read('brickuj-map.xml', root + 'sitemap.xml', day))
  const theme = family
    .map((name) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-'))
    .reverse()
    .find((slug) => map.includes('<loc>' + root + 'sitemap-' + slug + '.xml</loc>'))
  if (!theme) return
  const urls = await readText(
    await read('brickuj-' + theme + '.xml', root + 'sitemap-' + theme + '.xml', day),
  )
  const prefix = root + set.slice(0, -2) + '-'
  const url = Array.from(
    urls.matchAll(/<loc>(https:\/\/brickuj\.cz\/lego\/\d+-[a-z0-9-]+\/)<\/loc>/g),
    (x) => x[1],
  ).find((href) => href.startsWith(prefix))
  if (!url) return
  const page = await read('brickuj-' + set + '.html', storeLink(url), quoteLife)
  return marketReference(await readText(page), url, page.at)
}

type Lot = [id: number, stock: number, price: number, used: number]
type CheckedRow = { d: string; b: number; q: number; l: Lot[] }

/** The seller accepts a Rebrickable CSV as ordered rows. It returns converted
 * BrickLink IDs. Only the exact lots in "l" are quotes, never the suggestions.
 * Refuse a conversion if rows are dropped, merged, reordered in quantity,
 * or the same physical lot is returned for multiple variants. */
export function looseQuotes(payload: unknown, target: Item[], pickup: boolean) {
  const response = payload as { rows: CheckedRow[]; vynechano: number }
  if (
    !Array.isArray(response?.rows) ||
    response.vynechano !== 0 ||
    response.rows.length !== target.length
  )
    throw new Error('The store could not match the entire list in order.')
  const counts = new Map<number, number>()
  const colors = new Map<string, number>()
  for (const [i, row] of response.rows.entries()) {
    const item = target[i]
    if (
      row.q !== item.qty ||
      !Array.isArray(row.l) ||
      typeof row.d !== 'string' ||
      (colors.has(item.color) && colors.get(item.color) !== row.b)
    )
      throw new Error('Store identifiers could not be matched reliably.')
    colors.set(item.color, integer(row.b, 'store color'))
    for (const [id] of row.l) counts.set(id, (counts.get(id) || 0) + 1)
  }
  const offers: Offer[] = []
  const mappings: Crosswalk[] = []
  const ids = new Map<string, number>()
  for (const row of response.rows) {
    const id = JSON.stringify([row.d.toLowerCase(), row.b])
    ids.set(id, (ids.get(id) || 0) + 1)
  }
  const name = providers.kockar.name
  let skipped = 0
  for (const [i, row] of response.rows.entries()) {
    const { part, color } = target[i]
    if (!/^[a-z0-9._-]+$/i.test(row.d)) {
      skipped++
      continue
    }
    // Unsold, untranslated Rebrickable tokens may be echoed verbatim by
    // the checker. A confirmed match, or an explicit conversion, is required.
    if (
      (row.b === 0) === (color === '9999') &&
      ids.get(JSON.stringify([row.d.toLowerCase(), row.b])) === 1 &&
      (row.d !== part || (row.l.length && row.l.some(([id]) => counts.get(id) === 1)))
    ) {
      mappings.push({ part, color, bricklink: [row.d, String(row.b)] })
    }
    for (const [id, stock, unit, used] of row.l) {
      if (counts.get(id) !== 1 || (row.b === 0) !== (color === '9999')) {
        skipped++
        continue
      }
      if (![0, 1].includes(used)) throw new Error('Unknown lot condition.')
      offers.push({
        id: 'K-' + integer(id, 'lot number', 1),
        name: 'BL ' + row.d + ' / ' + row.b + ' · ' + (used ? 'Used' : 'New'),
        condition: used ? 'used' : 'new',
        kind: 'loose',
        seller: name,
        channel: name,
        stock: integer(stock, 'lot stock', 1),
        price: price(unit),
        minimum: looseTerms.minimum,
        shipping: pickup ? looseTerms.pickup : looseTerms.home,
        items: [{ part, color, qty: 1 }],
      })
    }
  }
  if (!offers.length) throw new Error('No matching exact lots in stock.')
  return { offers, skipped, mappings }
}

export async function looseStore(publicBill: Item[], delivery: Delivery, read: ReadSource) {
  // Constructed exclusively from the requested public set, never an edited project.
  const body = JSON.stringify({
    format: 'rb',
    polozky: publicBill.map(({ part, color, qty }) => ['P', part, color, qty, '']),
  })
  const key = createHash('sha256').update(body).digest('hex')
  const file = await read(
    'loose-' + key + '.json',
    'https://www.kockarczbricks.cz/doplnit/api/seznam',
    quoteLife,
    body,
  )
  const { offers, skipped, mappings } = looseQuotes(
    JSON.parse(await readText(file)),
    publicBill,
    delivery === 'pickup',
  )
  const source: Source = {
    provider: 'kockar',
    at: stamp(file.at),
    detail:
      offers.length +
      ' lots. Configured minimum ' +
      looseTerms.minimum / 100 +
      ' Kč. Balíkovna ' +
      (delivery === 'pickup'
        ? 'pickup ' + looseTerms.pickup / 100
        : 'home ' + looseTerms.home / 100) +
      ' Kč for one parcel up to ' +
      looseTerms.maxGrams / 1000 +
      ' kg. Confirm rates and packed weight.',
  }
  return { offers, skipped, source, mappings }
}
