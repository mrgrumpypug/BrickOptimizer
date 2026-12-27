import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { modelText, readAssembly } from '../src/formats/ldraw.ts'
import { placements, enclosed, shapes } from '../src/core/assembly.ts'
import type { Placement } from '../src/core/assembly.ts'
import { editBill, validateProject } from '../src/core/project.ts'
import { mesh } from '../src/ui/mesh.ts'
const fixture = (file: string) =>
  readFileSync(new URL('../examples/' + file, import.meta.url), 'utf8')

test('each original model reopens with identical positions, bases, subassembly counts, colors and steps', () => {
  for (const name of ['harbor-light', '560523', '89520', '74123']) {
    const doc = readAssembly(fixture(name + '.ldr'))
    const saved = modelText(doc)
    assert.ok(!saved.includes('Author'))
    const other = readAssembly(saved)
    assert.deepEqual(other.rows, doc.rows)
    assert.deepEqual([...placements(other)], [...placements(doc)])
    assert.equal(modelText(other), saved)
    assert.equal(enclosed([...placements(doc)]).reason, undefined)
  }
  const pieces = [...placements(readAssembly(fixture('harbor-light.ldr')))]
  assert.equal(pieces.at(-1)?.step, 33)
  assert.equal(pieces.length, 285)
  const candidate = enclosed(pieces)
  assert.equal(candidate.indices.size, 20)
  assert.deepEqual(
    candidate.groups.filter((g) => g.part === '3005'),
    [{ part: '3005', color: '33', qty: 4 }],
  )
})

test('anonymous round trip composes parent translation and rotation and preserves repeated inherited colors', () => {
  const text = [
    '0 FILE Private name.ldr',
    '0 Author: Author name',
    '1 4 100 200 300 0 0 1 0 1 0 -1 0 0 child.ldr',
    '0 ROTSTEP 0 90 0 ABS',
    '1 2 0 0 0 1 0 0 0 1 0 0 0 1 child.ldr',
    '0 FILE child.ldr',
    '1 16 10 -20 30 1 0 0 0 1 0 0 0 1 3001.dat',
    '0 STEP',
    '1 0 0 0 0 0 0 1 0 1 0 -1 0 0 3005.dat',
    '0 !DATA private.png',
    '0 !: private',
  ].join('\n')
  const original = readAssembly(text)
  const items = [...placements(original)]
  assert.deepEqual(
    items.map((p) => [p.part, p.color, p.step]),
    [
      ['3001', '4', 1],
      ['3005', '0', 1],
      ['3001', '2', 2],
      ['3005', '0', 2],
    ],
  )
  assert.deepEqual(items[0].transform, [130, 180, 290, 0, 0, 1, 0, 1, 0, -1, 0, 0])
  assert.deepEqual(items[1].transform, [100, 200, 300, -1, 0, 0, 0, 1, 0, 0, 0, -1])
  const saved = modelText(original)
  assert.doesNotMatch(saved, /private|author|child|\.png/i)
  assert.deepEqual([...placements(readAssembly(saved))], items)
})

const block = (x = 0, y = 0, z = 0, color = '4'): Placement => ({
  part: '3024',
  color,
  step: 1,
  transform: [20 * x, 8 * y, 20 * z, 1, 0, 0, 0, 1, 0, 0, 0, 1],
})
test('enclosure requires six covered faces and propagates transparency outward', () => {
  const cube = [
    block(),
    block(1),
    block(-1),
    block(0, 1),
    block(0, -1),
    block(0, 0, 1),
    block(0, 0, -1),
  ]
  assert.deepEqual([...enclosed(cube).indices], [0])
  assert.equal(enclosed(cube.slice(0, -1)).indices.size, 0)
  cube[1].color = '33'
  assert.equal(enclosed(cube).indices.size, 0)
  for (const invalid of [
    block(),
    block(0.5),
    { ...block(4), part: 'missing' },
    { ...block(4), color: 'unknown' },
    { ...block(4), transform: [0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -1, 0] },
  ]) {
    const result = enclosed([...cube, invalid])
    assert.ok(result.reason)
    assert.equal(result.indices.size, 0)
  }
})

test('project rejects mismatched geometry and retains verified placements for hidden count edits', () => {
  const p = validateProject(JSON.parse(fixture('demo.json')))
  assert.ok(p.model)
  const changed = p.target.map((r, i) => (i === 0 ? { ...r, hidden: 1 } : r))
  assert.equal(editBill(p, 'target', changed).model, p.model)
  assert.equal(editBill(p, 'target', p.target.slice(1)).model, undefined)
  assert.throws(() => validateProject({ ...p, target: p.target.slice(1) }), /disagree/)
  assert.throws(() => validateProject({ ...p, catalog: 'custom' }), /LDraw/)
  for (const shape of [...shapes.values(), undefined]) {
    const data = mesh(shape)
    assert.ok(data.length > 0 && data.every(Number.isFinite))
    assert.equal(data.length % 18, 0)
  }
})
