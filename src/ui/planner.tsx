import type { ComponentChildren } from 'preact'
import { useState } from 'preact/hooks'
import {
  Box,
  ArrowUpRight,
  ArrowRight,
  ArrowDownRight,
  Check,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  PackageOpen,
  PackageCheck,
  Layers,
  Boxes,
  FileDown,
  ShoppingBag,
  SlidersHorizontal,
  Store,
  Truck,
  Warehouse,
  Plus,
  Pencil,
  Info,
  ArrowRightLeft,
  List,
  BrickWall,
  TriangleAlert,
  ScanLine,
} from 'lucide-preact'
import { Budget, Routes, Sources } from './connected.tsx'
import { CheckDeal } from './deals.tsx'
import { AddSets } from './collection.tsx'
import { looseTerms, providers } from '../core/lookup.ts'
import { partsMethod, withPartsMethod } from '../core/workspace.ts'
import { looseCSV } from '../formats/report.ts'
import { MarketTools, PickDownload } from './sourcing.tsx'
import { activeBill, count, itemKey, decimal } from '../core/project.ts'
import type { Item, Project, Settings } from '../core/project.ts'
import type { Comparison, Plan, Purchase } from '../core/plan.ts'
import {
  activeSample,
  setLabel,
  art,
  catalogsText,
  Color,
  Empty,
  formattedPrice,
  download,
  plural,
  Part,
  sampleImage,
  SearchBox,
  matches,
  usePaged,
} from './shared.tsx'
import type { Controls } from './shared.tsx'

export function Toggle({
  label,
  checked,
  change,
  disabled = false,
  sub,
  icon,
}: {
  label: string
  checked: boolean
  change: (v: boolean) => void
  disabled?: boolean
  sub?: string
  icon?: ComponentChildren
}) {
  return (
    <label class={'switch-line' + (disabled ? ' disabled' : '')}>
      {icon}
      <span class="switch-label">
        {label}
        {sub && <small>{sub}</small>}
      </span>
      <input
        type="checkbox"
        role="switch"
        aria-label={label}
        disabled={disabled}
        checked={checked}
        onChange={(e) => change(e.currentTarget.checked)}
      />
      <span class="switch"></span>
    </label>
  )
}

