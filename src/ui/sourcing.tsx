import type { ComponentChildren } from 'preact'
import { useState } from 'preact/hooks'
import { ArrowUpRight, Boxes, ChevronRight, Download, Plus, Store, Globe2 } from 'lucide-preact'
import {
  activeBill,
  count,
  itemKey,
  modelBill,
  decimal,
  money,
  numberField,
} from '../core/project.ts'
import type { Project } from '../core/project.ts'
import type { Comparison, Plan } from '../core/plan.ts'
import { providers, estimateSources } from '../core/lookup.ts'
import type { Estimate } from '../core/lookup.ts'
import { estimateKey, multibuy, readBasket, setEstimate } from '../formats/estimates.ts'
import { euCurrencies, memberStates } from '../core/europe.ts'
import { billCSV, csv } from '../formats/tables.ts'
import {
  addQuote,
  batches,
  catalogURL,
  markets,
  removeQuote,
  sellerTemplate,
  sourcing,
  uploadURL,
} from '../formats/sourcing.ts'
import type { Market, PricedList, Quote } from '../formats/sourcing.ts'
import { Modal, ErrorLine, download, formattedPrice, message, plural } from './shared.tsx'
import type { Controls } from './shared.tsx'

const destination = new Intl.DisplayNames(['en'], { type: 'region' })
const country = (id: string) => destination.of(id) || id
const options = [...memberStates].sort((a, b) => country(a).localeCompare(country(b)))
function Link({ href, children }: { href: string; children: ComponentChildren }) {
  return (
    <a class="source-link" href={href} target="_blank" rel="noopener noreferrer">
      {children}
      <ArrowUpRight />
    </a>
  )
}

