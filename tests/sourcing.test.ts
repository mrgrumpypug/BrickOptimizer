import assert from 'node:assert/strict'
import { test } from 'node:test'
import init from 'highs'
import {
  activeBill,
  count,
  defaults,
  money,
  shippingDue,
  validateProject,
} from '../src/core/project.ts'
import type { Offer, Project, Item } from '../src/core/project.ts'
import { applyLookup, pack, unpack } from '../src/core/workspace.ts'
import { compare, optimize } from '../src/core/plan.ts'
import { memberStates, toCZK } from '../src/core/europe.ts'
import { storeLink } from '../src/core/lookup.ts'
import { parseList, publicList } from '../src/live/guest.ts'
import { matchList, partsTariff } from '../src/live/parts-shop.ts'
import { bausteinFee, bausteinPage, parseFixing } from '../src/live/europe.ts'
import { elementIndex, pickPage, pickQuotes, pickRates } from '../src/live/pick.ts'
import { setEstimate, readBasket } from '../src/formats/estimates.ts'
import { addQuote, batches, sourcing, removeQuote } from '../src/formats/sourcing.ts'
import type { Quote } from '../src/formats/sourcing.ts'
import { offersCSV, parseOffers } from '../src/formats/tables.ts'
import { purchaseCSV } from '../src/formats/report.ts'

const highs = await init()
const item = (part: string, qty = 1, color = '0'): Item => ({ part, color, qty })
const stamp = '2026-01-03T10:22:00Z'
const sheet =
  '03 Jan 2026 #1\nCountry|Currency|Amount|Code|Rate\nSample|euro|1|EUR|25.050\nSample|forint|100|HUF|6.000\n'
const fixing = parseFixing(sheet)
const base: Project = {
  version: 1,
  name: 'Test',
  currency: 'CZK',
  catalog: 'rebrickable',
  target: [item('x', 2), item('y')],
  owned: [],
  offers: [],
  settings: defaults(),
  lookup: {
    setNumber: '10000-1',
    inventoryVersion: 1,
    versions: [1],
    delivery: 'home',
    declared: 3,
    spares: 2,
    figures: 1,
    scanned: 0,
    names: {},
    colors: {},
    warnings: [],
    sources: [],
    fixing,
    assemblies: [{ number: 'fig-1', qty: 1, items: [item('x')] }],
    mappings: [
      { part: 'x', color: '0', element: '101', bricklink: ['other', '11'] },
      { part: 'y', color: '0', element: '102' },
    ],
  },
}
const lot = (part: string, price: number, extra: Partial<Offer> = {}): Offer => ({
  id: part,
  name: part,
  kind: 'loose',
  seller: 'One',
  channel: 'Pick a Brick',
  stock: 1,
  price,
  condition: 'new',
  shipping: 100,
  threshold: 500,
  service: 70,
  waiveServiceAt: 200,
  maxLines: 2,
  elementId: String(1 + part.charCodeAt(0)),
  items: [item(part)],
  ...extra,
})
const quote: Quote = {
  channel: 'BrickLink',
  seller: 'European bricks',
  origin: 'PL',
  destination: 'CZ',
  currency: 'CZK',
  shipping: '5.00',
  service: '1.00',
  minimum: '',
  condition: 'new',
  confirmed: true,
  purchase: { kind: 'whole', number: '10000-1', price: '12.00' },
}

test('re-evaluates service independently from delivery and keeps both at the integer boundaries', () => {
  const a = lot('a', 1)
  assert.deepEqual(
    [199, 200, 499, 500].map((subtotal) => shippingDue(a, subtotal)),
    [170, 100, 100, 0],
  )
  const p = { ...base, offers: [lot('x', 50, { stock: 2 }), lot('y', 10)] }
  const plan = optimize(highs, p)
  assert.equal(plan.shipping, 170)
  assert.equal(plan.orders[0].service, 70)
  assert.equal(plan.total, 280)
  assert.match(purchaseCSV(p, plan), /service_in_shipping/)
  assert.deepEqual(
    parseOffers(offersCSV(p.offers, p.catalog, p.currency), p.catalog, p.currency),
    p.offers,
  )
  assert.throws(
    () => validateProject({ ...p, offers: [p.offers[0], { ...p.offers[1], maxLines: 1 }] }),
    /one shipping fee/,
  )
  assert.throws(
    () => validateProject({ ...p, offers: [{ ...a, minimum: 10 }] }),
    /without a minimum/,
  )
})

