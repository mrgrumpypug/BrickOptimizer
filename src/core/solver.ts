import type { Highs } from 'highs'
import { partialBounds, type Pair } from './partial.ts'
import { count, itemKey, safe, sellerKey, shippingDue, orderTerms } from './project.ts'
import type { Item, Need, Offer } from './project.ts'

type Terms = Map<number, number>
type Supply = { owned: number; available: number; terms: Terms }
type Selection = { offer: Offer; units: number; batch: number }

/** Balance spend across the minimum number of carts. This is only a certificate
 * attempt, never an approximate substitute for the optimal price. */
function packOrders(selected: Selection[]) {
  const groups = new Map<string, Selection[]>()
  for (const s of selected) {
    if (!s.offer.maxLines) continue
    const k = sellerKey(s.offer)
    const group = groups.get(k) || []
    group.push(s)
    groups.set(k, group)
  }
  for (const rows of groups.values()) {
    const terms = rows[0].offer
    const cap = terms.maxLines!
    if (rows.length <= cap) continue
    const bins = Array.from({ length: Math.ceil(rows.length / cap) }, (_, i) => ({
      batch: i + 1,
      value: 0,
      n: 0,
    }))
    const amount = (r: Selection) => r.offer.price * r.units
    let subtotal = 0
    for (const row of rows.sort((a, b) => amount(b) - amount(a))) {
      const dest = bins.filter((b) => b.n < cap).sort((a, b) => a.value - b.value || a.n - b.n)[0]
      row.batch = dest.batch
      dest.value += amount(row)
      dest.n++
      subtotal += amount(row)
    }
    const charge = bins.reduce((n, b) => safe(n + shippingDue(terms, b.value)), 0)
    if (charge !== shippingDue(terms, subtotal)) return false
  }
  return true
}

function supply(): Supply {
  return { owned: 0, available: 0, terms: new Map() }
}

function add(s: Supply, n: number, col?: number, stock = 1) {
  s.available = safe(s.available + n * stock)
  if (col === undefined) s.owned += n
  else s.terms.set(col, (s.terms.get(col) || 0) + n)
}

/** The model contains numeric columns only. No user labels are evaluated as LP syntax. */
class Matrix {
  limits: number[] = []
  coverage: number[] = []
  prices: number[] = []
  pieces: number[] = []
  exact: number[] = []
  indices: number[] = []
  values: number[] = []
  starts = [0]
  lower: number[] = []
  upper: number[] = []
  exactDemand: number[] = []

  variable(limit: number, price = 0, pieces = 0, exact = 0) {
    this.coverage.push(0)
    this.prices.push(price)
    this.pieces.push(pieces)
    this.exact.push(exact)
    return this.limits.push(limit) - 1
  }

  row(terms: Terms, lower: number, upper = Infinity) {
    for (const [column, value] of terms) {
      if (!value) continue
      this.indices.push(column)
      this.values.push(value)
    }
    this.starts.push(this.indices.length)
    this.lower.push(lower)
    this.upper.push(upper)
  }

