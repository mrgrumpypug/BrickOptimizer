import { openAsBlob } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { gunzipSync } from 'node:zlib'
import Papa from 'papaparse'
import { count, itemKey, mergeRows, numberField, safe } from '../core/project.ts'
import type { Item } from '../core/project.ts'
import type { Lookup, Progress, Query } from '../core/lookup.ts'
import { day } from './remote.ts'
import type { Cached, ReadSource } from './remote.ts'

const fields = {
  sets: ['set_num', 'name', 'num_parts', 'theme_id'],
  themes: ['id', 'name', 'parent_id'],
  inventories: ['id', 'version', 'set_num'],
  inventory_minifigs: ['inventory_id', 'fig_num', 'quantity'],
  inventory_sets: ['inventory_id', 'set_num', 'quantity'],
  parts: ['part_num', 'name'],
  colors: ['id', 'name', 'rgb'],
}
type Row = Record<string, string>
export type Tables = Record<keyof typeof fields, Row[]>
export type Edition = { id: string; version: number }
export type Bill = { items: Item[]; spares: number; figures: number; version: number }
type Input = { part: string; color: string; qty: number; spare: boolean }
const positive = (s: string) => numberField(s, 'catalog quantity', 1)
const text = (s: string) => s.replace(/\s+/g, ' ').trim()

async function table(file: Cached, name: keyof Tables) {
  const csv = gunzipSync(await readFile(file.path)).toString('utf8')
  const rows = Papa.parse<Row>(csv, { header: true, delimiter: ',', skipEmptyLines: true })
  if (
    rows.errors.length ||
    !rows.data.length ||
    fields[name].some((f) => !rows.meta.fields?.includes(f))
  )
    throw new Error('Unrecognized Rebrickable ' + name + ' table.')
  return rows.data
}

/** The largest CSV contains millions of entries. Keep only the reachable IDs,
 * and never truncate the compressed stream before its checksum is verified. */
async function parts(file: Cached, wanted: Set<string>, signal: AbortSignal) {
  const rows = new Map<string, Input[]>()
  const blob = await openAsBlob(file.path)
  const reader = blob
    .stream()
    .pipeThrough(new DecompressionStream('gzip'))
    .pipeThrough(new TextDecoderStream('utf-8', { fatal: true }))
    .getReader()
  let header = false,
    tail = ''
  function visit(line: string) {
    if (!line) return
    if (!header) {
      if (!/^inventory_id,part_num,color_id,quantity,is_spare(?:,|$)/.test(line))
        throw new Error('Unrecognized Rebrickable inventory_parts table.')
      header = true
      return
    }
    const id = line.slice(0, line.indexOf(','))
    if (!wanted.has(id)) return
    // Part IDs are tokens. Use a CSV parser if a source ever quotes a field.
    const [, part, color, qty, flag] = line.includes('"')
      ? Papa.parse<string[]>(line, { delimiter: ',', newline: '\n' }).data[0]
      : line.split(',', 5)
    if (!part || !color || !/^(?:True|False)$/i.test(flag))
      throw new Error('Incomplete inventory row for ' + id + '.')
    const list = rows.get(id) || []
    list.push({ part, color, qty: positive(qty), spare: flag.toLowerCase() === 'true' })
    rows.set(id, list)
  }
  try {
    while (true) {
      signal.throwIfAborted()
      const { done, value } = await reader.read()
      if (done) break
      const lines = (tail + value).split(/\r?\n/)
      tail = lines.pop()!
      for (const line of lines) visit(line)
    }
    visit(tail)
    if (!header) throw new Error('Empty catalog inventory.')
  } finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
  return rows
}

/** Inventories reference other inventories by name, including figure assemblies.
 * Expand exactly once per edge and retain multiplicities. Never count spares. */
export function indexCatalog(tables: Tables) {
  const sets = new Map(
    tables.sets.map((row) => [
      row.set_num,
      { name: text(row.name), declared: numberField(row.num_parts, 'catalog part count') },
    ]),
  )
  const editions = new Map<string, Edition[]>()
  for (const { id, version, set_num } of tables.inventories) {
    const versions = editions.get(set_num) || []
    const v = positive(version)
    if (versions.some((x) => x.version === v))
      throw new Error('Ambiguous inventory for ' + set_num + '.')
    versions.push({ id, version: v })
    editions.set(
      set_num,
      versions.sort((a, b) => b.version - a.version),
    )
  }
  const children = new Map<string, { name: string; copies: number; figure: boolean }[]>()
  for (const figure of [false, true]) {
    const list = figure ? tables.inventory_minifigs : tables.inventory_sets
    for (const row of list) {
      const current = children.get(row.inventory_id) || []
      current.push({
        name: figure ? row.fig_num : row.set_num,
        copies: positive(row.quantity),
        figure,
      })
      children.set(row.inventory_id, current)
    }
  }
  function edition(name: string, version?: number) {
    const variants = editions.get(name)
    return version === undefined ? variants?.[0] : variants?.find((v) => v.version === version)
  }
  function include(wanted: Set<string>, name: string, version?: number) {
    const e = edition(name, version)
    if (!e || wanted.has(e.id)) return
    wanted.add(e.id)
    for (const child of children.get(e.id) || []) include(wanted, child.name)
  }
  function expand(
    name: string,
    raw: Map<string, Input[]>,
    version?: number,
    seen = new Set<string>(),
  ): Bill {
    const e = edition(name, version)
    if (!e) throw new Error('No matching catalog inventory for ' + name + '.')
    if (seen.has(e.id)) throw new Error('Recursive catalog inventory in ' + name + '.')
    seen.add(e.id)
    const pieces: Item[] = []
    let spares = 0,
      figures = 0
    for (const { part, color, qty, spare } of raw.get(e.id) || []) {
      if (spare) spares = safe(spares + qty)
      else pieces.push({ part, color, qty })
    }
    for (const { name: sub, copies, figure } of children.get(e.id) || []) {
      const expanded = expand(sub, raw, undefined, seen)
      spares = safe(spares + expanded.spares * copies)
      figures = safe(figures + (expanded.figures + Number(figure)) * copies)
      for (const item of expanded.items) pieces.push({ ...item, qty: safe(item.qty * copies) })
    }
    seen.delete(e.id)
    if (!pieces.length) throw new Error('No component inventory for ' + name + '.')
    return { items: mergeRows(pieces, 'rebrickable'), spares, figures, version: e.version }
  }
  function assemblies(name: string, raw: Map<string, Input[]>, version?: number) {
    // Call only after expand has established a finite acyclic graph.
    const counts = new Map<string, number>()
    function visit(number: string, copies: number, v?: number) {
      for (const row of children.get(edition(number, v)!.id) || []) {
        const qty = safe(copies * row.copies)
        if (row.figure) counts.set(row.name, safe((counts.get(row.name) || 0) + qty))
        else visit(row.name, qty)
      }
    }
    visit(name, 1, version)
    return Array.from(counts, ([number, qty]) => ({
      number,
      qty,
      items: expand(number, raw).items,
    }))
  }
  return { sets, editions, edition, include, expand, assemblies }
}

