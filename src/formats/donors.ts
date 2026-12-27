import { money, nameField, numberField, validateOffers } from '../core/project.ts'
import type { Catalog, Currency, Item, Offer } from '../core/project.ts'
import { importBill } from './import.ts'
import { csv, readTable } from './tables.ts'

type Source = Pick<File, 'name' | 'arrayBuffer'>
export const donorExtensions = '.csv,.tsv,.txt,.xml,.ldr,.mpd,.io'
const stem = (file: string) => file.replace(/\.[^.]+$/, '')

export function priceTemplate(files: Source[], currency: Currency) {
  return csv(
    [
      'file',
      'set_num',
      'id',
      'name',
      'channel',
      'seller',
      'price',
      'stock',
      'shipping',
      'currency',
    ],
    files.map(({ name }) => [
      name,
      stem(name),
      stem(name),
      '',
      'Local',
      'Shop',
      '',
      1,
      '0.00',
      currency,
    ]),
  )
}

/** File names can only look up explicitly supplied sources. No path is
 * opened from a quote, including when a CLI user supplies the quote CSV. */
export async function matchDonors(
  files: Source[],
  prices: string,
  catalog: Catalog,
  currency: Currency,
  signal?: AbortSignal,
  progress?: (n: number, total: number) => void,
): Promise<Offer[]> {
  const { rows } = readTable(prices)
  const sources = new Map<string, Source>()
  for (const file of files) {
    if (sources.has(file.name)) throw new Error('Choose one file named ' + file.name + '.')
    sources.set(file.name, file)
  }
  const bills = new Map<string, Item[]>()
  const offers: Offer[] = []
  for (const row of rows) {
    signal?.throwIfAborted()
    const get = row.field
    const name = nameField(get('file'), 'file name on row ' + row.line)
    const source = sources.get(name)
    if (!source)
      throw new Error('Select the BOM named “' + name + '”. File names must match exactly.')
    if (get('catalog') && get('catalog').toLowerCase() !== catalog)
      throw new Error('Use ' + catalog + ' IDs for ' + name + '.')
    if (get('currency') && get('currency').toUpperCase() !== currency)
      throw new Error('Convert all quotes to ' + currency + ' first.')
    try {
      const setNumber = get('set_num') || stem(name)
      const channel = get('channel') || 'Local'
      const listing = {
        id: get('id') || setNumber,
        setNumber,
        name: get('name') || setNumber,
        inventoryVersion: get('version') ? numberField(get('version'), 'version', 1) : undefined,
        channel,
        seller: get('seller') || channel,
        price: money(get('price')),
        stock: numberField(get('stock'), 'stock'),
        shipping: money(get('shipping') || '0'),
      }
      let items = bills.get(name)
      if (!items) {
        progress?.(bills.size + 1, files.length)
        const data = new Uint8Array(await source.arrayBuffer())
        signal?.throwIfAborted()
        const bill = await importBill(name, data, catalog)
        if (bill.catalog !== catalog)
          throw new Error('Expected ' + catalog + ' IDs. Found ' + bill.catalog + '.')
        items = bill.rows.map(({ part, color, qty }) => ({ part, color, qty }))
        bills.set(name, items)
      }
      offers.push({ ...listing, kind: 'set', items })
    } catch (error) {
      signal?.throwIfAborted()
      throw new Error(
        'Quote row ' +
          row.line +
          ' (' +
          name +
          ') — ' +
          (error instanceof Error ? error.message : String(error)),
      )
    }
  }
  signal?.throwIfAborted()
  for (const name of sources.keys()) {
    if (!bills.has(name)) throw new Error('Add a quote for “' + name + '” or leave that file out.')
  }
  return validateOffers(offers, catalog)
}
