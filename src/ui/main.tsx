import { render } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import {
  CircleHelp,
  FileUp,
  Download,
  Route,
  Store,
  Warehouse,
  LockKeyhole,
  LoaderCircle,
  CheckCircle2,
  X,
  RefreshCw,
} from 'lucide-preact'
import type { Comparison } from '../core/plan.ts'
import { pack, unpack } from '../core/workspace.ts'
import { validateProject } from '../core/project.ts'
import { Appearance, FindSet, connected } from './connected.tsx'
import type { Project } from '../core/project.ts'
import {
  examplePrices,
  art,
  demo,
  message,
  payload,
  saveProject,
  storageKey,
  snapshot,
} from './shared.tsx'
import type { Controls, Editor, Page } from './shared.tsx'
import { usePrintSheet } from './print.tsx'
import { Planner } from './planner.tsx'
import { Dialogs } from './dialogs.tsx'
import { Inventory, Offers } from './data.tsx'

interface Workspace {
  project: Project
  isDemo: boolean
  storageWarning?: string
}
function initial(): Workspace {
  try {
    const saved = snapshot ? null : localStorage.getItem(storageKey)
    if (saved || snapshot) {
      const loaded = JSON.parse(saved || snapshot!)
      const project = unpack(loaded)
      return { project, isDemo: examplePrices(project) }
    }
  } catch {
    return {
      project: demo,
      isDemo: true,
      storageWarning: 'Could not restore a saved build. Use Save project for a permanent copy.',
    }
  }
  return { project: demo, isDemo: true }
}

function usePlanner(project: Project) {
  const [answer, set] = useState<{ project: Project; result?: Comparison; error?: string }>()
  const [retry, again] = useState(0)
  const worker = useRef<Worker | null>(null)
  const sequence = useRef(0)
  function stop() {
    worker.current?.terminate()
    worker.current = null
  }
  useEffect(() => {
    const id = ++sequence.current
    let completed = false
    const handleError = (error: string) => {
      if (sequence.current !== id) return
      completed = true
      stop()
      set({ project, error })
    }
    const timer = setTimeout(() => {
      if (sequence.current !== id) return
      try {
        const fresh = !worker.current
        if (fresh) {
          const url = URL.createObjectURL(
            new Blob([payload('solver')], { type: 'text/javascript' }),
          )
          try {
            worker.current = new Worker(url)
          } finally {
            URL.revokeObjectURL(url)
          }
        }
        const engine = worker.current!
        engine.onmessage = (e) => {
          if (e.data.id !== sequence.current) return
          completed = true
          if (e.data.error) handleError(e.data.error)
          else set({ project, result: e.data.result })
        }
        engine.onerror = (e) =>
          handleError(e.message || 'The local solver could not start in this browser.')
        engine.postMessage({
          id,
          project: { ...project, model: undefined },
          engine: fresh ? payload('engine') : undefined,
        })
      } catch (e) {
        handleError(message(e))
      }
    }, 25)
    return () => {
      clearTimeout(timer)
      if (!completed) stop()
    }
  }, [project, retry])
  useEffect(() => stop, [])
  const current = project === answer?.project ? answer : undefined
  return {
    result: current?.result,
    state: (
      <div class="card solving" role="status">
        {current?.error ? (
          <>
            <span>{current.error}</span>
            <button
              onClick={() => {
                set(undefined)
                again(retry + 1)
              }}
            >
              <RefreshCw />
              Retry
            </button>
          </>
        ) : (
          <>
            <LoaderCircle class="spin" />
            {project.lookup
              ? 'Comparing seller stock, shipping and rebuild routes…'
              : 'Calculating your plan…'}{' '}
            <button
              onClick={() => {
                sequence.current++
                stop()
                set({ project, error: 'Calculation canceled.' })
              }}
            >
              Cancel
            </button>
          </>
        )}
      </div>
    ),
  }
}

