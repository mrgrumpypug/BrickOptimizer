import { test } from 'node:test'
import assert from 'node:assert/strict'
import { gzipSync } from 'node:zlib'
import { matchCatalog } from '../src/formats/catalog.ts'
import { parseOffers, offersCSV } from '../src/formats/tables.ts'

const raw = (s: string) => new Blob([s])
const gz = (s: string) => new Blob([new Uint8Array(gzipSync(s))])
const inventories = 'id,version,set_num\n10,1,112-1\n11,2,112-1\n12,1,330-1\n13,1,444-2\n'
const parts =
  'inventory_id,part_num,color_id,quantity,is_spare,img_url\n10,part01,0,9,f,\n11,part02,4,2,f,"example, with comma"\n11,part03,10,1,t,\n11,part02,4,5,false,\n13,part01,0,1,0,'
const prices =
  'set_num,version,id,name,channel,seller,price,stock,shipping,currency\n112-1,2,route1,"Small, used",Local,Joe,12.95,1,0,EUR\n112-1,2,route2,Other,Store,Sam,10.00,2,5,EUR\n444-2,,route3,Box,Local,Joe,9.75,4,0,EUR'

test('bulk join selects exact set versions, excludes spare pieces and retains competing quotes', async () => {
  const results = await matchCatalog(gz(inventories), gz(parts), prices, 'EUR')
  assert.deepEqual(
    results.map((o) => [o.id, o.price, o.stock]),
    [
      ['route1', 1295, 1],
      ['route2', 1000, 2],
      ['route3', 975, 4],
    ],
  )
  assert.equal(results[0].name, 'Small, used')
  assert.deepEqual(
    results.map((o) => [o.setNumber, o.inventoryVersion]),
    [
      ['112-1', 2],
      ['112-1', 2],
      ['444-2', 1],
    ],
  )
  assert.deepEqual(
    parseOffers(offersCSV(results, 'rebrickable', 'EUR'), 'rebrickable', 'EUR'),
    results,
  )
  assert.deepEqual(results[0].items, [{ part: 'part02', color: '4', qty: 7 }])
  assert.deepEqual(results[1].items, results[0].items)
  assert.deepEqual(results[2].items, [{ part: 'part01', color: '0', qty: 1 }])
  assert.deepEqual(
    await matchCatalog(raw(inventories.replaceAll('\n', '\r\n')), raw(parts), prices, 'EUR'),
    results,
  )
})

test('incomplete or ambiguous bulk input fails without silently dropping priced sets', async () => {
  for (const [ids, rows, quotes, expected] of [
    [inventories, parts, prices.replace('112-1', '112'), /No matching inventory/],
    [inventories, parts, prices.replace('444-2', '330-1'), /No ordinary part/],
    [inventories, parts, prices.replace('EUR', 'USD'), /Convert/],
    [inventories, parts, prices.replace('route1', 'route2'), /Duplicate/],
    [inventories + '19,2,112-1', parts, prices, /Ambiguous/],
    [inventories, parts.replace(',t,', ',unknown,'), prices, /is_spare/],
    [inventories, parts.replace(',quantity,', ',extra,'), prices, /columns/],
    [inventories, parts.replace('part02,4', 'part02,-1'), prices, /known Rebrickable/],
    [inventories, parts, prices.replace('12.95', '-13'), /nonnegative/],
  ] as const)
    await assert.rejects(matchCatalog(raw(ids), raw(rows), quotes, 'EUR'), expected)
  const truncated = gz(parts)
  await assert.rejects(
    matchCatalog(raw(inventories), truncated.slice(0, truncated.size - 12), prices, 'EUR'),
  )
})

test('streamed import reads only requested IDs across chunks and supports cancellation', async () => {
  const more = parts + '\n' + '800,part99,0,1,t,\n'.repeat(16000) + '11,part02,4,1,f,\n'
  const result = await matchCatalog(raw(inventories), gz(more), prices, 'EUR')
  assert.equal(result[1].items[0].qty, 8)
  const controller = new AbortController()
  await assert.rejects(
    matchCatalog(raw(inventories), raw(more), prices, 'EUR', controller.signal, () =>
      controller.abort(),
    ),
    { name: 'AbortError' },
  )
})

test('mixed-currency loose rows and a seller with conflicting fees fail closed', () => {
  const list = 'part,color,stock,price,shipping,currency\nx,black,1,2.50,1,USD\ny,red,4,1,1,USD'
  assert.throws(() => parseOffers(list.replace('USD', 'EUR'), 'custom', 'USD'), /Convert/)
  assert.throws(() => parseOffers(list.replace('1,USD', '3,USD'), 'custom', 'USD'), /shipping/)
})
