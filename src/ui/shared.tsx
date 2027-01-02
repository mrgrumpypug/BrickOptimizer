import { shapes, swatches } from '../core/assembly.ts'
import type { ComponentChildren } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import { Search, X, ChevronLeft, ChevronRight, AlertCircle, Box } from 'lucide-preact'
import type { Catalog, Item, Offer, Project } from '../core/project.ts'
import { validateProject, sameContents } from '../core/project.ts'

export const payload = (id: string) => document.getElementById(id)!.textContent!
export const demo = validateProject(JSON.parse(payload('sample')))
export const art: Record<string, string> = JSON.parse(payload('art'))
export const catalogsText: Record<Catalog, string> = {
  ldraw: 'LDraw',
  bricklink: 'BrickLink',
  rebrickable: 'Rebrickable',
  custom: 'Custom',
}
export const snapshot = document.getElementById('snapshot')?.textContent
export const storageKey = 'brickoptimizer.workspace.v1'

export type Page = 'Planner' | 'Offers' | 'Inventory' | 'Bill of materials'
export type Editor =
  | {
      kind:
        | 'new'
        | 'collection'
        | 'ownedSets'
        | 'prices'
        | 'guide'
        | 'export'
        | 'rename'
        | 'bulk'
        | 'donors'
        | 'deal'
        | 'inspect'
    }
  | { kind: 'set' | 'loose'; offer?: Offer }
  | { kind: 'row'; where: 'owned' | 'target'; index?: number }
  | { kind: 'confirm'; title: string; message: string; action: string; apply: () => void }

export interface Controls {
  project: Project
  isDemo: boolean
  show: (editor: Editor | null) => void
  go: (page: Page) => void
  update: (p: Project, options?: { message?: string; to?: Page }) => void
}

