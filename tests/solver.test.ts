import assert from 'node:assert/strict'
import { test } from 'node:test'
import init, { type Model } from 'highs'
import { compare, optimize } from '../src/core/plan.ts'
import type { Item, Need, Offer, Project } from '../src/core/project.ts'
import { coverageGoal, defaults, money, mergeRows, validateProject } from '../src/core/project.ts'

const highs = await init()
function part(part: string, qty = 1, color = 'red', hidden = 0): Need {
  return { part, qty, color, ...(hidden ? { hidden } : {}) }
}
function set(id: string, price: number, items: Item[], opts: Partial<Offer> = {}): Offer {
  return {
    id,
    name: id,
    price,
    items,
    kind: 'set',
    channel: 'local',
    seller: 'store',
    stock: 1,
    shipping: 0,
    ...opts,
  }
}
function project(target: Need[], offers: Offer[] = [], owned: Item[] = []): Project {
  return {
    version: 1,
    name: 'Test',
    target,
    offers,
    owned,
    catalog: 'custom',
    currency: 'EUR',
    settings: defaults(),
  }
}

test('a coverage target is a minimum whole piece count, with delivery and a hard budget', () => {
  const p = project(
    [part('A', 275), part('B')],
    [
      set('common', 2, [part('A')], { kind: 'loose', stock: 275, shipping: 7 }),
      set('rare', 300, [part('B')], { shipping: 7 }),
    ],
    [part('A', 3)],
  )
  p.settings.coveragePercent = 90
  const plan = optimize(highs, p)
  assert.deepEqual(plan.goal, { percent: 90, pieces: 249, reached: true })
  assert.equal(plan.covered, 249)
  assert.equal(plan.total, 499)
  assert.equal(plan.missing, 27)
  assert.equal(plan.maxAvailable, 276)
  p.settings.budget = 498
  const capped = optimize(highs, p)
  assert.deepEqual(capped.goal, { percent: 90, pieces: 249, reached: false })
  assert.equal(capped.total, 497)
  assert.equal(capped.covered, 248)
  assert.equal(capped.maxAvailable, 276)
  p.settings.budget = 0
  assert.equal(optimize(highs, p).covered, 3)
  p.settings.inventoryOnly = true
  assert.equal(optimize(highs, p).goal, undefined)
})

test('a target keeps useful extra pieces on a price tie and reports supply gaps honestly', () => {
  const p = project(
    [part('A', 10)],
    [
      set('smaller', 5, [part('A', 5)]),
      set('larger', 5, [part('A', 7)]),
      set('all', 6, [part('A', 10)]),
    ],
  )
  p.settings.coveragePercent = 50
  assert.equal(optimize(highs, p).covered, 7)
  p.offers.splice(0, 1)
  p.offers.pop()
  p.settings.coveragePercent = 90
  const partial = optimize(highs, p)
  assert.equal(partial.covered, 7)
  assert.equal(partial.goal?.reached, false)
  p.settings.disabledChannels = ['local']
  assert.equal(optimize(highs, p).covered, 0)
  assert.equal(optimize(highs, p).goal?.reached, false)
})

test('a shop minimum and a second shop service threshold can cover extras at the same price', () => {
  const p = project(
    [part('A', 6), part('B', 6)],
    [
      set('first', 1, [part('A')], {
        kind: 'loose',
        seller: 'one',
        stock: 6,
        minimum: 5,
        shipping: 2,
      }),
      set('second', 1, [part('B')], {
        kind: 'loose',
        seller: 'two',
        stock: 6,
        service: 15,
        waiveServiceAt: 5,
        shipping: 2,
      }),
    ],
  )
  p.settings.coveragePercent = 75
  const tied = optimize(highs, p)
  assert.deepEqual([tied.goal?.pieces, tied.covered, tied.total, tied.shipping], [9, 10, 14, 4])
  assert.equal(tied.leftovers.length, 0)

  // The cheap relaxation asks for an odd subtotal from an even-priced shop.
  // Only an actual integer basket can establish a price or a coverage count.
  p.offers[0].price = 2
  p.offers[0].minimum = 7
  const whole = optimize(highs, p)
  assert.deepEqual([whole.covered, whole.total, whole.shipping], [9, 17, 4])
  p.settings.budget = 16
  const capped = optimize(highs, p)
  assert.deepEqual([capped.covered, capped.total, capped.maxAvailable], [6, 8, 12])
  assert.equal(capped.goal?.reached, false)
})

