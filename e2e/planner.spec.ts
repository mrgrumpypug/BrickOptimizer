import { test, expect } from '@playwright/test'
import type { Page, Locator } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import { gzipSync } from 'node:zlib'
import { ZipWriter, Uint8ArrayWriter, TextReader } from '@zip.js/zip.js/lib/zip-core-native.js'

const url = pathToFileURL(resolve('dist/BrickOptimizer.html')).href
const button = (page: Page | Locator, name: string | RegExp) =>
  page.getByRole('button', { name, exact: typeof name === 'string' })
const total = (page: Page) => page.locator('.cost > strong')
const dialog = (page: Page) => page.getByRole('dialog')
const errors = new WeakMap<Page, string[]>()
test.beforeEach(async ({ page }) => {
  const log: string[] = []
  errors.set(page, log)
  page.on('pageerror', (e) => log.push(e.message))
  page.on('request', (req) => {
    if (/^https?:/.test(req.url())) log.push(req.url())
  })
  page.on('console', (m) => {
    if (m.type() === 'error') log.push(m.text())
  })
  await page.goto(url)
  await expect(total(page)).toHaveText('€50.32')
})
test.afterEach(async ({ page }) => {
  expect(errors.get(page)).toEqual([])
})

async function capture(page: Page, locator: Locator) {
  const download = page.waitForEvent('download')
  await locator.click()
  return readFile(await (await download).path(), 'utf8')
}
async function paste(page: Page, kind: 'parts' | 'prices', text: string) {
  const modal = dialog(page)
  await button(modal, 'Paste ' + kind).click()
  await modal.getByLabel('Table with headings').fill(text)
  await expect(modal.locator('.notice.ok')).toBeVisible()
}
async function upload(page: Page, name: string, content: string | Buffer) {
  await dialog(page)
    .locator('input[type=file]')
    .setInputFiles({ name, buffer: Buffer.from(content), mimeType: 'application/octet-stream' })
}
async function openBill(page: Page, text: string) {
  await button(page, 'Import BOM').click()
  await paste(page, 'parts', text)
  await button(dialog(page), 'Open build').click()
  await expect(dialog(page)).not.toBeVisible()
}
async function width(page: Page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    ),
  ).toBeLessThanOrEqual(1)
}

test('percentage target rounds up, respects the spend limit and restores full coverage', async ({
  page,
}) => {
  const field = page.getByLabel('Target coverage')
  await expect(field).toHaveValue('100')
  await button(page, '90%').click()
  await expect(page.getByText('90% target met')).toBeVisible()
  await expect(page.getByText(/Aim for 257 of 285/)).toBeVisible()
  await expect(page.getByText(/Missing pieces may prevent assembly/)).toBeVisible()
  await page.getByLabel('Spending limit').fill('0')
  await button(page, 'Apply').click()
  await expect(page.getByText('90% target missed')).toBeVisible()
  await expect(page.getByText('No purchase fits the limit')).toBeVisible()
  await expect(total(page)).toHaveText('€0.00')
  await field.fill('105')
  await button(page, 'Apply').click()
  await expect(page.getByText(/Coverage percentage must be between/)).toBeVisible()
  await button(page, 'Remove limit').click()
  await button(page, '100%').click()
  await expect(page.getByText('All 285 pieces covered')).toBeVisible()
  await expect(total(page)).toHaveText('€50.32')
})

test('standalone example, channel controls, fees and hidden variants', async ({ page }) => {
  await expect(page.getByText('Save €82.35')).toBeVisible()
  await expect(page.getByText('All 285 pieces covered')).toBeVisible()
  for (const name of ['560523', '89520', '74123'])
    await expect(button(page, new RegExp(name))).toBeVisible()
  await button(page, /Coastal Cottage/).click()
  await expect(page.getByText(/155 of 156/)).toBeVisible()
  await button(page, /Loose parts/).click()
  await expect(
    page.locator('.purchase-block').filter({ hasText: 'Loose parts' }).getByText('Trans-blue (33)'),
  ).toBeVisible()
  await page.getByRole('switch', { name: 'Flexible hidden colors' }).click()
  await expect(total(page)).toHaveText('€41.56')
  await button(page, 'Color changes').click()
  await expect(page.getByText(/Only quantities marked hidden/)).toBeVisible()
  await page.getByRole('switch', { name: 'Flexible hidden colors' }).click()
  await expect(total(page)).toHaveText('€50.32')
  await page.getByRole('switch', { name: 'Donor sets' }).click()
  await expect(total(page)).toHaveText('€132.67')
  await page.getByRole('checkbox', { name: 'Marketplace' }).click()
  await expect(total(page)).not.toHaveText('€132.67')
  await page.getByRole('checkbox', { name: 'Pick a Brick' }).click()
  await expect(page.getByText('No applicable offers')).toBeVisible()
  await expect(page.getByText('27 of 285 pieces covered')).toBeVisible()
  await button(page, 'BOM only').click()
  await expect(page.getByText('Inventory coverage')).toBeVisible()
  await expect(
    page.getByRole('region', { name: 'Build summary' }).getByText('258 pieces still needed'),
  ).toBeVisible()
  await expect(page.getByText('Buying channels')).toHaveCount(0)
  await page.reload()
  await expect(page.getByText('Inventory coverage')).toBeVisible()
})

