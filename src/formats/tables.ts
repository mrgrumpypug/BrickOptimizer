import Papa from 'papaparse'
import {
  catalogs,
  decimal,
  mergeRows,
  money,
  nameField,
  numberField,
  validateOffers,
} from '../core/project.ts'
import type { Catalog, Currency, Need, Offer } from '../core/project.ts'

export interface Bill {
  catalog: Catalog
  rows: Need[]
  notes: string[]
  filled?: Need[]
  model?: string
}
const norm = (s: string) =>
  s
    .trim()
    .toLowerCase()
    .replace(/[\s_-]/g, '')

interface RecordRow {
  line: number
  field: (...names: string[]) => string
}

export function readTable(text: string) {
  // A final tab may represent a valid, empty last column.
  const clean = text.replace(/^\uFEFF/, '').replace(/^[\r\n]+|[\r\n]+$/g, '')
  if (!clean.trim()) throw new Error('Paste a table with a header and at least one row.')
  const headerLine = clean.split(/\r\n|\n|\r/, 1)[0]
  const delimiter = headerLine.includes('\t') ? '\t' : headerLine.includes(';') ? ';' : ','
  const result = Papa.parse<string[]>(clean, { delimiter, skipEmptyLines: 'greedy' })
  if (result.errors.length) throw new Error('Could not read the table. ' + result.errors[0].message)
  const [header, ...values] = result.data
  const headers = header.map(norm)
  if (new Set(headers).size !== headers.length || headers.includes(''))
    throw new Error('Each column needs a unique, nonempty heading.')
  const has = (name: string) => headers.includes(norm(name))
  const studio = has('blitemno') || has('ldrawid')
  const rows: RecordRow[] = []
  for (const [idx, raw] of values.entries()) {
    if (
      studio &&
      idx === values.length - 2 &&
      norm(raw[0]) === 'totalqty' &&
      norm(raw[1] || '') === 'totalweight' &&
      raw.slice(2).every((v) => !v.trim()) &&
      values[idx + 1].slice(2).every((v) => !v.trim()) &&
      /^\d+$/.test(values[idx + 1][0].trim()) &&
      /^[\d.,\s]*$/.test(values[idx + 1][1] || '')
    )
      break
    if (raw.length !== headers.length)
      throw new Error(
        'Row ' +
          (idx + 2) +
          ' has ' +
          raw.length +
          ' fields. Expected ' +
          headers.length +
          '. Quote values that contain commas.',
      )
    rows.push({
      line: idx + 2,
      field(...names: string[]) {
        for (const name of names) {
          const index = headers.indexOf(norm(name))
          if (index !== -1) return raw[index].trim()
        }
        return ''
      },
    })
  }
  if (!rows.length) throw new Error('The table has no data rows.')
  return { headers, has, rows }
}

function resolveCatalog(table: ReturnType<typeof readTable>, fallback: Catalog, hint?: Catalog) {
  const supplied = new Set(table.rows.map((r) => r.field('catalog').toLowerCase()).filter(Boolean))
  if (supplied.size > 1)
    throw new Error('Use exactly one catalog per table. Color IDs differ across catalogs.')
  const [value] = supplied
  if (value && !catalogs.includes(value as Catalog))
    throw new Error('Unknown catalog “' + value + '”.')
  if (value && hint && value !== hint) throw new Error('The headers and catalog column disagree.')
  return hint || (value as Catalog | undefined) || fallback
}

function inRow<T>(row: RecordRow, parse: () => T) {
  try {
    return parse()
  } catch (e) {
    throw new Error('Row ' + row.line + ' — ' + (e instanceof Error ? e.message : String(e)))
  }
}

