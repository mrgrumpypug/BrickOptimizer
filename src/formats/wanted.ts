import { SaxesParser } from 'saxes'
import { mergeRows, nameField, numberField } from '../core/project.ts'
import type { Catalog, Item } from '../core/project.ts'
import type { Bill } from './tables.ts'

/** Limited to a flat, part-only Wanted List. Never resolve DTDs or external entities. */
export function parseWanted(xml: string): Bill {
  const parser = new SaxesParser({ xmlns: false })
  const items: Item[] = [],
    filled: Item[] = []
  const notes = new Set<string>()
  const fields = new Map<string, string>()
  const stack: string[] = []
  let content = ''
  const fail = (message: string): never => {
    throw new Error('XML line ' + parser.line + ' — ' + message)
  }
  parser.on('doctype', () => fail('Document types are unsupported.'))
  parser.on('opentag', (tag) => {
    const name = tag.name.toUpperCase()
    if (!stack.length && name !== 'INVENTORY') fail('Use a BrickLink INVENTORY document.')
    if (stack.length === 1 && name !== 'ITEM') fail('Expected ITEM inside INVENTORY.')
    if (stack.length === 2 && fields.has(name)) fail('Duplicate field ' + name + '.')
    if (stack.length >= 3) fail('Expected a plain text field.')
    stack.push(name)
    content = ''
  })
  function append(text: string) {
    if (stack.length !== 3 && text.trim()) fail('Unexpected text outside an item field.')
    content += text
  }
  parser.on('cdata', append)
  parser.on('text', append)
  parser.on('closetag', () => {
    const depth = stack.length
    const name = stack.pop()!
    if (depth === 3) fields.set(name, content.trim())
    if (depth !== 2) return
    const get = (k: string) => fields.get(k) || ''
    if (get('ITEMTYPE').toUpperCase() !== 'P')
      fail('Only individual parts (ITEMTYPE P) are supported. Expand sets and figures first.')
    if (
      ['EXTRA', 'ALTERNATE', 'COUNTERPART'].some((k) =>
        ['Y', 'TRUE', '1'].includes(get(k).toUpperCase()),
      )
    )
      fail('Resolve alternate or extra entries first.')
    if (get('MINQTY') && get('QTY')) fail('Use MINQTY or QTY, not both.')
    const part = nameField(get('ITEMID'), 'ITEMID')
    const color = nameField(get('COLOR'), 'specific BrickLink COLOR')
    const qty = numberField(get('MINQTY') || get('QTY'), 'quantity for ' + part, 1)
    const have = numberField(get('QTYFILLED') || '0', 'filled quantity')
    if (have > qty) fail('QTYFILLED exceeds the target. Reconcile this entry first.')
    items.push({ part, color, qty })
    if (have) filled.push({ part, color, qty: have })
    if (get('MAXPRICE') || get('CONDITION') || get('REMARKS'))
      notes.add(
        'Only quantities and IDs are imported. Check condition, notes and price restrictions separately.',
      )
    fields.clear()
  })
  parser.write(xml).close()
  if (!items.length) throw new Error('The XML inventory is empty.')
  return {
    catalog: 'bricklink',
    rows: mergeRows(items, 'bricklink'),
    filled: mergeRows(filled, 'bricklink'),
    notes: [...notes],
  }
}

function escapeXML(s: string) {
  return s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;')
}

export function wantedXML(rows: Item[], catalog: Catalog) {
  if (catalog !== 'bricklink')
    throw new Error('Wanted List XML requires BrickLink part and color IDs.')
  if (!rows.length) throw new Error('There are no parts to export.')
  const items = mergeRows(rows, 'bricklink', true).map(
    (row) =>
      '  <ITEM><ITEMTYPE>P</ITEMTYPE><ITEMID>' +
      escapeXML(row.part) +
      '</ITEMID><COLOR>' +
      row.color +
      '</COLOR><MINQTY>' +
      row.qty +
      '</MINQTY></ITEM>',
  )
  return ['<INVENTORY>', ...items, '</INVENTORY>', ''].join('\n')
}
