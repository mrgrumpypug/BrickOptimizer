import { openAsBlob } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { basename, extname } from 'node:path'
import { parseArgs } from 'node:util'
import init from 'highs'
import { normalizeSet } from './core/lookup.ts'
import { pack } from './core/workspace.ts'
import { reader } from './live/remote.ts'
import { search } from './live/search.ts'
import {
  catalogs,
  currencies,
  defaults,
  validateProject,
  money,
  numberField,
} from './core/project.ts'
import type { Catalog, Currency, Project } from './core/project.ts'
import { compare } from './core/plan.ts'
import { matchDonors } from './formats/donors.ts'
import { matchCatalog } from './formats/catalog.ts'
import { importBill, decode } from './formats/import.ts'
import { billCSV, parseOffers } from './formats/tables.ts'
import { wantedXML } from './formats/wanted.ts'
import { allocationCSV, buildBill, looseCSV, purchaseCSV, remainingBill } from './formats/report.ts'

const help = [
  'BrickOptimizer · local sourcing planner',
  '',
  'node src/cli.ts examples/demo.json',
  'node src/cli.ts --set 75192 --delivery home --rebuild --format orders',
  'node src/cli.ts target.csv --owned owned.csv --offers offers.csv --currency EUR',
  'node src/cli.ts design.io --inventory-only --format remaining',
  '',
  'Input       Project JSON or target CSV, TSV, Wanted List XML, LDR, MPD or readable IO',
  '--set       Public catalog number. Uses Czech pricing and delivery unless --inventory-only.',
  '--delivery  home (default) or pickup, only with --set',
  '--version   Inventory version with --set (default newest)',
  '--rebuild   Exclude the complete original set from a catalog lookup',
  '--new-only  Exclude used and unspecified condition',
  '--budget    Maximum delivered spend in decimal currency, or unlimited',
  '--catalog   custom, ldraw, bricklink or rebrickable for generic CSV input',
  '--currency  Two-decimal currency for a new project (default EUR)',
  '--owned     A matching parts list to use as the collection',
  '--offers    A price list CSV to use instead of any saved offers',
  '--set-prices  Set quote CSV paired with one of the following sources',
  '--donor       A donor BOM named in the file column. Repeat for each file.',
  '--inventories and --inventory-parts  Rebrickable bulk CSV or CSV.gz files',
  '--exclude   Disable a channel, repeat for more than one',
  '--flex      Allow alternate colors for hidden quantities',
  '--strict    Require exact colors',
  '--inventory-only, --no-sets, --no-loose, --no-owned',
  '--format    json (default), project, snapshot, orders, allocation, build, remaining, missing, unavailable, loose, xml',
  '',
  'Only JSON and project output retain every input or plan field. CSV amounts use decimal currency.',
  'Remaining includes loose purchases and missing pieces. XML requires BrickLink IDs.',
].join('\n')