  solve(
    highs: Highs,
    floor: number,
    options: { goal?: number; capped?: boolean; priceFloor?: number; optional?: boolean } = {},
  ): number[] {
    const { goal, capped = false, priceFloor = 0, optional = false } = options
    // The negative coverage coefficients count distinct units of demand.
    // Without a cap the stock bound is attainable. With a cap, first maximize
    // progress up to the requested count. Once attained, prioritize spend and
    // only then maximize actual coverage (a donor can contribute extra units).
    let progress: number[] = []
    if (goal !== undefined && goal > 0) {
      const terms = new Map(this.coverage.map((c, i) => [i, c]))
      if (capped) {
        const col = this.variable(goal)
        terms.set(col, 1)
        progress = Array<number>(col + 1).fill(0)
        progress[col] = -1
      }
      this.row(terms, -Infinity, capped ? 0 : -goal)
    }
    const numCols = this.limits.length
    if (!numCols) return []
    const objectives = [
      ...(goal === undefined
        ? [this.coverage, this.prices]
        : [progress, this.prices, this.coverage]),
      this.exact,
      this.pieces,
    ].filter((x) => x.some(Boolean))
    let result: number[] = []
    let coverageRow: number | undefined
    // Each pass fixes the preceding optimum exactly. One cent always matters more
    // than another tie-break, even on large inventories.
    for (const [i, colCost] of objectives.entries()) {
      let exactUpper: number[] | undefined
      let minimumUnits = 0
      if (colCost === this.pieces && result.length) {
        const bought = this.pieces.reduce((n, c, j) => safe(n + c * result[j]), 0)
        // If every bought unit was required, no equal-cost solution can buy fewer.
        const lower = this.coverage.some(Boolean)
          ? this.coverage.reduce((n, c, j) => safe(n - c * result[j]), floor)
          : floor
        if (bought === lower) break
        // A figure or small bundle can fit the bill exactly. Try tight rows
        // at the proven price if the incumbent bundles could fit by count.
        // The size test only selects a shortcut. Credits can be clipped, so
        // the certificate below still counts every actual piece purchased.
        const bundled = this.pieces.reduce((n, c, j) => (c > 1 ? safe(n + c * result[j]) : n), 0)
        if (this.exactDemand.length && lower > 0 && bundled <= lower) {
          minimumUnits = lower
          exactUpper = this.upper.slice()
          for (const row of this.exactDemand) exactUpper[row] = this.lower[row]
        }
      }
      const pass = (upper: number[], restricted = false, objective = colCost) =>
        highs.withModel((model) => {
          const numRows = this.lower.length
          model.options.set('output_flag', false)
          model.options.set('mip_rel_gap', 0)
          model.options.set('mip_abs_gap', 0)
          model.options.set('mip_feasibility_tolerance', 1e-9)
          model.passModel({
            numCols,
            numRows,
            colCost: objective,
            colLower: new Float64Array(numCols),
            colUpper: this.limits,
            rowLower: this.lower,
            rowUpper: upper,
            matrix: {
              format: 'csr',
              numCols,
              numRows,
              starts: this.starts,
              indices: this.indices,
              values: this.values,
            },
            integrality: new Int32Array(numCols).fill(highs.constants.variableType.integer),
          })
          // Every preceding pass is a feasible integer incumbent for the next
          // objective, including a cent-exact optimum on large seller baskets.
          if (!restricted && result.length) model.setSolution({ colValue: result })
          const status = model.run().modelStatus
          if (restricted && status === highs.constants.modelStatus.infeasible) return undefined
          if (status !== highs.constants.modelStatus.optimal)
            throw new Error(
              'Solver did not prove an optimum (status ' + status + '). No plan was issued.',
            )
          const values = Array.from(model.getSolution().colValue, (v, j) => {
            const qty = safe(Math.round(v))
            if (Math.abs(qty - v) > 1e-6 || qty < 0 || qty > this.limits[j])
              throw new Error('Unexpected noninteger or out-of-stock solver result.')
            return qty
          })
          for (let r = 0; r < numRows; r++) {
            let value = 0
            for (let k = this.starts[r]; k < this.starts[r + 1]; k++)
              value = safe(value + values[this.indices[k]] * this.values[k])
            if (value < this.lower[r] || value > upper[r])
              throw new Error('Solver result failed the integer feasibility check.')
          }
          return values
        })
      if (exactUpper) {
        const exact = pass(exactUpper, true)
        if (exact && this.pieces.reduce((n, c, j) => safe(n + c * exact[j]), 0) === minimumUnits)
          return exact
      }
      const candidate = pass(this.upper, optional)
      if (!candidate) return []
      result = candidate
      if (i + 1 === objectives.length && colCost !== this.prices) continue
      const score = () => colCost.reduce((total, c, j) => safe(total + c * result[j]), 0)
      let optimum = score()
      const row = this.lower.length
      this.row(new Map(colCost.map((v, j) => [j, v])), optimum, optimum)
      if (colCost === this.coverage) coverageRow = row
      // On large baskets with several thresholds, a zero-gap solver result
      // can still miss a cent. Challenge the price with a strict integer bound
      // and no incumbent before fixing it for subsequent ties.
      if (colCost === this.prices && optimum > priceFloor) {
        // Net fees are nonnegative. Exclude unaffordable purchases from
        // both the challenge and the later tie-breaks, never the fee flags.
        for (const [j, price] of this.prices.entries())
          if (this.pieces[j] && price > 0)
            this.limits[j] = Math.min(this.limits[j], Math.floor(optimum / price))
        this.lower[row] = -Infinity
        while (optimum > priceFloor) {
          this.upper[row] = optimum - 1
          // With a budget we can ask how many pieces still fit instead of
          // forcing an infeasible basket. The coverage objective is negative.
          const cap = this.upper.slice()
          if (coverageRow !== undefined) cap[coverageRow] = Infinity
          const cheaper = pass(cap, true, coverageRow === undefined ? colCost : this.coverage)
          if (!cheaper) break
          if (coverageRow !== undefined) {
            const achieved = this.coverage.reduce((n, c, j) => safe(n + c * cheaper[j]), 0)
            if (achieved > this.lower[coverageRow]) break
          }
          result = cheaper
          optimum = score()
        }
        this.lower[row] = this.upper[row] = optimum
      }
    }
    return result
  }
}