function SettingsPanel({ c }: { c: Controls }) {
  const { project: p, go, update } = c
  const s = p.settings
  const [expanded, expand] = useState(false)
  function patch(changes: Partial<Settings>) {
    update({ ...p, settings: { ...s, ...changes } })
  }
  const channels = [...new Set(p.offers.map((o) => o.channel))].sort()
  const collection = partsMethod(p)
  const hidden = activeBill(p).reduce((sum, x) => sum + (x.hidden || 0), 0)
  return (
    <aside class={'card preferences' + (expanded ? ' expanded' : '')}>
      <div class="section-title">
        <SlidersHorizontal size={19} />
        <h2>Plan settings</h2>
      </div>
      <button class="settings-toggle" aria-expanded={expanded} onClick={() => expand(!expanded)}>
        <SlidersHorizontal />
        Plan settings <small>{s.inventoryOnly ? 'BOM only' : 'Shopping'}</small>
        <ChevronDown class="chevron" />
      </button>
      <div class="segmented">
        <button aria-pressed={!s.inventoryOnly} onClick={() => patch({ inventoryOnly: false })}>
          <ShoppingBag />
          Shopping
        </button>
        <button aria-pressed={s.inventoryOnly} onClick={() => patch({ inventoryOnly: true })}>
          <ClipboardList />
          BOM only
        </button>
      </div>
      {s.inventoryOnly && (
        <p class="hint">
          Compare your inventory with the target and list what’s missing. All offers are ignored.
        </p>
      )}
      <div class="settings-group">
        <Toggle
          label="Use my inventory"
          icon={<Warehouse />}
          checked={s.useOwned}
          change={(v) => patch({ useOwned: v })}
        />
        <AddSets c={c} link />
        {!s.inventoryOnly && (
          <>
            <Toggle
              label="Donor sets"
              icon={<PackageOpen />}
              checked={s.useSets}
              change={(v) => patch({ useSets: v })}
            />
            <Toggle
              label="Loose parts"
              icon={<Boxes />}
              checked={s.useLoose}
              change={(v) => patch({ useLoose: v })}
            />
          </>
        )}
      </div>
      {!s.inventoryOnly && (
        <div class="settings-group live-settings">
          <Budget c={c} />
          {collection && s.useLoose && !s.disabledChannels.includes(providers.kockar.name) && (
            <div class="parts-method">
              <label>
                KockarCZBricks delivery
                <select
                  value={collection}
                  onChange={(e) => update(withPartsMethod(p, e.currentTarget.value))}
                >
                  <option value="home">Home · {looseTerms.home / 100} Kč</option>
                  <option value="pickup">Parcel point · {looseTerms.pickup / 100} Kč</option>
                  <option value="bohumin">Bohumín · {looseTerms.bohumin / 100} Kč</option>
                </select>
              </label>
              <p class="hint">
                {collection === 'bohumin'
                  ? 'Arrange collection in Bohumín. Travel costs are extra.'
                  : 'Other sellers keep their own rates.'}
              </p>
            </div>
          )}
          {(p.lookup || s.newOnly || p.offers.some((o) => o.condition)) && (
            <Toggle
              label="New pieces only"
              sub={
                s.newOnly
                  ? 'Exclude used and unspecified condition'
                  : 'New and used listings allowed'
              }
              checked={!!s.newOnly}
              change={(v) => patch({ newOnly: v })}
            />
          )}
        </div>
      )}
      {!s.inventoryOnly && (
        <div class="settings-group channels">
          <h3>Buying channels</h3>
          {channels.map((channel) => {
            const disabled = s.disabledChannels.includes(channel)
            return (
              <label class="check-line" key={channel}>
                <input
                  type="checkbox"
                  checked={!disabled}
                  onChange={() =>
                    patch({
                      disabledChannels: disabled
                        ? s.disabledChannels.filter((x) => x !== channel)
                        : [...s.disabledChannels, channel],
                    })
                  }
                />
                <span class="check-icon">
                  <Check size={13} strokeWidth={3.5} />
                </span>
                {channel}
              </label>
            )
          })}
          {!channels.length && <small>Add a set or price list to start comparing sellers.</small>}
          <CheckDeal c={c} />
          <button class="link" onClick={() => go('Offers')}>
            Manage offers <ArrowRight />
          </button>
        </div>
      )}
      <div class="settings-group color-choice">
        <h3>Substitutions</h3>
        <Toggle
          label="Flexible hidden colors"
          checked={s.allowHiddenColors}
          change={(v) => patch({ allowHiddenColors: v })}
          disabled={!hidden}
        />
        <p class="hint">
          {hidden
            ? plural(hidden, 'piece') + ' marked as hidden. Same part, any color.'
            : 'Mark hidden quantities in the target BOM to allow color changes.'}
        </p>
        <button class="link" onClick={() => go('Bill of materials')}>
          {hidden ? 'Review hidden parts' : 'Mark hidden parts'} <ArrowRight />
        </button>
      </div>
    </aside>
  )
}

function Breakdown({ plan }: { plan: Plan }) {
  const segments = [
    { label: 'from sets', qty: plan.fromSets, cls: 'donor' },
    { label: 'loose', qty: plan.fromLoose, cls: 'loose' },
    { label: 'owned', qty: plan.fromOwned, cls: 'owned' },
    { label: 'missing', qty: plan.missing, cls: 'missing' },
  ].filter((x) => x.qty)
  return (
    <div class="breakdown">
      <div class="bar" aria-hidden="true">
        {segments.map((x) => (
          <i key={x.cls} class={x.cls} style={{ flex: x.qty }} />
        ))}
      </div>
      <div class="legend">
        {segments.map((x) => (
          <span key={x.cls}>
            <i class={x.cls} />
            <b>{x.qty.toLocaleString('en-US')}</b> {x.label}
          </span>
        ))}
      </div>
    </div>
  )
}

