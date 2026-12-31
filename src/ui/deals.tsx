import { useEffect, useRef, useState } from 'preact/hooks'
import { ArrowUpRight, Search } from 'lucide-preact'
import { normalizeSet } from '../core/lookup.ts'
import { addDeal, donorOverlap } from '../core/deals.ts'
import type { Deal, DonorBill } from '../core/deals.ts'
import { activeBill, count, decimal, money, numberField, safe } from '../core/project.ts'
import { connected, retrieve } from './connected.tsx'
import { Color, ErrorLine, formattedPrice, message, Modal, Part, plural } from './shared.tsx'
import type { Controls } from './shared.tsx'

export function CheckDeal({ c }: { c: Controls }) {
  const p = c.project
  if (p.catalog !== 'rebrickable' || p.currency !== 'CZK' || (!connected && !p.lookup)) return null
  return (
    <button class="link" onClick={() => c.show({ kind: 'deal' })}>
      <Search /> Check a donor deal
    </button>
  )
}

export function DealDialog({ c }: { c: Controls }) {
  const p = c.project
  const [value, enter] = useState('')
  const [donor, show] = useState<DonorBill>()
  const [busy, status] = useState('')
  const [error, warn] = useState('')
  const [channel, market] = useState<Deal['channel']>('Alza')
  const [seller, setSeller] = useState('')
  const [price, setPrice] = useState('')
  const [shipping, setShipping] = useState('')
  const [stock, setStock] = useState('1')
  const [condition, state] = useState<Deal['condition']>('new')
  const pending = useRef<AbortController | null>(null)
  useEffect(
    () => () => {
      pending.current?.abort()
    },
    [],
  )
  const close = () => {
    pending.current?.abort()
    c.show(null)
  }
  const match = donor && donorOverlap(p, donor.items)
  const shop = channel === 'Alza' ? 'Alza' : seller.trim()
  const prior = p.offers.find(
    (o) => o.channel === channel && o.seller.toLowerCase() === shop.toLowerCase(),
  )
  const fee = prior ? decimal(prior.shipping) : shipping
  async function check(e: Event) {
    e.preventDefault()
    if (pending.current) return
    const controller = new AbortController()
    pending.current = controller
    warn('')
    try {
      const set = normalizeSet(value)
      if (set === p.lookup?.setNumber) throw new Error('Choose a different set from the target.')
      status('Looking up ' + set)
      if (connected) {
        const data = await retrieve({ set, delivery: 'inventory' }, controller.signal, status)
        controller.signal.throwIfAborted()
        show({
          setNumber: set,
          name: data.name,
          inventoryVersion: data.lookup!.inventoryVersion,
          items: data.target,
        })
      } else {
        const cached = p.offers.find(
          (o) => o.setNumber === set && o.inventoryVersion && !o.quotedAt,
        )
        if (!cached)
          throw new Error(
            'That set is missing from this snapshot. Start the local service to check another set number.',
          )
        show({
          setNumber: set,
          name: cached.name,
          inventoryVersion: cached.inventoryVersion!,
          items: cached.items,
        })
      }
    } catch (e) {
      if (!controller.signal.aborted) warn(message(e))
    } finally {
      pending.current = null
      status('')
    }
  }
  function save(e: Event) {
    e.preventDefault()
    if (!donor || !match?.additional) return
    try {
      const next = addDeal(
        p,
        donor,
        {
          channel,
          seller: shop,
          price: money(price),
          shipping: money(fee),
          stock: numberField(stock, 'stock', 1),
          condition,
        },
        new Date().toISOString(),
      )
      c.update(next, {
        to: 'Planner',
        message: 'Deal added. Your channel and stock filters still apply.',
      })
      close()
    } catch (e) {
      warn(message(e))
    }
  }
  let delivered: number | undefined
  if (price && fee) {
    try {
      delivered = safe(money(price) + money(fee))
    } catch {
      /* The form explains invalid amounts on submission. */
    }
  }
  const link =
    channel === 'Alza'
      ? 'https://www.alza.cz/hracky/levne-lego-creator-3v1/18851175.htm'
      : 'https://allegro.cz/kategorie/sady-creator-3-in-1-305697'
  return (
    <Modal title="Check a donor deal" onClose={close}>
      <p class="intro">
        {connected
          ? 'Look up a set number without changing your build. Only its catalog number goes to the local service.'
          : 'Check a set already present in this saved price list.'}{' '}
        Spares are excluded.
      </p>
      <form class="deal-search" onSubmit={check}>
        <label>
          Donor set number
          <input
            required
            placeholder="31147"
            value={value}
            disabled={!!busy}
            onInput={(e) => {
              enter(e.currentTarget.value)
              show(undefined)
              warn('')
              setPrice('')
              setShipping('')
              setStock('1')
            }}
          />
        </label>
        <button disabled={!!busy || !value.trim() || !!donor} type="submit">
          <Search /> Check parts
        </button>
      </form>
      {busy && (
        <p class="hint" role="status">
          {busy}…
        </p>
      )}
      {donor && match && (
        <>
          <div class="deal-match" role="status">
            <small>
              {donor.setNumber} · BOM v{donor.inventoryVersion} · {plural(match.size, 'piece')}
            </small>
            <h3>{donor.name}</h3>
            <strong>
              {match.exact} exact {match.exact === 1 ? 'match' : 'matches'} out of{' '}
              {count(activeBill(p)).toLocaleString('en-US')} needed
            </strong>
            <p>
              {match.additional} useful after inventory. Only the required quantities and colors
              count.
            </p>
          </div>
          {!!match.additional && (
            <>
              <details class="deal-parts">
                <summary>See matching parts</summary>
                {match.useful.map((row) => (
                  <div>
                    <b>{row.qty}×</b>
                    <Part item={row} p={p} />
                    <Color color={row.color} p={p} />
                  </div>
                ))}
              </details>
              <form onSubmit={save}>
                <div class="fields">
                  <label>
                    Retailer
                    <select
                      value={channel}
                      onChange={(e) => {
                        market(e.currentTarget.value as Deal['channel'])
                        setSeller('')
                        setPrice('')
                        setShipping('')
                        warn('')
                      }}
                    >
                      <option>Alza</option>
                      <option>Allegro</option>
                    </select>
                  </label>
                  {channel === 'Allegro' && (
                    <label>
                      Seller
                      <input
                        required
                        value={seller}
                        placeholder="Shop on Allegro"
                        onInput={(e) => {
                          setSeller(e.currentTarget.value)
                          setShipping('')
                        }}
                      />
                    </label>
                  )}
                  <label>
                    Condition
                    <select
                      value={condition}
                      onChange={(e) => state(e.currentTarget.value as Deal['condition'])}
                    >
                      <option value="new">New</option>
                      <option value="used">Used</option>
                    </select>
                  </label>
                  <label>
                    Price per set (CZK)
                    <input
                      required
                      inputMode="decimal"
                      value={price}
                      onInput={(e) => setPrice(e.currentTarget.value)}
                    />
                  </label>
                  <label>
                    Shipping (CZK)
                    <input
                      required
                      readOnly={!!prior}
                      inputMode="decimal"
                      value={fee}
                      onInput={(e) => setShipping(e.currentTarget.value)}
                    />
                  </label>
                  <label>
                    Stock
                    <input
                      required
                      value={stock}
                      type="number"
                      min={1}
                      step={1}
                      onInput={(e) => setStock(e.currentTarget.value)}
                    />
                  </label>
                </div>
                <a class="source-link" href={link} target="_blank" rel="noopener noreferrer">
                  Browse Creator deals on {channel}
                  <ArrowUpRight />
                </a>
                <p class="hint">
                  Enter a complete box, verified stock and flat delivery to Czechia.{' '}
                  {prior
                    ? 'The existing shop fee applies once.'
                    : 'Use zero only for confirmed free delivery.'}{' '}
                  Prices stay local.
                </p>
                {delivered !== undefined && (
                  <p class="deal-price">
                    {formattedPrice(delivered, p)} for one box delivered ·{' '}
                    {formattedPrice(Math.round(delivered / match.additional), p)} per useful piece
                  </p>
                )}
                <ErrorLine error={error} />
                <div class="modal-actions">
                  <button type="button" onClick={close}>
                    Cancel
                  </button>
                  <button type="submit" class="primary">
                    Add deal to plan
                  </button>
                </div>
              </form>
            </>
          )}
        </>
      )}
      {!match?.additional && (
        <>
          <ErrorLine error={error} />
          <div class="modal-actions">
            <button onClick={close}>Close</button>
          </div>
        </>
      )}
    </Modal>
  )
}
