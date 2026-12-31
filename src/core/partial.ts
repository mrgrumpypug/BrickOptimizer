import { itemKey, safe, sellerKey, shippingDue } from './project.ts'
import type { Item, Offer } from './project.ts'

interface Listing {
  offer: Offer
  col: number
}
type Buy = { offer: Offer; units: number; batch: number }
type Cart = { selected: Buy[]; units: number; cost: number }
type Tier = { spend: number; fee: number }

export type Pair = {
  shops: { rows: Listing[]; spend: number }[]
  needs: Map<string, number>
  upper: number
  have: number
  cost: number
}

// At a unique pair of order thresholds the two subtotals are fixed. Every
// positive weighting of them bounds the number of pieces we can afford.
// Use small integer ratios to tighten that bound without rounding prices.
function fixedPair(
  groups: Listing[][],
  mask: number,
  minimum: number,
  cheapestGoods: number,
  needs: Map<string, number>,
  limits: number[],
  have: number,
  want: number,
): Pair | undefined {
  const pair = groups.filter((_, i) => mask & (1 << i))
  if (pair.length !== 2 || minimum > Number.MAX_SAFE_INTEGER / 4) return
  const rates = pair.map((g) => tiers(g[0].offer))
  const candidates = rates[0]
    .flatMap((a) => rates[1].map((b) => [a, b]))
    .filter(([a, b]) => a.fee + b.fee + Math.max(cheapestGoods, a.spend + b.spend) <= minimum)
  if (candidates.length !== 1) return
  const [a, b] = candidates[0]
  if (!a.spend || !b.spend || a.spend + b.spend + a.fee + b.fee !== minimum) return
  const shops = pair.map((g, i) => ({
    rows: g.filter((r) => r.offer.price <= candidates[0][i].spend),
    spend: candidates[0][i].spend,
  }))
  if (
    shops.some(
      ({ rows }) =>
        !rows.length ||
        rows.some(
          ({ offer: o }) =>
            o.native || o.kind !== 'loose' || (o.maxLines && rows.length > o.maxLines),
        ),
    )
  )
    return
  let upper = Infinity
  for (const [x, y] of [
    [1, 1],
    [1, 2],
    [2, 1],
    [2, 3],
    [3, 2],
    [3, 4],
    [4, 3],
  ]) {
    let money = x * a.spend + y * b.spend
    const left = new Map(needs)
    const stock = shops.flatMap(({ rows }, i) =>
      rows.map(({ offer, col }) => ({
        price: offer.price * (i ? y : x),
        qty: limits[col],
        key: itemKey(offer.items[0]),
      })),
    )
    let units = 0
    for (const { price, qty, key } of stock.sort((l, r) => l.price - r.price)) {
      const n = left.get(key) || 0
      const take = Math.min(n, qty, price ? Math.floor(money / price) : n)
      money -= take * price
      units += take
      left.set(key, n - take)
    }
    upper = Math.min(upper, units)
  }
  if (upper >= want) return { shops, needs, upper, have, cost: minimum }
}

// Try a single-shop, exact, no-surplus basket. Failure to certify any
// objective (including free extra pieces) falls back to the full solver.
function cart(
  rows: Listing[],
  limits: number[],
  needs: Map<string, number>,
  goal: number,
  cap: number,
): Cart | undefined {
  const terms = rows[0].offer
  if (terms.native) return
  const remain = new Map(needs)
  const selected: Buy[] = []
  let subtotal = 0,
    units = 0
  for (const { offer: o, col } of rows
    .filter((x) => x.offer.kind === 'loose')
    .sort((a, b) => a.offer.price - b.offer.price)) {
    const key = itemKey(o.items[0])
    const need = remain.get(key) || 0
    let take = Math.min(need, limits[col], goal - units)
    if (!take) continue
    // At a lower subtotal the fees can only increase. A missed threshold
    // here can only discard a candidate, never establish optimality.
    if (o.price) {
      const fee = shippingDue(terms, safe(subtotal + take * o.price))
      take = Math.min(take, Math.floor((cap - subtotal - fee) / o.price))
    }
    if (take <= 0) continue
    selected.push({ offer: o, units: take, batch: 1 })
    remain.set(key, need - take)
    units += take
    subtotal = safe(subtotal + take * o.price)
    if (units === goal) break
  }
  if (
    !units ||
    subtotal < (terms.minimum || 0) ||
    (terms.maxLines && selected.length > terms.maxLines)
  )
    return
  const cost = safe(subtotal + shippingDue(terms, subtotal))
  if (cost <= cap) return { selected, units, cost }
}

function tiers(o: Offer): Tier[] {
  // Foreign sellers have fixed shipping. Relax native minimums and service
  // fees here to avoid using rounded unit conversions for their thresholds.
  if (o.native) return [{ spend: 0, fee: o.shipping }]
  const min = o.minimum || 0
  return [...new Set([min, o.threshold || 0, o.waiveServiceAt || 0])]
    .filter((spend) => spend >= min)
    .map((spend) => ({ spend, fee: shippingDue(o, spend) }))
}