test('custom target, manual donor, individual listing, shipping change and undo', async ({
  page,
}) => {
  await openBill(page, 'part,color,qty,hidden\npier,navy,3,1\nmast,black,1,0')
  await expect(page.getByText('No applicable offers')).toBeVisible()
  await expect(page.getByText('Example', { exact: true })).toHaveCount(0)
  await button(page, 'Offers').click()
  await button(page, 'Add donor set').click()
  const modal = dialog(page)
  await paste(page, 'parts', 'part,color,qty\npier,navy,2\nmast,black,1')
  await modal.getByLabel('Set or listing ID').fill('kit-01')
  await modal.getByLabel('Set name').fill('Spare boat')
  await modal.getByLabel('Set price').fill('3.20')
  await modal.getByLabel('Seller').fill('Depot')
  await modal.getByLabel('Shipping').fill('1.50')
  await button(modal, 'Save donor set').click()
  await expect(modal).not.toBeVisible()
  await button(page, /Loose parts/).click()
  await button(page, 'Add loose part').click()
  await modal.getByLabel('Part ID').fill('pier')
  await modal.getByLabel('Color').fill('navy')
  await modal.getByLabel('Unit price').fill('0.45')
  await modal.getByLabel('Stock').fill('5')
  await modal.getByLabel('Seller').fill('Depot')
  await expect(modal.getByLabel('Shipping')).toHaveValue('1.50')
  await button(modal, 'Save loose part').click()
  await button(page, 'Planner').click()
  await expect(total(page)).toHaveText('€5.15')
  await button(page, 'Offers').click()
  await button(page, 'Edit offer kit-01').click()
  await expect(modal.locator('.notice.ok')).toBeVisible()
  await modal.getByLabel('Shipping').fill('2')
  await button(modal, 'Save donor set').click()
  await button(page, 'Planner').click()
  await expect(total(page)).toHaveText('€5.65')
  await button(page, 'Undo').click()
  await expect(total(page)).toHaveText('€5.15')
  await button(page, 'Offers').click()
  await button(page, 'Remove offer kit-01').click()
  await button(modal, 'Remove offer').click()
  await button(page, 'Planner').click()
  await expect(
    page.getByRole('region', { name: 'Build summary' }).getByText('Priced portion only'),
  ).toBeVisible()
  await expect(total(page)).toHaveText('€2.85')
})

test('CSV pricing, inventory import, exact quantities and portable project round trip', async ({
  page,
}) => {
  await button(page, 'Import BOM').click()
  const modal = dialog(page)
  await modal.locator('input[type=file]').setInputFiles('examples/target.csv')
  await expect(modal.locator('.notice.ok')).toContainText('285 pieces')
  await button(modal, 'Open build').click()
  await expect(page.getByText('No applicable offers')).toBeVisible()
  await expect(page.getByText('Example', { exact: true })).toHaveCount(0)
  await button(page, 'Inventory').click()
  await button(page, 'Import inventory').click()
  await modal.locator('input[type=file]').setInputFiles('examples/owned.csv')
  await button(modal, 'Import parts').click()
  await button(page, 'Offers').click()
  await button(page, 'Import prices').click()
  await modal.locator('input[type=file]').setInputFiles('examples/offers.csv')
  await button(modal, 'Import offers').click()
  await button(page, 'Planner').click()
  await expect(total(page)).toHaveText('€50.32')
  const saved = await capture(page, button(page, 'Save project'))
  expect(JSON.parse(saved).offers.length).toBe(116)
  await button(page, 'Export plan').click()
  const orders = await capture(page, button(modal, /Shopping list/))
  expect(orders).toContain('560523')
  expect(orders.match(/3\.49/g)?.length).toBe(1)
  const allocation = await capture(page, button(modal, /Part allocation/))
  expect(allocation).toContain('owned')
  const plan = JSON.parse(await capture(page, button(modal, /Detailed plan/)))
  expect(plan.total).toBe(5032)
  await button(modal, 'Done').click()
  await button(page, 'View BOM').click()
  await button(page, /Hidden parts/).click()
  await button(page, 'Edit 3005 color 33').click()
  await modal.getByLabel('Hidden quantity').fill('2')
  await button(modal, 'Save part').click()
  await expect(page.getByText('2 / 6')).toBeVisible()
  await button(page, 'Import BOM').click()
  await upload(page, 'project.brick.json', saved)
  await button(modal, 'Open build').click()
  await expect(total(page)).toHaveText('€50.32')
  await expect(page.getByText('4 pieces marked as hidden.', { exact: false })).toBeVisible()
})

