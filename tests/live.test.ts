import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { once } from 'node:events'
import type { AddressInfo } from 'node:net'
import init from 'highs'
import { normalizeSet, storeLink } from '../src/core/lookup.ts'
import { defaults, count, validateProject, editBill } from '../src/core/project.ts'
import type { Project, Offer } from '../src/core/project.ts'
import { applyLookup, pack, unpack, partsMethod, withPartsMethod } from '../src/core/workspace.ts'
import { addDeal, donorOverlap } from '../src/core/deals.ts'
import { compare, optimize } from '../src/core/plan.ts'
import { remainingBill, looseCSV } from '../src/formats/report.ts'
import { offersCSV, parseOffers } from '../src/formats/tables.ts'
import { companion, parseQuery } from '../src/live/server.ts'
import { search } from '../src/live/search.ts'
import type { ReadSource } from '../src/live/remote.ts'
import { reader } from '../src/live/remote.ts'
import { indexCatalog } from '../src/live/catalog.ts'
import {
  legenioRates,
  legenioPage,
  sparkysPickup,
  sparkysPage,
  czechPage,
  czechRates,
  looseQuotes,
  marketReference,
} from '../src/live/stores.ts'

const highs = await init()
const item = { part: 'a', color: '1', qty: 1 }
const single: Offer = {
  id: 'a',
  name: 'A',
  kind: 'loose',
  seller: 'One',
  channel: 'Store',
  stock: 4,
  price: 80,
  shipping: 120,
  condition: 'new',
  items: [item],
}
const demo: Project = {
  name: 'Small',
  currency: 'CZK',
  catalog: 'rebrickable',
  version: 1,
  settings: defaults(),
  owned: [],
  target: [item],
  offers: [single],
}

test('set queries admit only public numeric IDs, suffixes, supported delivery and one version', () => {
  assert.equal(normalizeSet(' #0012 '), '0012-1')
  assert.equal(normalizeSet('0123-4'), '0123-4')
  const args = (query: string) => parseQuery(new URL('http://127.0.0.1/?' + query))
  assert.deepEqual(args('set=100&delivery=pickup&version=2'), {
    set: '100-1',
    delivery: 'pickup',
    version: 2,
  })
  for (const s of [
    'set=1-0',
    'set=1.2',
    'set=abc',
    'set=100&delivery=invalid',
    'set=1&version=0',
    'set=1&set=2',
    'set=1&url=elsewhere',
    'set=1&owned=x',
    'set=123/4',
    '',
  ])
    assert.throws(() => args(s))
  for (const bad of [
    'https://elsewhere.test/',
    'javascript:void(0)',
    'https://user@www.legenio.cz/item/',
    'http://www.legenio.cz/x',
    'https://www.legenio.cz/x?q=1',
  ])
    assert.throws(() => storeLink(bad))
})

test('a spending limit separates unavailable stock from the pieces left out to meet the budget', () => {
  const b = { ...item, part: 'b' }
  const p = { ...demo, target: [{ ...item, qty: 5 }, b], settings: { ...defaults(), budget: 200 } }
  const limited = optimize(highs, p)
  assert.equal(limited.covered, 1)
  assert.equal(limited.maxAvailable, 4)
  assert.equal(limited.missing, 5)
  assert.deepEqual(limited.stockShortfall, [item, b])
  const lifted = optimize(highs, { ...p, settings: defaults() })
  assert.equal(limited.maxAvailable, lifted.covered)
  assert.deepEqual(limited.stockShortfall, lifted.shortfall)
  const blocked = optimize(highs, { ...p, offers: [{ ...single, minimum: 321 }] })
  assert.equal(blocked.maxAvailable, 0)
  assert.deepEqual(blocked.stockShortfall, p.target)
  const flexible = optimize(highs, {
    ...p,
    target: [{ ...item, color: '2', hidden: 1 }],
    settings: { ...p.settings, allowHiddenColors: true, budget: 0 },
  })
  assert.equal(flexible.maxAvailable, 1)
  assert.equal(flexible.covered, 0)
  assert.equal(flexible.stockShortfall, undefined)
})