test('a tighter surplus check still permits an extra unit when that is the proven cheaper choice', () => {
  const part = lot('a', 100, {
    stock: 3,
    shipping: 150,
    threshold: 200,
    service: undefined,
    waiveServiceAt: undefined,
  })
  const supply = { ...base, lookup: undefined, target: [item('a')], offers: [part] }
  const cheapest = optimize(highs, supply)
  assert.equal(cheapest.total, 200)
  assert.equal(cheapest.covered, 1)
  assert.equal(cheapest.shipping, 0)
  assert.deepEqual(cheapest.leftovers, [item('a')])
  const equalPrice = optimize(highs, { ...supply, offers: [{ ...part, shipping: 100 }] })
  assert.equal(equalPrice.total, 200)
  assert.equal(equalPrice.shipping, 100)
  assert.deepEqual(equalPrice.leftovers, [])
})

test('a loose-only optimum has the same price and coverage without assuming the same stock ceiling', () => {
  const p = {
    ...base,
    offers: [
      lot('x', 100, { stock: 2 }),
      {
        ...lot('y', 1000),
        kind: 'set' as const,
        elementId: undefined,
        maxLines: undefined,
        seller: 'Kits',
        channel: 'Boxes',
      },
    ],
    settings: { ...defaults(), budget: 300 },
  }
  const result = compare(highs, p)
  assert.equal(result.plan.maxAvailable, 3)
  assert.deepEqual(result.looseOnly, { required: 3, covered: 2, missing: 1, total: 300 })
  const loose = optimize(highs, { ...p, settings: { ...p.settings, useSets: false } })
  assert.equal(loose.maxAvailable, 2)
  assert.deepEqual(loose.stockShortfall, [item('y')])
})

test('a line cap can make a different store beat the relaxed single-cart price', () => {
  const items = ['a', 'b', 'c'].map((x) => item(x))
  const p = {
    ...base,
    lookup: undefined,
    target: items,
    offers: [
      ...items.map((t) => lot(t.part, 100)),
      lot('d', 140, {
        items: [item('c')],
        shipping: 0,
        service: undefined,
        waiveServiceAt: undefined,
        threshold: undefined,
        maxLines: undefined,
        seller: 'Two',
        channel: 'B',
      }),
    ],
  }
  const plan = optimize(highs, p)
  assert.equal(plan.total, 440)
  assert.equal(plan.covered, 3)
  assert.equal(plan.orders.length, 2)
  assert.equal(plan.orders.find((o) => o.seller === 'Two')!.subtotal, 140)
  const pick = optimize(highs, { ...p, offers: p.offers.slice(0, 3) })
  assert.equal(pick.total, 570)
  assert.equal(pick.shipping, 270)
  const limited = optimize(highs, { ...p, settings: { ...p.settings, budget: 439 } })
  assert.equal(limited.covered, 2)
  assert.equal(limited.maxAvailable, 3)
  assert.equal(limited.total, 300)
})

test('200 distinct types per order, unique stock, free delivery on each verified basket', () => {
  const parts = Array.from({ length: 401 }, (_, i) => 'tile' + i)
  const p = {
    ...base,
    lookup: undefined,
    target: parts.map((x) => item(x)),
    offers: parts.map((x, i) =>
      lot(x, 4000, { elementId: String(5000 + i), maxLines: 200, threshold: 140000 }),
    ),
  }
  const plan = optimize(highs, p)
  assert.equal(plan.total, 401 * 4000)
  assert.equal(plan.shipping, 0)
  const files = batches(plan)
  assert.equal(files.length, 3)
  assert.ok(files.every((f) => f.lines <= 200 && f.data.startsWith('elementId,quantity\r\n')))
  assert.equal(new Set(files.flatMap((f) => f.data.trim().split('\r\n').slice(1))).size, 401)
})