export function parseBill(text: string, fallback: Catalog = 'custom'): Bill {
  const table = readTable(text)
  const { has, rows } = table
  const bricklink = has('blitemno') && has('blcolorid')
  const ldraw = has('ldrawid') && has('ldrawcolorid')
  const studio = has('blitemno') || has('blcolorid') || has('ldrawid') || has('ldrawcolorid')
  // When both pairs exist, use one coherent namespace for the entire table.
  const useLDraw = ldraw && (fallback === 'ldraw' || (!has('blitemno') && !has('blcolorid')))
  const rb =
    (has('part_num') && has('color_id')) || (has('is_spare') && has('part') && has('color'))
  if (has('inventory_id') && new Set(rows.map((r) => r.field('inventory_id'))).size > 1) {
    throw new Error(
      'This file has multiple inventories. Select a single inventory or use the catalog importer.',
    )
  }
  if (studio && !useLDraw && !bricklink)
    throw new Error(
      'Studio lists need both BLItemNo and BLColorId, or a complete LDraw ID pair with LDraw selected.',
    )
  if (
    !studio &&
    !((has('part') || has('part_num') || has('part_id')) && (has('color') || has('color_id')))
  ) {
    throw new Error(
      'Include part, color and qty columns. Keep numbers and names in a single catalog.',
    )
  }
  if (!(has('qty') || has('quantity'))) throw new Error('Include a qty or quantity column.')
  if (has('price') || has('seller') || has('offer_id'))
    throw new Error('This looks like a price list. Import it under Offers.')
  const catalog = resolveCatalog(
    table,
    fallback,
    useLDraw ? 'ldraw' : studio ? 'bricklink' : rb ? 'rebrickable' : undefined,
  )
  const data: Need[] = []
  let skipped = 0
  for (const r of rows)
    inRow(r, () => {
      const spare = r.field('is_spare').toLowerCase()
      if (['1', 'true', 'yes', 'y', 't'].includes(spare)) {
        skipped++
        return
      }
      if (!['0', 'false', 'no', 'n', 'f', ''].includes(spare))
        throw new Error('Unknown spare flag “' + spare + '”.')
      const part = nameField(
        useLDraw
          ? r.field('ldrawid')
          : studio
            ? r.field('blitemno')
            : r.field('part', 'part_num', 'part_id'),
        'part ID',
      )
      const color = nameField(
        useLDraw
          ? r.field('ldrawcolorid')
          : studio
            ? r.field('blcolorid')
            : r.field('color', 'color_id'),
        'color',
      )
      const qty = numberField(r.field('qty', 'quantity'), 'quantity', 1)
      const hidden = numberField(r.field('hidden', 'hidden_qty') || '0', 'hidden quantity')
      data.push({ part, color, qty, hidden })
    })
  if (!data.length) throw new Error('No build pieces were found. Spare rows are excluded.')
  return {
    catalog,
    rows: mergeRows(data, catalog, true),
    notes: skipped ? ['Excluded ' + skipped + ' spare rows.'] : [],
  }
}

/** A set uses one row per component, repeating the same offer metadata. */
export function parseOffers(text: string, catalog: Catalog, currency: Currency): Offer[] {
  const table = readTable(text)
  if (resolveCatalog(table, catalog) !== catalog)
    throw new Error('These quotes use a different catalog. Map their IDs first.')
  const grouped = new Map<string, Offer>()
  for (const r of table.rows)
    inRow(r, () => {
      const get = r.field
      if (get('currency') && get('currency').toUpperCase() !== currency)
        throw new Error('Convert all quotes to ' + currency + ' first.')
      const part = nameField(get('part', 'part_id'), 'part ID')
      const color = nameField(get('color', 'color_id'), 'color')
      const kind = (get('kind') || 'loose').toLowerCase()
      if (kind !== 'loose' && kind !== 'set') throw new Error('Kind must be set or loose.')
      const channel = get('channel') || 'Local'
      const seller = get('seller') || channel
      const setNumber = get('set_num') || undefined
      const inventoryVersion = get('version')
        ? numberField(get('version'), 'version', 1)
        : undefined
      const id =
        get('id', 'offer_id') ||
        (kind === 'loose' ? 'loose-' + JSON.stringify([channel, seller, part, color]) : setNumber)
      if (!id) throw new Error('Add an id for each donor set.')
      const name = get('name') || (kind === 'set' ? setNumber || id : part + ' · ' + color)
      const price = money(get('price'))
      const shipping = money(get('shipping') || '0')
      const minimum = money(get('minimum') || '0') || undefined
      const threshold = money(get('threshold') || '0') || undefined
      const reducedShipping = get('reduced_shipping') ? money(get('reduced_shipping')) : undefined
      const service = money(get('service') || '0') || undefined
      const waiveServiceAt = money(get('waive_service_at') || '0') || undefined
      const maxLines = get('max_lines') ? numberField(get('max_lines'), 'line limit', 1) : undefined
      const elementId = get('element_id') || undefined
      const origin = get('origin') || undefined
      const quotedAt = get('quoted_at') || undefined
      const native = get('shop_currency')
        ? {
            currency: get('shop_currency'),
            price: money(get('shop_price')),
            minimum: money(get('shop_minimum') || '0') || undefined,
            waiveServiceAt: money(get('shop_waiver') || '0') || undefined,
          }
        : undefined
      if (!native && (get('shop_price') || get('shop_minimum') || get('shop_waiver')))
        throw new Error('Missing shop currency.')
      const condition = get('condition').toLowerCase() || undefined
      if (condition !== undefined && condition !== 'new' && condition !== 'used')
        throw new Error('Use new, used or an empty condition.')
      const url = get('url') || undefined
      const stock = numberField(get('stock'), 'stock')
      const qty = numberField(
        get('qty', 'quantity') || (kind === 'loose' ? '1' : ''),
        'quantity',
        1,
      )
      const offer = grouped.get(id)
      if (offer) {
        if (
          kind !== 'set' ||
          offer.kind !== kind ||
          offer.price !== price ||
          offer.seller !== seller ||
          offer.channel !== channel ||
          offer.name !== name ||
          offer.setNumber !== setNumber ||
          offer.inventoryVersion !== inventoryVersion ||
          offer.shipping !== shipping ||
          offer.minimum !== minimum ||
          offer.threshold !== threshold ||
          offer.reducedShipping !== reducedShipping ||
          offer.service !== service ||
          offer.waiveServiceAt !== waiveServiceAt ||
          offer.maxLines !== maxLines ||
          !!native ||
          offer.elementId !== elementId ||
          offer.origin !== origin ||
          offer.quotedAt !== quotedAt ||
          offer.url !== url ||
          offer.condition !== condition ||
          offer.stock !== stock
        )
          throw new Error('Conflicting or duplicate quote “' + id + '”.')
        offer.items.push({ part, color, qty })
      } else
        grouped.set(id, {
          id,
          setNumber,
          inventoryVersion,
          name,
          kind,
          channel,
          seller,
          price,
          stock,
          shipping,
          minimum,
          threshold,
          reducedShipping,
          service,
          waiveServiceAt,
          maxLines,
          elementId,
          origin,
          quotedAt,
          native,
          condition,
          url,
          items: [{ part, color, qty }],
        })
    })
  return validateOffers(Array.from(grouped.values()), catalog)
}

