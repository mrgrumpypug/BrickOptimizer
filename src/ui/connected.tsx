import { useEffect, useRef, useState } from 'preact/hooks'
import {
  ArrowUpRight,
  Check,
  ChevronDown,
  CircleAlert,
  Database,
  Globe2,
  LoaderCircle,
  Monitor,
  Moon,
  Search,
  Sun,
  Truck,
} from 'lucide-preact'
import { normalizeSet, providers } from '../core/lookup.ts'
import type { Delivery, Query } from '../core/lookup.ts'
import {
  activeBill,
  count,
  coverageGoal,
  decimal,
  money,
  numberField,
  shippingDue,
} from '../core/project.ts'
import type { Project } from '../core/project.ts'
import { applyLookup, unpack } from '../core/workspace.ts'
import type { Comparison, Summary } from '../core/plan.ts'
import { ErrorLine, formattedPrice, message, Modal, plural } from './shared.tsx'
import type { Controls } from './shared.tsx'

export const connected =
  document.documentElement.dataset.connected === 'true' &&
  location.protocol === 'http:' &&
  location.hostname === '127.0.0.1'

const themes = [
  { id: 'system', name: 'System', icon: Monitor },
  { id: 'dark', name: 'Dark', icon: Moon },
  { id: 'light', name: 'Light', icon: Sun },
] as const

export function Appearance() {
  const [shown, open] = useState(false)
  const [theme, select] = useState(document.documentElement.dataset.theme || 'system')
  const [note, warn] = useState('')
  const Icon = themes.find((item) => item.id === theme)?.icon || Monitor
  function apply(value: string) {
    document.documentElement.dataset.theme = value
    select(value)
  }
  useEffect(() => {
    function sync(e: StorageEvent) {
      if (e.key === 'brickoptimizer.theme')
        apply(e.newValue === 'light' || e.newValue === 'dark' ? e.newValue : 'system')
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [])
  return (
    <>
      <button
        class="icon subtle appearance-btn"
        title="Appearance"
        aria-label="Appearance"
        onClick={() => open(true)}
      >
        <Icon />
      </button>
      {shown && (
        <Modal title="Appearance" onClose={() => open(false)}>
          <p class="intro">
            System follows your device as it switches between light and dark. Dark is the fallback.
          </p>
          <div class="theme-options">
            {themes.map(({ id, name, icon: Mode }) => (
              <button
                key={id}
                aria-pressed={theme === id}
                onClick={() => {
                  apply(id)
                  try {
                    localStorage.setItem('brickoptimizer.theme', id)
                    warn('')
                  } catch {
                    warn('This browser can only apply your choice to this tab.')
                  }
                }}
              >
                <Mode />
                {name}
                {theme === id && <Check />}
              </button>
            ))}
          </div>
          {note && <p class="hint">{note}</p>}
          <div class="modal-actions">
            <button class="primary" onClick={() => open(false)}>
              Done
            </button>
          </div>
        </Modal>
      )}
    </>
  )
}

export async function retrieve(query: Query, signal: AbortSignal, status: (m: string) => void) {
  const url = new URL('/api/lookup', location.origin)
  url.searchParams.set('set', query.set)
  url.searchParams.set('delivery', query.delivery)
  if (query.version) url.searchParams.set('version', String(query.version))
  const response = await fetch(url, { headers: { 'X-BrickOptimizer': 'lookup' }, signal })
  if (!response.ok) throw new Error((await response.text()) || 'Set lookup failed.')
  if (!response.body) throw new Error('Empty response from the local service.')
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  let buffer = ''
  let result: Project | undefined
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += value
      const events = buffer.split('\n')
      buffer = events.pop()!
      for (const line of events) {
        const event = JSON.parse(line)
        if (event.error) throw new Error(event.error)
        if (event.message) status(event.message)
        if (event.data) result = unpack(event.data)
      }
    }
  } finally {
    reader.releaseLock()
  }
  if (!result || buffer.trim() || result.lookup?.setNumber !== query.set)
    throw new Error('Incomplete response. Check your connection and retry.')
  return result
}

