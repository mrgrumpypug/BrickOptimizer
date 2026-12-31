import type { Estimate } from './lookup.ts'
import type { Highs } from 'highs'
import {
  count,
  coverageGoal,
  itemKey,
  mergeRows,
  safe,
  sellerKey,
  validateProject,
  sameContents,
  shippingDue,
  activeBill,
  serviceDue,
  orderTerms,
} from './project.ts'
import type { Item, Need, Offer, Project } from './project.ts'
import { choose } from './solver.ts'

export interface Allocation extends Item {
  /** Target color stays in color. A different actualColor is an approved hidden swap. */
  actualColor: string
  source: string | null
}
export interface Purchase extends Omit<Offer, 'items' | 'stock' | 'shipping'> {
  units: number
  pieces: number
  used: number
}
export interface Order {
  channel: string
  seller: string
  shipping: number
  /** Included in shipping, separately itemized for verification. */
  service?: number
  batch?: number
  subtotal: number
  nativeSubtotal?: { currency: string; amount: number }
  purchases: Purchase[]
}
export interface Summary {
  required: number
  covered: number
  missing: number
  total: number
}
export interface Plan extends Summary {
  status: 'complete' | 'partial'
  mode: 'inventory' | 'shopping'
  currency: Project['currency']
  catalog: Project['catalog']
  subtotal: number
  shipping: number
  fromOwned: number
  fromSets: number
  fromLoose: number
  swapped: number
  goal?: { percent: number; pieces: number; reached: boolean }
  orders: Order[]
  allocations: Allocation[]
  shortfall: Need[]
  /** Coverage before any spending limit, with the same enabled stock. */
  maxAvailable: number
  stockShortfall?: Item[]
  loose: Item[]
  leftovers: Item[]
  ownedRemaining: Item[]
}
export interface Comparison {
  plan: Plan
  estimates?: Estimate[]
  pick?: Summary & { shipping: number; orders: number }
  looseOnly?: Summary
  exactOnly?: Summary
  rebuild?: Summary
  original?: { id: string; total: number; shipping: number; seller: string; url?: string }
}

export function originalSet(p: Project, o: Offer) {
  return !!p.lookup && o.setNumber === p.lookup.setNumber && sameContents(p.target, o.items)
}

export function eligible(p: Project) {
  const s = p.settings
  if (s.inventoryOnly) return []
  const disabled = new Set(s.disabledChannels)
  return p.offers.filter(
    (o) =>
      o.stock &&
      !disabled.has(o.channel) &&
      (!s.newOnly || o.condition === 'new') &&
      (o.kind === 'set' ? s.useSets && (s.includeOriginal || !originalSet(p, o)) : s.useLoose),
  )
}