function Total({ comparison, p }: { comparison: Comparison; p: Project }) {
  const { plan, looseOnly } = comparison
  const price = (n: number) => formattedPrice(n, p)
  const saving = looseOnly && !looseOnly.missing && !plan.missing ? looseOnly.total - plan.total : 0
  if (plan.mode === 'inventory')
    return (
      <div class="cost">
        <span class="cost-label">Inventory coverage</span>
        <strong>{Math.floor((100 * plan.covered) / plan.required)}%</strong>
        <p>
          {plan.missing
            ? plural(plan.missing, 'piece') + ' still needed'
            : 'Everything is in your inventory'}
        </p>
      </div>
    )
  if (!plan.orders.length && plan.missing && !plan.goal)
    return (
      <div class="cost">
        <span class="cost-label">Still needed</span>
        <strong>{plan.missing.toLocaleString('en-US')}</strong>
        <p>
          {plan.maxAvailable > plan.covered
            ? 'No purchase fits the spending limit.'
            : 'Enable or add offers to price missing parts.'}
        </p>
      </div>
    )
  return (
    <div class="cost quoted-cost">
      <span class="cost-label">{plan.missing ? 'Priced portion only' : 'Delivered total'}</span>
      <strong>{price(plan.total)}</strong>
      {saving > 0 && (
        <div class="save">
          <ArrowDownRight size={16} /> Save {price(saving)}
        </div>
      )}
      <p>
        {saving > 0
          ? 'vs. ' + price(looseOnly!.total) + ' for loose parts'
          : plan.missing
            ? plural(plan.missing, 'piece') +
              ' unpriced' +
              (p.lookup && plan.shipping ? ' · ' + price(plan.shipping) + ' shipping' : '')
            : plan.orders.length
              ? plan.shipping
                ? 'Includes ' + price(plan.shipping) + ' shipping'
                : p.lookup?.delivery === 'pickup'
                  ? 'Free pickup'
                  : 'Free shipping'
              : 'Covered by your inventory'}
        {comparison.original?.url &&
          plan.orders.some((o) => o.purchases.some((x) => x.id === comparison.original!.id)) && (
            <a
              class="source-link"
              href={comparison.original.url}
              target="_blank"
              rel="noopener noreferrer"
            >
              Full set at {comparison.original.seller}
              <ArrowUpRight />
            </a>
          )}
      </p>
    </div>
  )
}

function Hero({ comparison, c }: { comparison: Comparison; c: Controls }) {
  const { project: p, isDemo, show, go } = c
  const { plan } = comparison
  const sample = activeSample(p)
  return (
    <section class={'hero card' + (p.lookup ? ' catalog-hero' : '')} aria-label="Build summary">
      <div class={'hero-art' + (sample ? '' : ' abstract')} aria-hidden="true">
        {sample ? <img src={art['harbor-light']} alt="" /> : <InventoryMosaic p={p} />}
      </div>
      <div class="target">
        <div class="eyebrow">
          {isDemo ? (
            <>
              <span class="demo-label">Example</span> Sample prices
            </>
          ) : p.lookup ? (
            <>
              <a
                class="demo-label"
                href={'https://rebrickable.com/sets/' + p.lookup.setNumber + '/'}
                target="_blank"
                rel="noopener noreferrer"
                title="View set on Rebrickable"
              >
                #{p.lookup.setNumber} ↗
              </a>
              Inventory v{p.lookup.inventoryVersion} ·{' '}
              {p.lookup.delivery === 'inventory'
                ? 'BOM'
                : p.lookup.delivery === 'pickup'
                  ? 'Czech pickup'
                  : 'Czech delivery'}
            </>
          ) : (
            <>
              <ScanLine size={16} />
              Target build
            </>
          )}
        </div>
        <div class="target-name">
          <h1>
            {p.name}
            {p.settings.buildOnly ? ' · Model only' : ''}
          </h1>
          <button
            class="icon subtle"
            aria-label="Rename build"
            onClick={() => show({ kind: 'rename' })}
          >
            <Pencil />
          </button>
        </div>
        <div class="metadata">
          <span>{plural(plan.required, 'piece')}</span>
          <span>{plural(activeBill(p).length, 'variant')}</span>
          <span>{catalogsText[p.catalog]}</span>
          <button class="link" onClick={() => go('Bill of materials')}>
            {p.settings.buildOnly ? 'Full set BOM' : 'View BOM'} <ChevronRight size={15} />
          </button>
        </div>
        <Breakdown plan={plan} />
        {p.model && (
          <button class="view-model" onClick={() => show({ kind: 'inspect' })}>
            <Box />
            View 3D
          </button>
        )}
      </div>
      <Total comparison={comparison} p={p} />
    </section>
  )
}

