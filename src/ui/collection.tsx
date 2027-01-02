import { useEffect, useRef, useState } from 'preact/hooks'
import { Boxes, Minus, Plus, Search, Trash2 } from 'lucide-preact'
import {
  addOwnedSets,
  changeOwnedSet,
  collectionPreview,
  groupKey,
  resolveSets,
} from '../core/collection.ts'
import type { SetChange } from '../core/collection.ts'
import { count, numberField } from '../core/project.ts'
import type { OwnedSet, Project } from '../core/project.ts'
import { connected, retrieve } from './connected.tsx'
import { ErrorLine, message, Modal, plural } from './shared.tsx'
import type { Controls } from './shared.tsx'

function canLookUp(p: Project) {
  return (
    p.catalog === 'rebrickable' &&
    (connected ||
      !!p.lookup ||
      p.offers.some((o) => o.kind === 'set' && o.inventoryVersion && o.setNumber && !o.quotedAt))
  )
}

export function AddSets({ c, link = false }: { c: Controls; link?: boolean }) {
  if (!canLookUp(c.project)) return null
  return (
    <button
      class={link ? 'link collection-link' : ''}
      onClick={() => c.show({ kind: 'ownedSets' })}
    >
      <Boxes /> Add sets by number
    </button>
  )
}

export function AddSetsDialog({ c }: { c: Controls }) {
  const p = c.project
  const [entry, type] = useState('')
  const [preview, list] = useState<OwnedSet[]>([])
  const [copies, setCopies] = useState<string[]>([])
  const [use, enable] = useState(p.settings.useOwned)
  const [busy, status] = useState('')
  const [error, warn] = useState('')
  const pending = useRef<AbortController | null>(null)
  useEffect(() => () => pending.current?.abort(), [])
  const close = () => {
    pending.current?.abort()
    c.show(null)
  }
  async function check(e: Event) {
    e.preventDefault()
    if (pending.current) return
    const controller = new AbortController()
    pending.current = controller
    const { signal } = controller
    warn('')
    try {
      const rows = await resolveSets(
        p,
        entry,
        connected
          ? async (q, i, n) => {
              const update = (s: string) => status(i + 1 + ' / ' + n + ' · ' + q.set + ' · ' + s)
              update('Checking inventory')
              const data = await retrieve({ ...q, delivery: 'inventory' }, signal, update)
              signal.throwIfAborted()
              return data
            }
          : undefined,
      )
      signal.throwIfAborted()
      setCopies(rows.map(() => '1'))
      list(rows)
    } catch (e) {
      if (!signal.aborted) warn(message(e))
    } finally {
      pending.current = null
      if (!signal.aborted) status('')
    }
  }
  let ready: ReturnType<typeof collectionPreview> | undefined
  let selected: OwnedSet[] = []
  let issue = ''
  if (preview.length) {
    try {
      selected = preview.map((g, i) => ({
        ...g,
        copies: numberField(copies[i], 'copies of ' + g.setNumber, 1),
      }))
      ready = collectionPreview(p, selected)
    } catch (e) {
      issue = message(e)
    }
  }
  function save() {
    if (!ready || busy) return
    try {
      const next = addOwnedSets(p, selected)
      next.settings.useOwned = use
      c.update(next, {
        to: 'Planner',
        message: plural(ready.pieces, 'piece') + ' added.' + (use ? '' : ' Inventory is off.'),
      })
      close()
    } catch (e) {
      warn(message(e))
    }
  }
  return (
    <Modal title="Add sets by number" onClose={close}>
      <p class="intro">
        Only add complete sets you can dismantle. Each number counts once. Review copies before
        adding. Catalog spares are excluded.
      </p>
      <form onSubmit={check}>
        <label>
          Owned set numbers
          <textarea
            value={entry}
            class="set-numbers"
            placeholder="31147, 30718"
            rows={2}
            disabled={!!busy}
            onInput={(e) => {
              type(e.currentTarget.value)
              list([])
              warn('')
            }}
          />
        </label>
        <p class="hint">
          Separate numbers with spaces, commas or new lines. Use 31147-1@2 for a specific inventory
          revision.
        </p>
        <p class="hint">
          {connected
            ? 'Only the requested catalog numbers and revisions go to the local lookup service.'
            : 'Offline mode uses inventory versions saved in this project.'}
        </p>
        {!preview.length && (
          <button type="submit" disabled={!entry.trim() || !!busy}>
            <Search /> Preview sets
          </button>
        )}
      </form>
      {busy && (
        <p class="hint" role="status">
          {busy}…
        </p>
      )}
      {preview.length > 0 && (
        <>
          <div class="set-preview">
            {preview.map((group, i) => (
              <div class="set-row" key={groupKey(group)}>
                <div>
                  <strong>
                    {group.setNumber} · {group.name}
                  </strong>
                  <small>
                    Inventory v{group.inventoryVersion} · {plural(count(group.items), 'piece')} each
                  </small>
                  {ready && (
                    <span>{plural(ready.hits[i], 'additional match', 'additional matches')}</span>
                  )}
                </div>
                <label>
                  Copies
                  <input
                    type="number"
                    step={1}
                    min={1}
                    aria-label={'Copies of ' + group.setNumber}
                    value={copies[i]}
                    onInput={(e) => {
                      const value = e.currentTarget.value
                      setCopies(copies.map((n, j) => (i === j ? value : n)))
                      warn('')
                    }}
                  />
                </label>
              </div>
            ))}
          </div>
          {ready && (
            <div class="set-summary" role="status">
              <strong>{plural(ready.additional, 'new exact match', 'new exact matches')}</strong>
              <span>
                With your current stock, {ready.before + ready.additional} of {ready.required}{' '}
                required pieces match. Each piece counts once, in list order.
              </span>
              <span>All {plural(ready.pieces, 'piece')} will be added to your inventory.</span>
            </div>
          )}
          {!p.settings.useOwned && (
            <label class="inline-check">
              <input
                type="checkbox"
                checked={use}
                onChange={(e) => enable(e.currentTarget.checked)}
              />
              Use my inventory for this build
            </label>
          )}
        </>
      )}
      <ErrorLine error={issue || error} />
      <div class="modal-actions">
        <button onClick={close}>Cancel</button>
        {preview.length > 0 && (
          <button class="primary" onClick={save} disabled={!ready || !!busy}>
            Add to inventory
          </button>
        )}
      </div>
    </Modal>
  )
}