// Try a no-surplus basket at both exact subtotals. Matching the certified
// upper bound proves all four objectives. An infeasible attempt simply
// leaves the general integer model to select the best route.
function tryPair(highs: Highs, pair: Pair) {
  const model = new Matrix()
  const bySku = new Map<string, Terms>()
  const rows: Offer[] = []
  for (const { rows: listings, spend } of pair.shops) {
    const bill: Terms = new Map()
    for (const { offer } of listings) {
      const key = itemKey(offer.items[0])
      const limit = Math.min(offer.stock, pair.needs.get(key) || 0)
      if (!limit) continue
      const col = model.variable(limit, 0, 1)
      rows.push(offer)
      bill.set(col, offer.price)
      const supply = bySku.get(key) || new Map<number, number>()
      supply.set(col, 1)
      bySku.set(key, supply)
    }
    if (!bill.size) return
    model.row(bill, spend, spend)
  }
  for (const [key, terms] of bySku) model.row(terms, 0, pair.needs.get(key)!)
  model.row(new Map(rows.map((_, j) => [j, 1])), pair.upper, pair.upper)
  const solution = model.solve(highs, pair.upper, { optional: true })
  if (!solution.length) return
  const selected = rows.flatMap((offer, j) =>
    solution[j] ? [{ offer, units: solution[j], batch: 1 }] : [],
  )
  return { selected, maxCovered: pair.have + pair.upper, cost: pair.cost }
}

// Lower bound for a shop that must be used. The delivered charge can
// drop at either threshold. Above each step the total increases with spend.
function floorCost(o: Offer, value: number) {
  // A minimum in a foreign currency cannot serve as a lower bound in
  // rounded CZK. Ignore it and any potentially waived charge here.
  if (o.native) return safe(value + o.shipping)
  const start = Math.max(o.minimum || 0, value)
  let floor = safe(start + shippingDue(o, start))
  for (const step of [o.waiveServiceAt, o.threshold]) {
    if (step && step > start && step < floor) floor = Math.min(floor, step + shippingDue(o, step))
  }
  return floor
}

/** A feasible basket already covers all attainable exact colors. A seller
 * who alone supplies any required color must still be paid on a tied or better
 * route. Remove only donors whose own delivered floor plus other mandatory
 * orders would exceed the witness. Keep equality for the surplus tie-break. */
function competitiveDonors(
  offers: Offer[],
  attainable: Map<string, number>,
  owned: Item[],
  ceiling: number,
) {
  const required = new Map(attainable)
  for (const row of owned)
    required.set(itemKey(row), Math.max(0, (required.get(itemKey(row)) || 0) - row.qty))
  let pool = offers.filter((o) => o.kind === 'loose' || o.price <= ceiling)
  while (true) {
    const sole = new Map<string, { key: string; offer: Offer; price: number; lot: number } | null>()
    for (const o of pool) {
      const key = sellerKey(o)
      for (const row of o.items) {
        const id = itemKey(row)
        if (!required.get(id)) continue
        const supplier = sole.get(id)
        // Do not attribute a bundle's entire price to several different rows.
        const unit = o.kind === 'loose' ? Math.floor(o.price / row.qty) : 0
        if (supplier === undefined) sole.set(id, { key, offer: o, price: unit, lot: o.price })
        else if (supplier && supplier.key !== key) sole.set(id, null)
        else if (supplier) {
          supplier.price = Math.min(supplier.price, unit)
          supplier.lot = Math.min(supplier.lot, o.price)
        }
      }
    }
    const forced = new Map<string, { offer: Offer; amount: number; lot: number }>()
    for (const [id, s] of sole) {
      if (!s) continue
      const shop = forced.get(s.key) || { offer: s.offer, amount: 0, lot: 0 }
      shop.amount = safe(shop.amount + required.get(id)! * s.price)
      // Even if one bundle covers several unique rows, the shop must
      // supply at least one listing for each. Take the max, never the sum.
      shop.lot = Math.max(shop.lot, s.lot)
      forced.set(s.key, shop)
    }
    const costs = new Map(
      Array.from(forced, ([k, s]) => [k, floorCost(s.offer, Math.max(s.amount, s.lot))]),
    )
    const lower = [...costs.values()].reduce((a, b) => safe(a + b), 0)
    if (lower > ceiling) throw new Error('Required orders exceed a known valid total.')
    const next = pool.filter(
      (o) =>
        o.kind === 'loose' ||
        floorCost(o, o.price) <= ceiling - lower + (costs.get(sellerKey(o)) || 0),
    )
    if (next.length === pool.length) return next
    pool = next
  }
}