test('capped baskets match exhaustive assignment on small instances including budget and order fees', () => {
  // Enumerate each single-stock listing's source (skip, slot one, slot two,
  // or competitor). No reference to the planner or its packing algorithm.
  for (let trial = 0; trial < 28; trial++) {
    const parts = ['a', 'b', 'c', 'd']
    const amounts = parts.map((_, i) => 10 + (((trial + 3) * (i + 5) * 17) % 380))
    const budget = trial % 3 ? undefined : 240 + trial * 19
    let best = [-1, Infinity]
    for (let n = 0; n < 256; n++) {
      const orders = [0, 0],
        lines = [0, 0]
      let price = 0,
        covered = 0
      for (let i = 0; i < 4; i++) {
        const opt = (n >> (2 * i)) & 3
        if (!opt) continue
        covered++
        if (opt === 3) price += amounts[i] + 60
        else {
          orders[opt - 1] += amounts[i]
          lines[opt - 1]++
        }
      }
      if (lines.some((x) => x > 2)) continue
      for (const sum of orders) if (sum) price += sum + (sum < 200 ? 70 : 0) + (sum < 500 ? 100 : 0)
      if (budget !== undefined && price > budget) continue
      if (covered > best[0] || (covered === best[0] && price < best[1])) best = [covered, price]
    }
    const p = {
      ...base,
      lookup: undefined,
      target: parts.map((x) => item(x)),
      settings: { ...defaults(), budget },
      offers: parts.flatMap((x, i) => [
        lot(x, amounts[i]),
        lot(x, amounts[i] + 60, {
          id: 'b-' + x,
          channel: 'B',
          shipping: 0,
          service: undefined,
          waiveServiceAt: undefined,
          threshold: undefined,
          maxLines: undefined,
        }),
      ]),
    }
    const out = optimize(highs, p)
    assert.deepEqual([out.covered, out.total], best, 'trial ' + trial)
  }
})

test('display price basket ignores personal spending limits and already owned stock', () => {
  const p = {
    ...base,
    owned: [item('x', 2)],
    offers: [lot('x', 200, { stock: 2 }), lot('y', 10)],
    settings: { ...defaults(), budget: 0 },
  }
  const c = compare(highs, p)
  assert.equal(c.plan.total, 0)
  assert.equal(c.plan.covered, 2)
  assert.deepEqual(c.pick, {
    covered: 3,
    required: 3,
    total: 510,
    missing: 0,
    shipping: 100,
    orders: 1,
  })
})

test('over-budget sets cannot hide unpriced stock or inflate coverage under the ceiling', () => {
  const p = {
    ...base,
    offers: [
      lot('x', 10, { stock: 2 }),
      {
        ...lot('y', 1000, {
          kind: 'set',
          items: [item('y')],
          seller: 'Store',
          channel: 'Boxes',
          maxLines: undefined,
          elementId: undefined,
        }),
      },
    ],
    settings: { ...defaults(), budget: 200 },
  }
  const plan = optimize(highs, p)
  assert.equal(plan.covered, 2)
  assert.equal(plan.total, 190)
  assert.equal(plan.maxAvailable, 3)
  assert.deepEqual(plan.stockShortfall, [])
  const stock = optimize(highs, { ...p, offers: p.offers.slice(0, 1) })
  assert.equal(stock.maxAvailable, 2)
  assert.deepEqual(stock.stockShortfall, [item('y')])
  const withMinimum = optimize(highs, {
    ...p,
    offers: [p.offers[0], { ...p.offers[1], minimum: 1001 }],
  })
  assert.equal(withMinimum.maxAvailable, 2)
  assert.deepEqual(withMinimum.stockShortfall, [item('y')])
  const competitive = optimize(highs, {
    ...p,
    offers: [
      ...p.offers,
      { ...p.offers[1], id: 'cheap', seller: 'Other', price: 5, items: [item('x', 2)] },
    ],
  })
  assert.equal(competitive.total, 175)
  assert.equal(competitive.maxAvailable, 3)
  assert.equal(competitive.orders[0].seller, 'Other')
})