const comparisons = [
  ['40768', 'Shuttlepod'],
  ['40899', 'Astro Bot'],
  ['75192', 'Falcon'],
  ['75218', 'X-Wing'],
  ['75904', 'Mystery Mansion'],
] as const

export function FindSet({ c }: { c: Controls }) {
  const { project: p } = c
  const info = p.lookup
  const [value, setValue] = useState(info?.setNumber.replace(/-1$/, '') || '')
  const [method, choose] = useState<Delivery>(info?.delivery || 'home')
  const [version, select] = useState(info?.inventoryVersion)
  const [error, warn] = useState('')
  const [progress, setProgress] = useState('')
  const pending = useRef<AbortController | null>(null)
  useEffect(() => {
    setProgress('')
    return () => {
      pending.current?.abort()
      pending.current = null
    }
  }, [p])
  const same = !!info && [info.setNumber, info.setNumber.replace(/-1$/, '')].includes(value.trim())
  async function find(value: string, keepEdition: boolean) {
    if (pending.current) return
    warn('')
    const controller = new AbortController()
    pending.current = controller
    try {
      const set = normalizeSet(value)
      setProgress('Looking up ' + set)
      const fresh = await retrieve(
        { set, delivery: method, version: keepEdition ? version : undefined },
        controller.signal,
        setProgress,
      )
      controller.signal.throwIfAborted()
      const next = applyLookup(p, fresh)
      select(next.lookup!.inventoryVersion)
      c.update(next, { to: 'Planner', message: 'Opened ' + set + '.' })
    } catch (e) {
      if (!controller.signal.aborted)
        warn(
          e instanceof TypeError
            ? 'Cannot reach the local service. Start BrickOptimizer and try again.'
            : message(e),
        )
    } finally {
      if (pending.current === controller) {
        setProgress('')
        pending.current = null
      }
    }
  }
  return (
    <section class="find-wrap" aria-label="Set lookup">
      <form
        class="find-set card"
        onSubmit={(e) => {
          e.preventDefault()
          void find(value, same)
        }}
      >
        <label class="number-entry">
          <Search />
          <input
            aria-label="Set number"
            inputMode="numeric"
            autoComplete="off"
            disabled={!!progress}
            value={value}
            onInput={(e) => {
              setValue(e.currentTarget.value)
              warn('')
            }}
            placeholder="Enter set number, e.g. 75192"
            required
          />
        </label>
        <div class="find-options">
          {same && info.versions.length > 1 && (
            <select
              aria-label="Inventory version"
              disabled={!!progress}
              value={version}
              onChange={(e) => select(Number(e.currentTarget.value))}
            >
              {info.versions.map((v) => (
                <option value={v}>BOM v{v}</option>
              ))}
            </select>
          )}
          <span class="country">
            <Globe2 /> Czechia · CZK
          </span>
          <label class="delivery">
            {method === 'inventory' ? <Database /> : <Truck />}
            <select
              aria-label="Delivery"
              value={method}
              disabled={!!progress}
              onChange={(e) => choose(e.currentTarget.value as Delivery)}
            >
              <option value="home">Home delivery</option>
              <option value="pickup">Pickup</option>
              <option value="inventory">BOM only</option>
            </select>
          </label>
        </div>
        {progress ? (
          <button
            key="cancel"
            type="button"
            class="cancel-search"
            onClick={(e) => {
              e.preventDefault()
              pending.current?.abort()
            }}
          >
            Cancel
          </button>
        ) : (
          <button key="search" type="submit" class="primary">
            {same ? (method === 'inventory' ? 'Load BOM' : 'Search again') : 'Find set'}
          </button>
        )}
      </form>
      {!progress && (
        <div class="quick-sets" role="group" aria-label="Comparison sets">
          {comparisons.map(([id, label]) => (
            <button
              type="button"
              class="link"
              key={id}
              aria-current={info?.setNumber === id + '-1' ? 'true' : undefined}
              onClick={() => {
                setValue(id)
                void find(id, false)
              }}
            >
              {label} <span>{id}</span>
            </button>
          ))}
        </div>
      )}
      {progress && (
        <p class="lookup-progress" role="status">
          <LoaderCircle class="spin" />
          {progress}… <span>First search downloads public catalogs.</span>
        </p>
      )}
      <ErrorLine error={error} />
      {!progress && !info && (
        <p class="lookup-note">
          Home delivery checks Pick a Brick and Czech and German shops. Stock checks use the public
          set list. bricks24 retains it for seven days. Your own parts stay local.
        </p>
      )}
    </section>
  )
}

