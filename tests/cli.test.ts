import test from 'node:test'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'

const run = (...args: string[]) =>
  spawnSync(process.execPath, ['src/cli.ts', ...args], {
    cwd: fileURLToPath(new URL('../', import.meta.url)),
    encoding: 'utf8',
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