test('readable .io, corrupt archive, XML filled inventory, invalid catalog and wanted export', async ({
  page,
}) => {
  const modal = dialog(page)
  await button(page, 'Import BOM').click()
  await upload(page, 'corrupt.io', 'corrupt')
  await expect(modal.getByRole('alert')).toContainText('Export As')
  await expect(button(modal, 'Open build')).toBeDisabled()
  const z = new ZipWriter(new Uint8ArrayWriter(), { useWebWorkers: false })
  await z.add(
    'model.ldr',
    new TextReader('0 FILE main.io\n1 0 0 0 0 1 0 0 0 1 0 0 0 1 3001.dat\n0 NOFILE'),
  )
  await upload(page, 'boat.io', Buffer.from(await z.close()))
  await expect(modal.locator('.notice.ok')).toContainText('LDraw')
  await button(modal, 'Open build').click()
  await expect(page.getByText('0 of 1 pieces covered')).toBeVisible()
  await openBill(
    page,
    '<INVENTORY><ITEM><ITEMTYPE>P</ITEMTYPE><ITEMID>3001</ITEMID><COLOR>11</COLOR><MINQTY>4</MINQTY><QTYFILLED>1</QTYFILLED></ITEM></INVENTORY>',
  )
  await expect(page.getByText('1 of 4 pieces covered')).toBeVisible()
  await button(page, 'Export plan').click()
  const xml = await capture(page, button(modal, /BrickLink Wanted/))
  expect(xml).toContain('<MINQTY>3</MINQTY>')
  await button(modal, 'Done').click()
  await button(page, 'Inventory').click()
  await button(page, 'Import inventory').click()
  await upload(page, 'other.csv', 'part_num,color_id,quantity\n3001,0,3')
  await expect(modal.getByRole('alert')).toContainText('Rebrickable')
  await button(modal, 'Cancel').click()
  await button(page, 'Planner').click()
  await expect(page.getByText('1 of 4 pieces covered')).toBeVisible()
})

