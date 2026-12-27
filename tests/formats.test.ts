import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { ZipWriter, Uint8ArrayWriter, TextReader } from '@zip.js/zip.js/lib/zip-core-native.js'
import { billCSV, csv, offersCSV, parseBill, parseOffers } from '../src/formats/tables.ts'
import { wantedXML, parseWanted } from '../src/formats/wanted.ts'
import { decode, importBill } from '../src/formats/import.ts'
import { validateProject } from '../src/core/project.ts'
import { compare } from '../src/core/plan.ts'
import init from 'highs'

const fixture = (name: string) =>
  readFileSync(new URL('../examples/' + name, import.meta.url), 'utf8')
const demo = validateProject(JSON.parse(fixture('demo.json')))

test('original scene target and donor bills match LDraw placements and CSV quotes', async () => {
  for (const name of ['harbor-light', '560523', '89520', '74123']) {
    const b = await importBill(name + '.ldr', fixture(name + '.ldr'))
    const expected =
      name === 'harbor-light' ? demo.target : demo.offers.find((o) => o.id === name)!.items
    assert.deepEqual(
      b.rows.sort(byItem),
      expected.map(({ part, color, qty }) => ({ part, color, qty })).sort(byItem),
    )
  }
  assert.deepEqual(parseBill(fixture('target.csv')).rows, demo.target)
  assert.deepEqual(parseBill(fixture('owned.csv')).rows, demo.owned)
  assert.deepEqual(parseOffers(fixture('offers.csv'), 'ldraw', 'EUR'), demo.offers)
  assert.deepEqual(parseOffers(offersCSV(demo.offers, 'ldraw', 'EUR'), 'ldraw', 'EUR'), demo.offers)
  const h = await init()
  const { plan, looseOnly } = compare(h, demo)
  assert.deepEqual(
    [plan.total, plan.required, plan.fromOwned, plan.fromSets, plan.fromLoose, looseOnly?.total],
    [5032, 285, 27, 232, 26, 13267],
  )
  const relaxed = compare(h, { ...demo, settings: { ...demo.settings, allowHiddenColors: true } })
  assert.equal(relaxed.plan.swapped, 4)
  assert.equal(relaxed.plan.total, 4156)
})

function byItem(a: { part: string; color: string }, b: { part: string; color: string }) {
  return JSON.stringify([a.part, a.color]).localeCompare(JSON.stringify([b.part, b.color]))
}

test('Studio CSV and TSV pair the right columns, preserve part strings and handle footer', () => {
  const header =
    'BLItemNo,ElementId,LdrawId,PartName,BLColorId,LDrawColorId,ColorName,ColorCategory,Qty,Weight'
  const s =
    header +
    '\r\n003a,34,003,"Brick, wide",11,0,Black,Solid,2,1.1\r\nTotal qty,Total Weight\r\n2,2.2'
  assert.deepEqual(parseBill(s), {
    catalog: 'bricklink',
    rows: [{ part: '003a', color: '11', qty: 2 }],
    notes: [],
  })
  assert.deepEqual(parseBill(s, 'ldraw'), {
    catalog: 'ldraw',
    rows: [{ part: '003', color: '0', qty: 2 }],
    notes: [],
  })
  assert.deepEqual(parseBill('LdrawId,LDrawColorId,Qty\n3005.dat,0,3').rows, [
    { part: '3005', color: '0', qty: 3 },
  ])
  assert.throws(() => parseBill(s.replace(',003,', ',,'), 'ldraw'), /part ID/)
  assert.throws(() => parseBill(s.replace(',0,Black', ',16,Black'), 'ldraw'), /concrete/)
  const tsv = s.replace('Brick, wide', 'Brick wide').replaceAll(',', '\t')
  assert.deepEqual(parseBill('\uFEFF' + tsv), parseBill(s))
  assert.throws(() => parseBill(s.replace('Total qty', 'Totals')))
  assert.throws(() => parseBill(s.replace('BLColorId', 'Other')))
  assert.throws(() => parseBill(s.replace(',11,', ',0,')), /specific/)
  assert.equal(decode(Buffer.from('\ufeff' + tsv, 'utf16le')), tsv)
})

test('custom and Rebrickable input retain namespace and skip explicit spare rows', () => {
  const r = parseBill(
    'inventory_id,part_num,color_id,quantity,is_spare,img_url\n9,3005,0,11,f,\n9,3005,0,1,t,',
  )
  assert.equal(r.catalog, 'rebrickable')
  assert.deepEqual(r.rows, [{ part: '3005', color: '0', qty: 11 }])
  assert.equal(r.notes.length, 1)
  assert.deepEqual(parseBill('part\tcolor\tqty\thidden\nx\tred\t2\t\n').rows, [
    { part: 'x', color: 'red', qty: 2 },
  ])
  const b = parseBill('part;color;qty;hidden\npin-A;navy;3;2\npin-A;navy;1;0')
  assert.deepEqual(parseBill(billCSV(b.rows, b.catalog)), b)
  assert.deepEqual(b.rows, [{ part: 'pin-A', color: 'navy', qty: 4, hidden: 2 }])
  for (const input of [
    'part,color,qty\nx,red,1.5',
    'part,color,qty\nx,red,',
    'part,color,qty,hidden\nx,red,1,2',
    'part,color,qty\nx,red,10,5',
    'part,color,qty,qty\nx,red,10,10',
    'part_num,color_id,quantity,inventory_id\n3005,0,4,1\n3005,0,3,2',
    'part_num,color_id,quantity\n3005,-1,4',
    'part,color,qty,is_spare\n3005,4,2,maybe',
    'catalog,part,color,qty\nbricklink,a,4,3\nldraw,a,4,3',
    'catalog,part,color,qty\nother,a,4,3',
    'part,color,qty\n"unterminated,x,2',
  ])
    assert.throws(() => parseBill(input))
})

