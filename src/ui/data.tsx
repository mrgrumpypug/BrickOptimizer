import { useState } from 'preact/hooks'
import { CheckDeal } from './deals.tsx'
import { AddSets, Collection } from './collection.tsx'
import {
  ArrowLeft,
  Plus,
  FileDown,
  FileUp,
  Pencil,
  Trash2,
  Package,
  Database,
  Files,
} from 'lucide-preact'
import {
  count,
  decimal,
  editBill,
  groupedQuantities,
  itemKey,
  mergeRows,
  validateProject,
  numberField,
} from '../core/project.ts'
import type { Need, Offer } from '../core/project.ts'
import { billCSV, offersCSV } from '../formats/tables.ts'
import {
  Color,
  Part,
  SearchBox,
  Empty,
  ErrorLine,
  Modal,
  matches,
  usePaged,
  plural,
  filename,
  download,
  sampleImage,
  setLabel,
  formattedPrice,
  catalogsText,
  message,
} from './shared.tsx'
import type { Controls } from './shared.tsx'

function Back({ c }: { c: Controls }) {
  return (
    <button class="link back" onClick={() => c.go('Planner')}>
      <ArrowLeft />
      Back to planner
    </button>
  )
}

export function Offers({ c }: { c: Controls }) {
  const { project: p, show, update } = c
  const [type, setType] = useState<'set' | 'loose'>(
    p.offers.some((x) => x.kind === 'set') || !p.offers.length ? 'set' : 'loose',
  )
  const sets = p.offers.filter((o) => o.kind === 'set')
  const loose = p.offers.filter((o) => o.kind === 'loose')
  const list = usePaged(
    type === 'set' ? sets : loose,
    (o, q) =>
      [o.id, o.name, o.setNumber, o.channel, o.seller].join(' ').toLowerCase().includes(q) ||
      o.items.some((x) => matches(p, x, q)),
  )
  function remove(o: Offer) {
    show({
      kind: 'confirm',
      title: 'Remove offer?',
      message: 'Remove “' + o.name + '” from the price list? The plan will update.',
      action: 'Remove offer',
      apply: () =>
        update(
          { ...p, offers: p.offers.filter((x) => x.id !== o.id) },
          { message: 'Offer removed.' },
        ),
    })
  }
  const price = (n: number) => formattedPrice(n, p)
  return (
    <>
      <Back c={c} />
      <div class="page-title">
        <div>
          <h1>Offers</h1>
          <p>
            {catalogsText[p.catalog]} · {p.currency} ·{' '}
            {c.isDemo ? 'Sample listings and prices' : 'Your local price list'}
          </p>
        </div>
        <div class="actions">
          {p.offers.length > 0 && (
            <button
              aria-label="Export all offers as CSV"
              title="Export all offers as CSV"
              class="icon"
              onClick={() =>
                download(filename(p) + '-offers.csv', offersCSV(p.offers, p.catalog, p.currency))
              }
            >
              <FileDown />
            </button>
          )}
          {type === 'set' && <CheckDeal c={c} />}
          {type === 'set' && (
            <button onClick={() => show({ kind: 'donors' })}>
              <Files />
              Import multiple donor sets
            </button>
          )}
          <button onClick={() => show({ kind: 'prices' })}>
            <FileUp />
            Import prices
          </button>
          <button class="primary" onClick={() => show({ kind: type })}>
            <Plus />
            {type === 'set' ? 'Add donor set' : 'Add loose part'}
          </button>
        </div>
      </div>
      <div class="card data">
        <div class="data-bar">
          <div class="tabs">
            {(['set', 'loose'] as const).map((kind) => (
              <button
                aria-pressed={kind === type}
                onClick={() => {
                  setType(kind)
                  list.reset()
                }}
              >
                {kind === 'set' ? 'Donor sets' : 'Loose parts'}{' '}
                <span>{kind === 'set' ? sets.length : loose.length}</span>
              </button>
            ))}
          </div>
          <SearchBox
            placeholder="Find a part, seller or listing"
            value={list.query}
            set={list.setQuery}
          />
        </div>
        {list.results.length ? (
          <div class="table-wrap">
            <table class="data-table offer-table">
              <thead>
                <tr>
                  <th>{type === 'set' ? 'Donor set' : 'Part'}</th>
                  <th>{type === 'set' ? 'Contents' : 'Color'}</th>
                  <th>Seller & channel</th>
                  <th class="num">Stock</th>
                  <th class="num">Unit price</th>
                  <th class="num">Shipping</th>
                  <th aria-label="Edit" />
                </tr>
              </thead>
              <tbody>
                {list.results.map((o) => {
                  const art = sampleImage(o)
                  return (
                    <tr key={o.id}>
                      <td>
                        {type === 'set' ? (
                          <div class="offer-id">
                            <span class="thumb">
                              {art ? <img alt="" src={art} /> : <Package />}
                            </span>
                            <div>
                              <strong>
                                {o.url ? (
                                  <a
                                    class="source-link"
                                    href={o.url}
                                    rel="noreferrer noopener"
                                    target="_blank"
                                  >
                                    {o.name} ↗
                                  </a>
                                ) : (
                                  o.name
                                )}
                              </strong>
                              <small>{setLabel(o)}</small>
                            </div>
                          </div>
                        ) : (
                          <>
                            <Part p={p} item={o.items[0]} />
                            <small>
                              {o.id}
                              {o.condition ? ' · ' + o.name : ''}
                            </small>
                          </>
                        )}
                      </td>
                      <td>
                        {type === 'set' ? (
                          plural(count(o.items), 'piece')
                        ) : (
                          <Color p={p} color={o.items[0].color} />
                        )}
                      </td>
                      <td>
                        {o.seller}
                        <small>
                          {o.channel}
                          {p.settings.disabledChannels.includes(o.channel) ? ' · off' : ''}
                        </small>
                      </td>
                      <td class="num" data-label="Stock">
                        {o.stock}
                      </td>
                      <td class="num" data-label="Unit price">
                        <strong>{price(o.price)}</strong>
                        {o.native && (
                          <small>
                            {decimal(o.native.price)} {o.native.currency}
                          </small>
                        )}
                      </td>
                      <td class="num" data-label="Shipping">
                        {price(o.shipping)}
                        {o.minimum && (
                          <small>
                            Min.{' '}
                            {o.native?.minimum
                              ? decimal(o.native.minimum) + ' ' + o.native.currency
                              : price(o.minimum)}
                          </small>
                        )}
                        {o.service && (
                          <small>
                            + {price(o.service)} fee
                            {o.waiveServiceAt
                              ? ' below ' +
                                (o.native?.waiveServiceAt
                                  ? decimal(o.native.waiveServiceAt) + ' ' + o.native.currency
                                  : price(o.waiveServiceAt))
                              : ''}
                          </small>
                        )}
                        {o.threshold && (
                          <small>
                            {o.reducedShipping ? price(o.reducedShipping) : 'Free'} from{' '}
                            {price(o.threshold)}
                          </small>
                        )}
                      </td>
                      <td>
                        <div class="row-actions">
                          <button
                            class="icon subtle"
                            aria-label={'Edit offer ' + o.id}
                            onClick={() => show({ kind: type, offer: o })}
                          >
                            <Pencil />
                          </button>
                          <button
                            class="icon subtle danger-text"
                            aria-label={'Remove offer ' + o.id}
                            onClick={() => remove(o)}
                          >
                            <Trash2 />
                          </button>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty
            title={
              list.query
                ? 'No results'
                : 'No ' + (type === 'set' ? 'donor sets' : 'loose part prices') + ' yet'
            }
          >
            {!list.query && (
              <button class="link" onClick={() => show({ kind: type })}>
                <Plus /> Add {type === 'set' ? 'a donor set' : 'a loose part'}
              </button>
            )}
          </Empty>
        )}
        {list.paging}
      </div>
      <div class="footnote">
        <p>
          Prices apply to one complete set or one piece. Each order pays its own shipping and
          applicable fees. Zero stock excludes an offer.
        </p>
        {p.catalog === 'rebrickable' && (
          <button class="link" onClick={() => show({ kind: 'bulk' })}>
            <Database /> Match donor prices to bulk inventories
          </button>
        )}
      </div>
    </>
  )
}

export function Inventory({ c, target }: { c: Controls; target: boolean }) {
  const { project: p, show, update } = c
  const where = target ? 'target' : 'owned'
  const all: Need[] = p[where]
  const grouped = groupedQuantities(target ? [] : p.ownedSets || [])
  const [hiddenOnly, setHiddenOnly] = useState(false)
  const { query, setQuery, paging, results, reset } = usePaged(
    all.filter((x) => !hiddenOnly || x.hidden),
    (x, q) => matches(p, x, q),
  )
  const hidden = all.reduce((total, x) => total + (x.hidden || 0), 0)
  function remove(x: Need) {
    show({
      kind: 'confirm',
      title: 'Remove this part?',
      message:
        'This removes all ' +
        x.qty +
        ' of ' +
        x.part +
        ' in color ' +
        x.color +
        ' from the ' +
        (target
          ? 'target build.' +
            (p.model ? ' This will detach the 3D model from the edited bill.' : '')
          : 'collection.'),
      action: 'Remove part',
      apply: () =>
        update(
          editBill(
            p,
            where,
            all.filter((r) => r !== x),
          ),
          { message: 'Part removed.' },
        ),
    })
  }
  function mark(x: Need) {
    const changed: Need = { ...x }
    if (x.hidden) delete changed.hidden
    else changed.hidden = changed.qty
    const next = all.map((row) => (row === x ? changed : row))
    update({ ...p, target: next })
  }
  return (
    <>
      <Back c={c} />
      <div class="page-title">
        <div>
          <h1>{target ? 'Bill of materials' : 'My inventory'}</h1>
          <p>
            {target ? p.name : catalogsText[p.catalog]} · {plural(count(all), 'piece')} ·{' '}
            {plural(all.length, 'variant')}
            {target ? ' · ' + hidden + ' hidden' : ''}
          </p>
        </div>
        <div class="actions">
          {all.length > 0 && (
            <button
              onClick={() => download(filename(p) + '-' + where + '.csv', billCSV(all, p.catalog))}
            >
              <FileDown />
              Export CSV
            </button>
          )}
          {!target && <AddSets c={c} />}
          {!target && (
            <button onClick={() => show({ kind: 'collection' })}>
              <FileUp />
              Import inventory
            </button>
          )}
          <button class="primary" onClick={() => show({ kind: 'row', where })}>
            <Plus />
            Add part
          </button>
        </div>
      </div>
      {!target && <Collection c={c} />}
      <div class="card data">
        <div class="data-bar">
          {target ? (
            <div class="tabs">
              <button
                aria-pressed={!hiddenOnly}
                onClick={() => {
                  setHiddenOnly(false)
                  reset()
                }}
              >
                All parts
              </button>
              <button
                aria-pressed={hiddenOnly}
                onClick={() => {
                  setHiddenOnly(true)
                  reset()
                }}
              >
                Hidden parts <span>{hidden}</span>
              </button>
            </div>
          ) : (
            <h2>Owned parts</h2>
          )}
          <SearchBox placeholder="Find a part or color" value={query} set={setQuery} />
        </div>
        {results.length ? (
          <div class="table-wrap">
            <table class="data-table inventory-table">
              <thead>
                <tr>
                  <th>Part</th>
                  <th>Color</th>
                  <th class="num">{target ? 'Required' : 'Available'}</th>
                  {target && <th class="num">Hidden qty</th>}
                  <th aria-label="Edit" />
                </tr>
              </thead>
              <tbody>
                {results.map((x) => (
                  <tr key={itemKey(x)}>
                    <td>
                      <Part p={p} item={x} />
                    </td>
                    <td>
                      <Color p={p} color={x.color} />
                    </td>
                    <td class="num" data-label={target ? 'Required' : 'Available'}>
                      <strong>{x.qty}</strong>
                      {grouped.has(itemKey(x)) && (
                        <small class="set-source">{grouped.get(itemKey(x))} from sets</small>
                      )}
                    </td>
                    {target && (
                      <td class="num" data-label="Hidden">
                        <button
                          class={'hidden-count' + (x.hidden ? ' marked' : '')}
                          aria-label={
                            (x.hidden ? 'Unmark ' : 'Mark all ') +
                            x.part +
                            ' color ' +
                            x.color +
                            ' as hidden'
                          }
                          onClick={() => mark(x)}
                        >
                          {x.hidden || 0} / {x.qty}
                        </button>
                      </td>
                    )}
                    <td>
                      <div class="row-actions">
                        <button
                          class="icon subtle"
                          aria-label={'Edit ' + x.part + ' color ' + x.color}
                          onClick={() => show({ kind: 'row', where, index: all.indexOf(x) })}
                        >
                          <Pencil />
                        </button>
                        <button
                          disabled={(target && all.length === 1) || grouped.has(itemKey(x))}
                          class="icon subtle danger-text"
                          aria-label={'Remove ' + x.part + ' color ' + x.color}
                          onClick={() => remove(x)}
                        >
                          <Trash2 />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty
            title={
              query ? 'No matches' : hiddenOnly ? 'No hidden pieces' : 'Your inventory is empty'
            }
          >
            {!target && !query && (
              <button class="link" onClick={() => show({ kind: 'collection' })}>
                Import a parts list
              </button>
            )}
            {hiddenOnly && (
              <button
                class="link"
                onClick={() => {
                  setHiddenOnly(false)
                  reset()
                }}
              >
                Show all parts
              </button>
            )}
          </Empty>
        )}
        {paging}
      </div>
      <p class="footnote">
        {target
          ? 'Click a hidden count to mark all or none. Use the pencil to mark only some pieces. Keep visible and translucent surfaces exact.'
          : 'Only include parts you can take apart. Adding an owned set adds its pieces to the collection.'}
      </p>
    </>
  )
}

export function RowEditor({
  c,
  where,
  index,
}: {
  c: Controls
  where: 'target' | 'owned'
  index?: number
}) {
  const { project: p, show, update } = c
  const rows: Need[] = p[where]
  const item = index === undefined ? undefined : rows[index]
  const frozen =
    where === 'owned' && item ? groupedQuantities(p.ownedSets || []).get(itemKey(item)) || 0 : 0
  const [part, id] = useState(item?.part || '')
  const [color, tint] = useState(item?.color || '')
  const [qty, quantity] = useState(String(item?.qty || 1))
  const [hidden, hide] = useState(String(item?.hidden || 0))
  const [error, setError] = useState('')
  function submit(e: Event) {
    e.preventDefault()
    try {
      const data: Need = {
        part,
        color,
        qty: numberField(qty, 'quantity', 1),
        hidden: numberField(hidden, 'hidden quantity'),
      }
      const updated = [...rows]
      if (index !== undefined) updated[index] = data
      else updated.push(data)
      const next = mergeRows(updated, p.catalog, where === 'target')
      const edited = editBill(p, where, next)
      update(validateProject(edited), {
        message:
          p.model && !edited.model
            ? 'BOM updated. The original model was detached.'
            : 'Parts list updated.',
      })
      show(null)
    } catch (e) {
      setError(message(e))
    }
  }
  return (
    <Modal
      title={(item ? 'Edit' : 'Add') + (where === 'target' ? ' target part' : ' owned part')}
      onClose={() => show(null)}
    >
      <form onSubmit={submit}>
        <p class="intro">
          Use {catalogsText[p.catalog]} identifiers. Duplicate part and color rows will be combined.
          {where === 'target' && p.model
            ? ' Changing an ID or quantity detaches the 3D model. Editing only the hidden count keeps it.'
            : ''}
        </p>
        {frozen > 0 && (
          <p class="hint">
            {frozen} from your sets. You can change the total down to that quantity. Convert a set
            to loose parts to edit its pieces.
          </p>
        )}
        <div class="fields">
          <label>
            Part ID
            <input
              required
              readOnly={frozen > 0}
              value={part}
              onInput={(e) => id(e.currentTarget.value)}
            />
          </label>
          <label>
            Color {p.catalog !== 'custom' ? 'ID' : ''}
            <input
              required
              readOnly={frozen > 0}
              value={color}
              onInput={(e) => tint(e.currentTarget.value)}
            />
          </label>
          <label>
            Quantity
            <input
              required
              type="number"
              step={1}
              min={frozen || 1}
              value={qty}
              onInput={(e) => quantity(e.currentTarget.value)}
            />
          </label>
          {where === 'target' && (
            <label>
              Hidden quantity
              <input
                required
                type="number"
                step={1}
                min={0}
                max={qty}
                value={hidden}
                onInput={(e) => hide(e.currentTarget.value)}
              />
            </label>
          )}
        </div>
        <ErrorLine error={error} />
        <div class="modal-actions">
          <button type="button" onClick={() => show(null)}>
            Cancel
          </button>
          <button class="primary">Save part</button>
        </div>
      </form>
    </Modal>
  )
}