function App() {
  const [state, setState] = useState<Workspace>(initial)
  const { project, isDemo, storageWarning } = state
  const [page, navigate] = useState<Page>('Planner')
  const [editor, show] = useState<Editor | null>(null)
  const [toast, notify] = useState('')
  const [undo, setUndo] = useState<Workspace | null>(null)
  const { result, state: status } = usePlanner(project)
  usePrintSheet(project, result?.plan, isDemo)
  useEffect(() => {
    if (!toast) return
    const timeout = setTimeout(() => {
      notify('')
      setUndo(null)
    }, 6500)
    return () => clearTimeout(timeout)
  }, [toast, project])

  const go = (next: Page) => {
    navigate(next)
    window.scrollTo({ top: 0 })
  }
  function save(work: Workspace) {
    try {
      if (!snapshot) localStorage.setItem(storageKey, JSON.stringify(pack(work.project)))
      setState({ ...work, storageWarning: undefined })
    } catch {
      setState({
        ...work,
        storageWarning: 'Autosave unavailable. Choose Save project before leaving.',
      })
    }
  }
  const controls: Controls = {
    project,
    isDemo,
    show,
    go,
    update(next, opts) {
      const valid = validateProject(next)
      if (opts?.message) {
        notify(opts.message)
        setUndo(state)
      } else {
        notify('')
        setUndo(null)
      }
      save({ project: valid, isDemo: examplePrices(valid) })
      if (opts?.to) go(opts.to)
    },
  }

  return (
    <>
      <header class="topbar">
        <div class="shell">
          <button class="brand" onClick={() => go('Planner')}>
            <img alt="" src={art.mark} />
            BrickOptimizer
          </button>
          <nav aria-label="Workspace">
            {(['Planner', 'Offers', 'Inventory'] as const).map((label, i) => {
              const Icon = [Route, Store, Warehouse][i]
              const current = page === label || (page === 'Bill of materials' && i === 0)
              return (
                <button aria-current={current ? 'page' : undefined} onClick={() => go(label)}>
                  <Icon />
                  {label}
                </button>
              )
            })}
          </nav>
          <div class="tools">
            <Appearance />
            <button
              class="icon subtle help-btn"
              aria-label="Planner guide"
              title="Planner guide"
              onClick={() => show({ kind: 'guide' })}
            >
              <CircleHelp />
            </button>
            <button
              class="save-project"
              aria-label="Save project"
              title="Save project"
              onClick={() => saveProject(project)}
            >
              <Download />
              <span>Save project</span>
            </button>
            <button class="primary" onClick={() => show({ kind: 'new' })}>
              <FileUp />
              Import BOM
            </button>
          </div>
        </div>
      </header>
      <main class="shell">
        {connected && page === 'Planner' && (
          <FindSet
            key={
              project.lookup
                ? [
                    project.lookup.setNumber,
                    project.lookup.inventoryVersion,
                    project.lookup.delivery,
                  ].join('/')
                : 'initial'
            }
            c={controls}
          />
        )}
        {snapshot && (
          <p class="snapshot-note">
            Offline snapshot · Changes last until you reload. Save a project copy to keep them.
          </p>
        )}
        {storageWarning && <p class="notice warn">{storageWarning}</p>}
        {page === 'Planner' ? (
          <Planner c={controls} result={result} state={status} />
        ) : page === 'Offers' ? (
          <Offers c={controls} />
        ) : (
          <Inventory key={page} target={page === 'Bill of materials'} c={controls} />
        )}
      </main>
      <footer class="shell">
        <span>
          <LockKeyhole size={14} />
          {connected ? 'Local solver · Private inventory stays here' : 'Offline mode · No uploads'}
        </span>
        {!connected && (
          <button class="link" onClick={() => show({ kind: 'guide' })}>
            How to look up a set
          </button>
        )}
        <button class="link" onClick={() => show({ kind: 'guide' })}>
          Guide & licenses
        </button>
      </footer>
      {toast && (
        <div class="toast" role="status">
          <CheckCircle2 size={18} />
          {toast}
          {undo && (
            <button
              onClick={() => {
                save(undo)
                setUndo(null)
                notify('')
                go('Planner')
              }}
            >
              Undo
            </button>
          )}
          <button
            aria-label="Dismiss"
            onClick={() => {
              notify('')
              setUndo(null)
            }}
          >
            <X size={15} />
          </button>
        </div>
      )}
      {editor && <Dialogs key={editor.kind} c={controls} editor={editor} plan={result?.plan} />}
    </>
  )
}

render(<App />, document.getElementById('app')!)
