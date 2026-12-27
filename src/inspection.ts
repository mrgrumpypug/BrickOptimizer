import { enclosed, placements } from './core/assembly.ts'
import { readAssembly } from './formats/ldraw.ts'

// Individual copies are needed for display only. Closing the inspector
// terminates this work without affecting the pricing worker.
self.onmessage = (event: MessageEvent<string>) => {
  try {
    const pieces = [...placements(readAssembly(event.data))]
    const interior = enclosed(pieces)
    self.postMessage({ pieces, interior })
  } catch (e) {
    self.postMessage({ error: e instanceof Error ? e.message : 'Could not inspect this model.' })
  }
}