function InventoryMosaic({ p }: { p: Project }) {
  // Stable stepped skyline from the largest lines in the bill.
  const sorted = [...activeBill(p)].sort((a, b) => b.qty - a.qty)
  const colors = ['#fa692e', '#1e3848', '#efc563', '#4aa68c', '#4880cc', '#d0dbe0']
  const bricks = []
  for (let h = 0; h < 3; h++) {
    for (let i = 0; i < 3 - h; i++)
      for (let j = 0; j < 3 - h; j++) {
        const index = h * 9 + i * 3 + j
        const item = sorted[index % sorted.length]
        const x = 120 + (i - j) * 34
        const y = 128 + (i + j - h * 2) * 16 - h * 23
        const color =
          p.lookup?.colors[item.color]?.[1] ||
          colors[(item.part.charCodeAt(0) + index) % colors.length]
        bricks.push(
          <g transform={'translate(' + x + ' ' + y + ')'} fill={color}>
            <path d="M-33 0 0 -16 33 0 33 23 0 39 -33 23Z" />
            <path d="M-33 0 0 16 0 39 -33 23Z" fill="#121519" opacity=".14" />
            <path d="M33 0 0 16 0 39 33 23Z" fill="#121519" opacity=".3" />
            <path d="M-13 0V-5H13V0A13 6 0 0 1 -13 0Z" />
            <path d="M-13 0V-5H13V0A13 6 0 0 1 -13 0Z" fill="#101620" opacity=".15" />
            <ellipse rx={13} ry={6} cy={-5} />
            <ellipse rx={13} ry={6} cy={-5} fill="white" opacity=".14" />
          </g>,
        )
      }
  }
  return <svg viewBox="0 0 240 240">{bricks}</svg>
}