test('multiple donor files, price template, missing quotes and reusing a complete bill', async ({
  page,
}) => {
  await openBill(page, 'part,color,qty\nboard,black,8\nwindow,blue,3')
  await button(page, 'Offers').click()
  await button(page, 'Import multiple donor sets').click()
  const modal = dialog(page)
  const files = modal.getByLabel(/Donor files/)
  await files.setInputFiles([
    { name: 'one.csv', mimeType: 'text/csv', buffer: Buffer.from('part,color,qty\nboard,black,4') },
    { name: 'two.csv', mimeType: 'text/csv', buffer: Buffer.from('part,color,qty\nwindow,blue,3') },
  ])
  const area = modal.locator('textarea')
  await expect(area).toHaveValue(/one.csv/)
  expect(await capture(page, button(modal, 'Price template'))).toContain('two.csv')
  await button(modal, 'Add donor offers').click()
  await expect(modal.getByRole('alert')).toContainText('nonnegative')
  await area.fill(
    'file,id,set_num,seller,stock,price,shipping\none.csv,A,007,Depot,2,1.20,0\none.csv,B,007,Store,4,0.70,2\ntwo.csv,C,009,Depot,1,1.25,0',
  )
  await button(modal, 'Add donor offers').click()
  await expect(total(page)).toHaveText('€3.65')
  await expect(button(page, /Set #007 · A/)).toBeVisible()
  await expect(page.getByText('All 11 pieces covered')).toBeVisible()
})

test('bulk Rebrickable join, version and spare exclusion', async ({ page }) => {
  await openBill(page, 'part_num,color_id,quantity\n3001,0,3')
  await button(page, 'Offers').click()
  await button(page, /Match donor prices/).click()
  const files = dialog(page).locator('input[type=file]')
  for (const [i, text] of [
    'id,set_num,version\n5,kit-1,1\n6,kit-1,2',
    'inventory_id,part_num,color_id,quantity,is_spare\n5,3001,0,8,f\n6,3001,0,2,f\n6,3001,0,5,t',
    'set_num,version,id,name,stock,price\nkit-1,2,quote-A,Harbor,2,1.30\nkit-1,2,quote-B,Harbor,4,1.50',
  ].entries())
    await files.nth(i).setInputFiles({
      name: i === 2 ? 'list.csv' : 'catalog.csv.gz',
      mimeType: 'application/octet-stream',
      buffer: i === 2 ? Buffer.from(text) : gzipSync(text),
    })
  await button(dialog(page), 'Add matched offers').click()
  await expect(dialog(page)).not.toBeVisible()
  await button(page, 'Planner').click()
  await expect(total(page)).toHaveText('€2.60')
  await expect(button(page, /Set #kit-1 · v2 · quote-A/)).toBeVisible()
  await button(page, 'Export plan').click()
  expect(await capture(page, button(dialog(page), /Shopping list/))).toContain(
    'quote-A,kit-1,2,Harbor',
  )
  await button(dialog(page), 'Done').click()
  await expect(page.getByText('All 3 pieces covered')).toBeVisible()
})

test('supports small screens and accessible controls', async ({ page }) => {
  for (const w of [320, 375, 390, 430, 560, 640, 760, 768, 820, 872, 1024, 1280, 1440]) {
    await page.setViewportSize({ width: w, height: 820 })
    await width(page)
  }
  await page.setViewportSize({ width: 390, height: 844 })
  await button(page, /Plan settings/).click()
  await page.getByRole('switch', { name: 'Flexible hidden colors' }).click()
  await expect(total(page)).toHaveText('€41.56')
  await button(page, 'Offers').click()
  await width(page)
  const checkTable = async () =>
    expect(
      await page
        .locator('.data-table')
        .evaluate((t) => t.scrollWidth - t.parentElement!.clientWidth),
    ).toBeLessThanOrEqual(1)
  await checkTable()
  await button(page, /Loose parts/).click()
  await checkTable()
  await button(page, 'Inventory').click()
  await checkTable()
  await button(page, 'Planner').click()
  await button(page, 'View BOM').click()
  await checkTable()
  await button(page, 'Offers').click()
  await button(page, 'Import prices').click()
  await paste(page, 'prices', 'part,color,price,stock\n3001,0,0.12,2')
  await width(page)
  await page.keyboard.press('Escape')
  await expect(dialog(page)).not.toBeVisible()
})

test('3D step review, enclosed candidates, original MPD export and reimport', async ({ page }) => {
  const modal = dialog(page)
  await button(page, 'View 3D').click()
  const canvas = modal.locator('canvas')
  await expect(canvas).toBeVisible()
  await expect(modal.getByText('Step 33 of 33')).toBeVisible()
  await expect(modal.getByText(/Review 20 surrounded pieces/)).toBeVisible()
  await expect(modal.getByRole('alert')).toHaveCount(0)
  const saved = await capture(page, button(modal, /Original placements/))
  expect(saved).toContain('0 FILE main.ldr')
  expect(saved).not.toContain('Author')
  expect(saved.split('\n').filter((x) => x.startsWith('1 '))).toHaveLength(285)
  const frames = () =>
    page.evaluate(
      () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    )
  await frames()
  const still = await canvas.screenshot()
  await canvas.press('ArrowRight')
  await frames()
  expect((await canvas.screenshot()).equals(still)).toBe(false)
  await button(modal, 'Reset camera').click()
  await button(modal, 'Locate 3005 color 33').click()
  await expect(button(modal, 'Show full model')).toBeVisible()
  await frames()
  expect((await canvas.screenshot()).equals(still)).toBe(false)
  await modal.getByLabel('Model step').press('Home')
  await expect(modal.getByText('12 pieces shown')).toBeVisible()
  await button(modal, 'Done').click()
  await button(page, 'Import BOM').click()
  await upload(page, 'model.mpd', saved)
  await expect(modal.locator('.notice.ok')).toContainText('285 pieces')
  await button(modal, 'Open build').click()
  await expect(page.getByText('No applicable offers')).toBeVisible()
  await expect(page.getByRole('switch', { name: 'Flexible hidden colors' })).toBeDisabled()
  await button(page, 'View 3D').click()
  await modal.getByLabel('Mark 4 of 3005 color 33 as hidden').check()
  await button(modal, 'Mark 4 more hidden').click()
  await expect(page.getByRole('switch', { name: 'Flexible hidden colors' })).toBeEnabled()
  await expect(page.getByRole('switch', { name: 'Flexible hidden colors' })).not.toBeChecked()
  await page.reload()
  await expect(button(page, 'View 3D')).toBeVisible()
  await button(page, 'View BOM').click()
  await button(page, 'Edit 3005 color 33').click()
  await modal.getByLabel('Quantity', { exact: true }).fill('8')
  await button(modal, 'Save part').click()
  await button(page, 'Planner').click()
  await expect(page.getByText('0 of 287 pieces covered')).toBeVisible()
  await expect(button(page, 'View 3D')).toHaveCount(0)
})

test('walkthrough reproduces both totals using only the starter files', async ({ page }) => {
  const modal = dialog(page)
  const open = async (name: string) =>
    modal.locator('input[type=file]').setInputFiles('examples/' + name)
  await button(page, 'Import BOM').click()
  await open('harbor-light.ldr')
  await button(modal, 'Open build').click()
  await expect(page.getByText('No applicable offers')).toBeVisible()
  await button(page, 'Inventory').click()
  await button(page, 'Import inventory').click()
  await open('owned.csv')
  await button(modal, 'Import parts').click()
  await button(page, 'Offers').click()
  await button(page, 'Import multiple donor sets').click()
  await modal
    .getByLabel(/Donor files/)
    .setInputFiles(['560523', '89520', '74123'].map((id) => 'examples/' + id + '.ldr'))
  await modal.getByLabel('Price sheet', { exact: true }).setInputFiles('examples/set-prices.csv')
  await expect(modal.locator('textarea')).toHaveValue(/Coastal Cottage/)
  await button(modal, 'Add donor offers').click()
  await expect(page.getByText('259 of 285 pieces covered')).toBeVisible()
  await button(page, 'Offers').click()
  await button(page, 'Import prices').click()
  await open('loose.csv')
  await expect(modal.getByLabel(/Replace existing/)).not.toBeChecked()
  await button(modal, 'Import offers').click()
  await button(page, 'Planner').click()
  await expect(total(page)).toHaveText('€50.32')
  await button(page, 'View 3D').click()
  await modal.getByLabel('Mark 4 of 3005 color 33 as hidden').check()
  await button(modal, 'Mark 4 more hidden').click()
  await page.getByRole('switch', { name: 'Flexible hidden colors' }).click()
  await expect(total(page)).toHaveText('€41.56')
})

test('prints a complete sheet on demand without keeping the full tables in the UI', async ({
  page,
}) => {
  const paper = page.locator('#paper')
  await expect(paper).toBeEmpty()
  await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')))
  await expect(paper).toContainText('Harbor Lighthouse')
  await expect(paper).toContainText('€50.32')
  await expect(paper).toContainText('Illustrative prices')
  expect(await paper.locator('tbody tr').count()).toBeGreaterThan(56)
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')))
  await expect(paper).toBeEmpty()
  expect((await page.pdf({ format: 'A4' })).byteLength).toBeGreaterThan(10000)
  await expect(paper).toBeEmpty()
})

test('reports no WCAG A or AA violations in core screens', async ({ page }) => {
  const scan = async () => {
    const r = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze()
    const violations = r.violations.map((v) => [
      v.id,
      v.nodes.slice(0, 4).map((n) => [n.target, n.failureSummary]),
    ])
    expect.soft(violations).toEqual([])
  }
  await scan()
  await button(page, 'View 3D').click()
  await expect(dialog(page).getByText('Step 33 of 33')).toBeVisible()
  await scan()
  await page.keyboard.press('Escape')
  await button(page, 'Import BOM').click()
  await scan()
  await page.keyboard.press('Escape')
  await button(page, 'Offers').click()
  await scan()
  await button(page, 'Inventory').click()
  await scan()
})