test('a strict group earns an exact match when competing with a recolor for the same price', () => {
  const p = project(
    [part('A', 3, 'red', 3), part('B')],
    [
      set('all swaps', 1, [part('A', 3, 'blue')]),
      set('one exact', 1, [part('A', 2, 'blue'), part('B')]),
    ],
  )
  p.settings.allowHiddenColors = true
  for (const budget of [1, undefined]) {
    p.settings.budget = budget
    p.settings.coveragePercent = budget ? undefined : 75
    const plan = optimize(highs, p)
    assert.equal(plan.covered, 3)
    assert.equal(plan.swapped, 2)
  }
})

test('validate and normalize percentage settings without rounding down', () => {
  const p = project([part('A')])
  for (const n of [0, -1, 1.5, 101, Infinity, NaN]) {
    p.settings.coveragePercent = n
    assert.throws(() => validateProject(p), /coverage/i)
  }
  p.settings.coveragePercent = 100
  assert.equal(validateProject(p).settings.coveragePercent, undefined)
  assert.equal(coverageGoal(0, 90), 0)
  assert.equal(coverageGoal(1, 1), 1)
  assert.equal(coverageGoal(276, 90), 249)
  assert.equal(coverageGoal(7541, 90), 6787)
  assert.equal(
    coverageGoal(Number.MAX_SAFE_INTEGER, 99),
    Number((BigInt(Number.MAX_SAFE_INTEGER) * 99n + 99n) / 100n),
  )
})

test('overlapping donor sets beat a greedy basket and buying the original set', () => {
  const target = [...'ABCDEF'].map((x) => part(x))
  const p = project(target, [
    set('original', 1100, target),
    set('greedy', 400, target.slice(0, 4)),
    set('left', 380, [target[0], target[1], target[4], part('extra')]),
    set('right', 380, [target[2], target[3], target[5]]),
    ...target.map((x) => set(x.part, 250, [x], { kind: 'loose', seller: 'vendor', shipping: 35 })),
  ])
  const { plan, looseOnly } = compare(highs, p)
  assert.equal(plan.status, 'complete')
  assert.equal(plan.total, 760)
  assert.deepEqual(
    plan.orders[0].purchases.map((x) => x.id),
    ['left', 'right'],
  )
  assert.deepEqual(plan.leftovers, [part('extra')])
  assert.equal(looseOnly?.total, 1535)
  p.settings.useSets = false
  assert.equal(optimize(highs, p).total, 1535)
})

test('co-optimizes set copies, owned, loose and seller fees without double counting', () => {
  const p = project(
    [part('a', 5), part('b', 3)],
    [
      set('bundle', 130, [part('a', 2), part('b')], { stock: 2, shipping: 150 }),
      set('same', 90, [part('b')], { kind: 'loose', shipping: 150, stock: 5 }),
      set('cheap', 10, [part('b')], { kind: 'loose', channel: 'other', shipping: 100, stock: 5 }),
    ],
    [part('a'), part('unused', 2)],
  )
  const plan = optimize(highs, p)
  assert.equal(plan.total, 500)
  assert.equal(plan.shipping, 150)
  assert.equal(plan.fromOwned, 1)
  assert.equal(plan.fromLoose, 1)
  assert.equal(plan.fromSets, 6)
  assert.deepEqual(plan.ownedRemaining, [part('unused', 2)])
  assert.equal(plan.orders[0].purchases[0].units, 2)
  p.settings.useOwned = false
  assert.deepEqual(optimize(highs, p).shortfall, [part('a')])
  p.settings.disabledChannels = ['local']
  assert.equal(optimize(highs, p).covered, 3)
  p.settings.inventoryOnly = true
  assert.equal(optimize(highs, p).total, 0)
  assert.equal(optimize(highs, p).missing, 8)
})