test('tier and minimum can justify extras, but unused loose units stay out of the remaining BOM', () => {
  const p = { ...demo, offers: [{ ...single, minimum: 125, threshold: 160, reducedShipping: 10 }] }
  const out = optimize(highs, p)
  assert.equal(out.total, 170)
  assert.equal(out.shipping, 10)
  assert.equal(out.fromLoose, 1)
  assert.deepEqual(out.leftovers, [item])
  assert.deepEqual(remainingBill(p, out), [item])
  assert.match(looseCSV(p, out), /a,1,2,N/)
  assert.equal(optimize(highs, { ...p, settings: { ...defaults(), budget: 169 } }).missing, 1)
  assert.equal(optimize(highs, { ...p, offers: [{ ...p.offers[0], stock: 1 }] }).missing, 1)
  assert.equal(optimize(highs, { ...demo, offers: [{ ...single, threshold: 160 }] }).total, 160)
  assert.equal(optimize(highs, { ...demo, offers: [{ ...single, threshold: 161 }] }).total, 200)
  assert.throws(() => validateProject({ ...demo, offers: [{ ...single, reducedShipping: 5 }] }))
  assert.throws(() =>
    validateProject({ ...demo, offers: [single, { ...single, id: 'b', threshold: 100 }] }),
  )
  const offers = validateProject(p).offers
  assert.deepEqual(
    parseOffers(offersCSV(offers, 'rebrickable', 'CZK'), 'rebrickable', 'CZK'),
    offers,
  )
})

test('9999 matches only the exact uncolored entry, even with full flexibility', () => {
  const none = { ...item, color: '9999' }
  const p = {
    ...demo,
    settings: { ...defaults(), allowHiddenColors: true },
    target: [{ ...item, hidden: 1 }],
    owned: [none],
    offers: [],
  }
  assert.equal(optimize(highs, p).missing, 1)
  assert.equal(optimize(highs, { ...p, target: [none] }).covered, 1)
  assert.throws(() => validateProject({ ...p, target: [{ ...none, hidden: 1 }] }), /Uncolored/)
  assert.throws(() => validateProject({ ...p, target: [{ ...none, color: '-1' }] }), /known/)
})

test('set inventory recursion and repeated child sets expand safely and reject cycles', () => {
  const t = {
    sets: [],
    parts: [],
    colors: [],
    themes: [],
    inventory_minifigs: [],
    inventories: [
      { id: '4', version: '1', set_num: '10-1' },
      { id: '5', version: '1', set_num: '11-1' },
    ],
    inventory_sets: [{ inventory_id: '4', set_num: '11-1', quantity: '2' }],
  }
  const index = indexCatalog(t)
  const raw = new Map([
    [
      '5',
      [
        { ...item, spare: false },
        { ...item, spare: true },
      ],
    ],
  ])
  assert.deepEqual(index.expand('10-1', raw), {
    items: [{ ...item, qty: 2 }],
    figures: 0,
    version: 1,
    spares: 2,
  })
  t.inventory_sets.push({ inventory_id: '5', set_num: '10-1', quantity: '1' })
  assert.throws(() => indexCatalog(t).expand('10-1', raw), /Recursive/)
})

const clearRate =
  'CENA DO 200 Kč CENA NAD 200 Kč BALÍKOVNA NA ADRESU 19 Kč ZDARMA BALÍKOVNA 11 Kč ZDARMA OSOBNÍ ODBĚR'
