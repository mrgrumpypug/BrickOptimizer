import type { Assembly } from '../formats/ldraw.ts'
import type { Item } from './project.ts'
import { itemKey } from './project.ts'

/** Standard rectangular footprints in studs. Heights use plate units.
 * The local origin is the center of the top face, with +Y pointing down. */
export type Shape = readonly [width: number, depth: number, height: number]
export const shapes = new Map<string, Shape>([
  ['3005', [1, 1, 3]],
  ['3004', [2, 1, 3]],
  ['3622', [3, 1, 3]],
  ['3010', [4, 1, 3]],
  ['3009', [6, 1, 3]],
  ['3008', [8, 1, 3]],
  ['3003', [2, 2, 3]],
  ['3002', [3, 2, 3]],
  ['3001', [4, 2, 3]],
  ['2456', [6, 2, 3]],
  ['3007', [8, 2, 3]],
  ['3024', [1, 1, 1]],
  ['3023', [2, 1, 1]],
  ['3623', [3, 1, 1]],
  ['3710', [4, 1, 1]],
  ['3666', [6, 1, 1]],
  ['3460', [8, 1, 1]],
  ['3022', [2, 2, 1]],
  ['3021', [3, 2, 1]],
  ['3020', [4, 2, 1]],
  ['3795', [6, 2, 1]],
  ['3034', [8, 2, 1]],
  ['3031', [4, 4, 1]],
  ['3032', [6, 4, 1]],
  ['3035', [8, 4, 1]],
  ['3958', [6, 6, 1]],
  ['3036', [8, 6, 1]],
  ['41539', [8, 8, 1]],
])

// Approximate screen colors for this preview. Catalog IDs remain authoritative.
export const swatches = new Map<string, [string, string]>([
  ['0', ['Black', '#252a31']],
  ['1', ['Blue', '#1654a3']],
  ['2', ['Green', '#21854b']],
  ['3', ['Dark turquoise', '#089893']],
  ['4', ['Red', '#d82823']],
  ['14', ['Yellow', '#ffc428']],
  ['15', ['White', '#fefefb']],
  ['19', ['Tan', '#e8c996']],
  ['25', ['Orange', '#f5852e']],
  ['27', ['Lime', '#a1bd35']],
  ['28', ['Dark tan', '#b49e75']],
  ['33', ['Trans-blue', '#42a2d4']],
  ['46', ['Trans-yellow', '#f4bd25']],
  ['70', ['Reddish brown', '#884839']],
  ['71', ['Light gray', '#a9afb9']],
  ['72', ['Dark gray', '#515a61']],
  ['288', ['Dark green', '#0e5638']],
  ['321', ['Dark azure', '#118fca']],
])

const transparent = new Set(['33', '46'])

export interface Placement {
  part: string
  color: string
  step: number
  /** Translation followed by the row-major 3 × 3 basis in LDraw coordinates. */
  transform: number[]
}

const identity = [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1]
export function compose(parent: number[], child: number[]) {
  const world = new Array<number>(12)
  for (let i = 0; i < 3; i++) {
    const r = 3 + 3 * i
    const a = parent[r],
      b = parent[r + 1],
      c = parent[r + 2]
    world[i] = parent[i] + a * child[0] + b * child[1] + c * child[2]
    for (let j = 0; j < 3; j++)
      world[r + j] = a * child[3 + j] + b * child[6 + j] + c * child[9 + j]
  }
  if (world.some((x) => !Number.isFinite(x)))
    throw new Error('A combined placement is outside the supported coordinate range.')
  return world
}

/** Expand only on request. The source graph remains compact for price planning.
 * The top-level step is the moment a whole subassembly enters the main build. */
