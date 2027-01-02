import test from 'node:test'
import { tmpdir } from 'node:os'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { defaults } from '../src/core/project.ts'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'

const run = (...args: string[]) =>
  spawnSync(process.execPath, ['src/cli.ts', ...args], {
    cwd: fileURLToPath(new URL('../', import.meta.url)),
    encoding: 'utf8',
  })

test('owned set numbers use saved bills offline, fail closed for absent sets and reset on replacement', () => {
  const dir = mkdtempSync(join(tmpdir(), 'bo-set-import-'))
  try {
    const json = join(dir, 'saved.json')
    const csv = join(dir, 'spare.csv')
    const item = { part: '1', color: '11', qty: 2 }
    const project = {
      version: 1,
      catalog: 'rebrickable',
      currency: 'CZK',
      name: 'Test',
      target: [item],
      owned: [],
      settings: defaults(),
      offers: [
        {
          id: 'box',
          name: 'Box',
          kind: 'set',
          channel: 'Store',
          seller: 'Shop',
          items: [item],
          setNumber: '123-1',
          inventoryVersion: 3,
          stock: 1,
          shipping: 50,
          price: 200,
        },
      ],
    }
    writeFileSync(json, JSON.stringify(project))
    const added = run(json, '--owned-sets', '123,123-1', '--format', 'project')
    assert.equal(added.status, 0, added.stderr)
    const saved = JSON.parse(added.stdout)
    assert.equal(saved.ownedSets[0].inventoryVersion, 3)
    assert.deepEqual(saved.owned, [item])
    const absent = run(json, '--owned-sets', '123,124')
    assert.notEqual(absent.status, 0)
    assert.match(absent.stderr, /124-1/)
    assert.equal(absent.stdout, '')
    writeFileSync(json, added.stdout)
    writeFileSync(csv, 'part,color,qty\n2,0,1\n')
    const replaced = run(json, '--owned', csv, '--format', 'project')
    assert.equal(replaced.status, 0, replaced.stderr)
    assert.deepEqual(JSON.parse(replaced.stdout).owned, [{ part: '2', color: '0', qty: 1 }])
    assert.equal(JSON.parse(replaced.stdout).ownedSets, undefined)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('CLI reports partial coverage, enforces the spending limit and rejects invalid goals', () => {
  const partial = run('examples/demo.json', '--coverage', '90')
  assert.equal(partial.status, 0, partial.stderr)
  const plan = JSON.parse(partial.stdout).plan
  assert.deepEqual(plan.goal, { percent: 90, pieces: 257, reached: true })
  assert.ok(plan.covered >= 257)
  assert.ok(plan.total < 5032)
  const capped = run('examples/demo.json', '--coverage', '90', '--budget', '0')
  assert.equal(capped.status, 0, capped.stderr)
  const result = JSON.parse(capped.stdout).plan
  assert.equal(result.goal.reached, false)
  assert.equal(result.total, 0)
  const invalid = run('examples/demo.json', '--coverage', '101')
  assert.notEqual(invalid.status, 0)
  assert.match(invalid.stderr, /coverage/i)
})

test('CLI reports proof-backed totals, compares strict and flexible and exports valid CSV', () => {
  const exact = run(
    'examples/target.csv',
    '--owned',
    'examples/owned.csv',
    '--offers',
    'examples/offers.csv',
  )
  assert.equal(exact.status, 0, exact.stderr)
  assert.equal(JSON.parse(exact.stdout).plan.total, 5032)
  const flex = run('examples/demo.json', '--flex')
  assert.equal(flex.status, 0, flex.stderr)
  const result = JSON.parse(flex.stdout)
  assert.equal(result.plan.total, 4156)
  assert.equal(result.exactOnly.total, 5032)
  const missing = run(
    'examples/target.csv',
    '--owned',
    'examples/owned.csv',
    '--set-prices',
    'examples/set-prices.csv',
    '--donor',
    'examples/560523.ldr',
    '--donor',
    'examples/89520.ldr',
    '--donor',
    'examples/74123.ldr',
    '--format',
    'remaining',
  )
  assert.equal(missing.status, 0, missing.stderr)
  assert.match(missing.stderr, /26 of 285/)
  assert.match(missing.stdout, /^catalog,part,color,qty,hidden/)
  assert.match(missing.stdout, /ldraw,3005,33,4,0/)
})

test('CLI keeps incomplete results separate from errors and never converts across catalogs', () => {
  const inventory = run('examples/demo.json', '--inventory-only')
  assert.equal(inventory.status, 0)
  assert.equal(JSON.parse(inventory.stdout).plan.covered, 27)
  assert.match(inventory.stderr, /258 of 285/)
  for (const args of [
    ['--exclude', 'Bogus'],
    ['--strict', '--flex'],
    ['--format', 'xml'],
    ['--donor', 'examples/560523.ldr'],
  ]) {
    const result = run('examples/demo.json', ...args)
    assert.equal(result.status, 1)
    assert.equal(result.stdout, '')
    assert.ok(result.stderr)
  }
})

test('CLI can save an EU quote, export one cart and keep uncertain market mappings separate', (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'brickoptimizer-'))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  const input = join(directory, 'session.json')
  const quoteFile = join(directory, 'shop.json')
  const x = { part: 'a', color: '11', qty: 1 },
    y = { part: 'b', color: '0', qty: 1 }
  writeFileSync(
    input,
    JSON.stringify({
      version: 1,
      catalog: 'rebrickable',
      currency: 'CZK',
      name: 'Test',
      target: [x, y],
      owned: [],
      settings: defaults(),
      lookup: {
        setNumber: '123-1',
        inventoryVersion: 1,
        versions: [1],
        delivery: 'home',
        declared: 2,
        spares: 0,
        figures: 1,
        scanned: 0,
        names: {},
        colors: {},
        warnings: [],
        sources: [],
        mappings: [{ part: x.part, color: x.color, element: '100', bricklink: ['other', '7'] }],
        assemblies: [{ number: 'fig-1', qty: 1, items: [y] }],
      },
      offers: [
        {
          id: 'one',
          seller: 'Pick a Brick',
          channel: 'Pick a Brick',
          price: 1000,
          shipping: 500,
          name: 'sample',
          kind: 'loose',
          items: [x],
          elementId: '100',
          stock: 1,
          maxLines: 200,
        },
      ],
    }),
  )
  writeFileSync(
    quoteFile,
    JSON.stringify({
      channel: 'BrickLink',
      seller: 'My shop',
      origin: 'CZ',
      destination: 'CZ',
      currency: 'CZK',
      shipping: '5.00',
      service: '1.00',
      minimum: '',
      condition: 'new',
      confirmed: true,
      purchase: { kind: 'figure', number: 'fig-1', price: '12.00' },
    }),
  )
  const result = run(input, '--quote', quoteFile)
  assert.equal(result.status, 0, result.stderr)
  assert.equal(JSON.parse(result.stdout).plan.total, 3300)
  assert.equal(JSON.parse(run(input, '--quote', quoteFile, '--model-only').stdout).plan.total, 1500)
  assert.match(run(input, '--format', 'pick').stdout, /100,1/)
  assert.match(run(input, '--format', 'wishlist', '--scope', 'missing').stdout, /b,0,1/)
  assert.equal(run(input, '--format', 'pick', '--batch', '2').status, 1)
  assert.match(run(input, '--format', 'brickowl').stderr, /Omitted 1 of 2/)
  const xml = run(input, '--format', 'bricklink')
  assert.match(xml.stdout, /<ITEMID>other<\/ITEMID>/)
  assert.match(xml.stderr, /Omitted 1 of 2/)
  assert.equal(run(input, '--format', 'orders', '--scope', 'missing').status, 1)
})