const sampleShop = (list: [number, string, number][]) => {
  const product = (n: number, state: string, cost: number) => ({
    item: {
      sku: 'lego' + n,
      name: 'Sample ' + n,
      itemCondition: 'https://schema.org/NewCondition',
      offers: {
        price: cost,
        priceCurrency: 'CZK',
        url: 'https://www.legenio.cz/set-' + n + '/',
        eligibleQuantity: { value: 1 },
        availability: 'https://schema.org/' + state,
      },
    },
  })
  return (
    '<script type="application/ld+json">' +
    JSON.stringify({ '@type': 'ItemList', itemListElement: list.map((row) => product(...row)) }) +
    '</script>' +
    list
      .map(
        ([n]) =>
          '<p data-clipboard="lego' +
          n +
          '" aria-label="Dostupnost: Skladem ihned v&#237;ce než 2 ks"></p>',
      )
      .join('')
  )
}

test('retailer pages require positive stock, explicit CZK and the selected Czech shipping method', () => {
  const rates = legenioRates(clearRate, false)
  assert.deepEqual(rates, { shipping: 1900, threshold: 20001 })
  assert.equal(legenioRates(clearRate, true).shipping, 1100)
  const page = sampleShop([
    [880, 'InStock', 22],
    [881, 'PreOrder', 2],
  ])
  const { sets } = legenioPage(page, rates)
  assert.deepEqual(
    sets.map((x) => [x.stock, x.setNumber, x.price]),
    [[2, '880-1', 2200]],
  )
  assert.equal(legenioPage(page.replace('CZK', 'EUR'), rates).sets.length, 0)
  assert.throws(() => legenioRates('Buy now', false))
  const sparkys = (n: number) =>
    sparkysPage(
      '<a href="/kit-880/" class="js-product-id-28"></a><script type="application/json">' +
        JSON.stringify({
          event: 'products_view',
          product_list_id: 'catalog',
          products: [
            {
              type: 'standard',
              code: '5122-880',
              name: 'Kit 880',
              id: 28,
              price_with_vat: 75,
              stock_name: 'in_stock',
              stock_cnt: n,
            },
          ],
        }) +
        '</script>',
    )
  assert.equal(sparkysPickup('<footer>Doprava zdarma při odběru na prodejnách</footer>'), true)
  assert.equal(sparkysPickup('<footer>Doprava zdarma při nákupu nad 2000 Kč</footer>'), false)
  assert.equal(sparkys(0).sets.length, 0)
  assert.equal(sparkys(4).sets[0].price, 7500)
  const table =
    'Dopravce / Platba Česk&aacute; republika Slovensko Objednávka do 199 Kč (včetně) Objednávka nad 200 Kč Slovensko PPL předem 80 Kč 30 Kč další PPL Parcelshop předem 40 Kč ZDARMA'
  assert.equal(czechRates(table, true).reducedShipping, 0)
  const home = czechRates(table, false)
  assert.equal(home.reducedShipping, 3000)
  const card =
    '<article data-id-product="13"><a href="https://eshop.czechrepubrick.cz/other/888/kit.html">Kit</a><span class="price" aria-label="Cena">1&nbsp;310 K&#269;</span><button data-button-action="add-to-cart">Available</button></article>'
  assert.equal(czechPage(card, home).sets[0].price, 131000)
  assert.equal(czechPage(card.replace('<button', '<button disabled'), home).sets.length, 0)
})