test('element matches require a unique catalog entry, exact color, Czech price, live status and order limit', () => {
  const index = elementIndex(
    'element_id,part_num,color_id\n10,x,0\n11,x,0\n12,y,0\n12,x,1\n13,x,1\n14,y,0',
    base.target,
  )
  assert.equal(index.exact.has('12'), false)
  assert.equal(index.exact.has('13'), false)
  const row = {
    id: '10',
    availability: 'AVAILABLE',
    deliveryChannel: 'pab',
    price: { centAmount: 239, currencyCode: 'CZK' },
    maxOrderQuantity: 1,
  }
  const rates = pickRates(
    '<p>Orders up to 1,200 Kč have a delivery cost of 75 Kč.</p><li>Orders of 1,200 Kč or more are delivered free.</li> We charge a service fee of 90 Kč for Pick a Brick. Once you reach a minimum amount of 250 Kč, the service fee will be removed.',
  )
  assert.deepEqual(rates, {
    shipping: 7500,
    threshold: 120000,
    service: 9000,
    waiveServiceAt: 25000,
    maxLines: 200,
  })
  assert.throws(() => pickRates('<p>Delivery 0</p>'))
  const matches = pickQuotes(
    [
      row,
      { ...row, id: '11', availability: 'OUT_OF_STOCK' },
      { ...row, id: '12' },
      { ...row, id: '13' },
      { ...row, id: '14', price: { ...row.price, currencyCode: 'EUR' } },
    ],
    index,
    rates,
  )
  assert.deepEqual(
    matches.map((o) => [o.elementId, o.stock, o.price]),
    [['10', 1, 239]],
  )
  assert.equal([...index.mapped.values()][0].element, '10')
  assert.throws(() => pickQuotes([row, row], index, rates), /Repeated/)
  const data = {
    ROOT_QUERY: {
      'searchElements({})': {
        set: { __ref: 'SetMetadata:123' },
        results: [{ __ref: 'SearchResultElement:10' }],
        count: 1,
        total: 1,
      },
    },
    'SetMetadata:123': { type: 'SET', id: '123', pieces: 77 },
    'SearchResultElement:10': row,
    'SearchResultElement:14': { ...row, id: '14' },
  }
  const page =
    '<script id="__NEXT_DATA__" type="application/json">' +
    JSON.stringify({ props: { pageProps: { __APOLLO_STATE__: data } } }) +
    '</script>'
  assert.deepEqual(pickPage(page, '123'), { pieces: 77, rows: [row], total: 1 })
  assert.throws(() => pickPage(page, '124'))
  assert.throws(() => pickPage('<html/>', '123'))
})

test('German inventory import verifies the part, color, quantity, VAT, stock and price before using a line', async () => {
  const ship =
    '<b>Shipping - Europe (Zone 2)</b> €19.95 Austria, Czechia. Minimum order value €14.70. Smaller orders are possible; for them we add a €2.50 small-order surcharge to the shipping costs. All prices include 19 % VAT.'
  const fees = partsTariff(ship)
  assert.deepEqual(fees, { shipping: 1995, service: 250, waiveServiceAt: 1470 })
  assert.throws(() => partsTariff(ship.replace('Czechia', 'Shipping - Europe (Zone 3) Czechia')))
  const line = (i: number, id: string, qty: number) =>
    '<tr class="wl-row wl-ok" data-st="ok"><input name="sel" value="' +
    i +
    '" checked data-sum="' +
    (qty * 0.25).toFixed(2) +
    '" data-n="' +
    qty +
    '"><a href="/en/p/' +
    id +
    '?c=11"></a><span class="no-col"><i></i>Black</span><span class="pm-c">Used, good</span><td class="wl-num" data-l="Gewünscht">' +
    qty +
    '</td><span>1,123 in stock</span><span>€0.25 / piece</span></tr>'
  const mock =
    'We recognised a Rebrickable list. Prices incl. 19 % VAT, plus shipping.' +
    line(0, 'other', 2) +
    line(1, 'y', 1)
  const p = {
    ...base,
    lookup: { ...base.lookup!, colors: { '0': ['Black', '#000000'] as [string, string] } },
  }
  const check = (s: string) => matchList(parseList(s), p.target, p.lookup, fees, fixing)
  const a = check(mock)
  assert.equal(a.offers.length, 2)
  assert.equal(a.offers[0].stock, 1123)
  assert.equal(a.offers[0].condition, 'used')
  assert.deepEqual(a.mappings, [{ part: 'y', color: '0', bricklink: ['y', '11'] }])
  assert.equal(check(mock.replace('p/other', 'p/other2')).offers.length, 1)
  assert.equal(check(mock.replace('p/y?c=11', 'p/y?c=3')).offers.length, 1)
  assert.equal(check(mock.replace('p/y?c=11', 'p/other?c=11')).offers.length, 0)
  assert.equal(check(mock.replace('data-sum="0.50"', 'data-sum="0.49"')).offers.length, 1)
  assert.throws(() => check(mock.replace('19 % VAT', 'excluding tax')))
  assert.throws(() => check(mock + line(2, 'z', 1)))
  await assert.rejects(
    publicList('name,personal,content', new AbortController().signal, 'test'),
    /Unsupported public/,
  )
  const offers = validateProject({ ...p, offers: a.offers }).offers
  assert.deepEqual(
    parseOffers(offersCSV(offers, 'rebrickable', 'CZK'), 'rebrickable', 'CZK'),
    offers,
  )
})

