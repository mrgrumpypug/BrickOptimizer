import { memberStates } from './europe.ts'
import { deliveries, normalizeSet, storeLink, storeIds, estimateSources } from './lookup.ts'
import type { Lookup, Crosswalk, Fixing, Estimate } from './lookup.ts'
import { readAssembly, modelText } from '../formats/ldraw.ts'

export const catalogs = ['custom', 'bricklink', 'ldraw', 'rebrickable'] as const
export type Catalog = (typeof catalogs)[number]
export const currencies = [
  'EUR',
  'USD',
  'GBP',
  'CZK',
  'CAD',
  'AUD',
  'DKK',
  'SEK',
  'PLN',
  'CHF',
  'NZD',
  'NOK',
  'HKD',
  'SGD',
  'HUF',
  'BRL',
  'MXN',
  'INR',
  'RON',
  'ZAR',
] as const
export type Currency = (typeof currencies)[number]

export interface Item {
  part: string
  color: string
  qty: number
}

export interface Need extends Item {
  /** Number of units the builder explicitly permits to change color. */
  hidden?: number
}

export interface Offer {
  /** Unique price listing, which may be one of several quotes for a given set. */
  id: string
  setNumber?: string
  inventoryVersion?: number
  name: string
  kind: 'set' | 'loose'
  channel: string
  seller: string
  /** Prices and shipping are integers in hundredths of the project currency. */
  price: number
  shipping: number
  /** Optional minimum and first subtotal that qualifies for reduced shipping. */
  minimum?: number
  threshold?: number
  reducedShipping?: number
  /** Handling is independent of delivery. Each capped order pays its own fees. */
  service?: number
  waiveServiceAt?: number
  maxLines?: number
  /** Foreign loose seller thresholds must be checked before unit rounding. */
  native?: { currency: string; price: number; minimum?: number; waiveServiceAt?: number }
  elementId?: string
  origin?: string
  quotedAt?: string
  /** Locally entered price for a complete retail donor. */
  dealAt?: string
  condition?: 'new' | 'used'
  url?: string
  stock: number
  items: Item[]
}

export interface Settings {
  useOwned: boolean
  useSets: boolean
  useLoose: boolean
  newOnly?: boolean
  buildOnly?: boolean
  includeOriginal?: boolean
  budget?: number
  /** Minimize delivered cost once this percentage of the active bill is covered. */
  coveragePercent?: number
  allowHiddenColors: boolean
  inventoryOnly: boolean
  disabledChannels: string[]
}

/** A named group inside owned stock. Only enabled groups contribute to owned.
 * The aggregate is also readable by version 1 clients that ignore grouping. */
export interface OwnedSet {
  setNumber: string
  inventoryVersion: number
  name: string
  copies: number
  enabled: boolean
  items: Item[]
}

export interface Project {
  version: 1
  name: string
  currency: Currency
  catalog: Catalog
  target: Need[]
  lookup?: Lookup
  /** Anonymous original LDraw graph. Never synthesize geometry from a BOM. */
  model?: string
  owned: Item[]
  ownedSets?: OwnedSet[]
  offers: Offer[]
  settings: Settings
}

export function defaults(): Settings {
  return {
    useOwned: true,
    useSets: true,
    useLoose: true,
    allowHiddenColors: false,
    inventoryOnly: false,
    disabledChannels: [],
  }
}

export const itemKey = ({ part, color }: Pick<Item, 'part' | 'color'>) =>
  JSON.stringify([part, color])
export const sellerKey = ({ channel, seller }: Pick<Offer, 'channel' | 'seller'>) =>
  JSON.stringify([channel, seller])
export const count = (rows: readonly Item[]) =>
  rows.reduce((total, row) => safe(total + row.qty), 0)

/** Round the percentage up without overflowing even for a large safe integer bill. */
export function coverageGoal(required: number, percent = 100) {
  integer(percent, 'Coverage percentage', 1)
  if (percent > 100) throw new Error('Coverage percentage must be between 1 and 100.')
  return safe(Math.floor(required / 100) * percent + Math.ceil(((required % 100) * percent) / 100))
}

export function safe(n: number) {
  if (!Number.isSafeInteger(n)) throw new Error('Value exceeds the exact integer range.')
  return n
}

