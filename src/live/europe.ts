import { providers, storeLink } from '../core/lookup.ts'
import type { Fixing, Source, Progress } from '../core/lookup.ts'
import { euCurrencies, toCZK } from '../core/europe.ts'
import { integer, money, numberField, safe } from '../core/project.ts'
import type { SetPrice } from './stores.ts'
import { quoteLife, readText } from './remote.ts'
import type { ReadSource } from './remote.ts'

export function parseFixing(csv: string): Fixing {
  const [issue, header, ...lines] = csv.trim().split(/\r?\n/)
  const date = issue.match(/^(\d{1,2} [A-Z][a-z]{2} \d{4}) #\d+$/)?.[1]
  if (!date || !Number.isFinite(Date.parse(date)) || header !== 'Country|Currency|Amount|Code|Rate')
    throw new Error('Unrecognized CNB rate sheet.')
  const rates: Fixing['rates'] = {}
  for (const line of lines) {
    const [, , amount, code, rate] = line.split('|')
    if (!euCurrencies.some((c) => c === code) || code === 'CZK') continue
    if (!/^\d+\.\d{3}$/.test(rate) || rates[code]) throw new Error('Ambiguous currency fixing.')
    rates[code] = [
      numberField(rate.replace('.', ''), 'rate', 1),
      safe(numberField(amount, 'currency unit', 1) * 1000),
    ]
  }
  if (!rates.EUR) throw new Error('EUR fixing unavailable.')
  return { date, rates }
}

export async function exchange(read: ReadSource) {
  const file = await read('cnb.txt', providers.cnb.url, quoteLife)
  const fixing = parseFixing(await readText(file))
  const [n, d] = fixing.rates.EUR
  const source: Source = {
    provider: 'cnb',
    at: new Date(file.at).toISOString(),
    detail:
      fixing.date +
      ' · €1 = ' +
      (n / d).toFixed(3) +
      ' Kč. Indicative CZK per unit and fee, rounded to hundredths. Check card rates and destination VAT.',
  }
  return { fixing, source }
}

export function bausteinFee(html: string) {
  const fees = new Set<number>()
  for (const [, raw] of html.matchAll(
    /<script\b[^>]*\stype=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi,
  )) {
    for (const node of JSON.parse(raw)['@graph'] || []) {
      if (node['@type'] !== 'ShippingService') continue
      for (const rule of node.shippingConditions || []) {
        const destinations = [rule.shippingDestination].flat()
        if (
          rule.shippingOrigin?.addressCountry !== 'DE' ||
          !destinations.some((d) => d?.addressCountry === 'CZ')
        )
          continue
        const rate = rule.shippingRate
        if (
          rate?.currency !== 'EUR' ||
          rate.value === undefined ||
          rule.orderValue ||
          rule.weight ||
          rate.maxValue
        )
          throw new Error('Unknown German shipping schedule.')
        fees.add(integer(money(String(rate.value)), 'Czech delivery', 1))
      }
    }
  }
  if (fees.size !== 1) throw new Error('Czech delivery unavailable.')
  return [...fees][0]
}

interface Product {
  sku: string
  type: string
  name: string
  permalink: string
  prices?: { price: string; currency_code: string; currency_minor_unit: number }
  is_in_stock: boolean
  is_purchasable: boolean
  is_on_backorder: boolean
  add_to_cart?: { minimum: number; maximum: number; multiple_of: number }
}

export function bausteinPage(products: Product[], fee: number, fixing: Fixing) {
  if (!Array.isArray(products)) throw new Error('Unrecognized set catalog.')
  const sets: SetPrice[] = []
  for (const product of products) {
    const { sku, prices, add_to_cart: limits, permalink } = product
    if (
      product.type !== 'simple' ||
      product.is_in_stock !== true ||
      product.is_purchasable !== true ||
      product.is_on_backorder !== false ||
      !/^LEGO\b/i.test(product.name) ||
      !/^(\d{3,10})$/.test(sku) ||
      !product.name.includes('(' + sku + ')') ||
      prices?.currency_code !== 'EUR' ||
      prices.currency_minor_unit !== 2 ||
      !/^[1-9]\d*$/.test(prices.price) ||
      limits?.minimum !== 1 ||
      limits.multiple_of !== 1 ||
      !Number.isSafeInteger(limits.maximum) ||
      limits.maximum < 1 ||
      !/^https:\/\/bausteinstore\.de\/[a-z0-9_-]+\/$/i.test(permalink)
    )
      continue
    sets.push({
      seller: providers.baustein.name,
      setNumber: sku + '-1',
      origin: 'DE',
      url: storeLink(permalink),
      price: toCZK(numberField(prices.price, 'Price', 1), 'EUR', fixing),
      shipping: toCZK(fee, 'EUR', fixing),
      stock: limits.maximum,
    })
  }
  return sets
}

export async function baustein(read: ReadSource, fixing: Fixing, progress: Progress) {
  const tariffs = await read('baustein-delivery.html', providers.baustein.url, quoteLife)
  const fee = bausteinFee(await readText(tariffs))
  let oldest = tariffs.at
  const results = new Map<string, SetPrice>()
  const url =
    'https://bausteinstore.de/wp-json/wc/store/v1/products?stock_status=instock&per_page=100&_fields=sku,prices,name,permalink,is_purchasable,is_in_stock,is_on_backorder,add_to_cart,type&page='
  for (let page = 1; ; page++) {
    progress('Germany · Baustein Store · page ' + page)
    const file = await read('baustein-' + page + '.json', url + page, quoteLife)
    const data = JSON.parse(await readText(file))
    const size = results.size
    oldest = Math.min(oldest, file.at)
    for (const set of bausteinPage(data, fee, fixing)) results.set(set.setNumber, set)
    if (data.length < 100) break
    if (results.size === size) throw new Error('Repeated or unrecognized set list.')
  }
  if (!results.size) throw new Error('No confirmed stock.')
  const source: Source = {
    provider: 'baustein',
    at: new Date(oldest).toISOString(),
    detail:
      'Germany · ' +
      results.size +
      ' sets. Delivery to Czechia €' +
      (fee / 100).toFixed(2) +
      ' per order. Published EUR prices converted at the CNB rate. Confirm VAT and availability.',
  }
  return { source, sets: [...results.values()] }
}
