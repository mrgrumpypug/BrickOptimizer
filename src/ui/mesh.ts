import type { Shape } from '../core/assembly.ts'

type Point = [number, number, number]

/** Original preview geometry. All instances of one design share this mesh.
 * The body has small bevels, flat undersides, and circular raised studs. */
export function mesh(shape?: Shape) {
  const data: number[] = []
  function face(a: Point, b: Point, c: Point, n: Point, d?: Point) {
    const length = Math.hypot(...n)
    const normal = n.map((v) => v / length)
    for (const point of d ? [a, b, c, a, c, d] : [a, b, c]) data.push(...point, ...normal)
  }
  if (!shape) {
    // A diamond at the reference origin, deliberately unlike a real part.
    for (const x of [-1, 1])
      for (const y of [-1, 1])
        for (const z of [-1, 1]) {
          face([x * 7, 0, 0], [0, y * 7, 0], [0, 0, z * 7], [x, y, z])
        }
    return new Float32Array(data)
  }
  const [width, depth, plates] = shape
  const w = 10 * width - 0.22,
    d = 10 * depth - 0.22,
    h = 8 * plates - 0.28
  const bevel = 0.55
  const edges = (inset: number, y: number): Point[] => [
    [-w + inset, y, -d + inset],
    [w - inset, y, -d + inset],
    [w - inset, y, d - inset],
    [-w + inset, y, d - inset],
  ]
  const top = edges(bevel, 0),
    shoulder = edges(0, bevel),
    base = edges(0, h - bevel),
    bottom = edges(bevel, h)
  face(top[0], top[1], top[2], [0, -1, 0], top[3])
  face(bottom[0], bottom[1], bottom[2], [0, 1, 0], bottom[3])
  const normals = [
    [0, -1],
    [1, 0],
    [0, 1],
    [-1, 0],
  ]
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4,
      [x, z] = normals[i]
    face(top[i], top[j], shoulder[j], [x, -1, z], shoulder[i])
    face(shoulder[i], shoulder[j], base[j], [x, 0, z], base[i])
    face(base[i], base[j], bottom[j], [x, 1, z], bottom[i])
  }
  const n = 16,
    turn = (Math.PI * 2) / n
  for (let col = 0; col < width; col++)
    for (let row = 0; row < depth; row++) {
      const x = (col - (width - 1) / 2) * 20,
        z = (row - (depth - 1) / 2) * 20
      function point(angle: number, y: number, r: number): Point {
        return [x + r * Math.cos(angle), y, z + r * Math.sin(angle)]
      }
      for (let i = 0; i < n; i++) {
        const a = i * turn,
          b = (i + 1) * turn,
          mid = (i + 0.5) * turn
        const u = Math.cos(mid),
          v = Math.sin(mid)
        face(point(a, 0, 6), point(b, 0, 6), point(b, -3.65, 6), [u, 0, v], point(a, -3.65, 6))
        face(
          point(a, -3.65, 6),
          point(b, -3.65, 6),
          point(b, -4, 5.65),
          [u, -1, v],
          point(a, -4, 5.65),
        )
        face([x, -4, z], point(a, -4, 5.65), point(b, -4, 5.65), [0, -1, 0])
      }
    }
  return new Float32Array(data)
}
