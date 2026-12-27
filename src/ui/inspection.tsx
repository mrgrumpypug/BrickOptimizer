import { useEffect, useRef, useState } from 'preact/hooks'
import {
  ArrowLeft,
  ArrowRight,
  Download,
  Eye,
  RotateCcw,
  Minus,
  Plus,
  Check,
  LoaderCircle,
} from 'lucide-preact'
import { count, itemKey } from '../core/project.ts'
import type { Enclosure, Placement } from '../core/assembly.ts'
import { createView } from './view3d.ts'
import {
  download,
  ErrorLine,
  filename,
  Modal,
  message,
  payload,
  plural,
  Color,
  Part,
} from './shared.tsx'
import type { Controls } from './shared.tsx'

interface Geometry {
  pieces: Placement[]
  interior: Enclosure
}
export function InspectModel({ c }: { c: Controls }) {
  const { project: p, show } = c
  const [data, set] = useState<Geometry>()
  const [error, setError] = useState('')
  useEffect(() => {
    let worker: Worker | undefined
    const url = URL.createObjectURL(new Blob([payload('inspector')], { type: 'text/javascript' }))
    try {
      worker = new Worker(url)
      worker.onmessage = (e) => {
        if (e.data.error) setError(e.data.error)
        else set(e.data)
        worker?.terminate()
      }
      worker.onerror = (e) => {
        setError(e.message || 'Unable to prepare the preview.')
        worker?.terminate()
      }
      worker.postMessage(p.model)
    } catch (e) {
      setError(message(e))
    } finally {
      URL.revokeObjectURL(url)
    }
    return () => worker?.terminate()
  }, [p.model])
  return (
    <Modal title="Inspect model" wide onClose={() => show(null)}>
      {error ? (
        <ErrorLine error={error} />
      ) : data ? (
        <Scene c={c} data={data} />
      ) : (
        <p role="status" class="inline-label">
          <LoaderCircle class="spin" />
          Preparing placements…
        </p>
      )}
    </Modal>
  )
}