test('hidden flexibility never steals a visible piece or substitutes a different size', () => {
  const p = project(
    [part('1x1', 5, 'blue', 4), part('1x1', 2)],
    [
      set('rare', 100, [part('1x1', 1, 'blue')], { stock: 5, kind: 'loose' }),
      set('square', 1, [part('2x2')]),
      set('common', 10, [part('1x1', 1, 'black')], { stock: 8, kind: 'loose' }),
    ],
    [part('1x1', 3)],
  )
  assert.equal(optimize(highs, p).total, 500)
  p.settings.allowHiddenColors = true
  const { plan, exactOnly } = compare(highs, p)
  assert.equal(plan.total, 130)
  assert.equal(plan.swapped, 4)
  assert.equal(exactOnly?.total, 500)
  assert.deepEqual(plan.loose, [part('1x1', 1, 'blue'), part('1x1', 3, 'black')])
  assert.equal(plan.allocations.find((x) => x.color === 'red')?.qty, 2)
  p.offers[0].stock = 0
  assert.deepEqual(optimize(highs, p).shortfall, [part('1x1', 1, 'blue')])
})

test('equal cost favors exact colors, then fewer purchased pieces, even with zero prices', () => {
  const p = project(
    [part('1x1', 2, 'blue', 2)],
    [
      set('wrong', 0, [part('1x1', 2)]),
      set('extra', 0, [part('1x1', 4, 'blue')]),
      set('exact', 0, [part('1x1', 2, 'blue')]),
    ],
  )
  p.settings.allowHiddenColors = true
  const plan = optimize(highs, p)
  assert.deepEqual(
    plan.orders[0].purchases.map((x) => x.id),
    ['exact'],
  )
  assert.equal(plan.total, 0)
})

test('missing stock has an explicit quantity, never a zero-cost complete route', () => {
  const p = project([part('a', 3), part('b', 2)], [set('x', 10, [part('b')])])
  const plan = optimize(highs, p)
  assert.equal(plan.status, 'partial')
  assert.equal(plan.missing, 4)
  assert.deepEqual(plan.shortfall, [part('a', 3), part('b')])
  assert.equal(plan.total, 10)
  p.settings.useSets = false
  assert.equal(optimize(highs, p).missing, 5)
  assert.deepEqual(optimize(highs, p).orders, [])
})

test('minor units, IDs, numeric checks and duplicates', () => {
  assert.equal(money('0.29'), 29)
  assert.equal(money('12,3'), 1230)
  for (const x of ['.00', '1.235', '1e3', '1,234.50', '-2', 'NaN', '', '999999999999999.99']) {
    assert.throws(() => money(x))
  }
  assert.deepEqual(mergeRows([part('01'), part('1'), part('01', 2, 'red', 1)], 'custom', true), [
    part('01', 3, 'red', 1),
    part('1'),
  ])
  assert.throws(() => validateProject(project([part('a', 1, 'red', 2)])), /hidden/)
  assert.throws(() => validateProject(project([part('a', -1)])), /quantity/)
  const offer = set('x', 10, [part('a')])
  for (const bad of [
    { stock: -1 },
    { stock: 1.5 },
    { price: -1 },
    { price: Infinity },
    { items: [] },
    { shipping: -1 },
  ]) {
    assert.throws(() => validateProject(project([part('a')], [{ ...offer, ...bad }])))
  }
  assert.throws(() => validateProject(project([part('a')], [offer, offer])), /Duplicate/)
  assert.throws(
    () => validateProject(project([part('a')], [offer, { ...offer, id: 'y', shipping: 5 }])),
    /one shipping fee/,
  )
})

