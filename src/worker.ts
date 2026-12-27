import init from 'highs'
import { compare } from './core/plan.ts'
import type { RouteCache } from './core/plan.ts'
import type { Project } from './core/project.ts'

async function start(encoded: string) {
  const compressed = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0))
  const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream('gzip'))
  const wasmBinary = await new Response(stream).arrayBuffer()
  // highs 1.16.1 declares wasmBinary, but the shipped ESM loader ignores it.
  // Use its Emscripten instantiation hook to stay offline even on file://.
  const module = await WebAssembly.compile(wasmBinary)
  const options = {
    wasmModule: module,
    instantiateWasm(imports: WebAssembly.Imports, ready: (instance: WebAssembly.Instance) => void) {
      const instance = new WebAssembly.Instance(module, imports)
      ready(instance)
      return instance.exports
    },
  }
  return init(options)
}

const cache: RouteCache = { plans: new Map() }
let runtime: ReturnType<typeof start> | undefined
self.onmessage = async (e: MessageEvent<{ id: number; project: Project; engine?: string }>) => {
  const { id, project, engine } = e.data
  try {
    if (engine) runtime = start(engine)
    if (!runtime) throw new Error('Missing local solver.')
    const result = compare(await runtime, project, cache)
    self.postMessage({ id, result })
  } catch (error) {
    self.postMessage({
      id,
      error: error instanceof Error ? error.message : 'Unable to calculate this plan.',
    })
  }
}