export function* placements(doc: Assembly): Generator<Placement> {
  type Frame = {
    section: Assembly['root']
    next: number
    color: string
    world: number[]
    step: number
  }
  const frames: Frame[] = [{ section: doc.root, next: 0, color: '16', world: identity, step: 0 }]
  while (frames.length) {
    const frame = frames[frames.length - 1]
    const ref = frame.section.references[frame.next++]
    if (!ref) {
      frames.pop()
      continue
    }
    const world = compose(frame.world, ref.transform)
    const color = ref.color === '16' ? frame.color : ref.color
    const step = frame.step || ref.step
    if ('child' in ref) frames.push({ section: ref.child, next: 0, color, world, step })
    else yield { part: ref.part, color, step, transform: world }
  }
}

export interface Enclosure {
  reason?: string
  indices: Set<number>
  groups: Item[]
}

const offsets = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [0, 0, 1],
  [0, 0, -1],
]
const cellKey = (x: number, y: number, z: number) => x + ',' + y + ',' + z
const unsupported = (reason: string): Enclosure => ({ reason, indices: new Set(), groups: [] })

/** Conservative grid test. No air can touch a candidate on any of its six
 * faces. Transparency adjacent to open space is propagated through the
 * connected transparent region. Suggestions never change the project. */
export function enclosed(pieces: Placement[]): Enclosure {
  const cells = new Map<string, number>()
  const blocks: number[][] = []
  let origin: number[] | undefined
  for (const [index, piece] of pieces.entries()) {
    const s = shapes.get(piece.part)
    if (!s || !swatches.has(piece.color))
      return unsupported('Only known rectangular parts and colors can be checked for enclosure.')
    const [x, y, z, a, b, c, d, e, f, g, h, i] = piece.transform
    if (
      b !== 0 ||
      d !== 0 ||
      e !== 1 ||
      f !== 0 ||
      h !== 0 ||
      ![a, c, g, i].every((v) => v === 0 || Math.abs(v) === 1) ||
      Math.abs(a) + Math.abs(c) !== 1 ||
      Math.abs(g) + Math.abs(i) !== 1 ||
      a * g + c * i !== 0
    )
      return unsupported('Enclosure review requires upright parts at right angles.')
    const w = a ? s[0] : s[1],
      l = a ? s[1] : s[0]
    const start = [x - w * 10, y, z - l * 10]
    origin ??= start
    const u = (start[0] - origin[0]) / 20,
      v = (start[1] - origin[1]) / 8,
      t = (start[2] - origin[2]) / 20
    if (![u, v, t, u + w, v + s[2], t + l].every(Number.isSafeInteger))
      return unsupported('The pieces do not share one stud and plate grid.')
    blocks.push([u, v, t, w, s[2], l])
    for (let dx = 0; dx < w; dx++)
      for (let dy = 0; dy < s[2]; dy++)
        for (let dz = 0; dz < l; dz++) {
          const key = cellKey(u + dx, v + dy, t + dz)
          if (cells.has(key))
            return unsupported(
              'Two or more part bodies overlap on the grid. Check the original placements.',
            )
          cells.set(key, index)
        }
  }

  const exposed = new Set<number>()
  const neighbors = blocks.map(() => new Set<number>())
  for (const [n, [x, y, z, w, h, d]] of blocks.entries()) {
    for (let dx = 0; dx < w; dx++)
      for (let dy = 0; dy < h; dy++)
        for (let dz = 0; dz < d; dz++) {
          for (const [a, b, c] of offsets) {
            const next = cells.get(cellKey(x + dx + a, y + dy + b, z + dz + c))
            if (next === undefined) exposed.add(n)
            else if (next !== n) neighbors[n].add(next)
          }
        }
  }
  // Iterating the growing set visits newly exposed clear pieces as well.
  for (const n of exposed) {
    if (transparent.has(pieces[n].color)) for (const id of neighbors[n]) exposed.add(id)
  }
  const indices = new Set<number>()
  const grouped = new Map<string, Item>()
  for (const [n, p] of pieces.entries()) {
    if (exposed.has(n)) continue
    indices.add(n)
    const key = itemKey(p)
    const row = grouped.get(key) || { part: p.part, color: p.color, qty: 0 }
    row.qty++
    grouped.set(key, row)
  }
  return { indices, groups: [...grouped.values()] }
}