function compute(highs: Highs, p: Project): Plan {
  const target = activeBill(p)
  const percent = p.settings.inventoryOnly ? undefined : p.settings.coveragePercent
  const goal = percent === undefined ? undefined : coverageGoal(count(target), percent)
  const flexible = p.settings.allowHiddenColors
  const owned = p.settings.useOwned ? p.owned : []
  const { selected, maxCovered, maxAvailable, stockShortfall, cost } = choose(
    highs,
    target,
    owned,
    eligible(p),
    flexible,
    p.catalog === 'rebrickable',
    p.settings.budget,
    goal,
  )
  const orders = new Map<string, Order>()
  const purchases = new Map<string, Purchase>()
  const loose: Item[] = []
  type Bin = Item & { source: string | null }
  const bins: Bin[] = []
  const exact = new Map<string, Bin[]>()
  const byPart = new Map<string, Bin[]>()
  function index(map: Map<string, Bin[]>, key: string, bin: Bin) {
    const list = map.get(key)
    if (list) list.push(bin)
    else map.set(key, [bin])
  }
  function deposit(item: Item, source: string | null) {
    const bin = { ...item, source }
    bins.push(bin)
    index(exact, itemKey(item), bin)
    if (p.catalog !== 'rebrickable' || item.color !== '9999') index(byPart, item.part, bin)
  }
  for (const item of owned) deposit(item, null)
  for (const { offer, units, batch } of selected) {
    const { items, stock: _, shipping, ...listing } = offer
    const { id, kind, channel, seller, price } = listing
    const key = sellerKey(offer) + '#' + batch
    if (purchases.has(id) || units > offer.stock) throw new Error('Duplicate or oversold listing.')
    const order: Order = orders.get(key) || {
      channel,
      seller,
      shipping,
      ...(offer.maxLines ? { batch } : {}),
      subtotal: 0,
      purchases: [],
    }
    const purchase = { ...listing, units, pieces: count(items) * units, used: 0 }
    order.purchases.push(purchase)
    purchases.set(id, purchase)
    order.subtotal += price * units
    orders.set(key, order)
    for (const item of items) {
      const stock = { ...item, qty: item.qty * units }
      if (kind === 'loose') loose.push(stock)
      deposit(stock, id)
    }
  }

  const allocations: Allocation[] = []
  let fromOwned = 0,
    fromSets = 0,
    fromLoose = 0,
    swapped = 0
  function take(row: Need, requested: number, candidates: Bin[] | undefined) {
    if (!requested || !candidates) return requested
    for (const bin of candidates) {
      if (!bin.qty) continue
      const qty = Math.min(requested, bin.qty)
      requested -= qty
      bin.qty -= qty
      allocations.push({
        part: row.part,
        color: row.color,
        actualColor: bin.color,
        qty,
        source: bin.source,
      })
      if (bin.color !== row.color) swapped += qty
      if (bin.source === null) fromOwned += qty
      else {
        const purchase = purchases.get(bin.source)!
        purchase.used += qty
        if (purchase.kind === 'set') fromSets += qty
        else fromLoose += qty
      }
      if (!requested) break
    }
    return requested
  }

  // First assign exact colors to every row. Only then may surplus stock
  // fill flexible slots. Visible units have priority within each row.
  const unfilled = target.map((row) => {
    const missing = take(row, row.qty, exact.get(itemKey(row)))
    const flex = flexible ? Math.min(missing, row.hidden || 0) : 0
    return { row, fixed: missing - flex, flex, missing }
  })
  const shortfall: Need[] = []
  for (const { row, fixed, flex, missing } of unfilled) {
    const unmatched = take(row, flex, byPart.get(row.part))
    const qty = fixed + unmatched
    const hidden = flexible ? unmatched : Math.min(missing, row.hidden || 0)
    if (qty)
      shortfall.push({ part: row.part, color: row.color, qty, ...(hidden ? { hidden } : {}) })
  }
  const left: Item[] = [],
    ownedRemaining: Item[] = []
  for (const { part, color, qty, source } of bins) {
    if (qty > 0) (source === null ? ownedRemaining : left).push({ part, color, qty })
  }
  const required = count(target),
    covered = fromOwned + fromSets + fromLoose,
    missing = count(shortfall)
  let subtotal = 0,
    shipping = 0
  for (const order of orders.values()) {
    const terms = orderTerms(order.purchases[0])
    const { minimum, maxLines } = terms
    const basis = order.purchases.reduce((s, q) => safe(s + orderTerms(q).price * q.units), 0)
    if (maxLines && order.purchases.length > maxLines)
      throw new Error('Order exceeds the seller line limit.')
    if (terms.native) order.nativeSubtotal = { currency: terms.native.currency, amount: basis }
    const service = serviceDue(terms, basis)
    if (service) order.service = service
    if (minimum && basis < minimum) throw new Error('Order is below the seller minimum.')
    order.shipping = shippingDue({ ...terms, shipping: order.shipping }, basis)
    subtotal += order.subtotal
    shipping += order.shipping
  }
  const total = safe(subtotal + shipping)
  if (
    covered !== maxCovered ||
    covered > maxAvailable ||
    maxAvailable > required ||
    (stockShortfall && count(stockShortfall) !== required - maxAvailable) ||
    required !== covered + missing ||
    total !== cost ||
    fromOwned + count(ownedRemaining) !== count(owned) ||
    fromSets + fromLoose + count(left) !==
      Array.from(purchases.values()).reduce((sum, x) => sum + x.pieces, 0)
  ) {
    throw new Error('The reconstructed plan did not balance. Check input quantities and prices.')
  }
  return {
    status: missing ? 'partial' : 'complete',
    mode: p.settings.inventoryOnly ? 'inventory' : 'shopping',
    currency: p.currency,
    catalog: p.catalog,
    required,
    covered,
    missing,
    total,
    subtotal,
    shipping,
    fromOwned,
    fromSets,
    fromLoose,
    swapped,
    ...(goal !== undefined && percent !== undefined
      ? { goal: { percent, pieces: goal, reached: covered >= goal } }
      : {}),
    orders: Array.from(orders.values()),
    allocations,
    shortfall,
    maxAvailable,
    stockShortfall,
    loose: mergeRows(loose, p.catalog),
    leftovers: mergeRows(left, p.catalog),
    ownedRemaining,
  }
}

