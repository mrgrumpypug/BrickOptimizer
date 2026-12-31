import { normalizeSet } from './lookup.ts'
import { activeBill, count, itemKey, mergeRows, nameField, validateProject } from './project.ts'
import type { Item, Offer, Project } from './project.ts'

export interface DonorBill {
  setNumber: string
  name: string
  inventoryVersion: number
  items: Item[]
}

/** One copy, exact part and color, never more than the quantity still needed. */
export function donorOverlap(p: Project, items: Item[]) {
  const remain = new Map(activeBill(p).map((row) => [itemKey(row), row.qty]))
  const supply = mergeRows(items, p.catalog)
  const match = () =>
    supply.flatMap((row) => {
      const qty = Math.min(row.qty, remain.get(itemKey(row)) ?? 0)
      return qty ? [{ ...row, qty }] : []
    })
  const exact = count(match())
  if (p.settings.useOwned) {
    for (const row of p.owned) {
      const key = itemKey(row)
      remain.set(key, Math.max(0, (remain.get(key) ?? 0) - row.qty))
    }
  }
  const useful = match()
  return { exact, useful, additional: count(useful), size: count(supply) }
}

export interface Deal {
  channel: 'Alza' | 'Allegro'
  seller: string
  price: number
  shipping: number
  stock: number
  condition: 'new' | 'used'
}

export function addDeal(p: Project, donor: DonorBill, deal: Deal, at: string) {
  if (p.catalog !== 'rebrickable' || p.currency !== 'CZK')
    throw new Error('Use a Czech project with Rebrickable IDs to compare retail sets.')
  const setNumber = normalizeSet(donor.setNumber)
  if (setNumber === p.lookup?.setNumber)
    throw new Error('This is the target itself. Choose a different donor set.')
  const seller = nameField(deal.seller, 'seller')
  const shop = p.offers.filter(
    (o) => o.channel === deal.channel && o.seller.toLowerCase() === seller.toLowerCase(),
  )
  if (shop.some((o) => o.setNumber === setNumber))
    throw new Error('This shop already has that set. Edit its price or stock in Offers.')
  if (shop.some((o) => o.shipping !== deal.shipping))
    throw new Error('Use the same shipping fee for this seller, or edit the existing offer first.')
  const id = 'deal-' + deal.channel + '-' + setNumber + '-' + (shop[0]?.seller ?? seller)
  const offer: Offer = {
    id,
    name: donor.name,
    kind: 'set',
    items: donor.items,
    setNumber,
    inventoryVersion: donor.inventoryVersion,
    channel: deal.channel,
    seller: shop[0]?.seller ?? seller,
    price: deal.price,
    shipping: deal.shipping,
    stock: deal.stock,
    condition: deal.condition,
    dealAt: at,
  }
  return validateProject({ ...p, offers: [...p.offers, offer] })
}
