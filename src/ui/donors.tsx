import { useEffect, useRef, useState } from 'preact/hooks'
import { Download, FileUp } from 'lucide-preact'
import { validateProject } from '../core/project.ts'
import { donorExtensions, matchDonors, priceTemplate } from '../formats/donors.ts'
import { decode } from '../formats/import.ts'
import { catalogsText, download, ErrorLine, Modal, message, plural } from './shared.tsx'
import type { Controls } from './shared.tsx'

export function DonorDialog({ c }: { c: Controls }) {
  const { project: p, show, update } = c
  const [files, choose] = useState<File[]>([])
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const [busy, status] = useState('')
  const loader = useRef<HTMLInputElement>(null)
  const cancel = useRef<AbortController | null>(null)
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
  const template = priceTemplate(files, p.currency)
  async function submit(e: Event) {
    e.preventDefault()
    if (busy || !files.length || !text.trim()) return
    cancel.current = new AbortController()
    const signal = cancel.current.signal
    try {
      setError('')
      status('Checking prices…')
      const offers = await matchDonors(files, text, p.catalog, p.currency, signal, (n, total) =>
        status('Reading inventory ' + n + ' of ' + total + '…'),
      )
      signal.throwIfAborted()
      update(validateProject({ ...p, offers: [...p.offers, ...offers] }), {
        message: plural(offers.length, 'donor offer') + ' added.',
        to: 'Planner',
      })
      show(null)
    } catch (e) {
      if (!signal.aborted) {
        setError(message(e))
        status('')
      }
    }
  }
  return (
    <Modal title="Import multiple donor sets" onClose={close} wide>
      <form onSubmit={submit}>
        <p class="intro">
          Select one BOM per set in the {catalogsText[p.catalog]} catalog. Each file describes a
          complete donor. No parts are added to owned inventory.
        </p>
        <label>
          Donor files · CSV, TSV, XML, LDR, MPD or readable IO
          <input
            type="file"
            multiple
            required
            disabled={!!busy}
            accept={donorExtensions}
            onChange={(e) => {
              const next = Array.from(e.currentTarget.files || [])
              if (
                !text.trim() ||
                text.trim() === template.trim() ||
                text.trim() === template.replaceAll('\r', '').trim()
              )
                setText(priceTemplate(next, p.currency))
              setError('')
              choose(next)
            }}
          />
        </label>
        <div class="inline-actions">
          <input
            type="file"
            hidden
            ref={loader}
            aria-label="Price sheet"
            accept=".csv,.tsv,.txt"
            onChange={async (e) => {
              const file = e.currentTarget.files?.[0]
              e.currentTarget.value = ''
              if (!file) return
              try {
                status('Reading prices…')
                setError('')
                setText(decode(new Uint8Array(await file.arrayBuffer())))
              } catch (e) {
                setError(message(e))
              } finally {
                status('')
              }
            }}
          />
          <button
            type="button"
            class="link"
            disabled={!!busy}
            onClick={() => loader.current?.click()}
          >
            <FileUp />
            Load price sheet
          </button>
          <button
            type="button"
            class="link"
            disabled={!files.length}
            onClick={() => download('set-prices.csv', template)}
          >
            <Download />
            Price template
          </button>
        </div>
        <label>
          Set prices in {p.currency} · CSV or TSV
          <textarea
            spellcheck={false}
            rows={7}
            wrap="off"
            disabled={!!busy}
            value={text}
            placeholder={template}
            onInput={(e) => setText(e.currentTarget.value)}
          />
        </label>
        <p class="hint">
          Fill in the price column for each file and check the seller, stock and shipping. To
          compare several offers for one set, repeat the file name with a different listing ID.
          Spare rows are skipped. Wanted Lists use full quantities.
        </p>
        <ErrorLine error={error} />
        {busy && <p role="status">{busy}</p>}
        <div class="modal-actions">
          <button type="button" onClick={close}>
            Cancel
          </button>
          <button class="primary" disabled={!!busy || !files.length || !text.trim()}>
            Add donor offers
          </button>
        </div>
      </form>
    </Modal>
  )
}