export function money(text: string): number {
  const match = /^(\d+)(?:[.,](\d{1,2}))?$/.exec(text.trim())
  if (!match) throw new Error('Enter a nonnegative amount with at most two decimal places.')
  return safe(Number(match[1]) * 100 + Number((match[2] || '').padEnd(2, '0')))
}

export function decimal(cents: number) {
  return Math.floor(cents / 100) + '.' + String(cents % 100).padStart(2, '0')
}

export function integer(value: unknown, label: string, min = 0) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min) {
    throw new Error(label + ' must be a whole number of at least ' + min + '.')
  }
  return value
}

export function numberField(text: string, label: string, min = 0) {
  if (!/^\d+$/.test(text.trim())) throw new Error('Enter a whole number for ' + label + '.')
  return integer(Number(text), label, min)
}

export function nameField(value: unknown, label: string) {
  if (typeof value !== 'string' || !value.trim() || /[\u0000-\u001f\u007f]/.test(value)) {
    throw new Error('Enter a valid ' + label + '.')
  }
  return value.trim()
}

function checkCatalog(part: string, color: string, catalog: Catalog) {
  if (catalog === 'custom') return
  if (catalog === 'bricklink' && !/^[1-9]\d*$/.test(color)) {
    throw new Error(
      'Part ' +
        part +
        ' needs a specific positive BrickLink color ID. Resolve any-color entries first.',
    )
  }
  if (catalog === 'rebrickable' && !/^(0|[1-9]\d*)$/.test(color)) {
    throw new Error('Part ' + part + ' needs a known Rebrickable color ID.')
  }
  if (
    catalog === 'ldraw' &&
    (!/^(0|[1-9]\d*|0x[23][a-f0-9]{6})$/i.test(color) || ['16', '24'].includes(color))
  ) {
    throw new Error('Part ' + part + ' needs a concrete LDraw color.')
  }
}

export function mergeRows(rows: readonly Need[], catalog: Catalog, target = false): Need[] {
  const merged = new Map<string, Need>()
  for (const [i, row] of rows.entries()) {
    const prefix = 'row ' + (i + 1) + ' '
    let part = nameField(row?.part, prefix + 'part ID')
    let color = nameField(row.color, prefix + 'color')
    if (catalog === 'ldraw') {
      part = part.toLowerCase().replace(/\.dat$/, '')
      color = color.toLowerCase()
      if (!part) throw new Error('Missing LDraw part ID.')
    }
    checkCatalog(part, color, catalog)
    const qty = integer(row.qty, prefix + 'quantity', 1)
    const hidden = row.hidden === undefined ? 0 : integer(row.hidden, prefix + 'hidden quantity')
    if (hidden > qty)
      throw new Error('The hidden count cannot exceed the quantity of ' + part + '.')
    if (hidden && catalog === 'rebrickable' && color === '9999')
      throw new Error('Uncolored catalog entries cannot use substitutions.')
    if (hidden && !target) throw new Error('Only target pieces can be marked hidden.')
    const key = itemKey({ part, color })
    const dest = merged.get(key) || { part, color, qty: 0 }
    dest.qty = safe(dest.qty + qty)
    if (hidden) dest.hidden = safe((dest.hidden || 0) + hidden)
    merged.set(key, dest)
  }
  const result = Array.from(merged.values())
  count(result)
  return result
}

function record(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Expected ' + label + '.')
  return value as Record<string, unknown>
}
function array<T = unknown>(value: unknown, label: string): T[] {
  if (!Array.isArray(value)) throw new Error('Expected a list of ' + label + '.')
  return value
}
function choice<T extends string>(value: unknown, allowed: readonly T[], label: string): T {
  if (!allowed.includes(value as T)) throw new Error('Choose a supported ' + label + '.')
  return value as T
}
function flag(value: unknown, label: string) {
  if (typeof value !== 'boolean') throw new Error('Expected true or false for ' + label + '.')
  return value
}

