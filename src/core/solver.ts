import type { Highs } from 'highs'
import { count, itemKey, safe, sellerKey } from './project.ts'
import type { Item, Need, Offer } from './project.ts'

type Terms = Map<number, number>
type Supply = { owned: number; available: number; terms: Terms }
type Selection = { offer: Offer; units: number }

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

  solve(highs: Highs): number[] {
    const numCols = this.limits.length
    if (!numCols) return []
    const objectives = [this.coverage, this.prices, this.exact, this.pieces].filter((x) =>
      x.some(Boolean),
    )
    let result: number[] = []
    // Each pass fixes the preceding optimum exactly. One cent always matters more
    // than another tie-break, even on large inventories.
    for (const [i, colCost] of objectives.entries()) {
      const numRows = this.lower.length
      result = highs.withModel((model) => {
        model.options.set('output_flag', false)
        model.options.set('mip_rel_gap', 0)
        model.options.set('mip_abs_gap', 0)
        model.options.set('mip_feasibility_tolerance', 1e-9)
        model.passModel({
          numCols,
          numRows,
          colCost,
          colLower: new Float64Array(numCols),
          colUpper: this.limits,
          rowLower: this.lower,
          rowUpper: this.upper,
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
        const status = model.run().modelStatus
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
          if (value < this.lower[r] || value > this.upper[r])
            throw new Error('Solver result failed the integer feasibility check.')
        }
        return values
      })
      if (i + 1 < objectives.length) {
        const optimum = colCost.reduce((total, c, j) => safe(total + c * result[j]), 0)
        this.row(new Map(colCost.map((v, j) => [j, v])), optimum, optimum)
      }
    }
    return result
  }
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
) {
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
    groups.set(partGroup(need), group)
  }
  function credit(item: Item, col?: number, stock?: number) {
    const group = groups.get(partGroup(item))
    if (!group) return
    const exact = byColor.get(itemKey(item))
    if (exact) add(exact, item.qty, col, stock)
    if (group.flexible) add(group.total, item.qty, col, stock)
  }
  for (const item of owned) credit(item)

  const model = new Matrix()
  const listings: { offer: Offer; col: number }[] = []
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
    const tier = Math.max(offer.minimum || 0, offer.shipping ? offer.threshold || 0 : 0)
    const stock = Math.min(
      offer.stock,
      Math.max(useful, offer.price ? Math.ceil(tier / offer.price) : 0),
    )
    if (!stock) continue
    const key = sellerKey(offer)
    const seller = sellers.get(key) || { candidates: [], value: 0 }
    seller.candidates.push({ offer, stock })
    seller.value = safe(seller.value + stock * offer.price)
    sellers.set(key, seller)
  }
  for (const { candidates, value } of sellers.values()) {
    const { minimum = 0, shipping, threshold, reducedShipping = 0 } = candidates[0].offer
    // Taking all remaining stock is still feasible, so its coverage is attainable.
    if (value < minimum) continue
    const active = shipping || minimum ? model.variable(1, shipping) : undefined
    const basket: Terms = new Map()
    for (const { offer, stock } of candidates) {
      const col = model.variable(stock, offer.price, count(offer.items))
      listings.push({ offer, col })
      for (const item of offer.items) credit(item, col, stock)
      basket.set(col, offer.price)
      if (active !== undefined)
        model.row(
          new Map([
            [active, stock],
            [col, -1],
          ]),
          0,
        )
    }
    if (active === undefined) continue
    if (minimum) model.row(new Map([...basket, [active, -minimum]]), 0)
    if (shipping && threshold && value >= threshold) {
      const waived = model.variable(1, reducedShipping - shipping)
      model.row(
        new Map([
          [active, 1],
          [waived, -1],
        ]),
        0,
      )
      model.row(new Map([...basket, [waived, -threshold]]), 0)
    }
  }

  if (budget !== undefined)
    model.row(new Map(model.prices.map((c, j) => [j, c])), -Infinity, budget)
  // All eligible stock can be bought together if the spending limit is lifted.
  // Compute this bound before solving to distinguish price from lack of stock.
  // For flexible groups several assignments can attain that count, so avoid
  // attributing their deficits to any particular color.
  const stockShortfall: Item[] | undefined =
    flexible && target.some((row) => row.hidden) ? undefined : []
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
    if (budget !== undefined) {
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
          else model.coverage[covered] = -1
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
      if (fixed > stock.owned) model.row(stock.terms, fixed - stock.owned)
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
  const quantities = model.solve(highs)
  const maxCovered =
    budget === undefined
      ? maxAvailable
      : model.coverage.reduce((n, c, j) => safe(n - c * quantities[j]), 0)
  const selected: Selection[] = listings.flatMap(({ offer, col }) =>
    quantities[col] ? [{ offer, units: quantities[col] }] : [],
  )
  const cost = model.prices.reduce((sum, c, j) => safe(sum + c * quantities[j]), 0)
  return { selected, maxCovered, maxAvailable, stockShortfall, cost }
}