export function csv(headers: string[], values: (number | string)[][]) {
  return (
    Papa.unparse(
      { fields: headers, data: values },
      { escapeFormulae: /^[\s]*[=+\-@＝＋－＠]/, newline: '\r\n' },
    ) + '\r\n'
  )
}

export function billCSV(rows: Need[], catalog: Catalog) {
  return csv(
    ['catalog', 'part', 'color', 'qty', 'hidden'],
    rows.map((r) => [catalog, r.part, r.color, r.qty, r.hidden || 0]),
  )
}

export function offersCSV(offers: Offer[], catalog: Catalog, currency: Currency) {
  return csv(
    [
      'catalog',
      'currency',
      'kind',
      'id',
      'set_num',
      'version',
      'name',
      'channel',
      'seller',
      'price',
      'stock',
      'shipping',
      'minimum',
      'threshold',
      'reduced_shipping',
      'service',
      'waive_service_at',
      'max_lines',
      'element_id',
      'origin',
      'quoted_at',
      'shop_currency',
      'shop_price',
      'shop_minimum',
      'shop_waiver',
      'condition',
      'url',
      'part',
      'color',
      'qty',
    ],
    offers.flatMap((o) =>
      o.items.map((x) => [
        catalog,
        currency,
        o.kind,
        o.id,
        o.setNumber || '',
        o.inventoryVersion || '',
        o.name,
        o.channel,
        o.seller,
        decimal(o.price),
        o.stock,
        decimal(o.shipping),
        o.minimum ? decimal(o.minimum) : '',
        o.threshold ? decimal(o.threshold) : '',
        o.reducedShipping !== undefined ? decimal(o.reducedShipping) : '',
        o.service ? decimal(o.service) : '',
        o.waiveServiceAt ? decimal(o.waiveServiceAt) : '',
        o.maxLines || '',
        o.elementId || '',
        o.origin || '',
        o.quotedAt || '',
        o.native?.currency || '',
        o.native ? decimal(o.native.price) : '',
        o.native?.minimum ? decimal(o.native.minimum) : '',
        o.native?.waiveServiceAt ? decimal(o.native.waiveServiceAt) : '',
        o.condition || '',
        o.url || '',
        x.part,
        x.color,
        x.qty,
      ]),
    ),
  )
}
