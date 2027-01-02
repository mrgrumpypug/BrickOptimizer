import type { ComponentChildren } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import { CircleCheck, FileUp, Download, X, FileText, Upload } from 'lucide-preact'
import {
  catalogs,
  count,
  currencies,
  decimal,
  defaults,
  money,
  numberField,
  validateProject,
  sellerKey,
} from '../core/project.ts'
import type { Catalog, Currency, Need, Offer, Project } from '../core/project.ts'
import { donorExtensions } from '../formats/donors.ts'
import { importBill, decode } from '../formats/import.ts'
import { billCSV, parseOffers } from '../formats/tables.ts'
import type { Bill } from '../formats/tables.ts'
import {
  unchangedExample,
  Modal,
  catalogsText,
  download,
  plural,
  message,
  ErrorLine,
} from './shared.tsx'
import type { Controls } from './shared.tsx'

export type Entry = 'new' | 'collection' | 'set' | 'loose' | 'prices'
interface Data {
  bill?: Bill
  project?: Project
  offers?: Offer[]
}
const titles = {
  new: 'Import a build',
  collection: 'Import inventory',
  set: 'Add donor set',
  loose: 'Add loose part',
  prices: 'Import prices',
}
const labels = {
  new: 'Open build',
  collection: 'Import parts',
  set: 'Save donor set',
  loose: 'Save loose part',
  prices: 'Import offers',
}
const starter = 'part,color,qty,hidden\n3005,red,4,0\n3001,black,2,1'
const starterOffers =
  'kind,id,name,channel,seller,price,stock,shipping,part,color,qty\nset,Kit1,Donor,Local,Shop,0.65,1,0,3005,red,3\nset,Kit1,Donor,Local,Shop,0.65,1,0,3001,black,2\nloose,A1,Brick,Local,Shop,0.18,10,0,3005,red,1'

export function DropFile({
  accept,
  onFile,
  choose,
  caption,
  file,
  clear,
}: {
  accept: string
  onFile: (f: File) => void
  choose: string
  caption: string
  file?: string
  clear: () => void
}) {
  const [hover, setHover] = useState(false)
  const ref = useRef<HTMLInputElement>(null)
  return (
    <>
      <input
        hidden
        ref={ref}
        type="file"
        accept={accept}
        aria-label={choose}
        onChange={(e) => {
          const f = e.currentTarget.files?.[0]
          if (f) onFile(f)
          e.currentTarget.value = ''
        }}
      />
      <div class="drop-wrap">
        <button
          type="button"
          class={'drop' + (hover ? ' hover' : '') + (file ? ' selected' : '')}
          onClick={() => ref.current?.click()}
          onDragOver={(e) => {
            e.preventDefault()
            setHover(true)
          }}
          onDragLeave={() => setHover(false)}
          onDrop={(e) => {
            e.preventDefault()
            setHover(false)
            const f = e.dataTransfer?.files[0]
            if (f) onFile(f)
          }}
        >
          {file ? <FileText /> : <FileUp />}
          <span>
            <strong>{file || choose}</strong>
            <small>{file ? 'Choose a different file' : caption}</small>
          </span>
        </button>
        {file && (
          <button
            type="button"
            class="icon subtle"
            aria-label="Clear selected file"
            onClick={clear}
          >
            <X />
          </button>
        )}
      </div>
    </>
  )
}

function stripped(rows: Need[]) {
  return rows.map(({ part, color, qty }) => ({ part, color, qty }))
}

function ImportSummary({ data, c, kind }: { data: Data; c: Controls; kind: Entry }) {
  const { bill, project, offers } = data
  let summary: ComponentChildren
  if (project)
    summary = (
      <>
        Open “{project.name}” with {plural(count(project.target), 'piece')} and{' '}
        {plural(project.offers.length, 'offer')}.
      </>
    )
  if (offers)
    summary = (
      <>
        {plural(offers.length, 'offer')} in {c.project.currency} ·{' '}
        {plural(offers.filter((x) => x.kind === 'set').length, 'set')}
      </>
    )
  if (bill)
    summary = (
      <>
        {plural(count(bill.rows), 'piece')} · {plural(bill.rows.length, 'variant')} ·{' '}
        {catalogsText[bill.catalog]}
      </>
    )
  if (!summary) return null
  return (
    <>
      <div class="notice ok">
        <CircleCheck size={18} />
        <span>{summary}</span>
      </div>
      {bill?.notes.map((note) => (
        <p class="hint">{note}</p>
      ))}
      {bill?.filled?.length ? (
        <p class="hint">
          {kind === 'new'
            ? plural(count(bill.filled), 'filled piece') + ' will be credited to owned stock.'
            : 'Using the full quantity. Filled counts are not added separately.'}
        </p>
      ) : null}
    </>
  )
}