test('foreign shop minima and small-order fees use unrounded native thresholds', () => {
  const make = (qty: number, minimum = false) => ({
    ...base,
    lookup: undefined,
    target: [item('x', qty)],
    offers: [
      lot('x', 24, {
        stock: qty,
        shipping: 10,
        service: minimum ? undefined : 50,
        minimum: minimum ? 2447 : undefined,
        waiveServiceAt: minimum ? undefined : 2447,
        maxLines: undefined,
        threshold: undefined,
        native: {
          currency: 'EUR',
          price: 1,
          ...(minimum ? { minimum: 100 } : { waiveServiceAt: 100 }),
        },
      }),
    ],
  })
  // 100 * CZK 0.24 = 24.00 below the indicative 24.47, yet exactly €1.
  assert.equal(optimize(highs, make(100)).shipping, 10)
  assert.equal(optimize(highs, make(99)).shipping, 60)
  assert.equal(optimize(highs, make(100, true)).covered, 100)
  assert.equal(optimize(highs, make(99, true)).covered, 0)
  const q = make(99)
  q.offers[0].stock = 100
  const plan = optimize(highs, q)
  assert.equal(plan.total, 2410)
  assert.equal(plan.leftovers[0].qty, 1)
})

test('CNB fixing includes the quoted unit, exact half-up conversion and German flat Czech shipping', () => {
  assert.equal(memberStates.length, 27)
  assert.equal(toCZK(10, 'EUR', fixing), 251)
  assert.equal(toCZK(10000, 'HUF', fixing), 600)
  assert.throws(() => toCZK(500, 'GBP', fixing))
  assert.throws(() => parseFixing(sheet.replace('EUR', 'USD')))
  const terms = {
    shippingOrigin: { addressCountry: 'DE' },
    shippingDestination: [{ addressCountry: 'CZ' }],
    shippingRate: { currency: 'EUR', value: '10.90' },
  }
  const page =
    '<script data-alt-type="application/ld+json">not JSON</script><script type="application/ld+json">' +
    JSON.stringify({ '@graph': [{ '@type': 'ShippingService', shippingConditions: [terms] }] }) +
    '</script>'
  assert.equal(bausteinFee(page), 1090)
  assert.throws(() => bausteinFee(page.replace('CZ', 'CH')))
  const product = {
    type: 'simple',
    sku: '1012',
    name: 'LEGO Example (1012)',
    prices: { price: '222', currency_code: 'EUR', currency_minor_unit: 2 },
    is_in_stock: true,
    is_purchasable: true,
    is_on_backorder: false,
    add_to_cart: { minimum: 1, maximum: 2, multiple_of: 1 },
    permalink: 'https://bausteinstore.de/product-1012/',
  }
  const rows = bausteinPage(
    [
      product,
      { ...product, is_in_stock: false },
      { ...product, is_on_backorder: true },
      { ...product, sku: '0123' },
      { ...product, permalink: 'https://example.com/' },
    ],
    1090,
    fixing,
  )
  assert.equal(rows.length, 1)
  assert.equal(rows[0].stock, 2)
  assert.equal(rows[0].setNumber, '1012-1')
  assert.equal(rows[0].shipping, toCZK(1090, 'EUR', fixing))
})