export function validateOffers(input: unknown, catalog: Catalog): Offer[] {
  const ids = new Set<string>()
  const shipping = new Map<string, string>()
  let total = 0,
    pieces = 0
  return array(input, 'offers').map((raw, i) => {
    const v = record(raw, 'offer ' + (i + 1))
    const id = nameField(v.id, 'listing ID')
    if (ids.has(id))
      throw new Error('Duplicate listing ID “' + id + '”. Give each quote a unique ID.')
    ids.add(id)
    const offer: Offer = {
      id,
      name: nameField(v.name, 'listing name'),
      kind: choice(v.kind, ['set', 'loose'], 'listing kind'),
      channel: nameField(v.channel, 'channel'),
      seller: nameField(v.seller, 'seller'),
      price: integer(v.price, 'Price for ' + id),
      shipping: integer(v.shipping, 'Shipping for ' + id),
      stock: integer(v.stock, 'Stock for ' + id),
      items: mergeRows(array(v.items, 'parts for ' + id), catalog),
    }
    if (v.minimum !== undefined) offer.minimum = integer(v.minimum, 'Minimum order', 1)
    if (v.threshold !== undefined) offer.threshold = integer(v.threshold, 'Shipping threshold', 1)
    if (v.reducedShipping !== undefined) {
      offer.reducedShipping = integer(v.reducedShipping, 'Discounted shipping')
      if (!offer.threshold || offer.reducedShipping > offer.shipping)
        throw new Error('Reduced shipping needs a threshold and cannot exceed standard shipping.')
    }
    if (v.service !== undefined) offer.service = integer(v.service, 'Service fee', 1)
    if (v.waiveServiceAt !== undefined) {
      if (!offer.service) throw new Error('A service threshold requires a service fee.')
      offer.waiveServiceAt = integer(v.waiveServiceAt, 'Service threshold', 1)
    }
    if (v.maxLines !== undefined) {
      if (offer.minimum || offer.kind !== 'loose')
        throw new Error('Order line limits require loose stock without a minimum.')
      offer.maxLines = integer(v.maxLines, 'Order line limit', 1)
    }
    if (v.native !== undefined) {
      const terms = record(v.native, 'original shop prices')
      const currency = nameField(terms.currency, 'shop currency')
      if (
        !currencies.some((c) => c === currency) ||
        offer.kind !== 'loose' ||
        offer.maxLines ||
        offer.threshold
      )
        throw new Error(
          'Original pricing requires loose lines with a fixed delivery fee and an identified currency.',
        )
      const price = integer(terms.price, 'original price', 1)
      const minimum =
        terms.minimum === undefined ? undefined : integer(terms.minimum, 'original minimum', 1)
      const waiveServiceAt =
        terms.waiveServiceAt === undefined
          ? undefined
          : integer(terms.waiveServiceAt, 'original service threshold', 1)
      if (!!offer.minimum !== !!minimum || !!offer.waiveServiceAt !== !!waiveServiceAt)
        throw new Error('Both currencies must specify the same order terms.')
      safe(price * offer.stock)
      offer.native = {
        currency,
        price,
        ...(minimum ? { minimum } : {}),
        ...(waiveServiceAt ? { waiveServiceAt } : {}),
      }
    }
    if (v.elementId !== undefined) offer.elementId = elementCode(v.elementId)
    if (v.origin !== undefined) {
      offer.origin = nameField(v.origin, 'seller country')
      if (!/^[A-Z]{2}$/.test(offer.origin)) throw new Error('Invalid seller country.')
    }
    if (v.dealAt !== undefined) {
      offer.dealAt = nameField(v.dealAt, 'deal timestamp')
      if (
        !Number.isFinite(Date.parse(offer.dealAt)) ||
        offer.kind !== 'set' ||
        !['Alza', 'Allegro'].includes(offer.channel) ||
        v.quotedAt !== undefined ||
        !v.setNumber
      )
        throw new Error('Invalid retail donor deal.')
    }
    if (v.quotedAt !== undefined) {
      offer.quotedAt = nameField(v.quotedAt, 'quote timestamp')
      if (
        !Number.isFinite(Date.parse(offer.quotedAt)) ||
        !offer.origin ||
        !memberStates.includes(offer.origin) ||
        !['BrickLink', 'Brick Owl'].includes(offer.channel)
      )
        throw new Error('Invalid local marketplace quote.')
    }
    if (v.url !== undefined) offer.url = storeLink(v.url)
    if (v.condition !== undefined)
      offer.condition = choice(v.condition, ['new', 'used'] as const, 'condition')
    if (v.setNumber !== undefined) {
      if (offer.kind !== 'set') throw new Error('Only donor sets can have a set number.')
      offer.setNumber = nameField(v.setNumber, 'set number')
    }
    if (v.inventoryVersion !== undefined) {
      if (!offer.setNumber) throw new Error('A version requires a set number.')
      offer.inventoryVersion = integer(v.inventoryVersion, 'inventory version', 1)
    }
    if (!offer.items.length) throw new Error('Add parts to listing ' + id + '.')
    if (offer.kind === 'loose' && (offer.items.length !== 1 || offer.items[0].qty !== 1)) {
      throw new Error(
        'A loose listing is priced per piece. Give it one part, quantity 1, and set the stock separately.',
      )
    }
    const key = sellerKey(offer)
    const rates = [
      offer.shipping,
      offer.minimum,
      offer.threshold,
      offer.reducedShipping || 0,
      offer.service,
      offer.waiveServiceAt,
      offer.maxLines,
      offer.origin,
      offer.native?.currency,
      offer.native?.minimum,
      offer.native?.waiveServiceAt,
    ].join('/')
    if (shipping.has(key) && shipping.get(key) !== rates) {
      throw new Error(
        'Use one shipping fee and threshold policy for ' +
          offer.seller +
          ' on ' +
          offer.channel +
          '.',
      )
    }
    total = safe(
      total +
        (shipping.has(key) && !offer.maxLines ? 0 : offer.shipping + (offer.service || 0)) +
        offer.price * offer.stock,
    )
    pieces = safe(pieces + count(offer.items) * offer.stock)
    shipping.set(key, rates)
    return offer
  })
}

