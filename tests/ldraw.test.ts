import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseLDraw } from '../src/formats/ldraw.ts'

function ref(name: string, color: number | string = 4) {
  return `1 ${color} 0 0 0 1 0 0 0 1 0 0 0 1 ${name}`
}

test('flat LDraw preserves variants and normalizes filenames, whitespace and decimal codes', () => {
  const file = [
    '\uFEFF0 Demo',
    '\t0 STEP',
    '  1\t004   -.5 0 1.5e+2 1 0 0 0 1 0 0 0 1   PARTS\\3001.DAT   ',
    ref('./3001.dat'),
    ref('ldraw/parts/3001.dat', 0),
    ref('973pA1.dat'),
    ref('3001b.dat'),
    ref('u1234.dat'),
    ref('12345-f1.dat'),
    '',
  ].join('\r\n')
  assert.deepEqual(parseLDraw(file), [
    { part: '3001', color: '4', qty: 2 },
    { part: '3001', color: '0', qty: 1 },
    { part: '973pa1', color: '4', qty: 1 },
    { part: '3001b', color: '4', qty: 1 },
    { part: 'u1234', color: '4', qty: 1 },
    { part: '12345-f1', color: '4', qty: 1 },
  ])
})

test('MPD counts repeated nested submodels with inherited, explicit and overridden colors', () => {
  const file = [
    '0 FILE Main.ldr',
    ref('Bridge deck.ldr', 1),
    ref('BRIDGE DECK.LDR', 1),
    ref('Bridge deck.ldr', 4),
    ref('supports/foot.ldr', 1),
    ref('3040.dat', 1),
    '0 FILE supports\\Foot.ldr',
    ref('3001.dat', 16),
    ref('3001.dat', 16),
    ref('3040.dat', 1),
    '0 FILE Bridge deck.ldr',
    ref('supports/foot.ldr', 16),
    ref('supports/foot.ldr', 0),
    '0 FILE Unused.ldr',
    ref('unused.ldr'),
    ref('9999.dat'),
  ].join('\n')
  const rows = parseLDraw(file)
  assert.deepEqual(
    rows.sort((a, b) => a.qty - b.qty),
    [
      { part: '3001', color: '4', qty: 2 },
      { part: '3001', color: '1', qty: 6 },
      { part: '3001', color: '0', qty: 6 },
      { part: '3040', color: '1', qty: 8 },
    ],
  )
})

test('Studio-style extensionless submodels and empty metadata work without reading embedded data', () => {
  const file = [
    '\uFEFF0 FILE Sample.io',
    '0 CustomBrick',
    '0 FlexibleBrickControlPointUnitLength -1',
    '0 FlexibleBrickLockedControlPoint ',
    ref('floor  1', 16),
    '0 NOFILE',
    '0 NumOfBricks:  2',
    '0 !DATA image.png',
    '0 !: AQIDBA==',
    '0 NOFILE',
    '0 FILE Floor  1',
    ref('bl_1234.dat', 71),
    ref('3001.dat', 72),
    '0 NOFILE',
  ].join('\n')
  assert.deepEqual(parseLDraw(file), [
    { part: 'bl_1234', color: '71', qty: 1 },
    { part: '3001', color: '72', qty: 1 },
  ])
})

test('missing models, duplicate names and cycles fail even if another branch is valid', () => {
  const start = `0 FILE root.ldr\n${ref('3001.dat')}\n`
  assert.throws(() => parseLDraw(start + ref('unknown.ldr')), /line 3 .*unknown\.ldr/)
  assert.throws(() => parseLDraw(start + '0 FILE ROOT.LDR'), /Duplicate section/)
  assert.throws(() => parseLDraw(start + ref('root.ldr')), /cycle/)
  assert.throws(
    () =>
      parseLDraw(
        start + [ref('left'), '0 FILE left', ref('right'), '0 FILE right', ref('left')].join('\n'),
      ),
    /cycle/,
  )
  assert.throws(() => parseLDraw(start + ref('empty') + '\n0 FILE empty\n0 STEP'), /Empty model/)
  assert.throws(() => parseLDraw('0 Title'), /Empty model/)
})

test('rejects uncertain counts, malformed records and unsupported color semantics', () => {
  const valid = ref('3001.dat')
  for (const [invalid, reason] of [
    ['1 4 0 0 0 3001.dat', /type 1/],
    [ref('3001.dat').replace('0 0 0', 'NaN 0 0'), /finite number/],
    [ref('3001.dat').replace('0 0 0', '1e999 0 0'), /finite number/],
    [ref('3001.dat', -1), /decimal/],
    [ref('3001.dat', 24), /Edge color/],
    [ref('3001.dat', '0x2FFFFFF'), /RGB/],
    [ref('3001.dat', 16), /parent color/],
    [ref('../3001.dat'), /local part/],
    [ref('s\\3001s01.dat'), /Cannot resolve/],
    [ref('stud.dat'), /Cannot resolve/],
    [ref('1-4cyli.dat'), /Cannot resolve/],
    ['0 !LDRAW_ORG Unofficial_Part', /Custom part/],
    ['0 Unofficial Part', /Custom part/],
    ['0 !LDRAW_ORG 48_Primitive', /Custom part/],
    ['0 SYNTH BEGIN FLEX', /custom geometry/],
    ['0 !COLOUR Sample CODE 1', /colors/],
    ['0 !LPUB PLI BEGIN IGN', /inventory/],
    ['0 CustomBrick 3001.dat', /custom geometry/],
    ['0 !: ' + valid, /geometry/],
    ['3 4 0 0 0 1 0 0 0 1 0', /Raw geometry/],
    ['6 4', /type 1/],
  ] as const) {
    assert.throws(() => parseLDraw(`${valid}\n${invalid}`), reason, invalid)
  }
})

test('embedded part definitions and misplaced model lines are never silently counted or dropped', () => {
  const model = '0 FILE root.ldr\n' + ref('3001.dat')
  assert.throws(() => parseLDraw(model + '\n0 FILE 3001.dat\n' + ref('3024.dat')), /Embedded part/)
  assert.throws(
    () => parseLDraw(model + '\n0 FILE parts/3001.dat\n' + ref('3024.dat')),
    /Embedded part/,
  )
  assert.throws(() => parseLDraw(ref('3024.dat') + '\n' + model), /inside a FILE/)
  assert.throws(() => parseLDraw(model + '\n0 NOFILE\n' + ref('3024.dat')), /inside a FILE/)
  assert.throws(
    () => parseLDraw(model + '\n0 !DATA image.png\n' + ref('3024.dat')),
    /embedded data/,
  )
  assert.throws(() => parseLDraw(model + '\n0 FILE'), /name/)
})

function chain(depth: number, copies: number): string {
  const lines = []
  for (let i = 0; i < depth; i++) {
    lines.push('0 FILE unit' + i)
    for (let j = 0; j < copies; j++) lines.push(ref('unit' + (i + 1), i === 0 ? 14 : 16))
  }
  lines.push('0 FILE unit' + depth, ref('3001.dat', 16))
  return lines.join('\n')
}

test('deep chains work without recursion, repeated branches aggregate and overflow is reported', () => {
  assert.deepEqual(parseLDraw(chain(12000, 1)), [{ part: '3001', color: '14', qty: 1 }])
  assert.deepEqual(parseLDraw(chain(45, 2)), [{ part: '3001', color: '14', qty: 2 ** 45 }])
  assert.throws(() => parseLDraw(chain(53, 2)), /exact integer precision/)
})