function Seller({
  c,
  market,
  plan,
  close,
}: {
  c: Controls
  market: Market
  plan: Plan
  close: () => void
}) {
  const p = c.project,
    lookup = p.lookup!
  const [kind, select] = useState('part')
  const [notice, warn] = useState('')
  const [table, setTable] = useState('')
  const [format, setFormat] = useState<PricedList>('rebrickable')
  const [seller, setSeller] = useState('')
  const [currency, setCurrency] = useState('CZK')
  const missing = new Set(plan.shortfall.map(itemKey))
  const parts = [...activeBill(p)].sort(
    (a, b) => Number(missing.has(itemKey(b))) - Number(missing.has(itemKey(a))),
  )
  const prior = p.offers.some(
    (o) =>
      o.quotedAt &&
      o.channel === market &&
      o.seller.trim().toLowerCase() === seller.trim().toLowerCase(),
  )
  async function load(file?: File) {
    if (!file) return
    try {
      setTable(await file.text())
      warn('')
    } catch (e) {
      warn(message(e))
    }
  }
  function save(e: SubmitEvent) {
    e.preventDefault()
    const f = new FormData(e.currentTarget as HTMLFormElement)
    const val = (name: string) => String(f.get(name) || '').trim()
    try {
      const price = val('price')
      const row = parts[Number(val('part'))]
      const purchase: Quote['purchase'] =
        kind === 'table'
          ? { kind: 'parts', format, text: table }
          : kind === 'part'
            ? {
                kind: 'parts',
                format: 'rebrickable',
                text: csv(
                  ['part', 'color', 'stock', 'price'],
                  [[row.part, row.color, val('stock'), price]],
                ),
              }
            : kind === 'whole'
              ? { kind, number: lookup.setNumber, price }
              : { kind: 'figure', number: val('figure'), price }
      const next = addQuote(p, {
        purchase,
        channel: market,
        seller,
        origin: val('origin'),
        destination: 'CZ',
        currency,
        shipping: val('shipping'),
        minimum: val('minimum'),
        service: val('service'),
        url: val('url'),
        condition: val('condition') as Quote['condition'],
        confirmed: !!f.get('confirmed'),
      })
      c.update(next, { message: 'Included ' + seller + ' in the local comparison.', to: 'Planner' })
      close()
    } catch (e) {
      warn(message(e))
    }
  }
  return (
    <form class="seller-form" onSubmit={save}>
      <p class="hint">
        Use one quote per shop. For multiple parts from one seller, load a table with all their
        lines. Only use rates valid for the selected quantities.
      </p>
      <div class="market-grid">
        <label>
          Seller
          <input
            name="seller"
            required
            value={seller}
            onInput={(e) => setSeller(e.currentTarget.value)}
            placeholder="Store name"
          />
        </label>
        <label>
          Ships from
          <select name="origin" required>
            <option value="">Choose EU country</option>
            {options.map((o) => (
              <option value={o} key={o}>
                {country(o)} · {o}
              </option>
            ))}
          </select>
        </label>
        <label>
          Quote for
          <select name="kind" value={kind} onChange={(e) => select(e.currentTarget.value)}>
            <option value="part">One part</option>
            <option value="table">Parts table</option>
            <option value="whole">Complete set #{lookup.setNumber}</option>
            {!!lookup.assemblies?.length && <option value="figure">Complete figure</option>}
          </select>
        </label>
        <label>
          Condition
          <select name="condition">
            <option value="new">New</option>
            <option value="used">Used</option>
          </select>
        </label>
        {kind === 'figure' && (
          <label class="span">
            Figure assembly
            <select name="figure">
              {lookup.assemblies!.map((a) => (
                <option key={a.number} value={a.number}>
                  {a.number} · {a.items.map((x) => lookup.names[x.part] || x.part).join(' / ')}
                </option>
              ))}
            </select>
          </label>
        )}
        {kind === 'part' && (
          <label class="span">
            Part and color
            <select name="part">
              {parts.map((x, i) => (
                <option value={i} key={itemKey(x)}>
                  {missing.has(itemKey(x)) ? 'Missing · ' : ''}
                  {x.part} · {lookup.colors[x.color]?.[0] || x.color} · {lookup.names[x.part] || ''}
                </option>
              ))}
            </select>
          </label>
        )}
        {kind === 'table' && (
          <>
            <label>
              ID system
              <select
                value={format}
                onChange={(e) => setFormat(e.currentTarget.value as PricedList)}
              >
                <option value="rebrickable">Rebrickable</option>
                <option value="bricklink">BrickLink</option>
                <option value="element">Element IDs</option>
              </select>
            </label>
            <label>
              CSV or TSV
              <input
                type="file"
                accept=".csv,.tsv,.txt"
                onChange={(e) => load(e.currentTarget.files?.[0])}
              />
            </label>
            <label class="span">
              Seller stock and unit prices
              <textarea
                rows={4}
                required
                value={table}
                placeholder={
                  format === 'element'
                    ? 'elementId,stock,price'
                    : 'part,color,stock,price,condition'
                }
                onInput={(e) => setTable(e.currentTarget.value)}
              />
            </label>
            <p class="hint span">
              <button
                class="link"
                type="button"
                onClick={() => {
                  setFormat('rebrickable')
                  download(lookup.setNumber + '-seller-template.csv', sellerTemplate(parts))
                }}
              >
                Download price template
              </button>{' '}
              · Fill stock and price for available lines. Blank pairs are skipped.
            </p>
          </>
        )}
        <label>
          Currency
          <select
            name="currency"
            value={currency}
            onChange={(e) => setCurrency(e.currentTarget.value)}
          >
            {euCurrencies
              .filter((x) => x === 'CZK' || lookup.fixing?.rates[x])
              .map((x) => (
                <option key={x}>{x}</option>
              ))}
          </select>
        </label>
        {kind !== 'table' && (
          <label>
            {kind === 'part' ? 'Unit price' : 'Price for one'} ({currency})
            <input name="price" inputMode="decimal" placeholder="0.00" required />
          </label>
        )}
        {kind === 'part' && (
          <label>
            Available stock
            <input name="stock" type="number" min="1" defaultValue="1" required />
          </label>
        )}
        <label>
          Shipping to CZ ({currency})
          <input name="shipping" inputMode="decimal" placeholder="0 if free" required />
        </label>
        <label>
          Handling ({currency})<input name="service" inputMode="decimal" placeholder="0.00" />
        </label>
        <label>
          Shop minimum ({currency})<input name="minimum" inputMode="decimal" placeholder="0.00" />
        </label>
        <label class="span">
          Store link (optional)
          <input
            name="url"
            type="url"
            placeholder={
              market === 'BrickLink'
                ? 'https://store.bricklink.com/…'
                : 'https://shop.brickowl.com/store/…'
            }
          />
        </label>
      </div>
      {currency !== 'CZK' && (
        <p class="hint">
          Indicative conversion at the {lookup.fixing?.date} CNB rate. Card charges may vary.
        </p>
      )}
      {prior && (
        <p class="notice warn">
          This replaces the previous quote for this shop, including all its lines.
        </p>
      )}
      <label class="confirm-quote">
        <input type="checkbox" name="confirmed" required />I checked availability, Czech delivery,
        VAT and all required fees. This stock is not listed twice.
      </label>
      <ErrorLine error={notice} />
      <div class="modal-actions">
        <button type="button" onClick={close}>
          Cancel
        </button>
        <button type="submit" class="primary">
          {prior ? 'Replace quote' : 'Include quote'}
        </button>
      </div>
    </form>
  )
}

