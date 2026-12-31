import type { Item } from './project.ts'

/** Shared wire contract. The client can request a public set, never a URL or private BOM. */
export const deliveries = ['home', 'pickup', 'inventory'] as const
export type Delivery = (typeof deliveries)[number]
export interface Query {
  set: string
  delivery: Delivery
  version?: number
}
export function normalizeSet(value: string) {
  const match = /^#?(\d{1,12})(?:-([1-9]\d{0,3}))?$/.exec(value.trim())
  if (!match) throw new Error('Enter a set number such as 75192 or 75192-1.')
  return match[1] + '-' + (match[2] || '1')
}

export const providers = {
  bricks24: { name: 'bricks24', url: 'https://bricks24-market.de/en/info/versand' },
  pab: {
    name: 'Pick a Brick',
    url: 'https://www.lego.com/en-cz/page/shipping-handling',
  },
  baustein: {
    name: 'Baustein Store',
    url: 'https://bausteinstore.de/versand/',
  },
  cnb: {
    name: 'Czech National Bank',
    url: 'https://www.cnb.cz/en/financial_markets/foreign_exchange_market/exchange_rate_fixing/daily.txt',
  },
  bricklink: { name: 'BrickLink', url: 'https://www.bricklink.com/v2/wanted/upload.page' },
  brickowl: { name: 'Brick Owl', url: 'https://www.brickowl.com/pick_a_brick' },
  rebrickable: {
    name: 'Rebrickable',
    url: 'https://rebrickable.com/downloads/',
  },
  legenio: {
    name: 'Legenio',
    url: 'https://www.legenio.cz/doprava/',
  },
  sparkys: {
    name: 'Sparkys',
    url: 'https://www.sparkys.cz/moznosti-doruceni/',
  },
  repubrick: { name: 'Czech RepuBrick', url: 'https://eshop.czechrepubrick.cz/info/doprava.html' },
  brickuj: { name: 'Brickuj', url: 'https://brickuj.cz/lego/' },
  kockar: {
    name: 'KockarCZBricks',
    url: 'https://www.kockarczbricks.cz/page/delivery',
  },
} as const
// Configured CZK hundredths. The checker returns item prices, not shipping weights.
export const looseTerms = {
  minimum: 29900,
  home: 11000,
  pickup: 7800,
  bohumin: 100,
  maxGrams: 13499,
} as const
export const partsDelivery = ['home', 'pickup', 'bohumin'] as const
export type PartsDelivery = (typeof partsDelivery)[number]

export function partsDeliveryNote(method: PartsDelivery, lots: number) {
  const charge = looseTerms[method] / 100 + ' Kč'
  return (
    lots +
    ' lots. Configured minimum ' +
    looseTerms.minimum / 100 +
    ' Kč. ' +
    (method === 'bohumin'
      ? 'Collect in Bohumín by arrangement for ' + charge + '. Travel excluded.'
      : 'Balíkovna ' +
        (method === 'pickup' ? 'pickup ' : 'home ') +
        charge +
        ' for one parcel up to ' +
        looseTerms.maxGrams / 1000 +
        ' kg. Confirm rates and packed weight.')
  )
}
export type Provider = keyof typeof providers
export const storeIds = Object.keys(providers) as Provider[]
export interface Source {
  provider: Provider
  at: string
  detail: string
  url?: string
}
export interface Crosswalk {
  part: string
  color: string
  element?: string
  bricklink?: [string, string]
}
export interface Fixing {
  date: string
  /** Czech hundredths per foreign hundredth = numerator / denominator. */
  rates: Record<string, [number, number]>
}
export interface AssemblyQuote {
  number: string
  qty: number
  items: Item[]
}
export const estimateSources = ['Brickonomics', 'Brick Owl', 'BrickLink'] as const
/** A displayed third-party basket cannot be mixed into individual stock. */
export interface Estimate {
  source: (typeof estimateSources)[number]
  at: string
  buildOnly: boolean
  euOnly: boolean
  newOnly: boolean
  stores: number
  covered: number
  required: number
  total: number
  shipping?: number
}
export interface Lookup {
  estimates?: Estimate[]
  mappings?: Crosswalk[]
  fixing?: Fixing
  /** A figure is one assembly of components. Sheets are separate from builds. */
  assemblies?: AssemblyQuote[]
  stickers?: Item[]
  officialCount?: number
  setNumber: string
  inventoryVersion: number
  versions: number[]
  delivery: Delivery
  declared: number
  spares: number
  figures: number
  scanned: number
  sources: Source[]
  warnings: string[]
  names: Record<string, string>
  colors: Record<string, [string, string]>
}
export type Progress = (message: string) => void

/** Links in a restored project should never be able to launch other protocols or hosts. */
export function storeLink(value: unknown) {
  if (typeof value !== 'string') throw new Error('Invalid store link.')
  const url = new URL(value)
  if (
    /^https:\/\/bricks24-market\.de\/en\/p\/[a-z0-9._-]+\?c=\d+$/i.test(value) &&
    url.pathname.startsWith('/en/p/')
  )
    return value
  if (/^https:\/\/[a-z0-9][a-z0-9-]*\.brickowl\.com\/store\/[a-z0-9-]+(?:#\d+)?$/i.test(value))
    return value
  if (
    /^https:\/\/store\.bricklink\.com\/[a-z0-9_~-]+(?:\?itemID=[1-9]\d{0,14})?(?:#\/?(?:shop|terms))?$/i.test(
      value,
    )
  )
    return value
  if (/^https:\/\/brickuj\.cz\/lego\/\d+-[a-z0-9-]+\/$/.test(value)) return value
  if (
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    ![
      'https://eshop.czechrepubrick.cz',
      'https://www.sparkys.cz',
      'https://www.legenio.cz',
      'https://bausteinstore.de',
      'https://www.kockarczbricks.cz',
    ].includes(url.origin) ||
    !/^\/[a-z0-9/_-]+(?:\.html)?$/i.test(url.pathname)
  )
    throw new Error('Unrecognized store link.')
  return url.href
}