export function optimize(highs: Highs, input: unknown): Plan {
  return compute(highs, validateProject(input))
}

/** The worker can reuse solved routes when only the route selector changed.
 * Comparing the whole normalized input avoids reusing results after any edit. */
export interface RouteCache {
  key?: string
  plans: Map<string, Plan>
}
export function compare(highs: Highs, input: unknown, cache?: RouteCache): Comparison {
  const p = validateProject(input)
  if (cache) {
    const key = p.lookup
      ? JSON.stringify({
          ...p,
          lookup: { ...p.lookup, estimates: undefined },
          settings: {
            ...p.settings,
            useSets: undefined,
            useLoose: undefined,
            includeOriginal: undefined,
          },
        })
      : undefined
    if (!key || cache.key !== key) cache.plans.clear()
    cache.key = key
  }
  function calculate(settings: Project['settings']) {
    const key = JSON.stringify([
      settings.useSets,
      settings.useLoose,
      !!settings.includeOriginal,
      settings.allowHiddenColors,
    ])
    if (cache?.key && cache.plans.has(key)) return cache.plans.get(key)!
    const plan = compute(highs, { ...p, settings })
    if (cache?.key) cache.plans.set(key, plan)
    return plan
  }
  const plan = calculate(p.settings)
  const result: Comparison = { plan }
  const scenario = (settings: Partial<Project['settings']>): Summary => {
    const { required, covered, missing, total } = calculate({ ...p.settings, ...settings })
    return { required, covered, missing, total }
  }
  if (
    !p.settings.inventoryOnly &&
    p.settings.useLoose &&
    p.settings.useSets &&
    eligible(p).some((o) => o.kind === 'loose')
  ) {
    // A proven optimum using no sets is also feasible and optimal in the
    // loose-only subset. Do not copy the wider market's stock diagnostics.
    if (plan.orders.every((o) => o.purchases.every((q) => q.kind === 'loose'))) {
      const { required, covered, missing, total } = plan
      result.looseOnly = { required, covered, missing, total }
    } else result.looseOnly = scenario({ useSets: false, includeOriginal: false })
  }
  if (p.lookup && !p.settings.inventoryOnly) {
    const estimates = p.lookup.estimates?.filter((e) => e.buildOnly === !!p.settings.buildOnly)
    if (estimates?.length) result.estimates = estimates
    // Standalone shop comparison uses all requested parts at list price,
    // before applying a personal budget, inventory or channel preferences.
    const pick = p.offers.filter((o) => o.channel === 'Pick a Brick' && o.elementId && o.stock)
    if (pick.length) {
      let cart = cache?.plans.get('standalone-pick')
      if (!cart) {
        cart = compute(highs, {
          ...p,
          offers: pick,
          settings: {
            ...p.settings,
            budget: undefined,
            coveragePercent: undefined,
            useLoose: true,
            useSets: false,
            useOwned: false,
            disabledChannels: [],
            allowHiddenColors: false,
          },
        })
        cache?.plans.set('standalone-pick', cart)
      }
      const { required, covered, missing, total, shipping, orders } = cart
      result.pick = { required, covered, missing, total, shipping, orders: orders.length }
    }
    for (const o of p.offers) {
      if (
        !originalSet(p, o) ||
        !o.stock ||
        p.settings.disabledChannels.includes(o.channel) ||
        (p.settings.newOnly && o.condition !== 'new') ||
        o.price < (o.minimum || 0)
      )
        continue
      const shipping = shippingDue(o, o.price)
      const total = safe(o.price + shipping)
      if (!result.original || result.original.total > total)
        result.original = { id: o.id, seller: o.seller, shipping, total, url: o.url }
    }
    if (p.settings.useSets && p.settings.useLoose && p.settings.includeOriginal && result.original)
      result.rebuild = scenario({ includeOriginal: false })
  }
  if (p.settings.allowHiddenColors && p.target.some((row) => row.hidden)) {
    result.exactOnly = scenario({ allowHiddenColors: false })
  }
  return result
}