function Lists({ p, plan, market }: { p: Project; plan: Plan; market: Market }) {
  const [scope, setScope] = useState(plan.missing ? 'missing' : 'target')
  const items =
    scope === 'missing' ? plan.shortfall : scope === 'stock' ? plan.stockShortfall! : activeBill(p)
  const { check, wishlist, noElement, blMissing, xml, qty } = sourcing(p, items)
  const name = p.lookup!.setNumber + '-' + scope + '-'
  const omitted = market === 'BrickLink' ? blMissing : noElement
  return (
    <div class="market-lists">
      <label>
        Parts to look for
        <select value={scope} onChange={(e) => setScope(e.currentTarget.value)}>
          <option value="target">
            {p.settings.buildOnly ? 'Model only' : 'All requested parts'} · {plan.required}
          </option>
          {!!plan.missing && <option value="missing">Missing from plan · {plan.missing}</option>}
          {!!plan.stockShortfall?.length && (
            <option value="stock">Unavailable at any budget · {count(plan.stockShortfall)}</option>
          )}
        </select>
      </label>
      {market === 'BrickLink' ? (
        <>
          <p class="hint">
            Upload the Wanted List XML or use Part Out on the set page for its native inventory.
            Filter stores to the European Union and set delivery to Czechia. Check shipping and the
            minimum at each shop.
          </p>
          <div class="market-row">
            <button
              disabled={!qty}
              type="button"
              onClick={() => download(name + 'wanted.xml', xml, 'application/xml')}
            >
              <Download />
              Wanted List · {plural(qty, 'piece')}
            </button>
            <Link href={providers.bricklink.url}>Upload XML</Link>
          </div>
        </>
      ) : (
        <>
          <p class="hint">
            For EU-only comparisons, use EU baskets in the planner. Set the Brick Owl region to
            Czech Republic. Guest price check uses new parts and includes shipping. Seller countries
            and missing IDs can be hidden, so guest totals stay outside the optimizer.
          </p>
          <div class="market-row">
            {check.map((f, i) => (
              <button
                key={i}
                type="button"
                onClick={() => download(name + 'check-' + (i + 1) + '.csv', f.data)}
              >
                <Download />
                CSV {check.length > 1 ? i + 1 + '/' + check.length : ''} · {plural(f.qty, 'piece')}
              </button>
            ))}
            <Link href={providers.brickowl.url}>Open price check</Link>
          </div>
          {check.length > 1 && (
            <p class="hint">
              The guest tool accepts 300 types per check. Separate quotes can repeat shipping. Use
              the complete wishlist to compare all lines together.
            </p>
          )}
          <div class="market-row">
            <button onClick={() => download(name + 'wishlist.csv', wishlist)}>
              <Download />
              Wishlist · {plural(count(items), 'piece')}
            </button>
            <Link href="https://www.brickowl.com/wishlist/import">Import wishlist</Link>
          </div>
        </>
      )}
      {omitted.length > 0 && (
        <p class="notice warn">
          {plural(count(omitted), 'piece')} without a safe{' '}
          {market === 'BrickLink'
            ? 'part and color match for XML'
            : 'element match for guest check'}
          .{' '}
          <button
            class="link"
            onClick={() => download(name + 'review.csv', billCSV(omitted, p.catalog))}
          >
            Review omitted parts
          </button>
        </p>
      )}
      <Link href={catalogURL(p, market)}>Check complete set #{p.lookup!.setNumber}</Link>
    </div>
  )
}

