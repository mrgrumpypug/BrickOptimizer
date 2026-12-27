type Row = { part: string; color: string; qty: number }
type Reference = { line: number; color: string; step: number; transform: number[] } & (
  { child: Section } | { part: string }
)
type Section = {
  name: string
  start: number
  end: number
  references: Reference[]
  parents: number
  copies: Map<string, number>
}

function fail(line: number, message: string): never {
  throw new Error(`LDraw line ${line} — ${message}`)
}

function filename(raw: string, line: number): string {
  const name = raw
    .trim()
    .toLowerCase()
    .replaceAll('\\', '/')
    .replace(/^(?:\.\/)+/, '')
  if (!name || name.includes('\0') || /(^|\/)\.\.?(\/|$)|^\/|^[a-z]:|\/$/.test(name)) {
    fail(line, 'Use a local part ID or a named submodel inside this file.')
  }
  // An embedded definition can shadow the same library part referenced by its bare ID.
  return name.endsWith('.dat') ? name.replace(/^(?:ldraw\/)?parts\//, '') : name
}

const block = /^0[ \t]+(FILE|!DATA|NOFILE)(?:[ \t]+(.*))?$/i

// Keep line ranges so only the main model and its dependencies are interpreted.
function indexSections(lines: string[]): Map<string, Section> {
  const sections = new Map<string, Section>()
  const data = new Set<string>()
  let inData = false
  function start(name: string, offset: number): Section {
    const section = {
      name,
      start: offset,
      end: lines.length,
      references: [],
      parents: 0,
      copies: new Map<string, number>(),
    }
    sections.set(name, section)
    return section
  }
  const multipart = lines.some((line) => /^0[ \t]+(?:FILE|!DATA)(?:[ \t]|$)/i.test(line))
  let current = multipart ? undefined : start('', 0)

  for (const [index, line] of lines.entries()) {
    if (!line) continue
    const header = block.exec(line)
    if (!header) {
      if (inData && !/^0[ \t]+!:[ \t]/.test(line))
        fail(index + 1, 'Expected an embedded data line.')
      if (!current && /^[1-5](?:[ \t]|$)/.test(line)) {
        fail(index + 1, 'Move this model line inside a FILE section.')
      }
      continue
    }

    if (current) current.end = index
    current = undefined
    const marker = header[1]!.toUpperCase()
    inData = marker === '!DATA'
    if (marker === 'NOFILE') {
      if (header[2]) fail(index + 1, 'NOFILE takes no arguments.')
      continue
    }
    if (!header[2]) fail(index + 1, `Give this ${marker} section a name.`)
    const name = filename(header[2], index + 1)
    if (sections.has(name) || data.has(name)) fail(index + 1, `Duplicate section “${name}”.`)
    if (inData) {
      if (!sections.size)
        fail(index + 1, 'Start the document with a FILE model before embedded data.')
      if (name.endsWith('.dat')) fail(index + 1, 'A data block cannot define a purchasable part.')
      data.add(name)
    } else {
      current = start(name, index + 1)
    }
  }
  return sections
}

const numeric = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i
const partFile = /^((?:bl_|[utxs])?\d[a-z0-9_]*(?:-f\d+)?)\.dat$/

function checkMetadata(text: string, line: number) {
  const meta = text
    .slice(1)
    .trim()
    .replace(/[ \t]+/g, ' ')
  if (
    /^(?:!?LDRAW_ORG (?:Unofficial_)?|Official LCAD |Un-?official )(?:part|sub-?part|element|alias|shortcut|(?:\S+[ _])?primitive)\b/i.test(
      meta,
    )
  ) {
    fail(line, 'Custom part definitions need a separate parts list.')
  }
  if (/^FlexibleBrickControlPointUnitLength -1$/i.test(meta)) return
  if (
    /^(?:CLEAR|GHOST|!COLOU?R|!TEXMAP|!:|!?SYNTH|!?LPUB (?:PLI|BOM|PART|REMOVE|GROUP REMOVE|BUILD_MOD)|!LDCAD SYNTH\w*|!LEOCAD PIECE HIDDEN)(?: |$)/i.test(
      meta,
    ) ||
    /^(?:CustomBrick|FlexibleBrickControlPointUnitLength|FlexibleBrickLockedControlPoint) /i.test(
      meta,
    )
  ) {
    fail(
      line,
      'This model uses custom geometry, colors or inventory rules. Export a reviewed parts list.',
    )
  }
}

function readReference(
  text: string,
  line: number,
  step: number,
  sections: Map<string, Section>,
): Reference {
  // The filename can contain spaces. Only the first 14 fields are tokens.
  const match = /^1[ \t]+((?:[^ \t]+[ \t]+){13})(.+)$/.exec(text)
  if (!match)
    fail(line, 'Expected a type 1 reference with color, 12 transform numbers and filename.')
  const [code, ...transform] = match[1]!.trim().split(/[ \t]+/)
  if (!code || !/^\d+$/.test(code) || !Number.isSafeInteger(Number(code)) || Number(code) === 24) {
    fail(line, 'Assign a decimal LDraw part color. Edge color 24 and RGB values cannot be ordered.')
  }
  if (transform.some((value) => !numeric.test(value) || !Number.isFinite(Number(value)))) {
    fail(line, 'Every transform value must be a finite number.')
  }
  const color = String(Number(code))
  const name = filename(match[2]!, line)
  const child = sections.get(name)
  const data = { color, line, step, transform: transform.map(Number) }
  if (child) return { child, ...data }
  const part = partFile.exec(name)?.[1]
  if (!part) {
    fail(
      line,
      `Cannot resolve “${name}”. Embed the submodel with FILE or supply a numbered .dat part.`,
    )
  }
  return { part, ...data }
}

function add(a: number, b: number, line: number): number {
  if (!Number.isSafeInteger(a + b))
    fail(line, 'The expanded quantity exceeds exact integer precision.')
  return a + b
}

export interface Assembly {
  rows: Row[]
  root: Section
  sections: Section[]
}

/** Parse once per reachable section. Keep transforms and step boundaries for optional inspection. */
export function readAssembly(text: string): Assembly {
  const lines = text.split(/\r\n?|\n/).map((line) => line.trim())
  const sections = indexSections(lines)
  const root = sections.values().next().value
  if (!root) fail(1, 'No model found.')
  const reachable = new Set([root])

  // Grow this set in discovery order. Each reachable section is parsed once.
  for (const model of reachable) {
    if (model.name.endsWith('.dat')) {
      fail(model.start, `Embedded part “${model.name}” needs a reviewed parts list.`)
    }
    let step = 1
    for (let i = model.start; i < model.end; ++i) {
      const line = lines[i]!
      if (!line) continue
      if (/^0(?:[ \t]|$)/.test(line)) {
        checkMetadata(line, i + 1)
        if (/^0\s+(?:STEP|ROTSTEP)(?:\s|$)/i.test(line) && model.references.at(-1)?.step === step)
          step++
        continue
      }
      if (/^[2-5](?:[ \t]|$)/.test(line)) fail(i + 1, 'Raw geometry needs a reviewed parts list.')
      const ref = readReference(line, i + 1, step, sections)
      model.references.push(ref)
      if ('child' in ref) {
        reachable.add(ref.child)
        ref.child.parents++
      }
    }
    if (!model.references.length)
      fail(model.start || 1, 'Empty model. Include at least one part reference.')
  }

  // Accumulate copies by inherited color, then expand once all parents have contributed.
  // An iterative topological walk also handles deep documents and exponential repetition.
  const rows = new Map<string, Row>()
  const ready: Section[] = root.parents ? [] : [root]
  root.copies.set('16', 1)
  let total = 0
  for (const model of ready) {
    let count = 0
    for (const qty of model.copies.values()) count = add(count, qty, model.start)
    for (const ref of model.references) {
      const variants = ref.color === '16' ? model.copies : ([[ref.color, count]] as const)
      for (const [color, qty] of variants) {
        if ('child' in ref) {
          const copies = ref.child.copies
          copies.set(color, add(copies.get(color) ?? 0, qty, ref.line))
        } else {
          if (color === '16')
            fail(ref.line, 'Color 16 has no parent color. Assign an explicit part color.')
          total = add(total, qty, ref.line)
          const key = `${ref.part}/${color}`
          const row = rows.get(key)
          if (row) row.qty += qty
          else rows.set(key, { part: ref.part, color, qty })
        }
      }
      if ('child' in ref && --ref.child.parents === 0) ready.push(ref.child)
    }
    model.copies.clear()
  }
  if (ready.length !== reachable.size) {
    for (const model of reachable) {
      if (model.parents) fail(model.start, `Resolve the submodel cycle affecting “${model.name}”.`)
    }
  }
  return { rows: [...rows.values()], root, sections: [...reachable] }
}

/** Count external .dat parts without expanding a tree of individual copies. */
export function parseLDraw(text: string): Row[] {
  return readAssembly(text).rows
}

/** Persist only the reachable graph with anonymous section names. Omit all
 * paths, comments, author names, archive metadata and embedded media. */
export function modelText(doc: Assembly) {
  const names = new Map(doc.sections.map((s, i) => [s, i ? 'unit-' + i + '.ldr' : 'main.ldr']))
  const lines: string[] = []
  for (const s of doc.sections) {
    lines.push('0 FILE ' + names.get(s))
    let step = 1
    for (const ref of s.references) {
      if (ref.step !== step) lines.push('0 STEP')
      step = ref.step
      const part = 'child' in ref ? names.get(ref.child) : ref.part + '.dat'
      lines.push(['1', ref.color, ...ref.transform, part].join(' '))
    }
  }
  return lines.join('\n') + '\n'
}