/** The amount tested against a minimum or waiver uses the shop currency.
 * The resulting fees and the solver objective stay in project hundredths. */
export function orderTerms<
  T extends Pick<Offer, 'native' | 'minimum' | 'waiveServiceAt' | 'price'>,
>(o: T) {
  return o.native
    ? {
        ...o,
        price: o.native.price,
        minimum: o.native.minimum,
        waiveServiceAt: o.native.waiveServiceAt,
      }
    : o
}

export function serviceDue(terms: Pick<Offer, 'service' | 'waiveServiceAt'>, subtotal: number) {
  return terms.waiveServiceAt && subtotal >= terms.waiveServiceAt ? 0 : terms.service || 0
}

export function shippingDue(
  terms: Pick<Offer, 'shipping' | 'threshold' | 'reducedShipping' | 'service' | 'waiveServiceAt'>,
  subtotal: number,
) {
  return (
    serviceDue(terms, subtotal) +
    (terms.threshold && subtotal >= terms.threshold ? terms.reducedShipping || 0 : terms.shipping)
  )
}

export function sameContents(a: Item[], b: Item[]) {
  if (a.length !== b.length) return false
  const quantities = new Map(a.map((x) => [itemKey(x), x.qty]))
  return b.every((x) => quantities.get(itemKey(x)) === x.qty)
}

/** A manual inventory edit cannot imply a placement change. */
export function editBill(p: Project, where: 'target' | 'owned', rows: Need[]): Project {
  const result = { ...p, [where]: rows }
  if (where === 'target' && !sameContents(p.target, rows)) {
    delete result.model
    delete result.lookup
    if (p.settings.buildOnly) result.settings = { ...p.settings, buildOnly: false }
  }
  return result
}

function elementCode(s: unknown) {
  const id = nameField(s, 'element ID')
  if (!/^[1-9]\d{0,14}$/.test(id)) throw new Error('Expected a numeric element ID.')
  return id
}

