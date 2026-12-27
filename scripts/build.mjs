import { build } from 'esbuild'
import {
  ZipReader,
  ZipWriter,
  Uint8ArrayReader,
  Uint8ArrayWriter,
} from '@zip.js/zip.js/lib/zip-core-native.js'
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { gzipSync } from 'node:zlib'
import { createRequire } from 'node:module'

const read = (file) => readFileSync(file, 'utf8').replace(/\r\n/g, '\n')
const binary = (file) => readFileSync(file).toString('base64')
const json = (object) => JSON.stringify(object).replaceAll('<', '\\u003c')
const logo = binary('assets/mark.svg')
const require = createRequire(import.meta.url)

async function bundle(entry) {
  const script = await build({
    entryPoints: [entry],
    bundle: true,
    write: false,
    minify: true,
    target: 'es2022',
    legalComments: 'none',
    format: 'iife',
    platform: 'browser',
    external: ['node:*'],
    define: { 'import.meta.url': 'globalThis.location.href', 'globalThis.process': 'undefined' },
    treeShaking: true,
    charset: 'utf8',
    logLevel: 'error',
  })
  return script.outputFiles[0].text.replace(/<\/script/gi, '<\\/script')
}

const [app, worker, inspector, css, connected] = await Promise.all([
  bundle('src/ui/main.tsx'),
  bundle('src/worker.ts'),
  bundle('src/inspection.ts'),
  bundle('src/ui/style.css'),
  bundle('src/ui/connected.css'),
])
const licenses = ['BrickOptimizer\n\n' + read('LICENSE')]
for (const name of [
  'highs',
  'preact',
  'saxes',
  'xmlchars',
  'papaparse',
  '@zip.js/zip.js',
  'lucide-preact',
  '@fontsource-variable/dm-sans',
]) {
  const root = 'node_modules/' + name + '/'
  const version = JSON.parse(read(root + 'package.json')).version
  const path = name === 'saxes' ? 'docs/licenses/saxes-' + version + '.txt' : root + 'LICENSE'
  licenses.push(name + ' ' + version + '\n\n' + read(path))
}
const art = { mark: 'data:image/svg+xml;base64,' + logo }
for (const slug of ['harbor-light', '560523', '89520', '74123']) {
  art[slug] = 'data:image/webp;base64,' + binary('assets/' + slug + '.webp')
}
const theme =
  "try{const t=localStorage.getItem('brickoptimizer.theme');if(t==='light'||t==='dark')document.documentElement.dataset.theme=t}catch{}"
const values = {
  THEME: theme,
  THEMEHASH: createHash('sha256').update(theme).digest('base64'),
  APP: app,
  ICON: logo,
  WORKER: worker,
  INSPECTOR: inspector,
  CSS: css + connected,
  HASH: createHash('sha256').update(app).digest('base64'),
  FONT: binary('node_modules/@fontsource-variable/dm-sans/files/dm-sans-latin-wght-normal.woff2'),
  NOTICES: json(licenses),
  DEMO: json(JSON.parse(read('examples/demo.json'))),
  ART: json(art),
  WASM: gzipSync(readFileSync(require.resolve('highs/runtime')), { level: 9 }).toString('base64'),
}
const html = read('src/index.html').replace(/\{\{([A-Z]+)\}\}/g, (_, key) => {
  if (!Object.hasOwn(values, key)) throw new Error('Unrecognized template key ' + key)
  return values[key]
})
mkdirSync('dist', { recursive: true })
const name = 'BrickOptimizer.html'
writeFileSync('dist/' + name, html)
// The starter archive has an explicit allowlist. Never glob a user's projects.
const serverName = 'BrickOptimizer.server.cjs'
const launcherName = 'BrickOptimizer.cmd'
const server = await build({
  entryPoints: ['src/live/start.ts'],
  bundle: true,
  platform: 'node',
  target: 'node24',
  format: 'cjs',
  write: false,
  legalComments: 'inline',
  charset: 'utf8',
  logLevel: 'error',
})
const launcher = Buffer.from(read(launcherName).replaceAll('\n', '\r\n'))
const companion = Buffer.from(server.outputFiles[0].contents)
writeFileSync('dist/' + serverName, companion)
writeFileSync('dist/' + launcherName, launcher)
const pack = new Map([
  [name, Buffer.from(html)],
  [serverName, companion],
  [launcherName, launcher],
])
pack.set('NOTICES.txt', Buffer.from(licenses.join('\n\n')))
for (const path of [
  'START-HERE.md',
  'LICENSE',
  'examples/demo.json',
  'examples/harbor-light.ldr',
  'examples/560523.ldr',
  'examples/89520.ldr',
  'examples/74123.ldr',
  'examples/target.csv',
  'examples/owned.csv',
  'examples/set-prices.csv',
  'examples/loose.csv',
  'examples/offers.csv',
]) {
  pack.set(path, Buffer.from(read(path)))
}
const archive = new ZipWriter(new Uint8ArrayWriter(), {
  useWebWorkers: false,
  level: 6,
  extendedTimestamp: false,
  lastModDate: new Date(2026, 0, 1, 0, 0, 0),
  dataDescriptor: false,
})
for (const [file, data] of pack) await archive.add(file, new Uint8ArrayReader(data))
const zip = await archive.close()
const verify = new ZipReader(new Uint8ArrayReader(zip), { useWebWorkers: false })
try {
  const entries = await verify.getEntries()
  assert.deepEqual(
    entries.map((e) => e.filename),
    [...pack.keys()],
  )
  for (const entry of entries) {
    const value = await entry.getData(new Uint8ArrayWriter(), { checkSignature: true })
    assert.ok(
      pack.get(entry.filename).equals(value),
      'Archive content mismatch for ' + entry.filename,
    )
  }
} finally {
  await verify.close()
}
const starter = 'BrickOptimizer-starter.zip'
writeFileSync('dist/' + starter, zip)
const manifest = [name, starter]
  .map((file) => {
    const data = readFileSync('dist/' + file)
    const hash = createHash('sha256').update(data).digest('hex')
    console.log('Built dist/' + file + ' · ' + data.length.toLocaleString('en-US') + ' bytes')
    return hash + '  ' + file + '\n'
  })
  .join('')
writeFileSync('dist/SHA256SUMS', manifest)
console.log(manifest.trim())
