import { deliveries, normalizeSet, storeLink, storeIds } from './lookup.ts'
import type { Lookup } from './lookup.ts'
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
  includeOriginal?: boolean
  budget?: number
  allowHiddenColors: boolean
  inventoryOnly: boolean
  disabledChannels: string[]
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
    const rates = [offer.shipping, offer.minimum, offer.threshold, offer.reducedShipping || 0].join(
      '/',
    )
    if (shipping.has(key) && shipping.get(key) !== rates) {
      throw new Error(
        'Use one shipping fee and threshold policy for ' +
          offer.seller +
          ' on ' +
          offer.channel +
          '.',
      )
    }
    total = safe(total + (shipping.has(key) ? 0 : offer.shipping) + offer.price * offer.stock)
    pieces = safe(pieces + count(offer.items) * offer.stock)
    shipping.set(key, rates)
    return offer
  })
}

export function shippingDue(
  terms: Pick<Offer, 'shipping' | 'threshold' | 'reducedShipping'>,
  subtotal: number,
) {
  return terms.threshold && subtotal >= terms.threshold
    ? terms.reducedShipping || 0
    : terms.shipping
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
  }
  return result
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
  const settings: Settings = {
    useOwned: flag(s.useOwned, 'collection'),
    useSets: flag(s.useSets, 'sets'),
    useLoose: flag(s.useLoose, 'loose parts'),
    ...(s.budget !== undefined ? { budget: integer(s.budget, 'Spending limit') } : {}),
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
  return {
    version: 1,
    ...(p.lookup !== undefined ? { lookup: readLookup(p.lookup) } : {}),
    name: nameField(p.name, 'model name'),
    currency: choice(p.currency, currencies, 'currency'),
    catalog,
    target,
    ...(model ? { model } : {}),
    owned: mergeRows(array(p.owned, 'owned pieces'), catalog),
    offers: validateOffers(p.offers, catalog),
    settings,
  }
}
