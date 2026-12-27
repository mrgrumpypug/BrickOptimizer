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
  return mergeRows(
    [...plan.loose, ...plan.shortfall.map(({ part, color, qty }) => ({ part, color, qty }))],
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
        ]
      }),
    ),
  )
}