/** Price certificate for small numbers of sellers. A bundle is relaxed into
 * individual units at a rounded-down share of its price. Even if every
 * useful piece is taken this never overcharges for the bundle. Within each
 * seller combination, take the cheapest units respecting part/color counts,
 * then bound the order minimums and fees for every possible discount tier.
 * Otherwise pass the valid bounds to the integer model. A seller can be
 * excluded only if no competitive subset containing that shop remains.
 */
export function partialBounds(
  target: Item[],
  owned: Item[],
  listings: Listing[],
  limits: number[],
  goal: number,
  requireGoal: boolean,
  cap = Number.MAX_SAFE_INTEGER,
) {
  const needs = new Map(target.map((row) => [itemKey(row), row.qty]))
  let have = 0
  for (const row of owned) {
    const key = itemKey(row)
    const n = needs.get(key) || 0
    have += Math.min(n, row.qty)
    needs.set(key, Math.max(0, n - row.qty))
  }
  const want = goal - have
  if (want <= 0) return
  const shops = new Map<string, Listing[]>()
  for (const l of listings) {
    if (!limits[l.col]) continue
    const k = sellerKey(l.offer)
    const rows = shops.get(k) ?? []
    rows.push(l)
    shops.set(k, rows)
    // Subset enumeration is exponential. Larger markets use the MIP directly.
    if (shops.size > 6) return
  }
  const groups = [...shops.values()]
  const best = groups
    .map((g) => cart(g, limits, needs, want, cap))
    .filter((c): c is Cart => !!c)
    .sort((a, b) => b.units - a.units || a.cost - b.cost)[0]
  if (!best && !requireGoal) return
  const units = requireGoal ? want : best.units
  const limit = best?.units === want ? best.cost : cap
  const rows: { mask: number; sku: string; price: number; qty: number }[] = []
  const fees = groups.map((g, i) => {
    for (const { offer: o, col } of g) {
      if (o.price > limit) continue
      const matches = o.items.flatMap((x) => {
        const sku = itemKey(x)
        const qty = Math.min(x.qty, needs.get(sku) || 0)
        return qty ? [{ sku, qty }] : []
      })
      const total = matches.reduce((n, x) => n + x.qty, 0)
      if (!total) continue
      const price = Number(BigInt(o.price) / BigInt(total))
      for (const { sku, qty } of matches)
        rows.push({ mask: 1 << i, sku, price, qty: Math.min(needs.get(sku)!, qty * limits[col]) })
    }
    return tiers(g[0].offer)
  })
  rows.sort((a, b) => a.price - b.price)
  let minimum = Infinity,
    next = Infinity,
    active = 0,
    winning = 0,
    cheapestGoods = 0
  for (let subset = 1; subset < 1 << groups.length; subset++) {
    let rates: Tier[] = [{ spend: 0, fee: 0 }]
    for (let i = 0; i < groups.length; i++) {
      if (subset & (1 << i))
        rates = rates
          .flatMap((r) =>
            fees[i].map((t) => ({
              spend: safe(r.spend + t.spend),
              fee: safe(r.fee + t.fee),
            })),
          )
          .filter((t) => t.spend + t.fee <= limit)
    }
    if (!rates.length) continue
    const left = new Map(needs)
    let pieces = 0,
      cost = 0
    for (const row of rows) {
      if (!(row.mask & subset)) continue
      const n = left.get(row.sku)!
      const take = Math.min(n, row.qty, units + 1 - pieces)
      if (!take) continue
      left.set(row.sku, n - take)
      pieces += take
      cost = safe(cost + take * row.price)
      if (pieces >= units) {
        const bound = (amount: number) =>
          rates.reduce(
            (low, r) =>
              Math.min(low, Math.max(r.spend, cost - (pieces - amount) * row.price) + r.fee),
            Infinity,
          )
        const low = bound(units)
        if (low < minimum) {
          winning = subset
          cheapestGoods = cost - (pieces - units) * row.price
          minimum = low
        } else if (low === minimum && winning !== subset) winning = 0
        if (low <= limit) active |= subset
        if (pieces > units) {
          next = Math.min(next, bound(pieces))
          break
        }
      }
    }
  }
  if (!active || minimum > limit) return
  if (best && best.units === units && minimum === best.cost && next > limit)
    return { cart: { selected: best.selected, maxCovered: have + units, cost: best.cost } }
  if (requireGoal)
    return {
      pair: fixedPair(groups, winning, minimum, cheapestGoods, needs, limits, have, want),
      minimum,
      exclude: groups.flatMap((rows, i) => (active & (1 << i) ? [] : rows.map((r) => r.col))),
    }
}