function mappings(value: unknown) {
  const seen = new Set<string>()
  return array(value, 'catalog mappings').map((raw): Crosswalk => {
    const v = record(raw, 'part mapping')
    const key = {
      part: nameField(v.part, 'mapped part'),
      color: nameField(v.color, 'mapped color'),
    }
    checkCatalog(key.part, key.color, 'rebrickable')
    const result: Crosswalk = { ...key }
    const unique = [itemKey(key)]
    if (v.element !== undefined) {
      result.element = elementCode(v.element)
      unique.push('E' + result.element)
    }
    if (v.bricklink !== undefined) {
      const [id, c] = array(v.bricklink, 'BrickLink IDs').map((x) => nameField(x, 'BrickLink ID'))
      if (
        !id ||
        !c ||
        !/^[a-z0-9._-]+$/i.test(id) ||
        !/^(?:0|[1-9]\d*)$/.test(c) ||
        (c === '0') !== (key.color === '9999')
      )
        throw new Error('Invalid BrickLink mapping.')
      result.bricklink = [id, c]
      unique.push('B' + JSON.stringify([id.toLowerCase(), c]))
    }
    for (const id of unique) {
      if (seen.has(id)) throw new Error('Ambiguous part mapping.')
      seen.add(id)
    }
    return result
  })
}

function readRates(value: unknown): Fixing {
  const v = record(value, 'FX rates')
  const date = nameField(v.date, 'rate date')
  if (!Number.isFinite(Date.parse(date))) throw new Error('Invalid rate date.')
  const rates = Object.fromEntries(
    Object.entries(record(v.rates, 'currency rates')).map(([code, raw]) => {
      if (!/^[A-Z]{3}$/.test(code) || code === 'CZK') throw new Error('Invalid currency code.')
      const [n, d] = array(raw, 'rate')
      return [
        code,
        [integer(n, 'rate numerator', 1), integer(d, 'rate denominator', 1)] as [number, number],
      ]
    }),
  )
  return { date, rates }
}

function readEstimate(raw: unknown): Estimate {
  const v = record(raw, 'basket estimate')
  const at = nameField(v.at, 'estimate timestamp')
  const required = integer(v.required, 'estimated basket size', 1)
  const covered = integer(v.covered, 'priced pieces', 1)
  const total = integer(v.total, 'delivered estimate', 1)
  const shipping = v.shipping === undefined ? undefined : integer(v.shipping, 'estimated shipping')
  if (
    !Number.isFinite(Date.parse(at)) ||
    covered > required ||
    (shipping !== undefined && shipping >= total)
  )
    throw new Error('Invalid estimate date, coverage or delivery amount.')
  return {
    at,
    required,
    covered,
    total,
    ...(shipping !== undefined ? { shipping } : {}),
    stores: integer(v.stores, 'stores', 1),
    source: choice(v.source, estimateSources, 'estimate provider'),
    buildOnly: flag(v.buildOnly, 'estimate scope'),
    euOnly: flag(v.euOnly, 'EU seller filter'),
    newOnly: flag(v.newOnly, 'new condition filter'),
  }
}