// A deliberately independent oracle enumerates every possible basket. Each
// physical piece can match only one demand slot, via bipartite augmenting paths.
function evaluate(p: Project, copies: number[]) {
  const sources: Item[] = []
  let cost = 0,
    pieces = 0
  const sellers = new Map<string, { o: Offer; subtotal: number }>()
  const unpack = (rows: Item[]) =>
    rows.forEach((x) => {
      for (let i = 0; i < x.qty; i++) sources.push(x)
    })
  if (p.settings.useOwned) unpack(p.owned)
  copies.forEach((units, i) => {
    if (!units) return
    const o = p.offers[i]
    const key = JSON.stringify([o.channel, o.seller])
    const basket = sellers.get(key) || { o, subtotal: 0 }
    basket.subtotal += o.price * units
    sellers.set(key, basket)
    const start = sources.length
    for (let n = 0; n < units; n++) unpack(o.items)
    pieces += sources.length - start
  })
  for (const { o, subtotal } of sellers.values()) {
    if (subtotal < (o.minimum || 0)) return undefined
    cost +=
      subtotal +
      (o.threshold && subtotal >= o.threshold ? o.reducedShipping || 0 : o.shipping) +
      (o.waiveServiceAt && subtotal >= o.waiveServiceAt ? 0 : o.service || 0)
  }
  if (p.settings.budget !== undefined && cost > p.settings.budget) return undefined
  const slots: { part: string; color: string; flex: boolean }[] = []
  for (const t of p.target)
    for (let j = 0; j < t.qty; j++) {
      slots.push({
        part: t.part,
        color: t.color,
        flex: p.settings.allowHiddenColors && j < (t.hidden || 0),
      })
    }
  const assignment = new Map<number, number>()
  function attach(slot: number, visited: Set<number>, allowSwap: boolean): boolean {
    const t = slots[slot]
    for (const [i, s] of sources.entries()) {
      if (visited.has(i) || s.part !== t.part || (s.color !== t.color && !(allowSwap && t.flex)))
        continue
      visited.add(i)
      const other = assignment.get(i)
      if (other === undefined || attach(other, visited, allowSwap)) {
        assignment.set(i, slot)
        return true
      }
    }
    return false
  }
  slots.forEach((_, i) => attach(i, new Set(), false))
  const exact = assignment.size
  assignment.clear()
  slots.forEach((_, i) => attach(i, new Set(), true))
  if (p.settings.coveragePercent) {
    const goal = Math.ceil((slots.length * p.settings.coveragePercent) / 100)
    return [-Math.min(assignment.size, goal), cost, -assignment.size, 0 - exact, pieces]
  }
  return [-assignment.size, cost, 0 - exact, pieces]
}

function oracle(p: Project) {
  let best: number[] | undefined
  const chosen: number[] = []
  function visit(index: number) {
    if (index === p.offers.length) {
      const metrics = evaluate(p, chosen)
      if (!metrics) return
      const n = best ? metrics.findIndex((v, i) => v !== best![i]) : -1
      if (!best || (n >= 0 && metrics[n] < best[n])) best = metrics
      return
    }
    const o = p.offers[index]
    const enabled =
      !p.settings.inventoryOnly &&
      o.items.some((x) =>
        p.target.some(
          (t) =>
            t.part === x.part &&
            (t.color === x.color || (p.settings.allowHiddenColors && t.hidden)),
        ),
      ) &&
      (!p.settings.newOnly || o.condition === 'new') &&
      (o.kind === 'set' ? p.settings.useSets : p.settings.useLoose) &&
      !p.settings.disabledChannels.includes(o.channel)
    for (let i = 0; i <= (enabled ? o.stock : 0); i++) {
      chosen[index] = i
      visit(index + 1)
    }
  }
  visit(0)
  return best
}