function PartTable({
  p,
  rows,
  amount = 'Quantity',
  price,
  lot,
}: {
  p: Project
  rows: Item[]
  amount?: string
  price?: (i: number) => number
  lot?: (i: number) => ComponentChildren
}) {
  const { query, setQuery, paging, results } = usePaged(rows, (x, q) => matches(p, x, q), 24)
  return (
    <div class="part-list">
      {rows.length > 24 && (
        <SearchBox value={query} set={setQuery} placeholder="Find a part or color" />
      )}
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Part</th>
              <th>Color</th>
              <th class="num">{amount}</th>
              {price && <th class="num">Line cost</th>}
            </tr>
          </thead>
          <tbody>
            {results.map((x) => (
              <tr>
                <td>
                  <Part item={x} p={p} />
                  {lot && <small>{lot(rows.indexOf(x))}</small>}
                </td>
                <td>
                  <Color p={p} color={x.color} />
                </td>
                <td class="num">{x.qty}</td>
                {price && <td class="num">{formattedPrice(price(rows.indexOf(x)), p)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {paging}
    </div>
  )
}

function PurchaseRow({
  p,
  plan,
  set,
  loose,
}: {
  p: Project
  plan: Plan
  set?: Purchase
  loose?: Purchase[]
}) {
  const [open, toggle] = useState(false)
  const offer = set ? p.offers.find((x) => x.id === set.id)! : undefined
  const thumbnail = offer ? sampleImage(offer) : null
  const total = set ? set.units * set.price : loose!.reduce((sum, x) => sum + x.price * x.units, 0)
  const used = set ? set.used : loose!.reduce((sum, x) => sum + x.used, 0)
  const received = set ? set.pieces : loose!.reduce((sum, x) => sum + x.pieces, 0)
  const price = (n: number) => formattedPrice(n, p)
  const [name, subtitle] = set
    ? [
        set.name,
        setLabel(set) + (set.units > 1 ? ' · ' + set.units + ' × ' + price(set.price) : ''),
      ]
    : ['Loose parts', plural(loose!.length, 'listing')]
  function contents() {
    if (offer && set) {
      const byKey = new Map<string, number>()
      for (const a of plan.allocations) {
        if (a.source !== set.id) continue
        const k = itemKey({ part: a.part, color: a.actualColor })
        byKey.set(k, (byKey.get(k) || 0) + a.qty)
      }
      const rows = offer.items
        .map((row) => ({ ...row, qty: byKey.get(itemKey(row)) || 0 }))
        .filter((x) => x.qty)
      return (
        <>
          <p class="hint">
            {used} of {set.pieces} pieces used across {plural(set.units, 'copy', 'copies')}.{' '}
            {set.pieces - used} left over.
          </p>
          {offer.url && (
            <a href={offer.url} rel="noreferrer noopener" target="_blank" class="source-link">
              View listing at {offer.seller}
              <ArrowUpRight />
            </a>
          )}
          <PartTable p={p} rows={rows} amount="Used" />
        </>
      )
    }
    const items = new Map(p.offers.map((o) => [o.id, o.items[0]]))
    return (
      <PartTable
        p={p}
        rows={loose!.map((x) => ({ ...items.get(x.id)!, qty: x.units }))}
        lot={
          p.lookup
            ? (i) => {
                const item = loose![i]
                const label = item.quotedAt
                  ? item.channel + ' · ' + item.condition
                  : item.id + ' · ' + item.name
                return item.url ? (
                  <a href={item.url} rel="noreferrer noopener" target="_blank">
                    {label}
                  </a>
                ) : (
                  label
                )
              }
            : undefined
        }
        price={(i) => loose![i].units * loose![i].price}
      />
    )
  }
  return (
    <div class="purchase-block">
      <button class="purchase-row" aria-expanded={open} onClick={() => toggle(!open)}>
        <span class={'thumb' + (!thumbnail ? ' generic' : '')}>
          {thumbnail ? <img src={thumbnail} alt="" /> : set ? <PackageOpen /> : <Boxes />}
        </span>
        <span class="purchase-name">
          <strong>
            {set && set.units > 1 ? set.units + ' × ' : ''}
            {name}
          </strong>
          <small>{subtitle}</small>
        </span>
        <span class="purchase-count">
          <b>{used.toLocaleString('en-US')}</b> {used === 1 ? 'piece' : 'pieces'}
          <small>
            {set
              ? 'of ' + set.pieces + ' in set' + (set.units > 1 ? 's' : '')
              : received > used
                ? 'of ' + received + ' bought'
                : 'individual'}
          </small>
        </span>
        <span class="purchase-cost">{price(total)}</span>
        <ChevronDown class="chevron" size={17} />
      </button>
      {open && <div class="row-detail">{contents()}</div>}
    </div>
  )
}

function Orders({ c, plan }: { c: Controls; plan: Plan }) {
  const { project: p, show, go } = c
  const price = (n: number) => formattedPrice(n, p)
  return (
    <>
      {plan.orders.map((order, index) => {
        const sets = order.purchases.filter((x) => x.kind === 'set')
        const loose = order.purchases.filter((x) => x.kind === 'loose')
        const checker =
          p.lookup &&
          order.channel === providers.kockar.name &&
          loose.some((x) => x.id.startsWith('K-'))
        const german =
          p.lookup &&
          order.channel === providers.bricks24.name &&
          loose.some((x) => x.id.startsWith('B24-'))
        return (
          <section class="order" key={JSON.stringify([order.channel, order.seller, order.batch])}>
            <div class="order-heading">
              <Store size={17} />
              <strong>
                {order.seller}
                {order.batch ? ' · ' + order.batch : ''}
              </strong>
              {order.channel !== order.seller && <span>{order.channel}</span>}
              {(checker || german) && (
                <a
                  class="source-link"
                  href={
                    german
                      ? 'https://bricks24-market.de/en/teileliste'
                      : 'https://www.kockarczbricks.cz/doplnit/en/seznam'
                  }
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Check list
                  <ArrowUpRight />
                </a>
              )}
              <div class="shipping">
                <Truck size={15} />
                {order.shipping
                  ? price(order.shipping) +
                    (order.service
                      ? ' delivery & fees'
                      : p.lookup?.delivery === 'pickup'
                        ? ' pickup'
                        : ' shipping')
                  : p.lookup?.delivery === 'pickup'
                    ? 'Free pickup'
                    : 'Free shipping'}
              </div>
            </div>
            {sets.map((set) => (
              <PurchaseRow p={p} set={set} key={set.id} plan={plan} />
            ))}
            {!!loose.length && (
              <PurchaseRow p={p} loose={loose} plan={plan} key={'loose' + index} />
            )}
            {!!loose.length &&
              p.catalog === 'rebrickable' &&
              order.channel !== providers.pab.name && (
                <p class="parcel-note market-row">
                  <button
                    class="link"
                    onClick={() =>
                      download(
                        (p.lookup?.setNumber || 'parts') +
                          '-' +
                          (index + 1) +
                          '-' +
                          order.seller.replace(/[^\w-]/g, '-') +
                          '.csv',
                        looseCSV(p, { ...plan, orders: [order] }),
                      )
                    }
                  >
                    <FileDown />
                    {order.seller} · {plural(loose.length, 'listing')} · CSV
                  </button>
                  {loose[0].quotedAt && loose[0].url && (
                    <a
                      href={loose[0].url}
                      rel="noopener noreferrer"
                      target="_blank"
                      class="source-link"
                    >
                      Check quote
                      <ArrowUpRight />
                    </a>
                  )}
                </p>
              )}
            {order.nativeSubtotal && (
              <p class="parcel-note">
                {order.nativeSubtotal.currency} {decimal(order.nativeSubtotal.amount)} in parts
                before fees. CZK estimates round each converted unit.
              </p>
            )}
            {!!order.service && (
              <p class="parcel-note">Includes {price(order.service)} in service fees.</p>
            )}
            {order.batch && order.channel === providers.pab.name && (
              <PickDownload p={p} plan={plan} batch={order.batch} />
            )}
            {checker && (
              <p class="parcel-note">
                {partsMethod(p) === 'bohumin'
                  ? 'Arrange collection in Bohumín. Travel excluded. Check '
                  : (partsMethod(p) === 'pickup' ? 'Parcel point. ' : '') +
                    'Assumes one parcel up to ' +
                    looseTerms.maxGrams / 1000 +
                    ' kg. Confirm packed weight and '}
                <a href={providers.kockar.url} target="_blank" rel="noopener noreferrer">
                  delivery rates
                </a>
                .
              </p>
            )}
          </section>
        )
      })}
      {plan.orders.length > 0 ? (
        <div class="receipt">
          <div>
            <span>Parts and sets</span>
            <strong>{price(plan.subtotal)}</strong>
          </div>
          <div>
            <span>
              {plan.orders.some((o) => o.service) ? 'Shipping & fees' : 'Shipping'} ·{' '}
              {plural(plan.orders.length, plan.orders.some((o) => o.batch) ? 'order' : 'seller')}
            </span>
            <strong>{price(plan.shipping)}</strong>
          </div>
          <div>
            <span>{plan.missing ? 'Priced portion only' : 'Delivered total'}</span>
            <strong>{price(plan.total)}</strong>
          </div>
        </div>
      ) : (
        <Empty
          title={
            plan.goal?.reached || !plan.missing
              ? 'No purchases needed'
              : plan.maxAvailable > plan.covered
                ? 'No purchase fits the limit'
                : 'No applicable offers'
          }
        >
          <p>
            {plan.goal?.reached
              ? 'Your inventory covers your target. Raise it to price more pieces.'
              : plan.maxAvailable > plan.covered
                ? 'Raise the spending limit to cover more pieces, including delivery.'
                : plan.missing
                  ? p.offers.length
                    ? 'Check enabled channels and stock.'
                    : 'Supply a donor set or a price list to compare costs.'
                  : 'Your inventory covers this build.'}
          </p>
          {plan.missing > 0 && !plan.goal?.reached && (
            <div class="actions">
              <button onClick={() => show({ kind: 'set' })}>
                <Plus /> Add donor set
              </button>
              <button onClick={() => (p.offers.length ? go('Offers') : show({ kind: 'prices' }))}>
                {p.offers.length ? 'View offers' : 'Import prices'}
              </button>
            </div>
          )}
        </Empty>
      )}
    </>
  )
}

function AllocationTable({ plan, p }: { plan: Plan; p: Project }) {
  const offers = new Map(p.offers.map((x) => [x.id, x]))
  const source = (id: string | null) =>
    id === null
      ? 'My inventory'
      : offers.get(id)?.kind === 'set'
        ? setLabel(offers.get(id)!)
        : offers.get(id)?.seller || id
  const { query, setQuery, paging, results } = usePaged(
    plan.allocations,
    (a, q) =>
      matches(p, a, q) ||
      source(a.source).toLowerCase().includes(q) ||
      matches(p, { ...a, color: a.actualColor }, q),
  )
  return (
    <div class="inset">
      <SearchBox value={query} set={setQuery} placeholder="Find a part, color or source" />
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Part</th>
              <th>Color used</th>
              <th>Source</th>
              <th class="num">Qty</th>
            </tr>
          </thead>
          <tbody>
            {results.map((a) => (
              <tr>
                <td>
                  <Part p={p} item={a} />
                </td>
                <td>
                  <Color p={p} color={a.actualColor} />
                  {a.color !== a.actualColor && <small>Hidden · requested {a.color}</small>}
                </td>
                <td>{source(a.source)}</td>
                <td class="num">{a.qty}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!results.length && <p class="hint">No matching allocations.</p>}
      {paging}
    </div>
  )
}

function PlanCard({ c, comparison }: { c: Controls; comparison: Comparison }) {
  const { plan, exactOnly } = comparison
  const { project: p, show } = c
  const [view, setView] = useState('')
  const [showUnavailable, setShowUnavailable] = useState(false)
  const tabs: string[] = []
  if (plan.mode === 'shopping') tabs.push('Purchases')
  if (plan.missing) tabs.push('Missing')
  if (plan.covered) tabs.push('Allocation')
  if (plan.swapped) tabs.push('Color changes')
  if (plan.leftovers.length) tabs.push('Leftovers')
  const active = tabs.includes(view) ? view : tabs[0]
  const beyondLimit = plan.maxAvailable - plan.covered
  const unavailable = plan.required - plan.maxAvailable
  const savings =
    exactOnly && !exactOnly.missing && !plan.missing ? exactOnly.total - plan.total : 0
  return (
    <section class="card plan-card">
      <div class="plan-heading">
        <div>
          <h2>{plan.mode === 'shopping' ? 'Rebuild plan' : 'Inventory check'}</h2>
          {!plan.missing ? (
            <span class="covered">
              <PackageCheck size={16} />
              All {plan.required.toLocaleString('en-US')} pieces covered
            </span>
          ) : (
            <span class="partial">
              <TriangleAlert size={16} />
              {plan.covered.toLocaleString('en-US')} of {plan.required.toLocaleString('en-US')}{' '}
              pieces covered
            </span>
          )}
        </div>
        <button class="dark" onClick={() => show({ kind: 'export' })}>
          <FileDown />
          Export plan
        </button>
      </div>
      {plan.orders.some((o) =>
        o.purchases.some((x) => x.kind === 'loose' && x.pieces > x.used),
      ) && (
        <p class="extra-notice">
          Extra loose units help meet a minimum order or reduce shipping. Check Leftovers for
          quantities.
        </p>
      )}
      {plan.missing > 0 && (
        <button
          class="missing-note"
          onClick={() => {
            setShowUnavailable(false)
            setView('Missing')
          }}
        >
          <Info size={17} />
          {plural(plan.missing, 'piece')} still needed
          {plan.mode === 'shopping' ? ' · excluded from the price' : ''}
          <ChevronRight />
        </button>
      )}
      {plan.goal && (
        <p class="stock-note">
          <strong>
            {plan.goal.percent}% target {plan.goal.reached ? 'met' : 'missed'}
          </strong>
          {' · '}
          {plural(plan.goal.pieces, 'piece')} needed.
          {plan.goal.reached
            ? ' Cost takes priority beyond the target.'
            : plan.maxAvailable < plan.goal.pieces
              ? ' Selected sources can supply at most ' + plural(plan.maxAvailable, 'piece') + '.'
              : ' This is the highest coverage within your spending limit.'}
          {plan.missing > 0 && ' Missing pieces may prevent assembly.'}
        </p>
      )}
      {plan.mode === 'shopping' &&
        plan.missing > 0 &&
        p.settings.budget !== undefined &&
        !plan.goal && (
          <p class="stock-note">
            {beyondLimit > 0 ? (
              <>
                Removing the {formattedPrice(p.settings.budget, p)} limit would cover{' '}
                {plural(beyondLimit, 'more piece')}.{' '}
              </>
            ) : (
              <>Raising the spending limit would not cover more pieces. </>
            )}
            {unavailable > 0 && (
              <strong>{plural(unavailable, 'piece')} unavailable from the selected sources.</strong>
            )}
          </p>
        )}
      {plan.swapped > 0 && (
        <button class="swap-note" onClick={() => setView('Color changes')}>
          <ArrowRightLeft />
          {plural(plan.swapped, 'hidden color change')}
          {savings > 0 ? ' · saving ' + formattedPrice(savings, p) : ''}
          <ChevronRight />
        </button>
      )}
      <div class="tabs">
        {tabs.map((name) => (
          <button key={name} onClick={() => setView(name)} aria-pressed={name === active}>
            {name}
            {name === 'Leftovers' && <span>{count(plan.leftovers)}</span>}
            {name === 'Missing' && <span>{plan.missing}</span>}
          </button>
        ))}
      </div>
      {active === 'Purchases' && <Orders c={c} plan={plan} />}
      {active === 'Allocation' && <AllocationTable plan={plan} p={p} />}
      {active === 'Missing' && (
        <div class="inset">
          <p class="inline-label">
            <List />
            Still needed in the original colors
          </p>
          {beyondLimit > 0 && !!plan.stockShortfall?.length && (
            <label class="check-line stock-filter">
              <input
                type="checkbox"
                checked={showUnavailable}
                onChange={(e) => setShowUnavailable(e.currentTarget.checked)}
              />
              <span class="check-icon">
                <Check size={13} strokeWidth={3.5} />
              </span>
              Only unavailable at any budget ({unavailable.toLocaleString('en-US')})
            </label>
          )}
          <PartTable
            key={showUnavailable ? 'stock' : 'all'}
            p={p}
            rows={showUnavailable && plan.stockShortfall ? plan.stockShortfall : plan.shortfall}
          />
        </div>
      )}
      {active === 'Leftovers' && (
        <div class="inset">
          <p class="inline-label">
            <Layers />
            Extra pieces from your purchases
          </p>
          <PartTable p={p} rows={plan.leftovers} />
        </div>
      )}
      {active === 'Color changes' && (
        <div class="inset">
          <p class="inline-label">
            <BrickWall />
            Only quantities marked hidden can change color.
          </p>
          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Part</th>
                  <th>Requested</th>
                  <th>Plan uses</th>
                  <th class="num">Qty</th>
                </tr>
              </thead>
              <tbody>
                {plan.allocations
                  .filter((x) => x.actualColor !== x.color)
                  .map((x) => (
                    <tr>
                      <td>
                        <Part p={p} item={x} />
                      </td>
                      <td>
                        <Color p={p} color={x.color} />
                      </td>
                      <td>
                        <Color p={p} color={x.actualColor} />
                      </td>
                      <td class="num">{x.qty}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  )
}

export function Planner({
  c,
  result,
  state,
}: {
  c: Controls
  result?: Comparison
  state: ComponentChildren
}) {
  const p = c.project
  return (
    <>
      {result ? <Hero c={c} comparison={result} /> : state}
      {p.lookup && (
        <>
          {result && <Routes c={c} result={result} />}
          {result && <MarketTools c={c} result={result} />}
          <Sources p={p} />
        </>
      )}
      <div class="workspace">
        {result ? <PlanCard c={c} comparison={result} /> : <div class="placeholder" />}
        <SettingsPanel c={c} />
      </div>
      <p class="footnote">
        {p.lookup
          ? 'Compared within the loaded stock, shipping rules and selected limits. Unpriced pieces are excluded.'
          : 'Based on your listed prices, stock and shipping per seller.'}{' '}
        Verify quotes before buying.
      </p>
    </>
  )
}
