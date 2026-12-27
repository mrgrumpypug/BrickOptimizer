import Papa from 'papaparse'
import { mergeRows, money, nameField, numberField, validateOffers } from '../core/project.ts'
import type { Item, Currency, Offer } from '../core/project.ts'
import { readTable } from './tables.ts'

type Source = Blob
type Progress = (table: string, rows: number) => void

/** Bulk exports use one record per line. Only materialize selected records.
 * The decoder and optional gzip stream both fail closed on truncated input. */
async function scan(
  file: Source,
  table: string,
  columns: string[],
  key: string,
  wanted: Set<string>,
  receive: (record: Record<string, string>) => void,
  signal: AbortSignal | undefined,
  progress: Progress | undefined,
) {
  const prefix = new Uint8Array(await file.slice(0, 2).arrayBuffer())
  const bytes =
    prefix[0] === 31 && prefix[1] === 139
      ? file.stream().pipeThrough(new DecompressionStream('gzip'))
      : file.stream()
  const reader = bytes.pipeThrough(new TextDecoderStream('utf-8', { fatal: true })).getReader()
  let names: string[] = [],
    map: number[] = [],
    rows = 0,
    tail = ''
  const parse = (line: string) => {
    const data = Papa.parse<string[]>(line, { delimiter: ',', newline: '\n' })
    if (data.errors.length || data.data.length !== 1)
      throw new Error(table + ' row ' + rows + ' must fit on one CSV line.')
    return data.data[0].map((x) => x.trim())
  }
  function visit(line: string) {
    if (!line) return
    rows++
    if (!names.length) {
      names = parse(line).map((x) => x.toLowerCase())
      map = columns.map((x) => names.indexOf(x))
      if (map.includes(-1) || new Set(names).size !== names.length)
        throw new Error('Expected ' + table + ' columns including ' + columns.join(', ') + '.')
      return
    }
    // inventory_parts normally starts with the inventory ID. Skip irrelevant
    // IDs before splitting large URL and metadata fields.
    if (names[0] === key) {
      const id = line
        .slice(0, line.indexOf(','))
        .trim()
        .replace(/^"(.*)"$/, '$1')
      if (/^\d+$/.test(id) && !wanted.has(id)) return
    }
    const fields = parse(line)
    if (fields.length !== names.length)
      throw new Error('Column mismatch in ' + table + ' row ' + rows + '.')
    if (!wanted.has(fields[names.indexOf(key)])) return
    const row: Record<string, string> = {}
    columns.forEach((name, i) => {
      row[name] = fields[map[i]]
    })
    receive(row)
  }
  const abort = () => {
    void reader.cancel().catch(() => {})
  }
  signal?.addEventListener('abort', abort, { once: true })
  try {
    while (true) {
      signal?.throwIfAborted()
      const { done, value } = await reader.read()
      signal?.throwIfAborted()
      if (done) break
      const lines = (tail + value).split(/\r?\n/)
      tail = lines.pop()!
      for (const line of lines) visit(line)
      progress?.(table, rows)
    }
    if (tail.trim()) visit(tail)
    if (!names.length) throw new Error('Empty ' + table + ' file.')
  } finally {
    signal?.removeEventListener('abort', abort)
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}

export async function matchCatalog(
  inventories: Source,
  parts: Source,
  prices: string,
  currency: Currency,
  signal?: AbortSignal,
  progress?: Progress,
): Promise<Offer[]> {
  const { rows } = readTable(prices)
  const sets = new Set<string>()
  const key = (set: string, version: string) => JSON.stringify([set, version])
  const wanted = new Map<string, Offer[]>()
  for (const row of rows) {
    const get = row.field
    const set = nameField(get('set_num'), 'set_num including its suffix')
    const version = String(numberField(get('version') || '1', 'version', 1))
    if (get('currency') && get('currency').toUpperCase() !== currency)
      throw new Error('Convert all quotes to ' + currency + ' first.')
    sets.add(set)
    const k = key(set, version)
    const channel = get('channel') || 'Local'
    const list = wanted.get(k) || []
    list.push({
      id: get('id') || set,
      setNumber: set,
      inventoryVersion: Number(version),
      name: get('name') || set,
      kind: 'set',
      seller: get('seller') || channel,
      channel,
      price: money(get('price')),
      stock: numberField(get('stock'), 'stock'),
      shipping: money(get('shipping') || '0'),
      items: [],
    })
    wanted.set(k, list)
  }
  const ids = new Map<string, string>()
  const keys = new Set<string>()
  await scan(
    inventories,
    'inventories',
    ['id', 'version', 'set_num'],
    'set_num',
    sets,
    (row) => {
      const k = key(row.set_num, row.version)
      if (!wanted.has(k)) return
      if (!row.id || ids.has(row.id) || keys.has(k))
        throw new Error('Ambiguous inventory for ' + row.set_num + '.')
      ids.set(row.id, k)
      keys.add(k)
    },
    signal,
    progress,
  )
  for (const [k, list] of wanted)
    if (!keys.has(k))
      throw new Error('No matching inventory for ' + list[0].id + '. Check the suffix and version.')
  const found = new Map<string, Item[]>()
  await scan(
    parts,
    'inventory_parts',
    ['inventory_id', 'part_num', 'color_id', 'quantity', 'is_spare'],
    'inventory_id',
    new Set(ids.keys()),
    (row) => {
      const k = ids.get(row.inventory_id)!
      if (['t', 'true', '1', 'yes'].includes(row.is_spare.toLowerCase())) return
      if (!['f', 'false', '0', 'no'].includes(row.is_spare.toLowerCase()))
        throw new Error('Unknown is_spare flag in inventory ' + row.inventory_id + '.')
      const contents = found.get(k) || []
      contents.push({
        part: row.part_num,
        color: row.color_id,
        qty: numberField(row.quantity, 'quantity', 1),
      })
      found.set(k, contents)
    },
    signal,
    progress,
  )
  const result: Offer[] = []
  for (const [k, list] of wanted) {
    const items = mergeRows(found.get(k) || [], 'rebrickable')
    if (!items.length)
      throw new Error(
        'No ordinary part rows for ' + list[0].id + '. Check for figures or nested sets.',
      )
    for (const o of list) result.push({ ...o, items })
  }
  return validateOffers(result, 'rebrickable')
}