test('a feasible zero-gap price is checked for a one-cent improvement before surplus ties', (t) => {
  const p = project(
    [part('plate')],
    [set('exact', 201, [part('plate')]), set('spare', 200, [part('plate', 2)])],
  )
  // Simulate a first price solve that returns a feasible basket one cent
  // above the actual optimum. The second pass must recover the cheaper one.
  const withModel = highs.withModel.bind(highs)
  let injected = 0
  let inject = true
  t.mock.method(highs, 'withModel', (run: (m: Model) => unknown) =>
    withModel((m) => {
      const pass = m.passModel.bind(m)
      m.passModel = (input) => {
        if (!inject || input.colCost?.[0] !== 201) return pass(input)
        inject = false
        injected++
        const cost = Array.from(input.colCost)
        cost[0] = 199
        return pass({ ...input, colCost: cost })
      }
      return run(m)
    }),
  )
  for (const budget of [undefined, 201]) {
    inject = true
    p.settings.budget = budget
    const result = optimize(highs, p)
    assert.equal(result.covered, 1)
    assert.equal(result.total, 200)
    assert.equal(result.orders[0].purchases[0].id, 'spare')
    assert.equal(result.leftovers[0].qty, 1)
  }
  assert.equal(injected, 2)
})

test('a quoted figure can bound donor prices without hiding a cheaper bundle or double counting', () => {
  const pilot = [part('head'), part('hair'), part('uniform'), part('legs')]
  const target = [...pilot, part('wing'), part('tile')]
  for (const boxed of [false, true]) {
    const offers = [
      set('pilot', 900, pilot, {
        seller: 'figures',
        channel: 'BrickLink',
        origin: 'DK',
        quotedAt: '2026-01-01T00:00:00Z',
        shipping: 100,
      }),
      set('wings', 300, [part('wing')], { seller: 'parts', kind: 'loose' }),
      set('tile', 100, [part('tile')], { seller: 'parts', kind: 'loose' }),
      set('pack', 240, [part('wing'), part('tile')], { seller: 'donor' }),
      set('dear', 600, [part('wing'), part('tile')], { seller: 'alternative' }),
    ]
    if (boxed) offers.push(set('kit', 1239, target, { seller: 'complete' }))
    const p = project(target, offers)
    const r = optimize(highs, p)
    assert.equal(r.total, boxed ? 1239 : 1240)
    assert.equal(r.covered, 6)
    assert.deepEqual(r.leftovers, [])
    assert.deepEqual(
      r.orders.flatMap((o) => o.purchases.map((x) => x.id)).sort(),
      boxed ? ['kit'] : ['pack', 'pilot'],
    )
    assert.deepEqual([-r.covered, r.total, -r.covered, 6], oracle(p))
  }
})

test('a complete figure and loose pieces can meet the shop minimum without buying duplicates', () => {
  const figure = ['head', 'torso', 'legs', 'hair'].map((name) => part(name))
  const shop = { seller: 'parts', kind: 'loose' as const, minimum: 600, shipping: 150 }
  const p = project(
    [...figure, part('plate', 2), part('window')],
    [
      set('pilot', 1000, figure, { seller: 'figures', shipping: 200 }),
      set('cheap plate', 100, [part('plate')], { ...shop, stock: 5 }),
      set('other plate', 200, [part('plate')], shop),
      set('window', 300, [part('window')], shop),
      set('duplicate hair', 100, [part('hair')], shop),
    ],
  )
  const r = optimize(highs, p)
  assert.deepEqual([r.covered, r.total, r.shipping, r.fromSets, r.fromLoose], [7, 1950, 350, 4, 3])
  assert.deepEqual(r.leftovers, [])
  assert.deepEqual([-r.covered, r.total, r.swapped - r.covered, 7], oracle(p))
})

test('surplus inside a donor or required by a seller is counted even when credited demand is exact', () => {
  for (const minimum of [300, 400]) {
    for (const extra of [[], [part('unused')], [part('pilot')]]) {
      const shop = { seller: 'parts', kind: 'loose' as const, minimum, shipping: 95 }
      const p = project(
        [part('pilot'), part('helmet'), part('plate', 3)],
        [
          set('donor', 900, [part('pilot'), part('helmet'), ...extra]),
          set('plate', 100, [part('plate')], { ...shop, stock: 5 }),
        ],
      )
      const r = optimize(highs, p)
      const surplus = r.leftovers.reduce((sum, item) => sum + item.qty, 0)
      assert.equal(r.covered, 5)
      assert.equal(r.total, 995 + minimum)
      assert.equal(surplus, (minimum === 400 ? 1 : 0) + extra.length)
      assert.deepEqual([-r.covered, r.total, r.swapped - r.covered, r.covered + surplus], oracle(p))
    }
  }
})