export async function catalog(read: ReadSource, query: Query, progress: Progress) {
  const files = {} as Record<keyof Tables | 'inventory_parts', Cached>
  const order = [...Object.keys(fields), 'inventory_parts'] as Array<keyof typeof files>
  let oldest = Date.now()
  for (const name of order) {
    progress('Rebrickable · ' + name.replaceAll('_', ' '))
    const key = name + '.csv.gz'
    const file = await read(key, 'https://cdn.rebrickable.com/media/downloads/' + key, day)
    files[name] = file
    oldest = Math.min(oldest, file.at)
  }
  const tables = {} as Tables
  for (const k of Object.keys(fields) as (keyof Tables)[]) tables[k] = await table(files[k], k)
  const book = indexCatalog(tables)
  const title = book.sets.get(query.set)
  if (!title || !book.edition(query.set, query.version))
    throw new Error('No inventory for ' + query.set + '. Check the number, suffix or version.')
  const versions = book.editions.get(query.set)!.map((x) => x.version)
  const family: string[] = []
  const themes = new Map(tables.themes.map((t) => [t.id, t]))
  let id = tables.sets.find((row) => row.set_num === query.set)!.theme_id
  const visited = new Set<string>()
  while (id && themes.has(id) && !visited.has(id)) {
    visited.add(id)
    const theme = themes.get(id)!
    family.push(text(theme.name))
    id = theme.parent_id
  }
  const build = async (numbers: Set<string>, signal: AbortSignal) => {
    const ids = new Set<string>()
    book.include(ids, query.set, query.version)
    for (const number of numbers) if (number !== query.set) book.include(ids, number)
    progress('Reading ' + ids.size.toLocaleString('en-US') + ' set and figure inventories')
    const raw = await parts(files.inventory_parts, ids, signal)
    const target = book.expand(query.set, raw, query.version)
    const keys = new Set(target.items.map(itemKey))
    const partKeys = new Set(target.items.map((x) => x.part))
    const palette = new Set(target.items.map((x) => x.color))
    const names: Lookup['names'] = Object.fromEntries(
      tables.parts
        .filter((r) => partKeys.has(r.part_num) && text(r.name))
        .map((r) => [r.part_num, text(r.name)]),
    )
    const colors: Lookup['colors'] = Object.fromEntries(
      tables.colors
        .filter((r) => palette.has(r.id))
        .map((r) => [r.id, [text(r.name), '#' + r.rgb]]),
    )
    const warnings: string[] = []
    const total = count(target.items)
    if (total !== title.declared)
      warnings.push(
        'Catalog count ' +
          title.declared +
          ' differs from ' +
          total +
          ' expanded pieces. Check figures and inventory version.',
      )
    const sheets = new Set(
      tables.parts.filter((r) => r.part_cat_id === '58').map((r) => r.part_num),
    )
    const lookup: Lookup = {
      assemblies: book.assemblies(query.set, raw, query.version),
      stickers: target.items.filter((x) => sheets.has(x.part)),
      setNumber: query.set,
      inventoryVersion: target.version,
      versions,
      delivery: query.delivery,
      declared: title.declared,
      spares: target.spares,
      figures: target.figures,
      scanned: numbers.size,
      sources: [
        {
          provider: 'rebrickable',
          at: new Date(oldest).toISOString(),
          detail:
            'Inventory v' +
            target.version +
            '. Expanded ' +
            target.figures +
            ' figures. Excluded ' +
            target.spares +
            ' spares.',
        },
      ],
      warnings,
      names,
      colors,
    }
    const donors = new Map<string, Bill & { name: string }>()
    let unavailable = 0
    for (const number of numbers) {
      const set = book.sets.get(number)
      if (!set || !book.edition(number)) {
        unavailable++
        continue
      }
      let bill: Bill
      try {
        bill = number === query.set ? target : book.expand(number, raw)
      } catch {
        unavailable++
        continue
      }
      if (bill.items.some((x) => keys.has(itemKey(x))))
        donors.set(number, { ...bill, name: set.name })
    }
    if (unavailable)
      lookup.sources[0].detail +=
        ' ' + unavailable + ' listed sets lacked usable inventories and were excluded.'
    return { target: target.items, name: title.name, lookup, donors }
  }
  return { build, family }
}