export function formattedPrice(value: number, p: Project) {
  if (p.currency === 'CZK')
    return (
      new Intl.NumberFormat('en-GB', {
        minimumFractionDigits: value % 100 ? 2 : 0,
        maximumFractionDigits: 2,
      }).format(value / 100) + ' Kč'
    )
  return new Intl.NumberFormat('en-IE', {
    style: 'currency',
    currency: p.currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value / 100)
}
export const plural = (n: number, singular: string, pluralForm = singular + 's') =>
  n.toLocaleString('en-US') + ' ' + (n === 1 ? singular : pluralForm)
export const message = (error: unknown) => (error instanceof Error ? error.message : String(error))
export const filename = (p: Project) =>
  p.name.replace(/[^\p{Letter}\p{Number}._-]+/gu, '-').slice(0, 100) || 'build'
export function download(name: string, data: string, type = 'text/csv') {
  const url = URL.createObjectURL(new Blob([data], { type: type + ';charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.append(a)
  a.click()
  a.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 10000)
}

export function saveProject(project: Project) {
  download(
    filename(project) + '.brick.json',
    JSON.stringify(project, null, 2) + '\n',
    'application/json',
  )
}

export function activeSample(p: Project) {
  return p.catalog === demo.catalog && sameContents(p.target, demo.target)
}

const sampleById = new Map(demo.offers.map((x) => [x.id, x]))

// Keep example warnings tied to the quotes. Importing the same target with
// personal offers should never inherit or create sample prices.
export function examplePrices(p: Project) {
  return (
    p.catalog === demo.catalog &&
    p.currency === demo.currency &&
    p.offers.some((o) => {
      const ref = sampleById.get(o.id)
      return (
        ref &&
        ref.seller === o.seller &&
        ref.channel === o.channel &&
        ref.price === o.price &&
        sameContents(ref.items, o.items)
      )
    })
  )
}

export function unchangedExample(p: Project, part: 'offers' | 'owned') {
  return (
    p.catalog === demo.catalog &&
    p.currency === demo.currency &&
    JSON.stringify(p[part]) === JSON.stringify(demo[part])
  )
}

export function setLabel(o: Pick<Offer, 'id' | 'setNumber' | 'inventoryVersion'>) {
  const n = o.setNumber || o.id
  return (
    'Set #' +
    n +
    (o.inventoryVersion ? ' · v' + o.inventoryVersion : '') +
    (n !== o.id && !o.id.endsWith('-' + n) ? ' · ' + o.id : '')
  )
}

export function sampleImage(offer: Pick<Offer, 'id' | 'items'>) {
  const original = sampleById.get(offer.id)
  if (original && sameContents(original.items, offer.items)) {
    return art[offer.id === 'LIGHT-01' ? 'harbor-light' : offer.id]
  }
}

export function Modal({
  title,
  onClose,
  children,
  wide = false,
}: {
  title: string
  onClose: () => void
  children: ComponentChildren
  wide?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog
      aria-labelledby="modal-heading"
      ref={ref}
      class={wide ? 'wide' : ''}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      onClick={(e) => {
        if (
          e.target === ref.current &&
          (e.clientX < ref.current!.getBoundingClientRect().left ||
            e.clientX > ref.current!.getBoundingClientRect().right ||
            e.clientY < ref.current!.getBoundingClientRect().top ||
            e.clientY > ref.current!.getBoundingClientRect().bottom)
        )
          onClose()
      }}
    >
      <div class="modal-head">
        <h2 id="modal-heading">{title}</h2>
        <button class="icon subtle" aria-label="Close dialog" onClick={onClose}>
          <X />
        </button>
      </div>
      <div class="modal-body">{children}</div>
    </dialog>
  )
}

export function ErrorLine({ error }: { error: string }) {
  if (!error) return null
  return (
    <p class="notice error" role="alert">
      <AlertCircle size={17} />
      <span>{error}</span>
    </p>
  )
}

export function SearchBox({
  value,
  set,
  placeholder,
}: {
  value: string
  set: (value: string) => void
  placeholder: string
}) {
  return (
    <label class="search">
      <Search size={17} />
      <input
        aria-label={placeholder}
        placeholder={placeholder}
        type="search"
        value={value}
        onInput={(e) => set(e.currentTarget.value)}
      />
    </label>
  )
}

export function usePaged<T>(all: T[], match: (item: T, q: string) => boolean, pageSize = 40) {
  const [query, search] = useState('')
  const [page, setPage] = useState(0)
  const normalized = query.toLowerCase().trim()
  const filtered = normalized ? all.filter((x) => match(x, normalized)) : all
  const size = filtered.length
  const pages = Math.ceil(size / pageSize)
  const index = Math.max(0, Math.min(page, pages - 1))
  const start = index * pageSize
  const results = filtered.slice(start, start + pageSize)
  const paging =
    pages > 1 ? (
      <div class="paging">
        <span>
          {start + 1}–{start + results.length} of {size}
        </span>
        <button
          class="icon"
          aria-label="Previous page"
          disabled={index === 0}
          onClick={() => setPage(index - 1)}
        >
          <ChevronLeft />
        </button>
        <button
          class="icon"
          aria-label="Next page"
          disabled={index + 1 === pages}
          onClick={() => setPage(index + 1)}
        >
          <ChevronRight />
        </button>
      </div>
    ) : null
  return {
    query,
    results,
    paging,
    setQuery: (q: string) => {
      search(q)
      setPage(0)
    },
    reset: () => {
      search('')
      setPage(0)
    },
  }
}

const glossary = new Map(
  [...shapes].map(([part, [w, d, h]]) => [part, (h === 3 ? 'Brick ' : 'Plate ') + d + ' × ' + w]),
)
export function colorInfo(project: Project, color: string) {
  return project.catalog === 'ldraw' ? swatches.get(color) : project.lookup?.colors[color]
}
export function Color({ p, color }: { p: Project; color: string }) {
  const info = colorInfo(p, color)
  return (
    <span class="color">
      {info && <i style={{ background: info[1] }} />}
      {info ? info[0] + ' (' + color + ')' : color}
    </span>
  )
}
export function partTitle(p: Project, item: Item) {
  if (p.lookup && Object.hasOwn(p.lookup.names, item.part)) return p.lookup.names[item.part]
  return p.catalog !== 'custom' ? glossary.get(item.part) : undefined
}
export function Part({ p, item }: { p: Project; item: Item }) {
  const name = partTitle(p, item)
  return (
    <span class="part-name">
      <strong>{name || item.part}</strong>
      {name && <small>{item.part}</small>}
    </span>
  )
}
export function matches(p: Project, item: Item, q: string) {
  return [item.part, item.color, partTitle(p, item), colorInfo(p, item.color)?.[0]]
    .join(' ')
    .toLowerCase()
    .includes(q)
}

export function Empty({ title, children }: { title: string; children?: ComponentChildren }) {
  return (
    <div class="empty">
      <Box size={28} />
      <strong>{title}</strong>
      {children}
    </div>
  )
}