test('exact seller lots keep price, condition and stock and reject ambiguities, colors and duplicates', () => {
  const row = {
    q: 1,
    d: 'x',
    b: 7,
    l: [
      [12, 3, 1.35, 1],
      [13, 7, 0.2, 0],
    ],
    c: [{ l: [[14, 1000, 0.01, 0]] }],
  }
  const reply = { rows: [row], vynechano: 0 }
  const { offers } = looseQuotes(reply, [item], false)
  assert.deepEqual(
    offers.map((o) => [o.price, o.condition, o.stock]),
    [
      [135, 'used', 3],
      [20, 'new', 7],
    ],
  )
  assert.deepEqual(offers[0].items, [item])
  assert.throws(() => looseQuotes({ ...reply, vynechano: 1 }, [item], true))
  assert.throws(() => looseQuotes(reply, [{ ...item, qty: 2 }], true))
  const second = { ...item, part: 'b' }
  const mixed = looseQuotes(
    { rows: [row, { ...row, d: 'y', l: [[12, 2, 1.35, 1]] }], vynechano: 0 },
    [item, second],
    true,
  )
  assert.deepEqual(
    mixed.offers.map((x) => x.id),
    ['K-13'],
  )
  assert.equal(mixed.skipped, 2)
  assert.equal(
    looseQuotes({ rows: [row, { ...row, d: 'y|z', l: [] }], vynechano: 0 }, [item, second], true)
      .skipped,
    1,
  )
  assert.throws(() =>
    looseQuotes({ rows: [row, { ...row, b: 8 }], vynechano: 0 }, [item, second], true),
  )
  const url = 'https://brickuj.cz/lego/888-example/'
  const ad = marketReference(
    '<script type="application/ld+json">' +
      JSON.stringify({
        '@type': 'Product',
        offers: {
          url,
          offers: [
            {
              price: 60,
              priceCurrency: 'CZK',
              availability: 'https://schema.org/InStock',
              itemCondition: 'https://schema.org/NewCondition',
              seller: { name: 'Sample' },
            },
          ],
        },
      }) +
      '</script>',
    url,
    0,
  )
  assert.match(ad!.detail, /Delivery and fees unverified/)
})