function Scene({ c, data }: { c: Controls; data: Geometry }) {
  const { project: p, show, update } = c
  const { pieces, interior } = data
  const total = pieces.at(-1)!.step
  const [step, choose] = useState(total)
  const [focus, highlight] = useState(0)
  const [error, setError] = useState('')
  const [note, inform] = useState('')
  const [selected, select] = useState(new Set<string>())
  const canvas = useRef<HTMLCanvasElement>(null)
  const view = useRef<ReturnType<typeof createView> | null>(null)
  const known = new Map(p.target.map((x) => [itemKey(x), x.hidden || 0]))
  const pending = interior.groups.filter((g) => selected.has(itemKey(g)))
  const added = pending.reduce((n, g) => n + g.qty - (known.get(itemKey(g)) || 0), 0)
  const visible =
    step === total ? pieces.length : pieces.reduce((n, q) => n + Number(q.step <= step), 0)
  useEffect(() => {
    const target = canvas.current!
    const lost = () => setError('The 3D context was lost. Close the preview and try again.')
    target.addEventListener('webglcontextlost', lost)
    try {
      const viewer = createView(target, pieces, interior)
      view.current = viewer
      inform(
        [
          viewer.unknown
            ? plural(viewer.unknown, 'unsupported shape') + ' shown as pink markers.'
            : '',
          viewer.uncolored ? plural(viewer.uncolored, 'unknown color') + ' shown in gray.' : '',
        ]
          .filter(Boolean)
          .join(' '),
      )
    } catch (e) {
      setError(message(e))
    }
    return () => {
      target.removeEventListener('webglcontextlost', lost)
      view.current?.dispose()
      view.current = null
    }
  }, [data])
  useEffect(() => view.current?.update(step, focus), [step, focus])
  function apply() {
    if (!added) return
    const changes = new Map(pending.map((g) => [itemKey(g), g.qty]))
    const target = p.target.map((x) =>
      changes.has(itemKey(x)) ? { ...x, hidden: changes.get(itemKey(x)) } : x,
    )
    update({ ...p, target }, { message: plural(added, 'additional piece') + ' marked as hidden.' })
    show(null)
  }
  function move(n: number) {
    choose(n)
    highlight(0)
  }
  return (
    <>
      <div class="inspect-info">
        <strong>{p.name}</strong>
        <span>{plural(count(p.target), 'piece')} · Original colors</span>
      </div>
      <div class="inspect-layout">
        <div>
          <div class="scene">
            <canvas
              ref={canvas}
              tabIndex={0}
              aria-label="Model preview. Drag or use arrows to rotate. Use plus and minus to zoom. Home resets the view."
            />
            <div class="scene-tools">
              <button class="icon" aria-label="Zoom out" onClick={() => view.current?.zoomBy(0.8)}>
                <Minus />
              </button>
              <button class="icon" aria-label="Zoom in" onClick={() => view.current?.zoomBy(1.25)}>
                <Plus />
              </button>
              <button class="icon" aria-label="Reset camera" onClick={() => view.current?.reset()}>
                <RotateCcw />
              </button>
            </div>
            {error && (
              <div class="preview-error">
                <ErrorLine error={error} />
              </div>
            )}
            {!!focus && (
              <button class="clear-highlight" onClick={() => highlight(0)}>
                Show full model
              </button>
            )}
          </div>
          <div class="step-head">
            <strong>
              Step {step} of {total}
            </strong>
            <small>{visible} pieces shown</small>
          </div>
          {total > 1 && (
            <div class="steps">
              <button
                class="icon"
                aria-label="Previous step"
                disabled={step === 1}
                onClick={() => move(step - 1)}
              >
                <ArrowLeft />
              </button>
              <input
                type="range"
                min={1}
                max={total}
                step={1}
                value={step}
                onInput={(e) => move(Number(e.currentTarget.value))}
                aria-label="Model step"
              />
              <button
                class="icon"
                aria-label="Next step"
                disabled={step === total}
                onClick={() => move(step + 1)}
              >
                <ArrowRight />
              </button>
            </div>
          )}
          <p class="hint">
            Drag to rotate. Shift-drag to pan. Scroll or pinch to zoom. Simplified shapes and
            colors. {note}
          </p>
        </div>
        <section class="enclosed">
          <h3>Interior check</h3>
          <p class="hint">
            {interior.reason ||
              (!interior.groups.length
                ? 'No fully surrounded pieces found.'
                : 'Review ' +
                  plural(interior.indices.size, 'surrounded piece') +
                  '. Use the eye to see them in orange.')}
          </p>
          <div class="candidates">
            {interior.groups.map((g, i) => {
              const key = itemKey(g)
              const hidden = known.get(key) || 0
              const done = hidden >= g.qty
              const active = focus === i + 1
              return (
                <div key={key} class={'candidate' + (active ? ' active' : '')}>
                  <button
                    class="icon subtle"
                    aria-label={'Locate ' + g.part + ' color ' + g.color}
                    aria-pressed={active}
                    onClick={() => {
                      choose(total)
                      highlight(active ? 0 : i + 1)
                    }}
                  >
                    <Eye />
                  </button>
                  <label>
                    <span>
                      <Part item={g} p={p} />
                      <small>
                        <Color p={p} color={g.color} /> · ×{g.qty}
                      </small>
                      {hidden > 0 && <small>{done ? 'Already marked' : hidden + ' marked'}</small>}
                    </span>
                    <input
                      aria-label={
                        'Mark ' + g.qty + ' of ' + g.part + ' color ' + g.color + ' as hidden'
                      }
                      type="checkbox"
                      checked={done || selected.has(key)}
                      disabled={done}
                      onChange={(e) => {
                        const next = new Set(selected)
                        if (e.currentTarget.checked) next.add(key)
                        else next.delete(key)
                        select(next)
                      }}
                    />
                  </label>
                </div>
              )
            })}
          </div>
          <p class="hint">
            Check for seams, windows and moving parts. A grid test cannot prove invisibility. Marked
            counts apply to the BOM. Enable flexible colors separately.
          </p>
        </section>
      </div>
      <div class="modal-actions inspect-actions">
        <button
          class="link"
          onClick={() => download(filename(p) + '-placements.mpd', p.model!, 'text/plain')}
        >
          <Download />
          Original placements · MPD
        </button>
        <button onClick={() => show(null)}>{added ? 'Cancel' : 'Done'}</button>
        {!!interior.groups.length && (
          <button class="primary" disabled={!added} onClick={apply}>
            <Check />
            {added ? 'Mark ' + added + ' more hidden' : 'Mark hidden'}
          </button>
        )}
      </div>
    </>
  )
}