test('quotes support finite loose pieces and repeated set IDs, reject silent unit or catalog changes', () => {
  const list =
    'kind,id,price,stock,part,color,qty,currency,shipping\nset,03,12.25,2,x,red,10,EUR,1\nset,03,12.25,2,y,blue,1,EUR,1'
  const [o] = parseOffers(list, 'custom', 'EUR')
  assert.equal(o.price, 1225)
  assert.equal(o.items.length, 2)
  assert.equal(o.stock, 2)
  assert.equal(
    parseOffers('part,color,price,stock\n3005,11,0.12,2', 'bricklink', 'EUR')[0].price,
    12,
  )
  for (const input of [
    list.replace('12.25', '13.25'),
    list.replace('EUR', 'USD'),
    list.replace('set', 'loose'),
    'part,color,price,stock,catalog\n3005,11,0.12,2,ldraw',
    'part,color,price\nx,red,1',
    'part,color,price,stock\nx,red,0.129,1',
    'part,color,price,stock\nx,red,0.10,1\nx,red,0.12,2',
  ])
    assert.throws(() => parseOffers(input, 'custom', 'EUR'))
})

test('Wanted List import and export conserve requested and prefilled stock separately', () => {
  const doc =
    '<INVENTORY><ITEM><ITEMTYPE>P</ITEMTYPE><ITEMID>ab&amp;3</ITEMID><COLOR>11</COLOR><MINQTY>7</MINQTY><QTYFILLED>2</QTYFILLED><CONDITION>N</CONDITION></ITEM></INVENTORY>'
  const bill = parseWanted(doc)
  assert.equal(bill.catalog, 'bricklink')
  assert.equal(bill.filled?.[0].qty, 2)
  assert.equal(bill.rows[0].part, 'ab&3')
  assert.equal(bill.rows[0].qty, 7)
  assert.equal(bill.notes.length, 1)
  const xml = wantedXML(bill.rows, bill.catalog)
  assert.ok(xml.startsWith('<INVENTORY>'))
  assert.match(xml, /ab&amp;3/)
  assert.deepEqual(parseWanted(xml).rows, bill.rows)
  assert.deepEqual(parseWanted(xml.replaceAll('MINQTY', 'QTY')).rows, bill.rows)
  assert.throws(() => wantedXML(bill.rows, 'ldraw'))
  for (const bad of [
    doc.replace('>P<', '>S<'),
    doc.replace('>11<', '>0<'),
    doc.replace('>2<', '>9<'),
    '<!DOCTYPE INVENTORY>' + doc,
    '<INVENTORY/>',
    doc.replace('ITEMID', 'BAD'),
    doc.replace('</ITEM>', '<QTY>9</QTY></ITEM>'),
    doc.replace('</ITEM>', '<EXTRA>Y</EXTRA></ITEM>'),
    doc.replace('</ITEM>', '<COLOR>1</COLOR></ITEM>'),
  ])
    assert.throws(() => parseWanted(bad))
})

test('spreadsheet exports escape formula starts and quote commas and newlines', () => {
  const out = csv(
    ['a', 'b'],
    [
      [' =sum(1,2)', 'x\ny'],
      ['＠cmd', '-x'],
    ],
  )
  assert.match(out, /' =sum/)
  assert.match(out, /'＠cmd/)
  assert.match(out, /"x\ny"/)
})

async function archive(files: string[]) {
  const z = new ZipWriter(new Uint8ArrayWriter(), { useWebWorkers: false })
  for (const f of files)
    await z.add(f, new TextReader(f === 'model.ldr' ? fixture('harbor-light.ldr') : 'do not parse'))
  return z.close()
}
test('only a single readable model.ldr is considered in a Studio archive', async () => {
  const b = await importBill(
    'a.IO',
    await archive(['model.ldr', 'model2.ldr', 'modelv2.ldr', 'thumbnail.png']),
  )
  assert.equal(b.rows.length, 56)
  assert.equal(b.catalog, 'ldraw')
  for (const files of [['model2.ldr'], ['sub/model.ldr'], ['model.ldr', 'MODEL.LDR']]) {
    await assert.rejects(importBill('a.io', await archive(files)), /Export As/)
  }
  await assert.rejects(importBill('broken.io', new Uint8Array(20)), /Export As/)
})
