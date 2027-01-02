import test from 'node:test'
import assert from 'node:assert/strict'
import init from 'highs'
import {
  addOwnedSets,
  changeOwnedSet,
  collectionPreview,
  groupKey,
  resolveSets,
  savedSet,
  setRequests,
} from '../src/core/collection.ts'
import { donorOverlap } from '../src/core/deals.ts'
import { compare } from '../src/core/plan.ts'
import { count, defaults, sameContents, validateProject } from '../src/core/project.ts'
import type { OwnedSet, Project } from '../src/core/project.ts'
import { applyLookup, pack, unpack } from '../src/core/workspace.ts'

const a = { part: '100', color: '11', qty: 1 }
const b = { part: '200', color: '0', qty: 2 }
const c = { ...a, color: '15' }
const base: Project = validateProject({
  version: 1,
  name: 'Trial build',
  catalog: 'rebrickable',
  currency: 'CZK',
  target: [{ ...a, qty: 3 }, b],
  owned: [a],
  offers: [],
  settings: defaults(),
})
const one: OwnedSet = {
  setNumber: '11-1',
  inventoryVersion: 2,
  name: 'Donor A',
  copies: 1,
  enabled: true,
  items: [a, c],
}
const two: OwnedSet = { ...one, setNumber: '20-2', name: 'Donor B', items: [a, b, c] }
const k = groupKey(one)
const other = groupKey(two)
function lookup(g: OwnedSet): Project {
  return validateProject({
    ...base,
    name: g.name,
    owned: [],
    target: g.items,
    lookup: {
      setNumber: g.setNumber,
      inventoryVersion: g.inventoryVersion,
      versions: [g.inventoryVersion],
      declared: count(g.items),
      delivery: 'inventory',
      figures: 0,
      spares: 1,
      scanned: 0,
      names: {},
      colors: {},
      warnings: [],
      sources: [
        { provider: 'rebrickable', at: '2026-01-01T00:00:00Z', detail: 'Synthetic inventory' },
      ],
    },
  })
}

test('set input keeps edition and revision distinct, checks the entire list and deduplicates entries', async () => {
  assert.deepEqual(setRequests(' #011, 011-1; 22-2@1\n #22-2@01 '), [
    { set: '011-1', version: undefined },
    { set: '22-2', version: 1 },
  ])
  for (const v of [' ', ' ,; ', 'A', '11-0', '5@0', '2@', '1@1@2', '2@100000000000000000000'])
    assert.throws(() => setRequests(v))
  let calls = 0
  await assert.rejects(
    resolveSets(base, '11 42 invalid', async () => {
      calls++
      return lookup(one)
    }),
  )
  assert.equal(calls, 0)
  const rows = await resolveSets(base, '11 20-2@2', async (q, i, n) => {
    assert.equal(n, 2)
    assert.equal(q.set, i ? '20-2' : '11-1')
    return lookup(i ? two : one)
  })
  assert.deepEqual(rows, [one, two])
  await assert.rejects(
    resolveSets(base, '11@1', async () => lookup(one)),
    /version/,
  )
  await assert.rejects(
    resolveSets(base, '11,20-2', async () => lookup(one)),
    /20-2/,
  )
  await assert.rejects(
    resolveSets(base, '11 11@2', async () => lookup(one)),
    /already/,
  )
  assert.equal(base.ownedSets, undefined)
})

test('offline lookup checks complete saved versions and refuses conflicting or missing bills', async () => {
  const quote = {
    kind: 'set' as const,
    id: 'x',
    channel: 'Boxes',
    seller: 'Shop',
    price: 10000,
    shipping: 0,
    stock: 1,
    items: one.items,
    setNumber: one.setNumber,
    inventoryVersion: 2,
    name: one.name,
  }
  const p = validateProject({
    ...base,
    offers: [quote, { ...quote, id: 'y', inventoryVersion: 1, items: [c] }],
  })
  assert.deepEqual(await resolveSets(p, '11'), [one])
  assert.deepEqual(savedSet(p, { set: '11-1', version: 1 }).items, [c])
  await assert.rejects(resolveSets(p, '12'), /missing/)
  assert.throws(
    () => savedSet({ ...p, offers: [quote, { ...quote, id: 'z', items: [a] }] }, { set: '11-1' }),
    /disagree/,
  )
  assert.deepEqual(await resolveSets(lookup(two), '20-2'), [two])
})

