import { setTimeout as delay } from 'node:timers/promises'
import { money, numberField } from '../core/project.ts'

export const domain = 'https://bricks24-market.de'
export const upload = domain + '/en/teileliste'
type Listing = {
  index: number
  part: string
  color: string
  label: string
  qty: number
  stock: number
  unit: number
  condition: 'new' | 'used'
}
export type Prices = { size: number; list: Listing[]; skipped: number }

/** Use the shop's public guest list form. Cookies belong only to this single
 * form submission. No customer session, cart action or personal project data. */
export async function publicList(data: string, signal: AbortSignal, agent: string) {
  if (
    !/^Part,Color,Quantity\r\n(?:[a-z0-9._-]+,\d+,[1-9]\d*\r\n)+$/i.test(data) ||
    Buffer.byteLength(data) > 6000000
  )
    throw new Error('Unsupported public catalog list for bricks24.')
  const headers = { 'user-agent': agent }
  const page = await fetch(upload, { headers, signal, redirect: 'error' })
  if (!page.ok) throw new Error('Guest parts form unavailable.')
  const form = (await page.text()).match(
    /<form\b[^>]+action="\/en\/teileliste"[\s\S]+?<\/form>/i,
  )?.[0]
  const token = form?.match(/<input [^>]+name="_t" value="([a-z0-9]+)"/i)?.[1]
  if (!token || !form?.includes('name="data"')) throw new Error('Unrecognized public parts form.')
  const cookie = page.headers
    .getSetCookie()
    .map((s) => s.split(';')[0])
    .join('; ')
  await delay(950, undefined, { signal })
  const result = await fetch(upload, {
    method: 'POST',
    headers: { ...headers, cookie },
    body: new URLSearchParams({ _t: token, data }),
    signal,
    redirect: 'manual',
  })
  await result.body?.cancel()
  const route = result.headers.get('location') || ''
  if (![302, 303].includes(result.status) || !/^\/en\/teileliste\/[a-z0-9]+$/i.test(route))
    throw new Error('Unexpected public comparison result.')
  await delay(950, undefined, { signal })
  const response = await fetch(domain + route, {
    headers: { ...headers, cookie },
    signal,
    redirect: 'error',
  })
  if (!response.ok) throw new Error('Public stock list unavailable.')
  // Exclude the transient URL, form state and cookies from the disk cache.
  return parseList(await response.text())
}

export function parseList(html: string): Prices {
  if (
    !html.includes('recognised a Rebrickable list') ||
    !html.includes('Prices incl. 19 % VAT, plus shipping')
  )
    throw new Error('Unconfirmed catalog or tax basis.')
  const rows = [...html.matchAll(/<tr class="wl-row wl-([a-z]+)"[^>]*>[\s\S]*?<\/tr>/gi)]
  if (!rows.length) throw new Error('No price comparison rows.')
  const list: Listing[] = []
  let skipped = 0
  for (const [index, [line, state]] of rows.entries()) {
    if (state === 'none') continue
    const match = line.match(/href="\/en\/p\/([a-z0-9._-]+)\?c=(\d+)"/i)
    const sel = line.match(/name="sel" value="(\d+)" checked data-sum="([\d.]+)" data-n="(\d+)"/)
    const label = line.match(/<span class="no-col"><i[^>]*><\/i>([^<]+)<\/span>/)?.[1]
    const condition = line.match(/<span class="pm-c">(New|Used, good)<\/span>/)?.[1]
    const wanted = line.match(/<td class="wl-num" data-l="Gewünscht">(\d+)<\/td>/)?.[1]
    const stockText = line
      .match(/<span>((?:\d{1,3}(?:,\d{3})+|\d+)) in stock<\/span>/)?.[1]
      .replaceAll(',', '')
    const unitText = line.match(/€(\d+\.\d{2}) \/ piece/)?.[1]
    if (
      !['ok', 'partial'].includes(state) ||
      !sel ||
      !match ||
      !label ||
      !condition ||
      !wanted ||
      !stockText ||
      !unitText
    ) {
      skipped++
      continue
    }
    const qty = numberField(wanted, 'wanted', 1),
      stock = numberField(stockText, 'stock', 1),
      unit = money(unitText)
    const chosen = numberField(sel[3], 'quantity', 1)
    if (
      !unit ||
      Number(sel[1]) !== index ||
      chosen !== Math.min(stock, qty) ||
      unit * chosen !== money(sel[2])
    ) {
      skipped++
      continue
    }
    list.push({
      index,
      part: match[1],
      color: match[2],
      label,
      qty,
      stock,
      unit,
      condition: condition === 'New' ? 'new' : 'used',
    })
  }
  return { size: rows.length, list, skipped }
}
