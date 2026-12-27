import { useEffect, useRef, useState } from 'preact/hooks'
import { Download } from 'lucide-preact'
import { matchCatalog } from '../formats/catalog.ts'
import { validateProject } from '../core/project.ts'
import { download, ErrorLine, Modal, message, plural } from './shared.tsx'
import type { Controls } from './shared.tsx'

export function BulkDialog({ c }: { c: Controls }) {
  const [inventory, a] = useState<File | null>(null)
  const [parts, b] = useState<File | null>(null)
  const [prices, d] = useState<File | null>(null)
  const [error, setError] = useState('')
  const [busy, status] = useState('')
  const cancel = useRef<AbortController | null>(null)
  const { project: p, show, update } = c
  useEffect(
    () => () => {
      cancel.current?.abort()
    },
    [],
  )
  const close = () => {
    cancel.current?.abort()
    show(null)
  }
  async function submit(e: Event) {
    e.preventDefault()
    if (!inventory || !parts || !prices) return
    cancel.current = new AbortController()
    const signal = cancel.current.signal
    try {
      status('Matching donor inventories…')
      setError('')
      const offers = await matchCatalog(
        inventory,
        parts,
        await prices.text(),
        p.currency,
        signal,
        (table, n) => status('Scanning ' + table + ' · ' + n.toLocaleString('en-US') + ' rows'),
      )
      signal.throwIfAborted()
      update(validateProject({ ...p, offers: [...p.offers, ...offers] }), {
        message: plural(offers.length, 'donor set') + ' added.',
      })
      show(null)
    } catch (e) {
      if (!signal.aborted) {
        setError(message(e))
        status('')
      }
    }
  }
  const template =
    'set_num,version,id,name,channel,seller,price,stock,shipping,currency\n560523-1,1,A1,Sample donor,Local,Store,12.90,1,0,' +
    p.currency +
    '\n'
  return (
    <Modal title="Match donor prices" onClose={close}>
      <form onSubmit={submit}>
        <p class="intro">
          Select Rebrickable’s inventories and inventory_parts tables. Supply your own prices using
          complete set numbers with suffixes. Version defaults to 1.
        </p>
        <label>
          inventories.csv or .csv.gz
          <input
            type="file"
            accept=".csv,.gz"
            required
            onChange={(e) => a(e.currentTarget.files?.[0] || null)}
          />
        </label>
        <label>
          inventory_parts.csv or .csv.gz
          <input
            type="file"
            accept=".csv,.gz"
            required
            onChange={(e) => b(e.currentTarget.files?.[0] || null)}
          />
        </label>
        <label>
          Set prices in {p.currency} · CSV
          <input
            type="file"
            accept=".csv,.tsv"
            required
            onChange={(e) => d(e.currentTarget.files?.[0] || null)}
          />
        </label>
        <button type="button" class="link" onClick={() => download('set-prices.csv', template)}>
          <Download />
          Price template
        </button>
        <p class="hint">
          Only direct, non-spare rows in inventory_parts are counted. Figures and nested sets stored
          in separate tables are excluded.
        </p>
        <ErrorLine error={error} />
        {busy && <p role="status">{busy}</p>}
        <div class="modal-actions">
          <button type="button" onClick={close}>
            Cancel
          </button>
          <button class="primary" disabled={!!busy}>
            Add matched offers
          </button>
        </div>
      </form>
    </Modal>
  )
}