export function ImportDialog({ kind, c, offer }: { kind: Entry; c: Controls; offer?: Offer }) {
  const { project: p, show, update } = c
  const isNew = kind === 'new',
    prices = kind === 'prices',
    loose = kind === 'loose',
    listing = loose || kind === 'set'
  const [file, setFile] = useState<File | null>(null)
  const [paste, setPaste] = useState(!!offer && !loose)
  const [text, setText] = useState(offer && !loose ? billCSV(offer.items, p.catalog) : '')
  const [parsed, setDraft] = useState<Data & { input?: File | string; sourceCatalog?: Catalog }>({})
  const [busy, wait] = useState(false)
  const [readError, issue] = useState('')
  const [error, setError] = useState('')
  const [catalog, selectCatalog] = useState<Catalog>(isNew ? 'custom' : p.catalog)
  const [currency, selectCurrency] = useState<Currency>(p.currency)
  const [name, setName] = useState(offer?.name || '')
  const [id, setId] = useState(offer?.id || '')
  const [setNumber, numberSet] = useState(offer?.setNumber || '')
  const [version, setVersion] = useState(offer?.inventoryVersion?.toString() || '')
  const [part, setPart] = useState(offer?.items[0].part || '')
  const [color, setColor] = useState(offer?.items[0].color || '')
  const [price, setPrice] = useState(offer ? decimal(offer.price) : '')
  const [stock, setStock] = useState(offer ? String(offer.stock) : loose ? '' : '1')
  const [seller, setSeller] = useState(offer?.seller || '')
  const [channel, setChannel] = useState(offer?.channel || 'Local')
  const [shipping, setShipping] = useState(offer ? decimal(offer.shipping) : '0.00')
  const [minimum, setMinimum] = useState(offer?.minimum ? decimal(offer.minimum) : '')
  const [threshold, setThreshold] = useState(offer?.threshold ? decimal(offer.threshold) : '')
  const [reduced, setReduced] = useState(
    offer?.reducedShipping ? decimal(offer.reducedShipping) : '',
  )
  const [condition, setCondition] = useState<Offer['condition']>(offer?.condition)
  const [replace, setReplace] = useState(() => unchangedExample(p, prices ? 'offers' : 'owned'))
  const [retain, setRetain] = useState(!c.isDemo)
  const [multiple, setMultiple] = useState('1')
  const [originalLabel, setOriginalLabel] = useState('')
  const content = file || text.trim()
  const draft: Data =
    parsed.input === (file || text) && parsed.sourceCatalog === catalog ? parsed : {}
  const original = draft.project
  const sameNamespace = draft.bill?.catalog === p.catalog && currency === p.currency
  const hasSaved = !!(p.owned.length || p.ownedSets?.length || p.offers.length)
  const canKeep = isNew && sameNamespace && hasSaved && !original && !draft.bill?.filled?.length
  const originalSeller = listing
    ? p.offers.find(
        (o) => o.id !== offer?.id && o.channel === channel.trim() && o.seller === seller.trim(),
      )
    : undefined
  useEffect(() => {
    if (originalSeller) {
      setShipping(decimal(originalSeller.shipping))
      setMinimum(originalSeller.minimum ? decimal(originalSeller.minimum) : '')
      setThreshold(originalSeller.threshold ? decimal(originalSeller.threshold) : '')
      setReduced(originalSeller.reducedShipping ? decimal(originalSeller.reducedShipping) : '')
    }
  }, [originalSeller])
  useEffect(() => {
    let live = true
    setDraft({})
    setError('')
    issue('')
    wait(false)
    if (loose || !content) return
    wait(true)
    const timer = setTimeout(
      async () => {
        try {
          const data = file ? new Uint8Array(await file.arrayBuffer()) : text
          const plain = () => (typeof data === 'string' ? data : decode(data))
          let result: Data
          if (
            isNew &&
            (file?.name.toLowerCase().endsWith('.json') || (!file && text.trim().startsWith('{')))
          ) {
            result = { project: validateProject(JSON.parse(plain())) }
          } else if (prices) {
            result = { offers: parseOffers(plain(), p.catalog, p.currency) }
          } else {
            const bill = await importBill(file?.name || '', data, catalog)
            if (!isNew && bill.catalog !== p.catalog)
              throw new Error(
                'This build uses ' +
                  catalogsText[p.catalog] +
                  ' IDs. Convert the ' +
                  catalogsText[bill.catalog] +
                  ' identifiers first.',
              )
            result = { bill }
          }
          if (live) setDraft({ ...result, input: file || text, sourceCatalog: catalog })
        } catch (e) {
          if (live) issue(message(e))
        } finally {
          if (live) wait(false)
        }
      },
      file ? 0 : 180,
    )
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [kind, file, text, catalog, p.currency, p.catalog])
  function choose(f: File) {
    const base = f.name.replace(/\.[^.]+$/, '')
    if (!name || name === originalLabel) setName(base)
    if (!id || id === originalLabel) setId(base)
    setOriginalLabel(base)
    setFile(f)
    setText('')
    setPaste(false)
    setError('')
  }

  function submit(e: Event) {
    e.preventDefault()
    if (busy || readError) return
    try {
      const bill = draft.bill
      let next: Project
      if (isNew) {
        if (!original && !bill) throw new Error('Select a parts list or paste a table to begin.')
        const keep = canKeep && retain
        next =
          original ||
          validateProject({
            version: 1,
            name: name.trim() || 'Untitled build',
            catalog: bill!.catalog,
            currency,
            target: bill!.rows,
            model: bill!.model,
            owned: keep ? p.owned : bill!.filled || [],
            ownedSets: keep ? p.ownedSets : undefined,
            offers: keep ? p.offers : [],
            settings: defaults(),
          })
        update(next, { message: 'Build opened.', to: 'Planner' })
      } else if (kind === 'collection') {
        if (!bill) throw new Error('Select or paste an inventory first.')
        const factor = numberField(multiple, 'copies', 1)
        const rows = stripped(bill.rows).map((row) => ({ ...row, qty: row.qty * factor }))
        next = validateProject({
          ...p,
          owned: [...(replace ? [] : p.owned), ...rows],
          ownedSets: replace ? undefined : p.ownedSets,
        })
        update(next, { message: 'Inventory updated.' })
      } else if (prices) {
        if (!draft.offers) throw new Error('Select or paste a list of offers.')
        next = validateProject({ ...p, offers: [...(replace ? [] : p.offers), ...draft.offers] })
        update(next, { message: plural(draft.offers.length, 'offer') + ' imported.' })
      } else {
        if (!loose && !bill) throw new Error('Select or paste the donor set contents.')
        if (
          offer?.native &&
          channel.trim() === offer.channel &&
          seller.trim() === offer.seller &&
          (offer.price !== money(price) || (offer.minimum || 0) !== money(minimum || '0'))
        )
          throw new Error(
            'Replace this shop quote in its original currency or use a different seller name for a separate quote.',
          )
        const line: Offer = {
          ...(offer && offer.channel === channel.trim() && offer.seller === seller.trim()
            ? {
                native: offer.native,
                origin: offer.origin,
                service: offer.service,
                waiveServiceAt: offer.waiveServiceAt,
                maxLines: offer.maxLines,
                elementId:
                  offer.items[0]?.part === part.trim() && offer.items[0]?.color === color.trim()
                    ? offer.elementId
                    : undefined,
                quotedAt: offer.quotedAt,
                dealAt: offer.dealAt && setNumber.trim() ? new Date().toISOString() : undefined,
              }
            : {}),
          id: id.trim() || (loose ? 'part-' + String(Date.now()) : ''),
          setNumber: loose ? undefined : setNumber.trim() || (version ? id.trim() : undefined),
          inventoryVersion: !loose && version ? numberField(version, 'version', 1) : undefined,
          name:
            name.trim() ||
            (loose ? part.trim() + ' / ' + color.trim() : setNumber.trim() || id.trim()),
          channel: channel.trim(),
          seller: seller.trim(),
          kind: loose ? 'loose' : 'set',
          stock: numberField(stock, 'stock'),
          price: money(price),
          shipping: money(shipping),
          condition,
          minimum: money(minimum || '0') || undefined,
          threshold: money(threshold || '0') || undefined,
          reducedShipping: reduced ? money(reduced) : undefined,
          url:
            offer && offer.seller === seller && offer.setNumber === setNumber
              ? offer.url
              : undefined,
          items: loose ? [{ part, color, qty: 1 }] : stripped(bill!.rows),
        }
        const offers = p.offers.map((o) =>
          o.id === offer?.id
            ? line
            : sellerKey(o) === sellerKey(line)
              ? {
                  ...o,
                  shipping: line.shipping,
                  minimum: line.minimum,
                  threshold: line.threshold,
                  reducedShipping: line.reducedShipping,
                }
              : o,
        )
        if (!offer) offers.push(line)
        next = validateProject({ ...p, offers })
        update(next, { message: 'Offer saved.' })
      }
      show(null)
    } catch (e) {
      setError(message(e))
    }
  }
  const starterData = prices ? starterOffers : starter
  return (
    <Modal
      title={offer ? (loose ? 'Edit loose part' : 'Edit donor set') : titles[kind]}
      onClose={() => show(null)}
    >
      <form onSubmit={submit}>
        <p class="intro">
          {isNew
            ? 'Start with a bill of materials, a model or a saved project. Your files stay on this device.'
            : kind === 'collection'
              ? 'Add pieces from an owned set or import your entire collection.'
              : prices
                ? 'Enter prices in ' +
                  p.currency +
                  ' using ' +
                  catalogsText[p.catalog] +
                  ' IDs. Repeat the listing ID on each row of a set.'
                : loose
                  ? 'Enter one price per piece and the number available.'
                  : 'Enter the price of one complete set and its contents.'}
        </p>
        {!loose && (
          <>
            {!paste && (
              <DropFile
                accept={prices ? '.csv,.tsv,.txt' : donorExtensions + (isNew ? ',.json' : '')}
                onFile={choose}
                choose={
                  prices ? 'Choose a price list or drop it here' : 'Choose a file or drop it here'
                }
                caption={
                  prices
                    ? 'CSV or TSV'
                    : 'CSV, TSV, XML, LDR, MPD, readable IO' + (isNew ? ' or project JSON' : '')
                }
                file={file?.name}
                clear={() => setFile(null)}
              />
            )}
            <div class="inline-actions">
              <button
                type="button"
                class="link"
                onClick={() => {
                  setFile(null)
                  setPaste(!paste)
                  setText('')
                }}
              >
                {paste ? (
                  <>
                    <Upload />
                    Choose a file
                  </>
                ) : (
                  <>
                    <FileText />
                    Paste {prices ? 'prices' : 'parts'}
                  </>
                )}
              </button>
              <button
                type="button"
                class="link"
                onClick={() =>
                  download(
                    prices ? 'offers-template.csv' : 'parts-template.csv',
                    starterData + '\n',
                  )
                }
              >
                <Download />
                CSV template
              </button>
            </div>
            {paste && (
              <label>
                Table with headings
                <textarea
                  spellcheck={false}
                  rows={6}
                  value={text}
                  placeholder={starterData}
                  onInput={(e) => setText(e.currentTarget.value)}
                />
              </label>
            )}
            {busy ? (
              <p role="status" class="hint">
                Reading the file…
              </p>
            ) : (
              <ImportSummary data={draft} c={c} kind={kind} />
            )}
            <ErrorLine error={readError} />
          </>
        )}
        {isNew && !original && (
          <>
            <label>
              Build name
              <input
                value={name}
                placeholder="Untitled build"
                onInput={(e) => setName(e.currentTarget.value)}
              />
            </label>
            <div class="fields">
              <label>
                CSV catalog
                <select
                  value={catalog}
                  onChange={(e) => selectCatalog(e.currentTarget.value as Catalog)}
                >
                  {catalogs.map((x) => (
                    <option value={x}>{catalogsText[x]}</option>
                  ))}
                </select>
              </label>
              <label>
                Currency
                <select
                  value={currency}
                  onChange={(e) => selectCurrency(e.currentTarget.value as Currency)}
                >
                  {currencies.map((x) => (
                    <option value={x}>{x}</option>
                  ))}
                </select>
              </label>
            </div>
            <p class="hint">
              Studio tables with both ID pairs default to BrickLink. Choose LDraw to read the LDraw
              pair. Other recognized formats set their own catalog.
            </p>
            {canKeep && (
              <label class="inline-check">
                <input
                  type="checkbox"
                  checked={retain}
                  onChange={(e) => setRetain(e.currentTarget.checked)}
                />
                Keep {c.isDemo ? 'example' : 'current'} offers and inventory
              </label>
            )}
          </>
        )}
        {isNew && !c.isDemo && (
          <p class="hint">
            Opening a build replaces the current workspace. Save a project copy first to keep it.
          </p>
        )}
        {listing && (
          <>
            {!loose ? (
              <div class="fields">
                <label>
                  Set or listing ID
                  <input
                    required
                    value={id}
                    placeholder="Unique per offer"
                    onInput={(e) => setId(e.currentTarget.value)}
                  />
                </label>
                <label>
                  Set name
                  <input
                    placeholder="Optional"
                    value={name}
                    onInput={(e) => setName(e.currentTarget.value)}
                  />
                </label>
                <label>
                  Set number
                  <input
                    placeholder="Defaults to listing ID"
                    value={setNumber}
                    onInput={(e) => numberSet(e.currentTarget.value)}
                  />
                </label>
                <label>
                  Inventory version
                  <input
                    type="number"
                    min={1}
                    step={1}
                    placeholder="Optional"
                    value={version}
                    onInput={(e) => setVersion(e.currentTarget.value)}
                  />
                </label>
              </div>
            ) : (
              <div class="fields">
                <label>
                  Part ID
                  <input required value={part} onInput={(e) => setPart(e.currentTarget.value)} />
                </label>
                <label>
                  Color {p.catalog !== 'custom' ? 'ID' : ''}
                  <input required value={color} onInput={(e) => setColor(e.currentTarget.value)} />
                </label>
              </div>
            )}
            <div class="fields">
              <label>
                {loose ? 'Unit' : 'Set'} price ({p.currency})
                <input
                  required
                  inputMode="decimal"
                  value={price}
                  placeholder="0.00"
                  onInput={(e) => setPrice(e.currentTarget.value)}
                />
              </label>
              <label>
                Stock
                <input
                  required
                  type="number"
                  min={0}
                  step={1}
                  value={stock}
                  onInput={(e) => setStock(e.currentTarget.value)}
                />
              </label>
              <label>
                Channel
                <input
                  required
                  list="channels"
                  value={channel}
                  onInput={(e) => setChannel(e.currentTarget.value)}
                />
              </label>
              <label>
                Seller
                <input
                  required
                  list="sellers"
                  value={seller}
                  onInput={(e) => setSeller(e.currentTarget.value)}
                />
              </label>
              <label>
                Shipping ({p.currency})
                <input
                  required
                  inputMode="decimal"
                  value={shipping}
                  onInput={(e) => setShipping(e.currentTarget.value)}
                />
              </label>
              <label>
                Condition
                <select
                  value={condition || ''}
                  onChange={(e) =>
                    setCondition((e.currentTarget.value || undefined) as Offer['condition'])
                  }
                >
                  <option value="">Unspecified</option>
                  <option value="new">New</option>
                  <option value="used">Used</option>
                </select>
              </label>
              <label>
                Minimum order ({p.currency})
                <input
                  inputMode="decimal"
                  value={minimum}
                  onInput={(e) => setMinimum(e.currentTarget.value)}
                  placeholder="None"
                />
              </label>
              <label>
                Discount threshold
                <input
                  inputMode="decimal"
                  value={threshold}
                  onInput={(e) => setThreshold(e.currentTarget.value)}
                  placeholder="No threshold"
                />
              </label>
              <label>
                Discounted fee ({p.currency})
                <input
                  inputMode="decimal"
                  value={reduced}
                  onInput={(e) => setReduced(e.currentTarget.value)}
                  placeholder="0.00"
                />
              </label>
            </div>
            <datalist id="channels">
              {[...new Set(p.offers.map((x) => x.channel))].map((x) => (
                <option value={x} />
              ))}
            </datalist>
            <datalist id="sellers">
              {[...new Set(p.offers.filter((o) => o.channel === channel).map((x) => x.seller))].map(
                (x) => (
                  <option value={x} />
                ),
              )}
            </datalist>
            <p class="hint">
              Shipping terms apply once per seller and channel. Set a threshold with a zero
              discounted fee for free delivery. Changes apply to the entire shop.
            </p>
          </>
        )}
        {kind === 'collection' && (
          <label>
            Copies of this inventory
            <input
              type="number"
              min={1}
              step={1}
              required
              value={multiple}
              onInput={(e) => setMultiple(e.currentTarget.value)}
            />
          </label>
        )}
        {((prices && p.offers.length > 0) ||
          (kind === 'collection' && (p.owned.length > 0 || !!p.ownedSets?.length))) && (
          <label class="inline-check">
            <input
              type="checkbox"
              checked={replace}
              onChange={(e) => setReplace(e.currentTarget.checked)}
            />
            Replace existing {prices ? 'offers' : 'inventory'} instead of adding
            {kind === 'collection' && p.ownedSets?.length ? ' (removes saved sets too)' : ''}
          </label>
        )}
        <ErrorLine error={error} />
        <div class="modal-actions">
          <button type="button" onClick={() => show(null)}>
            Cancel
          </button>
          <button
            type="submit"
            class="primary"
            disabled={
              !loose &&
              (busy || !!readError || !content || !(draft.bill || draft.offers || draft.project))
            }
          >
            {labels[kind]}
          </button>
        </div>
      </form>
    </Modal>
  )
}