test('local marketplace entries require EU stock, known shipping and fees, and never multiply cross-listed sellers', () => {
  const p = addQuote(base, quote, stamp)
  assert.equal(p.settings.budget, 1800)
  assert.equal(compare(highs, p).original!.total, 1800)
  assert.equal(p.offers[0].quotedAt, stamp)
  assert.equal(applyLookup(p, base).offers.length, 1)
  assert.deepEqual(unpack(pack(p)), p)
  for (const change of [
    { confirmed: false },
    { destination: 'PL' },
    { origin: 'GB' },
    { shipping: '' },
    { url: 'https://example.org/' },
    { url: 'https://example.brickowl.com/store/test' },
  ])
    assert.throws(() => addQuote(base, { ...quote, ...change }))
  assert.throws(
    () => addQuote(p, { ...quote, channel: 'Brick Owl', seller: 'European-bricks' }),
    /twice/,
  )
  assert.equal(addQuote(p, { ...quote, shipping: '0' }).offers.length, 1)
  assert.throws(() => storeLink('https://shop.brickowl.com/store/foo?add-to-cart=123'))
  assert.throws(() => storeLink('https://shop.brickowl.com@evil.example/store/foo'))
  assert.equal(
    addQuote(base, { ...quote, url: 'https://store.bricklink.com/Test' }).offers[0].url,
    'https://store.bricklink.com/Test',
  )
  assert.throws(() => addQuote(base, { ...quote, minimum: '50.00' }), /minimum/)
})

test('guest summaries preserve coverage, rounding and seller scope separately from shopping stock', () => {
  const text =
    'incl. shipping · 3 stores\nTotal cost of parts\nKč 1,210.11\nEstimated shipping cost\nKč 57.79\nTotal cost\nKč 1,267.89\nAssigned 2/2 part types, 3/3 items.'
  const parsed = readBasket(text, base)
  assert.deepEqual(parsed, { covered: 3, required: 3, total: 126789, shipping: 5779, stores: 3 })
  const note = {
    ...parsed,
    source: 'Brickonomics' as const,
    at: stamp,
    newOnly: false,
    euOnly: true,
    buildOnly: false,
  }
  const original = validateProject(base)
  const p = setEstimate(base, note)
  const comparison = compare(highs, p)
  assert.equal(comparison.plan.total, 0)
  assert.equal(comparison.plan.missing, 3)
  assert.deepEqual(comparison.estimates, [note])
  assert.deepEqual(applyLookup(p, original).lookup!.estimates, [note])
  assert.deepEqual(unpack(pack(p)), p)
  assert.equal(setEstimate(p, { ...note, total: 145000 }).lookup!.estimates!.length, 1)
  assert.equal(setEstimate(p, note, true).lookup!.estimates!.length, 0)
  assert.equal(
    compare(highs, { ...p, settings: { ...p.settings, buildOnly: true } }).estimates,
    undefined,
  )
  for (const bad of [
    { covered: 4 },
    { source: 'unknown' },
    { total: 0 },
    { shipping: 130000 },
    { at: 'today' },
    { buildOnly: true },
    { euOnly: 1 },
  ])
    assert.throws(() => setEstimate(base, { ...note, ...bad } as typeof note))
  for (const wrong of [
    text + text,
    text.replace('3/3', '3/4'),
    text.replace('2/2', '1/2'),
    text.replace('1,267.89', '1,277.89'),
    text.replace('Kč', 'EUR'),
  ])
    assert.throws(() => readBasket(wrong, p))
})
test('market item deep links accept only the literal numeric listing key and quotes can be removed', () => {
  const link = 'https://store.bricklink.com/Shop_Name?itemID=1234#/terms'
  assert.equal(storeLink(link), link)
  for (const s of [
    '?itemID=-1',
    '?itemID=1234&add=1',
    '?itemID=123#other',
    '?key=91',
    '?itemID=34%0d',
  ])
    assert.throws(() => storeLink('https://store.bricklink.com/Shop_Name' + s))
  const p = addQuote(base, { ...quote, url: link }, stamp)
  const r = removeQuote(p, quote.channel, quote.seller)
  assert.equal(r.offers.length, 0)
  assert.equal(r.settings.budget, undefined)
  assert.throws(() => validateProject({ ...p, offers: [{ ...p.offers[0], origin: 'US' }] }))
  assert.throws(() => addQuote(base, { ...quote, confirmed: 1 } as unknown as Quote))
})
test('foreign loose quotes without a minimum retain native amounts on the order and in its report', () => {
  const p = addQuote(
    base,
    {
      ...quote,
      currency: 'EUR',
      purchase: { kind: 'parts', format: 'element', text: 'elementId,stock,price\n101,2,0.11' },
    },
    stamp,
  )
  const r = optimize(highs, p)
  assert.equal(r.covered, 2)
  assert.equal(r.subtotal, 552)
  assert.deepEqual(r.orders[0].nativeSubtotal, { currency: 'EUR', amount: 22 })
  assert.match(purchaseCSV(p, r), /EUR,0\.11,0\.22/)
  const roundTrip = parseOffers(offersCSV(p.offers, p.catalog, p.currency), p.catalog, p.currency)
  assert.deepEqual(roundTrip, p.offers)
})