function Marketplace({
  market,
  c,
  plan,
  close,
}: {
  market: Market
  c: Controls
  plan: Plan
  close: () => void
}) {
  const [quote, setQuote] = useState(false)
  const p = c.project
  const stores = [
    ...new Map(
      p.offers.filter((o) => o.channel === market && o.quotedAt).map((o) => [o.seller, o]),
    ).values(),
  ]
  return (
    <Modal title={market + ' · Czech delivery'} onClose={close} wide>
      <div class="market-tabs">
        <button aria-pressed={!quote} onClick={() => setQuote(false)}>
          <Download />
          Get a list
        </button>
        <button aria-pressed={quote} onClick={() => setQuote(true)}>
          <Plus />
          Add EU quote
        </button>
      </div>
      {quote ? (
        <Seller market={market} c={c} plan={plan} close={close} />
      ) : (
        <>
          <Lists p={p} plan={plan} market={market} />
          <div class="market-saved">
            <strong>Local seller quotes</strong>
            <p class="hint">
              The marketplace does not supply automatic shop and shipping quotes here. Downloads
              stay on your device until you upload them yourself.
            </p>
            {stores.map((o) => (
              <div class="market-row" key={o.seller}>
                <span>
                  {o.seller} · {o.origin} · {new Date(o.quotedAt!).toLocaleString()}
                </span>
                {o.url && <Link href={o.url}>Listing</Link>}
                <button
                  onClick={() => {
                    c.update(removeQuote(p, market, o.seller), {
                      message: 'Removed the quote for ' + o.seller + '.',
                    })
                    close()
                  }}
                >
                  Remove quote
                </button>
              </div>
            ))}
            <button onClick={() => setQuote(true)}>
              <Plus />
              Include a seller quote
            </button>
          </div>
        </>
      )}
    </Modal>
  )
}