export function Collection({ c }: { c: Controls }) {
  const p = c.project
  const [error, warn] = useState('')
  if (!p.ownedSets?.length) return null
  function edit(g: OwnedSet, change: SetChange) {
    try {
      const next = changeOwnedSet(p, groupKey(g), change)
      warn('')
      c.update(next, { message: 'Inventory updated.' })
    } catch (e) {
      warn(message(e))
    }
  }
  function confirm(g: OwnedSet, keep: boolean) {
    c.show({
      kind: 'confirm',
      title: keep ? 'Convert to loose parts?' : 'Remove this set?',
      message:
        g.setNumber +
        ' · ' +
        g.name +
        ' · ' +
        plural(g.copies, 'copy', 'copies') +
        '. ' +
        (keep
          ? 'All its pieces stay available for individual edits. The set will leave your list.'
          : g.enabled
            ? 'Only the pieces from this set will be removed. Other sets and loose inventory stay unchanged.'
            : 'This set is already excluded from the available pieces.'),
      action: keep ? 'Convert to loose parts' : 'Remove set',
      apply: () => edit(g, keep ? 'loose' : 'remove'),
    })
  }
  return (
    <section class="card owned-groups">
      <h2>My sets</h2>
      <p class="hint">
        Uncheck sets you want to keep assembled. To edit an incomplete set, convert it to loose
        parts first.{' '}
        {p.settings.useOwned ? '' : 'Your inventory is currently off in Plan settings.'}
      </p>
      {p.ownedSets.map((g) => (
        <div class="set-row" key={groupKey(g)}>
          <label class="inline-check">
            <input
              type="checkbox"
              aria-label={'Use ' + groupKey(g)}
              checked={g.enabled}
              onChange={(e) => edit(g, { enabled: e.currentTarget.checked })}
            />
            <span>
              <strong>
                {g.setNumber} · {g.name}
              </strong>
              <small>
                Inventory v{g.inventoryVersion} · {plural(count(g.items) * g.copies, 'piece')} ·{' '}
                {g.enabled ? 'Available' : 'Set aside'}
              </small>
            </span>
          </label>
          <div class="row-actions">
            <button
              class="icon subtle"
              aria-label={'One fewer copy of ' + groupKey(g)}
              disabled={g.copies === 1}
              onClick={() => edit(g, { copies: g.copies - 1 })}
            >
              <Minus />
            </button>
            <strong>{g.copies}</strong>
            <button
              class="icon subtle"
              aria-label={'One more copy of ' + groupKey(g)}
              onClick={() => edit(g, { copies: g.copies + 1 })}
            >
              <Plus />
            </button>
            <button
              disabled={!g.enabled}
              onClick={() => confirm(g, true)}
              aria-label={'Convert ' + groupKey(g) + ' to loose parts'}
            >
              To loose parts
            </button>
            <button
              class="icon subtle danger-text"
              onClick={() => confirm(g, false)}
              aria-label={'Remove set ' + groupKey(g)}
            >
              <Trash2 />
            </button>
          </div>
        </div>
      ))}
      <ErrorLine error={error} />
    </section>
  )
}
