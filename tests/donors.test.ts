import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { matchDonors, priceTemplate } from '../src/formats/donors.ts'
import { readTable } from '../src/formats/tables.ts'
import { purchaseCSV } from '../src/formats/report.ts'
import type { Offer } from '../src/core/project.ts'
import { defaults } from '../src/core/project.ts'
import { optimize } from '../src/core/plan.ts'
import init from 'highs'

const one = new File(['part,color,qty,hidden\nboard,black,4,1'], 'kit.csv')
const two = new File(['part,color,qty\nwindow,blue,3'], 'two,sets.csv')
const quote =
  'file,id,set_num,seller,stock,price,shipping\nkit.csv,A,007,Depot,2,1.20,0\nkit.csv,B,007,Store,4,0.70,2\n"two,sets.csv",C,009,Depot,1,1.25,0'
test('batch file lookup handles repeated set numbers, multiple sellers and quoted names', async () => {
  const text = priceTemplate([one, two], 'EUR')
  assert.deepEqual(
    readTable(text).rows.map((r) => [r.field('file'), r.field('price')]),
    [
      ['kit.csv', ''],
      ['two,sets.csv', ''],
    ],
  )
  let reads = 0
  const offers = await matchDonors(
    [
      {
        name: one.name,
        arrayBuffer: () => {
          reads++
          return one.arrayBuffer()
        },
      },
      two,
    ],
    quote,
    'custom',
    'EUR',
  )
  assert.equal(reads, 1)
  assert.deepEqual(offers[0].items, [{ part: 'board', color: 'black', qty: 4 }])
  assert.deepEqual(offers[1].items, offers[0].items)
  const p = {
    version: 1 as const,
    currency: 'EUR' as const,
    catalog: 'custom' as const,
    name: 'Sample',
    target: [{ part: 'board', color: 'black', qty: 8 }],
    offers,
    owned: [],
    settings: defaults(),
  }
  const plan = optimize(await init(), p)
  assert.equal(plan.total, 240)
  assert.equal(plan.orders[0].purchases[0].id, 'A')
  assert.equal(plan.orders[0].purchases[0].setNumber, '007')
  assert.match(purchaseCSV(p, plan), /set,A,007,/)
})

test('batch import rejects missing, ambiguous, unpriced or mismatched files and cancels without a partial result', async () => {
  await assert.rejects(matchDonors([one], quote, 'custom', 'EUR'), /Select the BOM/)
  await assert.rejects(
    matchDonors([one, two], quote.split('\n').slice(0, 3).join('\n'), 'custom', 'EUR'),
    /leave that file out/,
  )
  await assert.rejects(matchDonors([one, one], quote, 'custom', 'EUR'), /one file named/)
  await assert.rejects(
    matchDonors([one], priceTemplate([one], 'EUR'), 'custom', 'EUR'),
    /nonnegative/,
  )
  await assert.rejects(
    matchDonors([one, two], quote.replace('kit.csv', '../kit.csv'), 'custom', 'EUR'),
    /Select the BOM/,
  )
  const different = new File(['part_num,color_id,quantity\n3005,1,2'], 'kit.csv')
  await assert.rejects(matchDonors([different, two], quote, 'custom', 'EUR'), /rebrickable/)
  const stop = new AbortController()
  await assert.rejects(
    matchDonors([one, two], quote, 'custom', 'EUR', stop.signal, () => stop.abort()),
    { name: 'AbortError' },
  )
})

test('three original LDraw donors join to the short price list', async () => {
  const list = ['560523.ldr', '89520.ldr', '74123.ldr']
  const load = (s: string) => readFile(new URL('../examples/' + s, import.meta.url), 'utf8')
  const sources = await Promise.all(list.map(async (f) => new File([await load(f)], f)))
  const offers = await matchDonors(sources, await load('set-prices.csv'), 'ldraw', 'EUR')
  const demo = JSON.parse(await load('demo.json'))
  const sorted = ({ items, setNumber: _, ...o }: Offer) => ({
    ...o,
    items: [...items].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
  })
  assert.deepEqual(offers.map(sorted), demo.offers.slice(0, 3).map(sorted))
})