test('preview caps matches by quantity and exact color after loose stock and other groups', () => {
  const groups = [{ ...one, copies: 2 }, two]
  assert.deepEqual(collectionPreview(base, groups), {
    before: 1,
    hits: [2, 2],
    additional: 4,
    pieces: 8,
    required: 5,
  })
  const p = addOwnedSets(base, groups)
  assert.equal(count(p.owned), 9)
  assert.equal(donorOverlap(p, two.items).additional, 0)
  assert.throws(() => addOwnedSets(p, [one]), /already/)
  const sample = lookup(two)
  sample.lookup!.stickers = [c]
  sample.settings.buildOnly = true
  assert.equal(collectionPreview(sample, [one]).additional, 1)
  assert.equal(collectionPreview(sample, [one]).required, 3)
  assert.equal(
    collectionPreview({ ...base, settings: { ...base.settings, useOwned: false } }, groups)
      .additional,
    4,
  )
})

test('set toggles, conversion, removal and additional copies cannot consume other groups or loose copies', () => {
  const both = addOwnedSets(base, [one, two])
  let p = changeOwnedSet(both, k, { enabled: false })
  assert.equal(count(p.owned), 5)
  assert.throws(() => changeOwnedSet(p, k, 'loose'), /available/)
  p = changeOwnedSet(p, k, { copies: 3 })
  assert.equal(count(p.owned), 5)
  p = changeOwnedSet(p, k, { enabled: true })
  assert.equal(count(p.owned), 11)
  p = changeOwnedSet(p, k, { copies: 1 })
  assert.ok(sameContents(p.owned, both.owned))
  const raw = changeOwnedSet(p, k, 'loose')
  assert.ok(sameContents(raw.owned, both.owned))
  assert.deepEqual(raw.ownedSets, [two])
  assert.ok(
    sameContents(changeOwnedSet(raw, other, 'remove').owned, addOwnedSets(base, [one]).owned),
  )
  const allGone = changeOwnedSet(changeOwnedSet(both, other, 'remove'), k, 'remove')
  assert.deepEqual(allGone, base)
  assert.equal(
    count(changeOwnedSet(changeOwnedSet(both, k, { enabled: false }), k, 'remove').owned),
    5,
  )
  assert.throws(() => changeOwnedSet(base, k, 'remove'), /no longer/)
})

test('validation rejects double counting, understock, unsupported catalogs, invalid flags and unsafe multipliers', () => {
  const p = addOwnedSets(base, [one, two])
  assert.throws(() => validateProject({ ...p, owned: [a] }), /set needs/)
  assert.throws(() => validateProject({ ...p, ownedSets: [one, one] }), /Duplicate/)
  assert.throws(() => validateProject({ ...p, catalog: 'custom' }), /Rebrickable/)
  assert.throws(() => addOwnedSets({ ...base, catalog: 'custom' }, [one]), /Rebrickable/)
  for (const patch of [
    { enabled: 1 },
    { copies: 0 },
    { copies: Number.MAX_SAFE_INTEGER },
    { items: [] },
    { inventoryVersion: -1 },
    { setNumber: ' bad ' },
  ])
    assert.throws(() => validateProject({ ...p, ownedSets: [{ ...one, ...patch }] }))
  assert.throws(() => changeOwnedSet(p, k, { copies: 0 }))
  assert.throws(() => addOwnedSets(base, [{ ...one, copies: Number.MAX_SAFE_INTEGER }]), /range/)
})

test('workspace groups survive packing, project save and changing the target set', () => {
  const p = changeOwnedSet(addOwnedSets(base, [one, two]), k, { enabled: false })
  const restored = unpack(JSON.parse(JSON.stringify(pack(p))))
  assert.deepEqual(restored, p)
  const next = validateProject(applyLookup(restored, lookup(one)))
  assert.deepEqual(next.owned, p.owned)
  assert.deepEqual(next.ownedSets, p.ownedSets)
  assert.deepEqual(unpack(JSON.parse(JSON.stringify(pack(base)))), base)
})

test('the solver counts available sets once, respects global inventory preference and charges outstanding lots', async () => {
  const highs = await init()
  const p = addOwnedSets(
    validateProject({
      ...base,
      offers: [
        {
          id: 'remaining',
          kind: 'loose',
          name: 'Pieces',
          channel: 'shop',
          seller: 'shop',
          price: 100,
          shipping: 500,
          items: [a],
          stock: 3,
        },
      ],
    }),
    [two],
  )
  const result = compare(highs, p).plan
  assert.deepEqual(
    [result.required, result.fromOwned, result.fromLoose, result.total],
    [5, 4, 1, 600],
  )
  const covered = compare(highs, addOwnedSets(p, [one])).plan
  assert.deepEqual([covered.fromOwned, covered.total], [5, 0])
  const none = compare(highs, changeOwnedSet(p, other, { enabled: false })).plan
  assert.deepEqual([none.fromOwned, none.fromLoose, none.missing], [1, 2, 2])
  const disabled = compare(highs, { ...p, settings: { ...p.settings, useOwned: false } }).plan
  assert.deepEqual([disabled.fromOwned, disabled.fromLoose, disabled.missing], [0, 3, 2])
})