test('end-to-end synthetic lookup builds a versioned BOM, preserves data on restore and never submits personal stock', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'brickoptimizer-test-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const data: Record<string, string> = {
    sets: 'set_num,name,num_parts,theme_id\n100-1,Example,5,7\n200-1,Donor,2,7',
    themes: 'id,name,parent_id\n7,Test,',
    inventories: 'id,version,set_num\n10,1,100-1\n11,2,100-1\n12,1,fig-1\n13,1,200-1',
    inventory_minifigs: 'inventory_id,fig_num,quantity\n11,fig-1,2',
    inventory_sets: 'inventory_id,set_num,quantity\n999,200-1,1',
    colors: 'id,name,rgb\n1,Blue,5533FF\n2,Red,FF0000',
    parts: 'part_num,name\na,Plate\nb,Tile\nc,Head',
    inventory_parts:
      'inventory_id,part_num,color_id,quantity,is_spare,img_url\n10,b,2,5,False,\n11,a,1,2,False,\n11,b,2,1,False,\n11,b,2,4,True,\n12,c,1,1,False,\n13,a,1,2,False,',
  }
  const received: string[] = []
  const writes: string[] = []
  const read: ReadSource = async (key, _url, _ttl, body) => {
    received.push(key)
    const path = join(dir, key)
    if (key.endsWith('.csv.gz')) await writeFile(path, gzipSync(data[key.split('.')[0]]))
    else if (key === 'legenio-delivery.html') await writeFile(path, clearRate)
    else if (key === 'legenio-1.html')
      await writeFile(
        path,
        sampleShop([
          [100, 'InStock', 500],
          [200, 'InStock', 50],
        ]),
      )
    else if (body) {
      writes.push(body)
      const rows = JSON.parse(body).polozky.map(([, d, b, q]: string[], i: number) => ({
        d,
        b: Number(b),
        q,
        l: [[100 + i, 6, 40, 0]],
      }))
      await writeFile(path, JSON.stringify({ rows, vynechano: 0 }))
    } else throw new Error('No local fixture')
    return { path, at: 1 }
  }
  const ctrl = new AbortController()
  const run = (delivery: 'home' | 'inventory', version?: number) =>
    search({ set: '100', delivery, version }, read, ctrl.signal, () => {})
  const p = await run('inventory', 1)
  assert.equal(received.length, 8)
  assert.equal(writes.length, 0)
  assert.deepEqual(p.target, [{ part: 'b', color: '2', qty: 5 }])
  const q = await run('home')
  assert.equal(count(q.target), 5)
  assert.deepEqual(q.lookup?.versions, [2, 1])
  assert.equal(q.lookup?.figures, 2)
  assert.equal(q.lookup?.spares, 4)
  assert.equal(q.settings.budget, 50000)
  assert.equal(q.lookup?.colors['2'][0], 'Red')
  assert.equal(q.offers.length, 5)
  q.owned = [{ part: 'private', color: '1', qty: 4 }]
  assert.equal(writes.length, 1)
  assert.deepEqual(JSON.parse(writes[0]), {
    format: 'rb',
    polozky: [
      ['P', 'a', '1', 2, ''],
      ['P', 'b', '2', 1, ''],
      ['P', 'c', '1', 2, ''],
    ],
  })
  const before = structuredClone(q)
  assert.equal(partsMethod(q), 'home')
  const parcel = withPartsMethod(q, 'pickup')
  const collection = withPartsMethod(q, 'bohumin')
  assert.equal(partsMethod(parcel), 'pickup')
  assert.equal(partsMethod(collection), 'bohumin')
  assert.equal(partsMethod(unpack(pack(collection))), 'bohumin')
  assert.equal(partsMethod(applyLookup(collection, q)), 'bohumin')
  assert.equal(
    partsMethod(applyLookup(collection, { ...q, lookup: { ...q.lookup!, delivery: 'pickup' } })),
    'home',
  )
  assert.throws(() => withPartsMethod(q, 'free'), /choose home/i)
  assert.throws(() => withPartsMethod(p, 'pickup'), /no matching/i)
  for (const [i, o] of q.offers.entries()) {
    if (o.seller === 'KockarCZBricks') {
      assert.equal(o.shipping, 11000)
      assert.equal(parcel.offers[i].shipping, 7800)
      assert.equal(collection.offers[i].shipping, 100)
    } else assert.deepEqual(o, collection.offers[i])
  }
  const donor = {
    name: 'Station',
    setNumber: '999',
    inventoryVersion: 1,
    items: [
      { part: 'a', color: '1', qty: 7 },
      { part: 'b', color: '1', qty: 3 },
    ],
  }
  const withOwned = { ...q, owned: [{ part: 'a', color: '1', qty: 1 }] }
  assert.deepEqual(donorOverlap(withOwned, donor.items), {
    size: 10,
    exact: 2,
    additional: 1,
    useful: [{ part: 'a', color: '1', qty: 1 }],
  })
  const deal = {
    channel: 'Allegro' as const,
    seller: 'Fixture shop',
    condition: 'new' as const,
    shipping: 50,
    stock: 1,
    price: 200,
  }
  const at = '2026-03-01T10:00:00Z'
  const revised = addDeal(q, donor, deal, at)
  assert.equal(revised.offers.length, q.offers.length + 1)
  assert.equal(applyLookup(revised, q).offers.filter((o) => o.dealAt).length, 1)
  assert.equal(applyLookup(revised, q).offers.at(-1)?.setNumber, '999-1')
  assert.equal(applyLookup(revised, p).offers.length, 0)
  assert.throws(
    () => addDeal(revised, donor, { ...deal, seller: 'fixture shop' }, at),
    /already has/,
  )
  assert.throws(
    () => addDeal(revised, { ...donor, setNumber: '987' }, { ...deal, shipping: 100 }, at),
    /shipping fee/,
  )
  assert.throws(() => addDeal(q, { ...donor, setNumber: '100' }, deal, at), /target itself/)
  assert.throws(() => addDeal(q, donor, deal, 'yesterday'), /retail donor/)
  before.settings.coveragePercent = 90
  before.settings.newOnly = true
  before.settings.useOwned = false
  before.settings.useSets = false
  before.settings.disabledChannels = ['Legenio']
  before.target[0].hidden = 1
  before.settings.allowHiddenColors = true
  const fresh = structuredClone(q)
  fresh.owned = []
  fresh.settings.budget = 46000
  fresh.offers.find((o) => o.setNumber === q.lookup?.setNumber)!.price = 46000
  const refreshed = applyLookup(before, fresh)
  assert.equal(refreshed.settings.coveragePercent, 90)
  assert.equal(refreshed.settings.budget, 46000)
  assert.equal(refreshed.settings.newOnly, true)
  assert.deepEqual(refreshed.settings.disabledChannels, ['Legenio'])
  assert.deepEqual(refreshed.owned, q.owned)
  assert.equal(refreshed.target[0].hidden, 1)
  assert.equal(refreshed.settings.allowHiddenColors, true)
  assert.equal(refreshed.settings.useOwned, false)
  assert.equal(refreshed.settings.useSets, false)
  delete before.settings.budget
  assert.equal(applyLookup(before, fresh).settings.budget, undefined)
  before.settings.budget = 500
  assert.equal(applyLookup(before, fresh).settings.budget, 500)
  assert.equal(fresh.settings.budget, 46000)
  const another = applyLookup(before, {
    ...fresh,
    lookup: { ...fresh.lookup!, setNumber: '200-1' },
    target: [item],
  })
  assert.equal(another.settings.budget, 46000)
  assert.equal(another.settings.coveragePercent, undefined)
  assert.equal(another.settings.useSets, true)
  assert.equal(another.settings.allowHiddenColors, false)
  assert.equal(another.target[0].hidden, undefined)
  assert.equal(another.settings.newOnly, true)
  const result = compare(highs, q)
  assert.equal(result.original?.total, 50000)
  assert.equal(result.plan.total, 43000)
  assert.equal(result.plan.status, 'complete')
  assert.deepEqual(unpack(JSON.parse(JSON.stringify(pack(q)))), q)
  assert.deepEqual(unpack({ project: q }), q)
  assert.equal(editBill(q, 'target', [item]).lookup, undefined)
  await assert.rejects(run('home', 5), /No inventory/)
  ctrl.abort()
  await assert.rejects(
    reader(dir, ctrl.signal)('sets.csv.gz', 'https://cdn.rebrickable.com/sets.csv.gz', 1000),
  )
})

