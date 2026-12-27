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
export const looseTerms = { minimum: 29900, home: 11000, pickup: 7800, maxGrams: 13499 } as const
export type Provider = keyof typeof providers
export const storeIds = Object.keys(providers) as Provider[]
export interface Source {
  provider: Provider
  at: string
  detail: string
  url?: string
}
export interface Lookup {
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
      'https://www.kockarczbricks.cz',
    ].includes(url.origin) ||
    !/^\/[a-z0-9/_-]+(?:\.html)?$/i.test(url.pathname)
  )
    throw new Error('Unrecognized store link.')
  return url.href
}