const stamp = (date: string) =>
  new Date(date).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
export function Sources({ p }: { p: Project }) {
  const info = p.lookup!
  const shops = info.sources.filter(
    (s) => s.provider !== 'rebrickable' && s.provider !== 'brickuj' && s.provider !== 'cnb',
  )
  const first = shops.map((s) => s.at).sort()[0]
  const stale = first && Date.now() - Date.parse(first) >= 3_600_000
  return (
    <div class="source-area">
      <details class="source-record">
        <summary>
          <Database />
          <strong>Sources</strong>
          <span>
            {info.delivery === 'inventory'
              ? 'Catalog inventory'
              : plural(info.scanned, 'set') + ' checked'}{' '}
            · {first ? (stale ? 'Saved prices · ' : 'Prices from ') + stamp(first) : 'Catalog only'}
          </span>
          <ChevronDown />
        </summary>
        <div class="source-body">
          {info.sources.map((s) => (
            <div key={s.provider}>
              <a
                target="_blank"
                rel="noopener noreferrer"
                href={
                  s.provider === 'rebrickable'
                    ? 'https://rebrickable.com/sets/' + info.setNumber + '/'
                    : s.url || providers[s.provider].url
                }
              >
                {providers[s.provider].name}
                <ArrowUpRight />
              </a>
              <p>{s.detail}</p>
              <small>{stamp(s.at)}</small>
            </div>
          ))}
          {[...new Map(p.offers.filter((o) => o.quotedAt).map((o) => [o.seller, o])).values()].map(
            (o) => (
              <div key={o.seller}>
                <strong>{o.channel}</strong>
                <p>
                  {o.seller} · {o.origin} · local quote for Czech delivery. Check the original
                  listing.
                </p>
                <small>{stamp(o.quotedAt!)}</small>
              </div>
            ),
          )}
          {p.offers
            .filter((o) => o.dealAt)
            .map((o) => (
              <div key={o.id}>
                <strong>
                  {o.channel} · {o.setNumber}
                </strong>
                <p>{o.seller} · Local price and stock. Recheck the deal before buying.</p>
                <small>{stamp(o.dealAt!)}</small>
              </div>
            ))}
          {!!shops.length && (
            <p>
              Price checks reuse local data for up to one hour. Prices cover the listed sellers and
              available quantities when checked. Set contents use catalog editions. Verify the
              edition, condition, fees and packed weight before buying.
            </p>
          )}
        </div>
      </details>
      {info.warnings.map((w) => (
        <p key={w} class="notice warn">
          <CircleAlert />
          {w}
        </p>
      ))}
      {p.offers.some((o) => o.quotedAt && Date.now() - Date.parse(o.quotedAt) > 3600000) && (
        <p class="notice warn">
          <CircleAlert />
          Local marketplace quotes are over an hour old. Verify stock and fees with each shop.
        </p>
      )}
      {stale && (
        <p class="notice warn">
          <CircleAlert />
          These prices are over an hour old. Run the search again for current offers.
        </p>
      )}
    </div>
  )
}