function readLookup(input: unknown): Lookup {
  const x = record(input, 'catalog information')
  const labels = (value: unknown) => nameField(value, 'catalog label')
  const versions = array(x.versions, 'inventory versions').map((v) => integer(v, 'version', 1))
  const inventoryVersion = integer(x.inventoryVersion, 'inventory version', 1)
  if (!versions.includes(inventoryVersion)) throw new Error('Invalid inventory version.')
  const names = Object.fromEntries(
    Object.entries(record(x.names, 'part names')).map(([id, name]) => [id, labels(name)]),
  )
  const colors: Lookup['colors'] = Object.fromEntries(
    Object.entries(record(x.colors, 'color labels')).map(([id, pair]) => {
      const [label, hex] = array(pair, 'color name and swatch')
      if (typeof hex !== 'string' || !/^#[a-f0-9]{6}$/i.test(hex))
        throw new Error('Invalid color swatch.')
      return [id, [labels(label), hex]]
    }),
  )
  return {
    ...(x.estimates !== undefined
      ? { estimates: array(x.estimates, 'basket estimates').map(readEstimate) }
      : {}),
    ...(x.mappings !== undefined ? { mappings: mappings(x.mappings) } : {}),
    ...(x.fixing !== undefined ? { fixing: readRates(x.fixing) } : {}),
    ...(x.officialCount !== undefined
      ? { officialCount: integer(x.officialCount, 'box count', 1) }
      : {}),
    ...(x.stickers !== undefined
      ? { stickers: mergeRows(array(x.stickers, 'sticker sheets'), 'rebrickable') }
      : {}),
    ...(x.assemblies !== undefined
      ? {
          assemblies: array(x.assemblies, 'figures').map((raw) => {
            const v = record(raw, 'figure')
            const number = labels(v.number)
            if (!/^fig-\d+$/i.test(number)) throw new Error('Invalid figure number.')
            const items = mergeRows(array(v.items, 'figure components'), 'rebrickable')
            if (!items.length) throw new Error('Empty figure.')
            return { number, qty: integer(v.qty, 'figure quantity', 1), items }
          }),
        }
      : {}),
    setNumber: normalizeSet(labels(x.setNumber)),
    inventoryVersion,
    versions,
    delivery: choice(x.delivery, deliveries, 'delivery method'),
    declared: integer(x.declared, 'catalog size'),
    spares: integer(x.spares, 'spare count'),
    figures: integer(x.figures, 'figure count'),
    scanned: integer(x.scanned, 'sets checked'),
    names,
    colors,
    warnings: array(x.warnings, 'lookup notices').map(labels),
    sources: array(x.sources, 'sources').map((raw) => {
      const s = record(raw, 'source')
      const at = labels(s.at)
      if (!Number.isFinite(Date.parse(at))) throw new Error('Invalid price timestamp.')
      return {
        provider: choice(s.provider, storeIds, 'price source'),
        at,
        detail: labels(s.detail),
        ...(s.url ? { url: storeLink(s.url) } : {}),
      }
    }),
  }
}

export function groupedQuantities(sets: readonly OwnedSet[]) {
  const amounts = new Map<string, number>()
  for (const group of sets) {
    if (!group.enabled) continue
    for (const row of group.items) {
      const key = itemKey(row)
      amounts.set(key, safe((amounts.get(key) || 0) + safe(row.qty * group.copies)))
    }
  }
  return amounts
}

function readOwnedSets(raw: unknown, catalog: Catalog, owned: Item[]) {
  if (raw === undefined) return []
  if (catalog !== 'rebrickable') throw new Error('Named sets require Rebrickable IDs.')
  const seen = new Set<string>()
  const sets = array(raw, 'owned sets').map((entry): OwnedSet => {
    const r = record(entry, 'an owned set')
    const setNumber = normalizeSet(nameField(r.setNumber, 'set number'))
    const inventoryVersion = integer(r.inventoryVersion, 'inventory version', 1)
    const id = setNumber + '@' + inventoryVersion
    if (seen.has(id)) throw new Error('Duplicate owned set. Change copies instead.')
    seen.add(id)
    const copies = integer(r.copies, 'copies', 1)
    const items = mergeRows(array(r.items, 'owned set parts'), catalog)
    if (!items.length) throw new Error('An owned set must include pieces.')
    safe(count(items) * copies)
    return {
      setNumber,
      inventoryVersion,
      copies,
      enabled: flag(r.enabled, 'owned set availability'),
      name: nameField(r.name, 'owned set name'),
      items,
    }
  })
  const stock = new Map(owned.map((r) => [itemKey(r), r.qty]))
  for (const [key, qty] of groupedQuantities(sets)) {
    if ((stock.get(key) || 0) < qty)
      throw new Error(
        'An owned set needs these pieces. Convert the set to loose parts before editing them.',
      )
  }
  return sets
}

/** Normalize at each trust boundary, including imported, restored and command-line projects. */
export function validateProject(raw: unknown): Project {
  const p = record(raw, 'a BrickOptimizer project')
  if (p.version !== 1) throw new Error('Expected a BrickOptimizer version 1 project.')
  const catalog = choice(p.catalog, catalogs, 'catalog')
  const target = mergeRows(array(p.target, 'target parts'), catalog, true)
  if (!target.length) throw new Error('Add at least one piece to the target.')
  let model: string | undefined
  if (p.model !== undefined) {
    if (catalog !== 'ldraw' || typeof p.model !== 'string')
      throw new Error('A model requires LDraw inventory IDs.')
    const doc = readAssembly(p.model)
    if (!sameContents(target, doc.rows))
      throw new Error('The saved model and target inventory disagree. Reimport the original model.')
    model = modelText(doc)
  }
  const s = record(p.settings, 'planner settings')
  const percent =
    s.coveragePercent === undefined ? 100 : integer(s.coveragePercent, 'Coverage percentage', 1)
  if (percent > 100) throw new Error('Coverage percentage must be between 1 and 100.')
  const settings: Settings = {
    useOwned: flag(s.useOwned, 'collection'),
    useSets: flag(s.useSets, 'sets'),
    useLoose: flag(s.useLoose, 'loose parts'),
    ...(s.budget !== undefined ? { budget: integer(s.budget, 'Spending limit') } : {}),
    ...(percent < 100 ? { coveragePercent: percent } : {}),
    ...(s.buildOnly !== undefined ? { buildOnly: flag(s.buildOnly, 'model only') } : {}),
    ...(s.newOnly !== undefined ? { newOnly: flag(s.newOnly, 'new condition') } : {}),
    ...(s.includeOriginal !== undefined
      ? { includeOriginal: flag(s.includeOriginal, 'original set') }
      : {}),
    allowHiddenColors: flag(s.allowHiddenColors, 'color changes'),
    inventoryOnly: flag(s.inventoryOnly, 'inventory only'),
    disabledChannels: [
      ...new Set(
        array(s.disabledChannels, 'disabled channels').map((x) => nameField(x, 'channel')),
      ),
    ],
  }
  if (p.lookup !== undefined && (catalog !== 'rebrickable' || p.currency !== 'CZK'))
    throw new Error('A connected lookup requires the Rebrickable catalog and CZK.')
  const lookup = p.lookup !== undefined ? readLookup(p.lookup) : undefined
  if (settings.buildOnly && !lookup) throw new Error('Model only requires a catalog set.')
  if (lookup) {
    const keys = new Set(target.map(itemKey))
    if (lookup.mappings?.some((m) => !keys.has(itemKey(m)))) throw new Error('Unknown mapped part.')
    const trimmed = modelBill(target, lookup)
    const saved = new Set<string>()
    for (const entry of lookup.estimates || []) {
      const scope = [entry.source, entry.buildOnly, entry.euOnly, entry.newOnly].join('/')
      if (saved.has(scope)) throw new Error('Duplicate estimate for this selection.')
      saved.add(scope)
      if (
        lookup.delivery !== 'home' ||
        entry.required !== count(entry.buildOnly ? trimmed : target)
      )
        throw new Error('Estimate size or destination does not match the selected bill.')
    }
    if (!trimmed.length && settings.buildOnly) throw new Error('This set has no separate model.')
  }
  const owned = mergeRows(array(p.owned, 'owned pieces'), catalog)
  const ownedSets = readOwnedSets(p.ownedSets, catalog, owned)
  return {
    version: 1,
    ...(lookup ? { lookup } : {}),
    name: nameField(p.name, 'model name'),
    currency: choice(p.currency, currencies, 'currency'),
    catalog,
    target,
    ...(model ? { model } : {}),
    owned,
    ...(ownedSets.length ? { ownedSets } : {}),
    offers: validateOffers(p.offers, catalog),
    settings,
  }
}

/** Subtract exactly the catalog figure assemblies and sheets, preserving every shared part. */
export function modelBill(target: Need[], lookup: Lookup): Need[] {
  const excluded = new Map<string, number>()
  function add(row: Item, copies = 1) {
    const key = itemKey(row)
    excluded.set(key, safe((excluded.get(key) || 0) + row.qty * copies))
  }
  for (const row of lookup.stickers || []) add(row)
  for (const figure of lookup.assemblies || []) for (const row of figure.items) add(row, figure.qty)
  const rows: Need[] = []
  for (const row of target) {
    const key = itemKey(row)
    const removed = excluded.get(key) || 0
    const qty = row.qty - removed
    if (qty < 0) throw new Error('Figure or sticker quantity exceeds the set inventory.')
    excluded.delete(key)
    // An ambiguous hidden-color approval cannot transfer to a different placement.
    if (qty) rows.push(removed ? { part: row.part, color: row.color, qty } : row)
  }
  if (excluded.size) throw new Error('Figure or sticker is outside the inventory.')
  return rows
}

export function activeBill(p: Project) {
  return p.settings.buildOnly && p.lookup ? modelBill(p.target, p.lookup) : p.target
}