function BasketDialog({ c, close }: { c: Controls; close: () => void }) {
  const p = c.project,
    bill = activeBill(p)
  const [notice, warn] = useState('')
  const [copied, paste] = useState('')
  const [source, select] = useState<Estimate['source']>('Brickonomics')
  const [fields, edit] = useState({ covered: '', stores: '', total: '', shipping: '' })
  const [euOnly, eu] = useState(false)
  const [newOnly, fresh] = useState(false)
  const scope = p.settings.buildOnly ? 'Model only' : 'Full set'
  const required = count(bill)
  const save = (e: SubmitEvent) => {
    e.preventDefault()
    try {
      const entry: Estimate = {
        at: new Date().toISOString(),
        source,
        euOnly,
        newOnly,
        required,
        buildOnly: !!p.settings.buildOnly,
        covered: numberField(fields.covered, 'priced pieces', 1),
        stores: numberField(fields.stores, 'stores', 1),
        total: money(fields.total),
        ...(fields.shipping.trim() ? { shipping: money(fields.shipping) } : {}),
      }
      c.update(setEstimate(p, entry), {
        message: 'Saved the estimate for comparison.',
        to: 'Planner',
      })
      close()
    } catch (error) {
      warn(message(error))
    }
  }
  function parse() {
    try {
      const row = readBasket(copied, p)
      edit({
        covered: String(row.covered),
        stores: String(row.stores),
        total: decimal(row.total),
        shipping: decimal(row.shipping),
      })
      warn('')
    } catch (error) {
      warn(message(error))
    }
  }
  function field(key: keyof typeof fields, label: string, quantity = false) {
    return (
      <label>
        {label}
        <input
          required={key !== 'shipping'}
          value={fields[key]}
          inputMode={quantity ? 'numeric' : 'decimal'}
          onInput={(e) => edit({ ...fields, [key]: e.currentTarget.value })}
        />
      </label>
    )
  }
  const link =
    source === 'Brickonomics'
      ? multibuy
      : source === 'Brick Owl'
        ? 'https://www.brickowl.com/wishlist/import'
        : providers.bricklink.url
  const existing = p.lookup!.estimates?.filter((x) => x.buildOnly === !!p.settings.buildOnly) || []
  const prior = existing.some(
    (e) => e.source === source && e.euOnly === euOnly && e.newOnly === newOnly,
  )
  return (
    <Modal title="Compare baskets · Czechia" onClose={close} wide>
      <div class="market-lists">
        <div>
          <strong>
            #{p.lookup!.setNumber} · {scope}
          </strong>
          <p class="hint">
            {plural(bill.length, 'variant')} · {plural(required, 'piece')} before owned stock or
            spending limits
          </p>
        </div>
        <label>
          Comparison source
          <select
            value={source}
            onChange={(e) => {
              select(e.currentTarget.value as Estimate['source'])
              paste('')
              edit({ covered: '', stores: '', total: '', shipping: '' })
              eu(false)
              fresh(false)
              warn('')
            }}
          >
            {estimateSources.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        <p class="hint">
          {source === 'BrickLink'
            ? 'Use the BrickLink list panel or the native Part Out inventory. Check the full component count.'
            : 'Download the Rebrickable list and import it on the comparison site.'}{' '}
          Select EU sellers, Czech delivery and CZK. Keep missing items unpriced.
        </p>
        <div class="market-row">
          {source !== 'BrickLink' && (
            <button
              onClick={() =>
                download(
                  p.lookup!.setNumber + '-' + (p.settings.buildOnly ? 'model' : 'full') + '-rb.csv',
                  sourcing(p, bill).wishlist,
                )
              }
            >
              <Download />
              Full comparison CSV
            </button>
          )}
          <Link href={link}>
            Open {source}
            {source === 'Brickonomics' ? ' Multibuy' : ''}
          </Link>
        </div>
      </div>
      <form class="seller-form market-saved" onSubmit={save}>
        {source === 'Brickonomics' && (
          <div class="market-grid">
            <label class="span">
              Paste a CZK summary (optional)
              <textarea
                value={copied}
                onInput={(e) => paste(e.currentTarget.value)}
                rows={2}
                placeholder="From “incl. shipping” through “Assigned”"
              />
            </label>
            <button type="button" class="link span" onClick={parse} disabled={!copied.trim()}>
              Read summary
            </button>
          </div>
        )}
        <div class="market-grid">
          {field('covered', 'Priced pieces out of ' + required, true)}
          {field('stores', 'Number of stores', true)}
          {field('total', 'Total including shipping (CZK)')}
          {field('shipping', 'Shipping within total (optional)')}
        </div>
        <div class="market-row">
          <label class="confirm-quote">
            <input type="checkbox" checked={euOnly} onChange={(e) => eu(e.currentTarget.checked)} />
            EU sellers only
          </label>
          <label class="confirm-quote">
            <input
              type="checkbox"
              checked={newOnly}
              onChange={(e) => fresh(e.currentTarget.checked)}
            />
            New pieces only
          </label>
        </div>
        <p class="hint">
          Only save totals for this exact bill delivered to Czechia. Estimates remain separate from
          stock and purchases. {prior ? 'Saving will replace this estimate.' : ''}
        </p>
        <ErrorLine error={notice} />
        <div class="modal-actions">
          <button type="button" onClick={close}>
            Cancel
          </button>
          <button type="submit" class="primary">
            {prior ? 'Replace estimate' : 'Save estimate'}
          </button>
        </div>
      </form>
      {existing.length > 0 && (
        <div class="market-saved">
          {existing.map((entry) => (
            <div class="market-row" key={estimateKey(entry)}>
              <span>
                {entry.source} · {formattedPrice(entry.total, p)} ·{' '}
                {new Date(entry.at).toLocaleString()}
              </span>
              <button
                type="button"
                onClick={() => {
                  c.update(setEstimate(p, entry, true))
                  close()
                }}
              >
                Remove estimate
              </button>
            </div>
          ))}
        </div>
      )}
    </Modal>
  )
}

export function MarketTools({ c, result }: { c: Controls; result: Comparison }) {
  const { project: p } = c
  const { plan, pick, original, looseOnly } = result
  const [market, show] = useState<Market | null>(null)
  const [baskets, open] = useState(false)
  if (!p.lookup || p.lookup.delivery !== 'home' || plan.mode === 'inventory') return null
  const fmt = (n: number) => formattedPrice(n, p)
  const scope = count(modelBill(p.target, p.lookup))
  const gap = original ? original.total - plan.total : 0
  return (
    <div class="market-tools card">
      <div class="market-head">
        <div class="shop-baseline">
          <Boxes size={18} />
          <div>
            <Link href={uploadURL(p)}>Pick a Brick alone</Link>
            {pick ? (
              <>
                <strong>{fmt(pick.total)}</strong>
                <small>
                  {pick.covered.toLocaleString('en-US')} of {pick.required.toLocaleString('en-US')}{' '}
                  pieces · {fmt(pick.shipping)} delivery &amp; fees · {plural(pick.orders, 'order')}
                </small>
              </>
            ) : (
              <small>Price list unavailable</small>
            )}
          </div>
        </div>
        <div class="shop-links">
          {markets.map((m) => {
            const n = p.offers.filter((o) => o.channel === m).length
            return (
              <button key={m} onClick={() => show(m)}>
                <Store />
                <span>
                  {m}
                  <small>{n ? plural(n, 'offer') : 'Lists & quotes'}</small>
                </span>
                <ChevronRight />
              </button>
            )
          })}
          <button onClick={() => open(true)}>
            <Globe2 />
            <span>
              EU baskets<small>Compare totals</small>
            </span>
            <ChevronRight />
          </button>
        </div>
      </div>
      {pick &&
        (p.settings.disabledChannels.includes('Pick a Brick') ||
          p.owned.length > 0 ||
          (p.settings.budget !== undefined && p.settings.budget < pick.total)) && (
          <small>
            Pick a Brick shows available pieces before personal stock, store filters and spending
            limits.
          </small>
        )}
      {result.estimates?.map((e) => {
        const delta = original ? e.total - original.total : 0
        return (
          <div key={estimateKey(e)} class="market-estimate">
            <div>
              <strong>{e.source} estimate</strong>
              <small>
                {e.euOnly ? 'EU only' : 'Origin unverified'} ·{' '}
                {e.newOnly ? 'New only' : 'Used allowed'} · {plural(e.stores, 'store')} ·{' '}
                {new Date(e.at).toLocaleString()}
              </small>
            </div>
            <div>
              <strong>{fmt(e.total)}</strong>{' '}
              <span>
                · {e.covered.toLocaleString('en-US')} of {e.required.toLocaleString('en-US')} pieces
              </span>
              <small>
                {e.shipping === undefined
                  ? 'Delivery included'
                  : fmt(e.shipping) + ' estimated delivery'}
                {e.covered < e.required
                  ? ' · ' + plural(e.required - e.covered, 'piece') + ' unpriced'
                  : original && !e.buildOnly
                    ? delta === 0
                      ? ' · matches whole set'
                      : ' · ' +
                        fmt(Math.abs(delta)) +
                        (delta > 0 ? ' over' : ' under') +
                        ' whole set'
                    : ''}{' '}
                · Separate comparison
              </small>
            </div>
          </div>
        )
      })}
      {!!scope && scope < count(p.target) && (
        <div class="market-scope">
          <div class="market-tabs">
            <button
              aria-pressed={!p.settings.buildOnly}
              onClick={() => c.update({ ...p, settings: { ...p.settings, buildOnly: false } })}
            >
              Full set
            </button>
            <button
              aria-pressed={!!p.settings.buildOnly}
              onClick={() =>
                c.update({
                  ...p,
                  settings: { ...p.settings, buildOnly: true, includeOriginal: false },
                })
              }
            >
              Model only
            </button>
          </div>
          <small>
            {p.settings.buildOnly ? plural(count(p.target) - scope, 'piece') + ' excluded. ' : ''}
            Model only skips catalog figures and sticker sheets. Printed bricks stay required.
          </small>
        </div>
      )}
      {original && !p.settings.buildOnly && plan.missing > 0 && plan.covered > 0 && (
        <p class="market-margin">
          Whole set · {fmt(original.total)}.{' '}
          {gap > 0
            ? 'To beat it, the ' +
              plural(plan.missing, 'missing piece') +
              ' must cost under ' +
              fmt(gap) +
              ' delivered if this basket stays fixed.'
            : 'This incomplete basket already costs as much as the complete set or more.'}
        </p>
      )}
      {original && !p.settings.buildOnly && !plan.missing && !plan.fromOwned && gap > 0 && (
        <p class="market-margin">
          All pieces covered. This basket is {fmt(gap)} below the {fmt(original.total)} complete set
          at {original.seller}.
        </p>
      )}
      {looseOnly &&
        plan.fromSets > 0 &&
        plan.missing > 0 &&
        plan.covered > looseOnly.covered &&
        plan.total > looseOnly.total && (
          <p class="market-margin">
            Compared with loose parts alone, the donor route adds{' '}
            {plural(plan.covered - looseOnly.covered, 'piece')} for{' '}
            {fmt(plan.total - looseOnly.total)} more delivered.{' '}
            <button
              class="link"
              onClick={() =>
                c.update({
                  ...p,
                  settings: {
                    ...p.settings,
                    useSets: false,
                    useLoose: true,
                    includeOriginal: false,
                  },
                })
              }
            >
              See loose parts only
            </button>
          </p>
        )}
      {baskets && <BasketDialog c={c} close={() => open(false)} />}
      {market && <Marketplace c={c} market={market} plan={plan} close={() => show(null)} />}
    </div>
  )
}

export function PickDownload({ plan, batch, p }: { plan: Plan; batch: number; p: Project }) {
  const entry = batches(plan).find((x) => x.batch === batch)
  if (!entry) return null
  return (
    <p class="parcel-note market-row">
      <button
        class="link"
        onClick={() =>
          download((p.lookup?.setNumber || 'parts') + '-pick-' + batch + '.csv', entry.data)
        }
      >
        <Download />
        Order {batch} · {plural(entry.lines, 'element')} · CSV
      </button>
      <Link href={uploadURL(p)}>Open Pick a Brick</Link>
    </p>
  )
}
