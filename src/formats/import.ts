import {
  ZipReader,
  Uint8ArrayReader,
  Uint8ArrayWriter,
} from '@zip.js/zip.js/lib/zip-core-native.js'
import type { Catalog } from '../core/project.ts'
import { readAssembly, modelText } from './ldraw.ts'
import { parseBill } from './tables.ts'
import type { Bill } from './tables.ts'
import { parseWanted } from './wanted.ts'

export function decode(bytes: Uint8Array) {
  const encoding =
    bytes[0] === 255 && bytes[1] === 254
      ? 'utf-16le'
      : bytes[0] === 254 && bytes[1] === 255
        ? 'utf-16be'
        : 'utf-8'
  try {
    return new TextDecoder(encoding, { fatal: true }).decode(bytes)
  } catch {
    throw new Error('Save the text file as UTF-8 before importing.')
  }
}

export async function readStudio(bytes: Uint8Array): Promise<string> {
  const archive = new ZipReader(new Uint8ArrayReader(bytes), { useWebWorkers: false })
  try {
    const entries = (await archive.getEntries()).filter(
      (entry) => entry.filename.toLowerCase() === 'model.ldr',
    )
    const entry = entries[0]
    if (entries.length !== 1 || entry.directory) throw new Error('Expected one root model.ldr.')
    if (entry.encrypted) throw new Error('This Studio model is encrypted.')
    const model = await entry.getData(new Uint8ArrayWriter(), { checkSignature: true })
    if (model.byteLength !== entry.uncompressedSize) throw new Error('Incomplete model.ldr.')
    return decode(model)
  } catch (e) {
    throw new Error(
      (e instanceof Error ? e.message : 'Unreadable Studio file.') +
        ' In Studio, use File → Export As → Parts List or LDraw.',
    )
  } finally {
    await archive.close()
  }
}

export async function importBill(
  filename: string,
  data: Uint8Array | string,
  fallback: Catalog = 'custom',
): Promise<Bill> {
  const ext = filename.toLowerCase().split('.').pop()
  let text: string
  if (ext === 'io') {
    if (typeof data === 'string') throw new Error('Select an .io file from disk.')
    text = await readStudio(data)
  } else text = typeof data === 'string' ? data : decode(data)
  if (ext === 'io' || ext === 'ldr' || ext === 'mpd' || (!filename && /^\s*0\s/.test(text))) {
    const doc = readAssembly(text)
    return {
      catalog: 'ldraw',
      rows: doc.rows,
      model: modelText(doc),
      notes: [
        'Keep part numbers and colors in the LDraw catalog. Review any custom or assembled parts.',
      ],
    }
  }
  if (ext === 'xml' || text.trimStart().startsWith('<')) return parseWanted(text)
  return parseBill(text, fallback)
}