test('seller tables work in all three ID systems and refuse ambiguous stock or missing rows', () => {
  for (const [format, text] of [
    ['bricklink', 'part,color,stock,price\nother,11,2,1.50'],
    ['element', 'elementId,stock,price\n101,2,1.50'],
    ['rebrickable', 'part,color,stock,price\nx,0,2,1.50\ny,0,,'],
  ] as const) {
    const q = {
      ...quote,
      channel: 'Brick Owl' as const,
      purchase: { kind: 'parts' as const, format, text },
    }
    const p = addQuote(base, q, stamp)
    const plan = optimize(highs, p)
    assert.equal(plan.covered, 2)
    assert.equal(plan.total, money('9'))
    assert.throws(() =>
      addQuote(base, { ...q, purchase: { ...q.purchase, text: text.replace(',2,1.50', ',2,') } }),
    )
  }
  const bad = (text: string) =>
    addQuote(base, {
      ...quote,
      purchase: { kind: 'parts', format: 'rebrickable', text: 'part,color,stock,price\n' + text },
    })
  assert.throws(() => bad('x,1,1,1'))
  assert.throws(() => bad('x,0,1,1\nx,0,1,1'))
  const fig = addQuote(base, {
    ...quote,
    purchase: { kind: 'figure', number: 'fig-1', price: '2.40' },
  })
  assert.equal(fig.offers[0].setNumber, undefined)
  assert.deepEqual(fig.offers[0].items, [item('x')])
})

test('model scope removes only exact assembly multiplicities and sheets while retaining shared and printed parts', () => {
  const p = validateProject({
    ...base,
    target: [item('x', 3), item('print'), item('sheet', 1, '9999')],
    lookup: {
      ...base.lookup,
      mappings: [],
      assemblies: [{ number: 'fig-1', qty: 2, items: [item('x')] }],
      stickers: [item('sheet', 1, '9999')],
    },
    settings: { ...defaults(), buildOnly: true },
  })
  assert.deepEqual(activeBill(p), [item('x'), item('print')])
  assert.equal(count(p.target), 5)
  assert.equal(optimize(highs, p).required, 2)
  assert.throws(() =>
    validateProject({ ...p, lookup: { ...p.lookup, stickers: [item('sheet', 2, '9999')] } }),
  )
})

test('market exports keep namespaces and omissions visible and chunk guest files at 300', () => {
  const out = sourcing(base, base.target)
  assert.deepEqual(out.blMissing, [item('y')])
  assert.match(out.xml, /<ITEMID>other<\/ITEMID><COLOR>11<\/COLOR><MINQTY>2/)
  assert.match(out.wishlist, /Part,Color,Quantity\r\nx,0,2/)
  const rows = Array.from({ length: 602 }, (_, i) => item('part' + i))
  const mappings = rows
    .slice(0, -1)
    .map((r, i) => ({ part: r.part, color: r.color, element: String(i + 1) }))
  const p = validateProject({
    ...base,
    target: rows,
    lookup: { ...base.lookup, mappings, assemblies: [] },
  })
  const result = sourcing(p, rows)
  assert.deepEqual(
    result.check.map((x) => x.lines),
    [300, 300, 1],
  )
  assert.deepEqual(result.noElement, [rows[601]])
  assert.throws(() =>
    validateProject({
      ...base,
      lookup: { ...base.lookup, mappings: [...base.lookup!.mappings!, base.lookup!.mappings![0]] },
    }),
  )
})
