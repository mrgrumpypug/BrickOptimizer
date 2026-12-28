import type { Plan } from '../core/plan.ts'
import type { Item, Project } from '../core/project.ts'
import { decimal, mergeRows } from '../core/project.ts'
import { csv } from './tables.ts'

/** Actual colors to build with, including any unresolved pieces in the target color. */
export function buildBill(p: Project, plan: Plan): Item[] {
  return mergeRows(
    [
      ...plan.allocations.map((a) => ({ part: a.part, color: a.actualColor, qty: a.qty })),
      ...plan.shortfall.map(({ part, color, qty }) => ({ part, color, qty })),
    ],
    p.catalog,
  )
}

export function remainingBill(p: Project, plan: Plan): Item[] {
  const loose = new Set(
    plan.orders.flatMap((o) => o.purchases.filter((x) => x.kind === 'loose').map((x) => x.id)),
  )
  const used = plan.allocations
    .filter((x) => x.source !== null && loose.has(x.source))
    .map((x) => ({ part: x.part, color: x.actualColor, qty: x.qty }))
  return mergeRows(
    [...used, ...plan.shortfall.map(({ part, color, qty }) => ({ part, color, qty }))],
    p.catalog,
  )
}

export function allocationCSV(p: Project, plan: Plan) {
  return csv(
    [
      'catalog',
      'part',
      'requested_color',
      'actual_color',
      'qty',
      'source',
      'listing',
      'color_changed',
    ],
    [
      ...plan.allocations.map((a) => [
        p.catalog,
        a.part,
        a.color,
        a.actualColor,
        a.qty,
        a.source === null ? 'owned' : 'offer',
        a.source || '',
        a.color === a.actualColor ? 'no' : 'yes',
      ]),
      ...plan.shortfall.map((a) => [p.catalog, a.part, a.color, '', a.qty, 'missing', '', 'no']),
    ],
  )
}

/** Ready for manual checking at sellers that accept Rebrickable CSV files.
 * Keep new and used lines separate. No order placement or remote uploads. */
export function looseCSV(p: Project, plan: Plan, seller?: string) {
  if (p.catalog !== 'rebrickable') throw new Error('Use a Rebrickable project for this export.')
  const offers = new Map(p.offers.map((x) => [x.id, x]))
  return csv(
    ['Part', 'Color', 'Quantity', 'Condition'],
    plan.orders
      .filter((o) => !seller || o.seller === seller)
      .flatMap((o) =>
        o.purchases
          .filter((x) => x.kind === 'loose')
          .map((x) => {
            const row = offers.get(x.id)!.items[0]
            return [
              row.part,
              row.color,
              x.units,
              x.condition === 'new' ? 'N' : x.condition === 'used' ? 'U' : '',
            ]
          }),
      ),
  )
}

export function purchaseCSV(p: Project, plan: Plan) {
  const offers = new Map(p.offers.map((o) => [o.id, o]))
  return csv(
    [
      'status',
      'currency',
      'channel',
      'seller',
      'kind',
      'id',
      'set_num',
      'version',
      'name',
      'part',
      'color',
      'units',
      'unit_price',
      'line_total',
      'shipping_once',
      'pieces_used',
      'pieces_received',
      'condition',
      'url',
      'batch',
      'element_id',
      'service_in_shipping',
      'origin',
      'scope',
      'shop_currency',
      'shop_unit_price',
      'shop_subtotal_once',
    ],
    plan.orders.flatMap((order) =>
      order.purchases.map((purchase, i) => {
        const item = purchase.kind === 'loose' ? offers.get(purchase.id)!.items[0] : undefined
        return [
          plan.status,
          p.currency,
          order.channel,
          order.seller,
          purchase.kind,
          purchase.id,
          purchase.setNumber || '',
          purchase.inventoryVersion || '',
          purchase.name,
          item?.part || '',
          item?.color || '',
          purchase.units,
          decimal(purchase.price),
          decimal(purchase.price * purchase.units),
          decimal(i === 0 ? order.shipping : 0),
          purchase.used,
          purchase.pieces,
          purchase.condition || '',
          purchase.url || '',
          order.batch || '',
          purchase.elementId || '',
          decimal(i === 0 ? order.service || 0 : 0),
          purchase.origin || '',
          p.settings.buildOnly ? 'model' : 'full',
          purchase.native?.currency || '',
          purchase.native ? decimal(purchase.native.price) : '',
          i === 0 && order.nativeSubtotal ? decimal(order.nativeSubtotal.amount) : '',
        ]
      }),
    ),
  )
}