export function Budget({ c }: { c: Controls }) {
  const { project: p } = c
  const s = p.settings
  const initial = s.budget === undefined ? '' : decimal(s.budget)
  const percent = String(s.coveragePercent ?? 100)
  const required = count(activeBill(p))
  const [value, edit] = useState(initial)
  const [target, setTarget] = useState(percent)
  const [error, warn] = useState('')
  useEffect(() => {
    edit(initial)
    setTarget(percent)
    warn('')
  }, [initial, percent])
  function apply(text: string, goal: string) {
    try {
      const budget = text.trim() ? money(text) : undefined
      const desired = numberField(goal, 'coverage percentage', 1)
      coverageGoal(required, desired)
      c.update({
        ...p,
        settings: { ...s, budget, coveragePercent: desired === 100 ? undefined : desired },
      })
      setTarget(String(desired))
      edit(budget === undefined ? '' : decimal(budget))
      warn('')
    } catch (e) {
      warn(message(e))
    }
  }
  return (
    <form
      class="spend"
      onSubmit={(e) => {
        e.preventDefault()
        apply(value, target)
      }}
    >
      <label for="coverage-percent">Target coverage (%)</label>
      <div class="coverage-input">
        <input
          id="coverage-percent"
          inputMode="numeric"
          value={target}
          aria-describedby="coverage-help"
          onInput={(e) => setTarget(e.currentTarget.value)}
        />
        {[90, 100].map((n) => (
          <button
            type="button"
            aria-pressed={target === String(n)}
            onClick={() => apply(value, String(n))}
          >
            {n}%
          </button>
        ))}
      </div>
      <p class="hint" id="coverage-help">
        {/^(?:[1-9]\d?|100)$/.test(target)
          ? 'Aim for ' +
            coverageGoal(required, Number(target)).toLocaleString('en-US') +
            ' of ' +
            required.toLocaleString('en-US') +
            ' pieces at the lowest delivered cost.'
          : 'Enter a whole number from 1 to 100.'}
      </p>
      <label for="limit">Spending limit ({p.currency})</label>
      <div>
        <input
          id="limit"
          inputMode="decimal"
          value={value}
          onInput={(e) => edit(e.currentTarget.value)}
          placeholder="No limit"
        />
        <button type="submit" disabled={value === initial && target === percent}>
          Apply
        </button>
      </div>
      <ErrorLine error={error} />
      <p class="hint">
        {s.budget === undefined
          ? 'If the target is out of reach, cover as many pieces as possible.'
          : 'Includes shipping. ' +
            (s.budget &&
            p.lookup &&
            p.offers.some(
              (o) =>
                o.setNumber === p.lookup!.setNumber &&
                o.price + shippingDue(o, o.price) === s.budget,
            )
              ? 'Set to the whole-set price. '
              : ' ')}
        {s.budget !== undefined && (
          <button type="button" class="link" onClick={() => apply('', percent)}>
            Remove limit
          </button>
        )}
      </p>
    </form>
  )
}

export function Routes({ c, result }: { c: Controls; result: Comparison }) {
  const { project: p } = c
  const s = p.settings
  if (s.inventoryOnly || !p.offers.length) return null
  const { original, plan } = result
  const modes = [
    { label: 'Include original', type: 'all', enabled: !!original },
    { label: 'Donors + loose', type: 'mix', enabled: true },
    { label: 'Loose only', type: 'loose', enabled: p.offers.some((o) => o.kind === 'loose') },
  ].filter((x) => x.enabled)
  const active =
    s.useSets && s.useLoose
      ? s.includeOriginal && original
        ? 'all'
        : 'mix'
      : !s.useSets && s.useLoose
        ? 'loose'
        : ''
  const fmt = (n: number) => formattedPrice(n, p)
  const detail = (r: Summary) =>
    r.missing ? plural(r.missing, 'piece') + ' missing' : 'All pieces covered'
  return (
    <section class="routes card" aria-label="Compare routes">
      {modes.map(({ label, type }) => {
        const selected = type === active
        const row = selected
          ? plan
          : type === 'mix'
            ? result.rebuild
            : type === 'loose'
              ? result.looseOnly
              : undefined
        const direct = type === 'all' && !selected ? original : undefined
        return (
          <button
            aria-pressed={selected}
            onClick={() => {
              if (selected) return
              c.update({
                ...p,
                settings: {
                  ...s,
                  includeOriginal: type === 'all',
                  useLoose: true,
                  useSets: type !== 'loose',
                },
              })
            }}
          >
            <span>
              {label}
              {selected && <Check />}
            </span>
            <strong>
              {row
                ? row.missing && !row.total
                  ? 'No purchase'
                  : fmt(row.total)
                : direct
                  ? fmt(direct.total)
                  : 'Calculate'}
            </strong>
            <small>
              {row
                ? detail(row)
                : direct
                  ? s.budget !== undefined && direct.total > s.budget
                    ? 'Whole set · over limit'
                    : 'Whole set · ' + direct.seller
                  : 'Use current channels'}
            </small>
          </button>
        )
      })}
    </section>
  )
}