async function run() {
  const { positionals, values: v } = parseArgs({
    options: {
      set: { type: 'string' },
      delivery: { type: 'string' },
      version: { type: 'string' },
      budget: { type: 'string' },
      rebuild: { type: 'boolean' },
      'new-only': { type: 'boolean' },
      catalog: { type: 'string' },
      currency: { type: 'string' },
      owned: { type: 'string' },
      offers: { type: 'string' },
      donor: { type: 'string', multiple: true },
      'set-prices': { type: 'string' },
      inventories: { type: 'string' },
      'inventory-parts': { type: 'string' },
      exclude: { type: 'string', multiple: true },
      format: { type: 'string', default: 'json' },
      flex: { type: 'boolean' },
      strict: { type: 'boolean' },
      'inventory-only': { type: 'boolean' },
      'no-sets': { type: 'boolean' },
      'no-loose': { type: 'boolean' },
      'no-owned': { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
    },
    allowPositionals: true,
  })
  if (v.help) {
    console.log(help)
    return
  }
  if (positionals.length !== (v.set === undefined ? 1 : 0)) throw new Error(help)
  if (v.set === undefined && (v.version !== undefined || v.delivery !== undefined))
    throw new Error('Use --delivery and --version with --set.')
  const [file] = positionals
  let project: Project
  if (v.set !== undefined) {
    if (v.catalog || v.currency) throw new Error('Set search uses Rebrickable and CZK.')
    const delivery = v.delivery ?? 'home'
    if (delivery !== 'home' && delivery !== 'pickup') throw new Error('Choose home or pickup.')
    const controller = new AbortController()
    try {
      project = await search(
        {
          set: normalizeSet(v.set),
          delivery: v['inventory-only'] ? 'inventory' : delivery,
          version:
            v.version === undefined ? undefined : numberField(v.version, 'inventory version', 1),
        },
        reader('dist/.brick-cache', controller.signal),
        controller.signal,
        (msg) => console.error(msg),
      )
      for (const warn of project.lookup!.warnings) console.error(warn)
      if (project.settings.budget !== undefined && v.budget === undefined)
        console.error(
          'Using the complete-set price as the spending limit. Use --budget unlimited to remove it.',
        )
    } finally {
      controller.abort()
    }
  } else if (extname(file).toLowerCase() === '.json') {
    const buffer = await readFile(file)
    if (v.catalog || v.currency)
      throw new Error('Project files already declare their own currency and catalog.')
    project = validateProject(JSON.parse(buffer.toString('utf8').replace(/^\uFEFF/, '')))
  } else {
    const fallback = (v.catalog || 'custom') as Catalog
    const currency = (v.currency || 'EUR') as Currency
    if (!catalogs.includes(fallback) || !currencies.includes(currency))
      throw new Error('Unsupported catalog or currency.')
    const bill = await importBill(file, await readFile(file), fallback)
    if (v.catalog && bill.catalog !== fallback)
      throw new Error('The target file uses ' + bill.catalog + ' IDs.')
    bill.notes.forEach((x) => console.error(x))
    project = validateProject({
      version: 1,
      name: basename(file, extname(file)),
      currency,
      catalog: bill.catalog,
      target: bill.rows,
      model: bill.model,
      owned: bill.filled || [],
      offers: [],
      settings: defaults(),
    })
  }
  if (v.owned) {
    const bill = await importBill(v.owned, await readFile(v.owned), project.catalog)
    if (bill.catalog !== project.catalog)
      throw new Error('The collection uses a different catalog.')
    if (project.owned.length)
      console.error('Using the supplied collection in place of saved or filled stock.')
    bill.notes.forEach((x) => console.error(x))
    project.owned = bill.rows.map(({ part, color, qty }) => ({ part, color, qty }))
  }
  if (v.offers)
    project.offers = parseOffers(
      decode(await readFile(v.offers)),
      project.catalog,
      project.currency,
    )
  const sheet = v['set-prices']
  const parts = v['inventory-parts']
  if (sheet || v.donor || v.inventories || parts) {
    if (!sheet) throw new Error('Provide --set-prices for the donor offers.')
    const text = decode(await readFile(sheet))
    if (v.donor) {
      if (v.inventories || parts)
        throw new Error('Choose individual donor files or a bulk catalog for this price sheet.')
      const sources = v.donor.map((file) => ({
        name: basename(file),
        arrayBuffer: async () => (await openAsBlob(file)).arrayBuffer(),
      }))
      const quotes = await matchDonors(sources, text, project.catalog, project.currency)
      project.offers = project.offers.concat(quotes)
    } else {
      if (!v.inventories || !parts)
        throw new Error('Provide --donor files or both --inventories and --inventory-parts.')
      if (project.catalog !== 'rebrickable')
        throw new Error('Bulk inventories require a Rebrickable target.')
      const quotes = await matchCatalog(
        await openAsBlob(v.inventories),
        await openAsBlob(parts),
        text,
        project.currency,
      )
      project.offers = project.offers.concat(quotes)
    }
  }
  if (v.flex && v.strict) throw new Error('Choose either --strict or --flex.')
  const s = project.settings
  if (v.rebuild) {
    if (!project.lookup) throw new Error('Use --rebuild with --set or a saved lookup.')
    s.includeOriginal = false
  }
  if (v['new-only']) s.newOnly = true
  if (v.budget === 'unlimited') delete s.budget
  else if (v.budget !== undefined) s.budget = money(v.budget)
  if (v.flex || v.strict) s.allowHiddenColors = !!v.flex
  if (v['inventory-only']) s.inventoryOnly = true
  if (v['no-sets']) s.useSets = false
  if (v['no-loose']) s.useLoose = false
  if (v['no-owned']) s.useOwned = false
  for (const name of v.exclude || []) {
    if (!project.offers.some((o) => o.channel === name))
      throw new Error('Unknown channel “' + name + '”.')
    s.disabledChannels.push(name)
  }
  project = validateProject(project)
  if (v.format === 'project') return console.log(JSON.stringify(project, null, 2))
  if (v.format === 'snapshot') {
    const html = await readFile(new URL('../dist/BrickOptimizer.html', import.meta.url), 'utf8')
    const data = JSON.stringify(pack(project)).replaceAll('<', '\\u003c')
    const marker = '<div id="app"></div>'
    if (!html.includes(marker)) throw new Error('Rebuild the offline application before exporting.')
    return process.stdout.write(
      html.replace(
        marker,
        () => marker + '<script type="application/json" id="snapshot">' + data + '</script>',
      ),
    )
  }
  const result = compare(await init(), project)
  const p = result.plan
  if (p.missing)
    console.error(
      'Partial plan. ' + p.missing + ' of ' + p.required + ' pieces are missing and unpriced.',
    )
  switch (v.format) {
    case 'json':
      return console.log(JSON.stringify(result, null, 2))
    case 'orders':
      return process.stdout.write(purchaseCSV(project, p))
    case 'allocation':
      return process.stdout.write(allocationCSV(project, p))
    case 'build':
      return process.stdout.write(billCSV(buildBill(project, p), project.catalog))
    case 'remaining':
      return process.stdout.write(billCSV(remainingBill(project, p), project.catalog))
    case 'missing':
      return process.stdout.write(billCSV(p.shortfall, project.catalog))
    case 'unavailable':
      if (!p.stockShortfall)
        throw new Error('Use --strict for an exact list of unavailable colors.')
      return process.stdout.write(billCSV(p.stockShortfall, project.catalog))
    case 'loose':
      return process.stdout.write(looseCSV(project, p))
    case 'xml':
      return process.stdout.write(wantedXML(remainingBill(project, p), project.catalog))
    default:
      throw new Error('Unknown format. See --help for choices.')
  }
}

run().catch((e) => {
  console.error(e instanceof Error ? e.message : e)
  process.exitCode = 1
})