test('agrees with exhaustive baskets and per-piece matching on 250 seeded markets with and without order rules', () => {
  let seed = 41072
  const draw = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return Math.floor((seed / 4294967296) * n)
  }
  const randomPart = () => part(String(draw(2)), 1 + draw(2), String(draw(3)))
  for (let trial = 0; trial < 250; trial++) {
    const target = Array.from({ length: 1 + draw(5) }, () => {
      const x = randomPart()
      return { ...x, hidden: draw(x.qty + 1) }
    })
    const offers = Array.from({ length: 1 + draw(5) }, (_, i) => {
      const seller = String(draw(2))
      const loose = draw(3) === 0
      return set(
        String(i),
        draw(8),
        loose ? [{ ...randomPart(), qty: 1 }] : [randomPart(), randomPart()],
        {
          seller,
          shipping: seller === '1' ? 3 : 0,
          channel: String(draw(2)),
          stock: 1 + draw(2),
          kind: loose ? 'loose' : 'set',
        },
      )
    })
    const p = project(target, offers, [randomPart()])
    p.settings.allowHiddenColors = !!draw(2)
    if (!draw(4)) p.settings.disabledChannels = ['1']
    p.settings.useOwned = !!draw(3)
    const out = optimize(highs, p)
    const actual = [
      -out.covered,
      out.total,
      out.swapped - out.covered,
      out.fromLoose + out.fromSets + out.leftovers.reduce((s, x) => s + x.qty, 0),
    ]
    assert.deepEqual(actual, oracle(p), 'Trial ' + trial + ' ' + JSON.stringify(p))

    // Same enumerator, with basket eligibility, two delivery rates and a spend limit.
    p.settings.budget = trial % 3 ? trial % 23 : undefined
    p.settings.newOnly = trial % 7 === 0
    p.offers.forEach((o, j) => {
      o.condition = j % 2 ? 'used' : 'new'
      if (o.seller === '1') {
        o.minimum = trial % 6 || undefined
        o.threshold = 4 + (trial % 9)
        o.reducedShipping = trial % 2
        o.service = 4
        o.waiveServiceAt = 3 + (trial % 8)
      }
    })
    const constrained = optimize(highs, p)
    const uncapped = oracle({ ...p, settings: { ...p.settings, budget: undefined } })!
    assert.equal(
      constrained.maxAvailable,
      Math.abs(uncapped[0]),
      'Available stock in trial ' + trial,
    )
    assert.deepEqual(
      [
        -constrained.covered,
        constrained.total,
        constrained.swapped - constrained.covered,
        constrained.fromSets +
          constrained.fromLoose +
          constrained.leftovers.reduce((s, x) => s + x.qty, 0),
      ],
      oracle(p),
      'Delivery trial ' + trial + ' ' + JSON.stringify(p),
    )
    p.settings.coveragePercent = 1 + ((trial * 41) % 99)
    const goal = Math.ceil(
      (p.target.reduce((sum, t) => sum + t.qty, 0) * p.settings.coveragePercent) / 100,
    )
    const partial = optimize(highs, p)
    assert.equal(partial.maxAvailable, constrained.maxAvailable)
    assert.deepEqual(
      [
        -Math.min(goal, partial.covered),
        partial.total,
        -partial.covered,
        partial.swapped - partial.covered,
        partial.fromSets + partial.fromLoose + partial.leftovers.reduce((s, x) => s + x.qty, 0),
      ],
      oracle(p),
      'Coverage trial ' + trial + ' ' + JSON.stringify(p),
    )
  }
})