test('local HTTP companion rejects cross-origin lookups, arbitrary input and uploads', async (t) => {
  let calls = 0
  const server = companion(
    '<html lang="en">connect-src \'none\'</html>',
    'unused',
    async (_query, _read, _signal, progress) => {
      calls++
      progress('Checking')
      return demo
    },
  )
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.close()
    server.closeAllConnections()
  })
  const origin = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
  const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
  const status = await fetch(origin + '/status')
  assert.equal(status.status, 200)
  assert.equal(await status.text(), 'BrickOptimizer/' + pkg.version)
  const lookup = origin + '/api/lookup?set=100'
  const headers = { 'x-brickoptimizer': 'lookup' }
  const page = await fetch(origin)
  assert.match(await page.text(), /data-connected="true".*'self'/)
  assert.equal((await fetch(lookup)).status, 403)
  assert.equal(
    (await fetch(lookup, { headers: { ...headers, origin: 'https://example.org' } })).status,
    403,
  )
  assert.equal((await fetch(lookup, { method: 'POST', headers })).status, 405)
  assert.equal((await fetch(lookup + '&parts=x', { headers })).status, 400)
  assert.equal((await fetch(origin + '/.brick-cache/sets.csv.gz')).status, 404)
  assert.equal(calls, 0)
  const lines = (await (await fetch(lookup, { headers })).text())
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l))
  assert.equal(lines[1].message, 'Checking')
  assert.deepEqual(unpack(lines[2].data), demo)
  assert.equal(calls, 1)
})