interface Solution {
  selected: Selection[]
  maxCovered: number
  maxAvailable: number
  stockShortfall?: Item[]
  cost: number
}

/** All supply can be selected simultaneously. This gives an attainable upper
 * bound on coverage before price enters the model, even for an incomplete BOM. */
export function choose(
  highs: Highs,
  target: Need[],
  owned: Item[],
  offers: Offer[],
  flexible: boolean,
  uncolored = false,
  budget?: number,
  goal?: number,
  exactBatches = false,
  priceCeiling?: number,
  looseSolution?: Solution,
): Solution {
  const baseline = (o: Offer) => o.kind === 'loose' || (!!o.quotedAt && !o.setNumber)
  // A partial target does not force any particular part or seller. If loose
  // stock alone can meet it, that basket still bounds the price. A cheaper
  // mix may use entirely different pieces, so keep every competitive listing.
  if (
    goal !== undefined &&
    priceCeiling === undefined &&
    !exactBatches &&
    !flexible &&
    offers.some((o) => !baseline(o)) &&
    offers.some((o) => o.kind === 'loose')
  ) {
    const witness = choose(
      highs,
      target,
      owned,
      offers.filter(baseline),
      false,
      uncolored,
      budget,
      goal,
    )
    if (witness.maxCovered >= goal) {
      // Reaching the goal is now provably feasible even under this tighter
      // ceiling, so enforce it directly instead of maximizing progress again.
      priceCeiling = witness.cost
      looseSolution = witness
      budget = undefined
    }
  }
  // A single unit that already costs more than the entire budget can never
  // be purchased. Keep it in the no-budget availability diagnostic. Apply this
  // shortcut only to exact colors and shops without a minimum, so that no
  // other listing can depend on that unit for eligibility.
  const bound = budget ?? priceCeiling
  if (!flexible && bound !== undefined && !exactBatches) {
    const over: Offer[] = [],
      rest: Offer[] = []
    for (const o of offers)
      (!o.minimum && (o.price > bound || floorCost(o, o.price) > bound) ? over : rest).push(o)
    if (over.length) {
      const result = choose(
        highs,
        target,
        owned,
        rest,
        false,
        uncolored,
        budget,
        goal,
        false,
        priceCeiling,
        looseSolution,
      )
      const missing = new Map(result.stockShortfall!.map((x) => [itemKey(x), { ...x }]))
      for (const o of over) {
        if (!missing.size) break
        for (const row of o.items) {
          const key = itemKey(row),
            need = missing.get(key)
          if (!need) continue
          need.qty -= Math.min(need.qty, safe(row.qty * o.stock))
          if (!need.qty) missing.delete(key)
        }
      }
      const stockShortfall = Array.from(missing.values())
      return { ...result, stockShortfall, maxAvailable: count(target) - count(stockShortfall) }
    }
  }
  // A feasible base basket which covers every attainable unit certifies an
  // upper price bound. Expensive donors cannot beat it. Keep the original
  // stock bounds unless the cheaper supply alone is proved sufficient.
  // A quoted figure may be the only source of a print. Include these
  // bundles in the initial loose basket, preserving their full contents.
  if (
    goal === undefined &&
    priceCeiling === undefined &&
    !exactBatches &&
    !flexible &&
    offers.some((o) => !baseline(o)) &&
    offers.some((o) => o.kind === 'loose')
  ) {
    const wanted = new Map(target.map((row) => [itemKey(row), row.qty]))
    const supplied = new Map<string, number>()
    function fill(item: Item, units: number) {
      const k = itemKey(item)
      if (wanted.has(k))
        supplied.set(k, Math.min(wanted.get(k)!, safe((supplied.get(k) || 0) + item.qty * units)))
    }
    for (const row of owned) fill(row, 1)
    const base = offers.filter(baseline)
    for (const o of base) for (const item of o.items) fill(item, o.stock)
    const attainable = [...supplied.values()].reduce((a, b) => a + b, 0)
    const donorAdds = offers.some(
      (o) =>
        !baseline(o) &&
        o.items.some((x) => {
          const key = itemKey(x)
          return (wanted.get(key) || 0) > (supplied.get(key) || 0)
        }),
    )
    if (!donorAdds) {
      const witness = choose(highs, target, owned, base, false, uncolored)
      if (witness.maxCovered === attainable && (budget === undefined || witness.cost <= budget)) {
        const competitive = competitiveDonors(offers, supplied, owned, witness.cost)
        if (competitive.every(baseline)) return witness
        const mixed = choose(
          highs,
          target,
          owned,
          competitive,
          false,
          uncolored,
          undefined,
          undefined,
          false,
          witness.cost,
        )
        // The feasible witness is also a member of this mixed feasible region.
        if (mixed.cost > witness.cost || mixed.maxCovered !== witness.maxCovered)
          throw new Error('The competing plan did not match a known feasible basket.')
        return mixed
      }
    }
  }
  const partGroup = (x: Item) =>
    uncolored && x.color === '9999' ? JSON.stringify([x.part, null]) : x.part
  type Group = {
    total: Supply
    required: number
    rows: { need: Need; stock: Supply }[]
    flexible: number
  }
  const groups = new Map<string, Group>()
  const byColor = new Map<string, Supply>()
  const rowCap = new Map<string, number>()
  for (const need of target) {
    const group: Group = groups.get(partGroup(need)) || {
      total: supply(),
      required: 0,
      rows: [],
      flexible: 0,
    }
    const stock = supply()
    group.rows.push({ need, stock })
    group.required += need.qty
    if (flexible) group.flexible += need.hidden || 0
    byColor.set(itemKey(need), stock)
    rowCap.set(itemKey(need), need.qty)
    groups.set(partGroup(need), group)
  }
  function credit(item: Item, col?: number, stock?: number) {
    const group = groups.get(partGroup(item))
    if (!group) return
    const key = itemKey(item),
      exact = byColor.get(key)
    // An integer copy of a donor cannot satisfy more than the entire row.
    // Avoid rewarding fractional bundles for hundreds of unusable duplicates
    // in the continuous relaxation. Keep actual inventory for reconstruction.
    if (exact)
      add(exact, col === undefined ? item.qty : Math.min(item.qty, rowCap.get(key)!), col, stock)
    if (group.flexible)
      add(
        group.total,
        col === undefined ? item.qty : Math.min(item.qty, group.required),
        col,
        stock,
      )
  }
  for (const item of owned) credit(item)

  const model = new Matrix()
  const listings: { offer: Offer; col: number; batch: number }[] = []
  type Candidate = { offer: Offer; stock: number }
  const sellers = new Map<string, { candidates: Candidate[]; value: number }>()
  const demand = new Map(
    target.map((row) => [itemKey(row), row.qty - (flexible ? row.hidden || 0 : 0)]),
  )
  for (const offer of offers) {
    // Only items that can cover a demand enter the price search. Extra copies
    // of those items may be economical to meet a minimum or a delivery tier.
    let useful = 0
    for (const item of offer.items) {
      const group = groups.get(partGroup(item))
      if (group)
        useful = Math.max(
          useful,
          Math.ceil(((demand.get(itemKey(item)) || 0) + group.flexible) / item.qty),
        )
    }
    if (!useful) continue
    const terms = orderTerms(offer)
    const tier = Math.max(
      terms.minimum || 0,
      terms.shipping ? terms.threshold || 0 : 0,
      terms.waiveServiceAt || 0,
    )
    const stock = Math.min(
      offer.stock,
      Math.max(useful, terms.price ? Math.ceil(tier / terms.price) : 0),
    )
    if (!stock) continue
    const key = sellerKey(offer)
    const seller = sellers.get(key) || { candidates: [], value: 0 }
    seller.candidates.push({ offer, stock })
    seller.value = safe(seller.value + stock * terms.price)
    sellers.set(key, seller)
  }
  for (const { candidates, value } of sellers.values()) {
    const {
      minimum = 0,
      shipping,
      threshold,
      reducedShipping = 0,
      service = 0,
      waiveServiceAt,
      maxLines,
    } = orderTerms(candidates[0].offer)
    if (value < minimum) continue
    // First solve a relaxation with a single order. A valid packing at the same
    // total certifies its optimum, as charges never increase with subtotal.
    // The fallback explicitly assigns each listing to one of the order slots.
    // Extra slots cannot help: lines from an extra order can move to spare
    // capacity, never increasing the remaining charges. Capped sellers have no minimum.
    const slots = exactBatches && maxLines ? Math.ceil(candidates.length / maxLines) : 1
    const used: Terms[] = candidates.map(() => new Map())
    let priorLines: Terms | undefined
    for (let b = 0; b < slots; b++) {
      const active =
        shipping || service || minimum ? model.variable(1, shipping + service) : undefined
      const basket: Terms = new Map()
      const lines: Terms = new Map()
      for (const [i, { offer, stock }] of candidates.entries()) {
        // Keep full availability in credit(), but don't let a spending-limited
        // variable range beyond what the buyer could ever pay for.
        const saleLimit = budget ?? priceCeiling
        const affordable =
          saleLimit !== undefined && offer.price
            ? Math.min(stock, Math.floor(saleLimit / offer.price))
            : stock
        const col = model.variable(affordable, offer.price, count(offer.items))
        listings.push({ offer, col, batch: b + 1 })
        for (const item of offer.items) credit(item, col, b === 0 ? stock : 0)
        basket.set(col, orderTerms(offer).price)
        if (slots > 1) {
          const line = affordable === 1 ? col : model.variable(1)
          if (line !== col) {
            model.row(
              new Map([
                [line, affordable],
                [col, -1],
              ]),
              0,
            )
            model.row(
              new Map([
                [col, 1],
                [line, -1],
              ]),
              0,
            )
          }
          lines.set(line, 1)
          used[i].set(line, 1)
        } else if (active !== undefined)
          model.row(
            new Map([
              [active, affordable],
              [col, -1],
            ]),
            0,
          )
      }
      if (slots > 1) {
        model.row(lines, 0, maxLines)
        if (active !== undefined) model.row(new Map([...lines, [active, -maxLines!]]), -Infinity, 0)
        if (priorLines)
          model.row(
            new Map([...priorLines, ...Array.from(lines.keys(), (k) => [k, -1] as const)]),
            0,
          )
        priorLines = lines
      }
      if (active === undefined) continue
      if (minimum) model.row(new Map([...basket, [active, -minimum]]), 0)
      function discount(at: number | undefined, saving: number) {
        if (!saving || !at || value < at) return
        const waived = model.variable(1, -saving)
        model.row(
          new Map([
            [active!, 1],
            [waived, -1],
          ]),
          0,
        )
        model.row(new Map([...basket, [waived, -at]]), 0)
      }
      discount(threshold, shipping - reducedShipping)
      discount(waiveServiceAt, service)
    }
    if (slots > 1) for (const terms of used) model.row(terms, 0, 1)
  }

  const limit = budget ?? priceCeiling
  if (limit !== undefined) model.row(new Map(model.prices.map((c, j) => [j, c])), -Infinity, limit)
  // All eligible stock can be bought together if the spending limit is lifted.
  // Compute this bound before solving to distinguish price from lack of stock.
  // For flexible groups several assignments can attain that count, so avoid
  // attributing their deficits to any particular color.
  const stockShortfall: Item[] | undefined =
    flexible && target.some((row) => row.hidden) ? undefined : []
  const compareColors = stockShortfall === undefined
  let maxAvailable = 0
  for (const group of groups.values()) {
    let protectedCount = 0
    for (const { need, stock } of group.rows) {
      const strict = need.qty - (flexible ? need.hidden || 0 : 0)
      const fixed = Math.min(strict, stock.available)
      protectedCount += fixed
      if (fixed < strict)
        stockShortfall?.push({ part: need.part, color: need.color, qty: strict - fixed })
    }
    const available = group.flexible
      ? Math.min(group.total.available, protectedCount + group.flexible)
      : protectedCount
    maxAvailable = safe(maxAvailable + available)
    if (budget !== undefined || goal !== undefined) {
      // A spend limit can make all-stock coverage unattainable. Add explicit
      // demand variables, maximize their sum, then fix that integer optimum.
      const fixed: Terms = new Map()
      for (const { need, stock } of group.rows) {
        const strict = need.qty - (flexible ? need.hidden || 0 : 0)
        const limit = Math.min(strict, stock.available)
        if (limit) {
          const covered = model.variable(limit)
          model.row(new Map([...stock.terms, [covered, -1]]), -stock.owned)
          if (group.flexible) fixed.set(covered, 1)
          else {
            model.coverage[covered] = -1
            // Partial baskets can trade an exact piece from a strict group
            // for a recolored one elsewhere. Count both kinds of group.
            if (compareColors) model.exact[covered] = -1
          }
        }
        if (group.flexible && stock.available) {
          const exact = model.variable(Math.min(need.qty, stock.available), 0, 0, -1)
          model.row(new Map([...stock.terms, [exact, -1]]), -stock.owned)
        }
      }
      if (group.flexible) {
        const total = model.variable(Math.min(group.required, group.total.available))
        model.coverage[total] = -1
        fixed.set(total, -1)
        model.row(fixed, -group.flexible)
        model.row(new Map([...group.total.terms, [total, -1]]), -group.total.owned)
      }
      continue
    }
    for (const { need, stock } of group.rows) {
      const strict = need.qty - (flexible ? need.hidden || 0 : 0)
      const fixed = Math.min(strict, stock.available)
      if (fixed > stock.owned) {
        if (!flexible) model.exactDemand.push(model.lower.length)
        model.row(stock.terms, fixed - stock.owned)
      }
      // Reward matching the original colors of flexible units when cost ties.
      const baseline = Math.max(stock.owned, fixed)
      const extra = Math.min(need.qty, stock.available) - baseline
      if (extra > 0) {
        const matched = model.variable(extra, 0, 0, -1)
        const terms = new Map(stock.terms)
        terms.set(matched, -1)
        model.row(terms, baseline - stock.owned)
      }
    }
    if (group.flexible && available > group.total.owned)
      model.row(group.total.terms, available - group.total.owned)
  }
  let priceFloor = 0
  if (goal !== undefined && !flexible && !exactBatches) {
    const bounds = partialBounds(
      target,
      owned,
      listings,
      model.limits,
      Math.min(goal, maxAvailable),
      budget === undefined,
      limit,
    )
    if (bounds?.cart) return { ...bounds.cart, maxAvailable, stockShortfall }
    // If every competitive listing was already in the solved baseline, keep
    // its purchases while reporting stock across the entire offer pool.
    if (bounds?.exclude && looseSolution) {
      const excluded = new Set(bounds.exclude)
      if (listings.every((l) => !model.limits[l.col] || baseline(l.offer) || excluded.has(l.col)))
        return { ...looseSolution, maxAvailable, stockShortfall }
    }
    if (bounds?.pair) {
      const cart = tryPair(highs, bounds.pair)
      if (cart) return { ...cart, maxAvailable, stockShortfall }
    }
    if (bounds?.exclude) {
      for (const col of bounds.exclude) model.limits[col] = 0
      priceFloor = bounds.minimum
      model.row(new Map(model.prices.map((c, j) => [j, c])), priceFloor)
    }
  }
  const variableCoverage = budget !== undefined || goal !== undefined
  const quantities = model.solve(highs, (variableCoverage ? 0 : maxAvailable) - count(owned), {
    goal: goal === undefined ? undefined : Math.min(goal, maxAvailable),
    capped: budget !== undefined,
    priceFloor,
  })
  const maxCovered = !variableCoverage
    ? maxAvailable
    : model.coverage.reduce((n, c, j) => safe(n - c * quantities[j]), 0)
  const selected: Selection[] = listings.flatMap(({ offer, col, batch }) =>
    quantities[col] ? [{ offer, units: quantities[col], batch }] : [],
  )
  if (!exactBatches && !packOrders(selected))
    return choose(
      highs,
      target,
      owned,
      offers,
      flexible,
      uncolored,
      budget,
      goal,
      true,
      priceCeiling,
    )
  const cost = model.prices.reduce((sum, c, j) => safe(sum + c * quantities[j]), 0)
  return { selected, maxCovered, maxAvailable, stockShortfall, cost }
}
