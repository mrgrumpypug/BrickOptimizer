import { test, expect } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { once } from 'node:events'
import type { AddressInfo } from 'node:net'
import { readFile } from 'node:fs/promises'
import { companion } from '../src/live/server.ts'
import { defaults } from '../src/core/project.ts'
import type { Project } from '../src/core/project.ts'
import type { Query } from '../src/core/lookup.ts'

test.use({ offline: false })
const calls: Query[] = []
let origin: string
let app: ReturnType<typeof companion>

const first = { part: 'a', color: '11', qty: 2 }
const last = { part: 'b', color: '0', qty: 1 }
function fixture(query: Query): Project {
  const bundle = {
    kind: 'set' as const,
    seller: 'Kit Store',
    channel: 'Boxes',
    stock: 1,
    condition: 'new' as const,
    shipping: 1000,
    threshold: 10000,
  }
  return {
    version: 1,
    catalog: 'rebrickable',
    currency: 'CZK',
    name: 'Test Observatory',
    target: [first, last],
    owned: [],
    offers:
      query.delivery === 'inventory'
        ? []
        : [
            {
              ...bundle,
              id: 'set',
              setNumber: query.set,
              name: 'Original set',
              price: 10000,
              items: [first, last],
            },
            {
              ...bundle,
              id: 'donor',
              setNumber: '123-1',
              name: 'Roof',
              price: 5000,
              items: [first],
            },
            {
              id: 'sample',
              name: 'Sample piece',
              seller: 'Part Store',
              channel: 'Parts',
              price: 1000,
              shipping: 300,
              stock: 1,
              kind: 'loose',
              condition: 'used',
              items: [last],
            },
          ],
    settings: {
      ...defaults(),
      includeOriginal: true,
      budget: 10000,
      inventoryOnly: query.delivery === 'inventory',
    },
    lookup: {
      setNumber: query.set,
      delivery: query.delivery,
      versions: [2, 1],
      inventoryVersion: query.version || 2,
      declared: 3,
      spares: 1,
      figures: 0,
      scanned: 2,
      warnings: [],
      sources: [
        { provider: 'rebrickable', at: new Date().toISOString(), detail: 'Example inventory' },
      ],
      colors: { '11': ['Blue', '#1122ff'], '0': ['Black', '#111111'] },
      names: { a: 'Door', b: 'Window' },
    },
  }
}
test.beforeAll(async () => {
  app = companion(
    await readFile('dist/BrickOptimizer.html', 'utf8'),
    'unused',
    async (query, _read, signal, progress) => {
      calls.push(query)
      if (query.set === '9999-1') throw new Error('No matching catalog inventory.')
      if (query.set === '000-1') {
        progress('Waiting for stock')
        await new Promise<void>((resolve) =>
          signal.addEventListener('abort', () => resolve(), { once: true }),
        )
        signal.throwIfAborted()
      }
      const project = fixture(query)
      if (query.set === '10001-1') {
        const data = project.lookup!
        data.mappings = [
          { part: 'a', color: '11', element: '101', bricklink: ['fixture', '7'] },
          { part: 'b', color: '0', element: '102' },
        ]
        data.assemblies = [{ number: 'fig-100', qty: 1, items: [last] }]
        data.figures = 1
        data.fixing = { date: '2026-03-01', rates: { EUR: [25, 1] } }
        project.offers = [
          project.offers[0],
          {
            id: 'PAB-101',
            name: 'Element 101',
            seller: 'Pick a Brick',
            channel: 'Pick a Brick',
            items: [{ ...first, qty: 1 }],
            condition: 'new',
            kind: 'loose',
            price: 500,
            shipping: 500,
            service: 500,
            waiveServiceAt: 900,
            threshold: 2000,
            stock: 2,
            elementId: '101',
            maxLines: 200,
          },
        ]
      }
      return project
    },
  )
  app.listen(0, '127.0.0.1')
  await once(app, 'listening')
  origin = 'http://127.0.0.1:' + (app.address() as AddressInfo).port
})
test.afterAll(() => {
  app.close()
  app.closeAllConnections()
})
test.beforeEach(async ({ page }) => {
  calls.length = 0
  await page.route('**/*', (route) => {
    const url = route.request().url()
    if (url.startsWith('http') && !url.startsWith(origin + '/'))
      throw new Error('Unexpected network request')
    return route.continue()
  })
  await page.goto(origin)
  await expect(page.locator('.cost > strong')).toHaveText('€50.32')
})

test('owned sets preview together, survive a refresh and can be set aside without deleting stock', async ({
  page,
}) => {
  const box = page.getByLabel('Set number', { exact: true })
  const total = page.locator('.cost > strong')
  await box.fill('888')
  await box.press('Enter')
  await expect(total).toHaveText('73 Kč')
  await page.getByRole('button', { name: 'Add sets by number' }).click()
  const modal = page.getByRole('dialog')
  const nums = modal.getByLabel('Owned set numbers')
  const preview = modal.getByRole('button', { name: 'Preview sets' })
  await nums.fill('121, 9999')
  await preview.click()
  await expect(modal.getByRole('alert')).toContainText('9999-1')
  await expect(modal.getByRole('button', { name: 'Add to inventory' })).toHaveCount(0)
  await expect(total).toHaveText('73 Kč')
  await nums.fill('121, 121-1\n 122@1')
  await preview.click()
  await expect(modal.getByRole('status')).toContainText('3 new exact matches')
  await expect(modal.locator('.set-row')).toHaveCount(2)
  await expect(modal.locator('.set-row').last()).toContainText('0 additional matches')
  await expect(modal.locator('.set-row').last()).toContainText('Inventory v1')
  expect(calls.slice(-2).map((q) => [q.set, q.delivery, q.version])).toEqual([
    ['121-1', 'inventory', undefined],
    ['122-1', 'inventory', 1],
  ])
  await modal.getByLabel('Copies of 121-1').fill('2')
  await expect(modal.getByRole('status')).toContainText('All 9 pieces')
  await modal.getByRole('button', { name: 'Add to inventory' }).click()
  await expect(total).toHaveText('0 Kč')
  await page.reload()
  await expect(total).toHaveText('0 Kč')
  const nav = page.getByRole('button', { name: 'Inventory', exact: true })
  await nav.click()
  const card = page.locator('.owned-groups')
  await expect(card.locator('.set-row')).toHaveCount(2)
  await expect(page.getByRole('button', { name: 'Remove a color 11' })).toBeDisabled()
  await card.getByRole('button', { name: 'One fewer copy of 121-1@2' }).click()
  await expect(card.locator('.set-row').first()).toContainText('3 pieces')
  await card.getByLabel('Use 121-1@2').uncheck()
  await card.getByLabel('Use 122-1@1').uncheck()
  await expect(page.getByText('Your inventory is empty')).toBeVisible()
  await page.getByRole('button', { name: 'Back to planner' }).click()
  await expect(total).toHaveText('73 Kč')
  await nav.click()
  await card.getByLabel('Use 122-1@1').check()
  await card.getByRole('button', { name: 'Convert 122-1@1 to loose parts' }).click()
  await modal.getByRole('button', { name: 'Convert to loose parts' }).click()
  await card.getByRole('button', { name: 'Remove set 121-1@2' }).click()
  await modal.getByRole('button', { name: 'Remove set' }).click()
  await expect(card).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Remove a color 11' })).toBeEnabled()
  await page.getByRole('button', { name: 'Back to planner' }).click()
  await expect(total).toHaveText('0 Kč')
})

test('owned set checks cancel cleanly, work on narrow screens and preserve target selection', async ({
  page,
}) => {
  const box = page.getByLabel('Set number', { exact: true })
  await box.fill('888')
  await box.press('Enter')
  await expect(page.locator('.cost > strong')).toHaveText('73 Kč')
  await page.setViewportSize({ width: 360, height: 800 })
  await page.getByRole('button', { name: 'Inventory', exact: true }).click()
  const open = page.getByRole('button', { name: 'Add sets by number' })
  const modal = page.getByRole('dialog')
  await open.click()
  await modal.getByLabel('Owned set numbers').fill('122, 000')
  await modal.getByRole('button', { name: 'Preview sets' }).click()
  await expect(modal.getByRole('status')).toContainText('Waiting for stock')
  await page.keyboard.press('Escape')
  await expect(modal).toHaveCount(0)
  await expect(page.getByText('Your inventory is empty')).toBeVisible()
  await open.click()
  await modal.getByLabel('Owned set numbers').fill('122')
  await modal.getByRole('button', { name: 'Preview sets' }).click()
  await expect(modal.getByRole('status')).toContainText('3 new exact matches')
  expect(await modal.evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true)
  await modal.getByRole('button', { name: 'Add to inventory' }).click()
  await expect(box).toHaveValue('888')
  await page.getByRole('button', { name: 'Inventory', exact: true }).click()
  await expect(page.locator('.owned-groups')).toContainText('122-1')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await open.click()
  await modal.getByLabel('Owned set numbers').fill('122')
  await modal.getByRole('button', { name: 'Preview sets' }).click()
  await expect(modal.getByRole('alert')).toContainText('already listed')
})

test('a deal checks just the donor number and keeps the selected target and flat shipping', async ({
  page,
}) => {
  const box = page.getByLabel('Set number', { exact: true })
  await box.fill('888')
  await box.press('Enter')
  const total = page.locator('.cost > strong')
  await expect(total).toHaveText('73 Kč')
  await page.getByRole('button', { name: 'Check a donor deal' }).click()
  const form = page.getByRole('dialog')
  const id = form.getByLabel('Donor set number')
  await id.fill('888')
  await form.getByRole('button', { name: 'Check parts' }).click()
  await expect(form.getByText('Choose a different set from the target.')).toBeVisible()
  await id.fill('31147')
  await form.getByRole('button', { name: 'Check parts' }).click()
  await expect(form.getByText('3 exact matches out of 3 needed')).toBeVisible()
  await expect(box).toHaveValue('888')
  await form.getByText('See matching parts').click()
  await expect(form.locator('.deal-parts > div')).toHaveCount(2)
  await form.getByLabel('Retailer').selectOption({ label: 'Allegro' })
  await form.getByLabel('Seller').fill('Example Shop')
  await form.getByLabel('Price per set').fill('25')
  await expect(form.getByLabel('Shipping')).toHaveValue('')
  await form.getByLabel('Shipping').fill('20')
  await expect(form.getByText(/45 Kč for one box delivered/)).toBeVisible()
  await form.getByRole('button', { name: 'Add deal to plan' }).click()
  await expect(form).not.toBeVisible()
  await expect(total).toHaveText('45 Kč')
  expect(calls).toEqual([
    { set: '888-1', delivery: 'home' },
    { set: '31147-1', delivery: 'inventory' },
  ])
  await page.getByRole('button', { name: 'Search again' }).click()
  await expect(page.getByText('Opened 888-1.')).toBeVisible()
  await expect(total).toHaveText('45 Kč')
  await page.getByLabel('Allegro', { exact: true }).uncheck()
  await expect(total).toHaveText('73 Kč')
})

test('one public number, donor plan, whole-set ceiling, stock condition and restored snapshot', async ({
  page,
}) => {
  const box = page.getByLabel('Set number', { exact: true })
  const total = page.locator('.cost > strong')
  await box.fill('888')
  await box.press('Enter')
  await expect(page.getByRole('heading', { name: 'Test Observatory' })).toBeVisible()
  expect(calls).toEqual([{ set: '888-1', delivery: 'home' }])
  await expect(total).toHaveText('73 Kč')
  await expect(page.getByText('All 3 pieces covered')).toBeVisible()
  await expect(page.getByRole('button', { name: /Roof/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /Loose only/ })).toContainText('2 pieces missing')
  await page.getByRole('switch', { name: 'New pieces only' }).click()
  await expect(total).toHaveText('100 Kč')
  await page.getByRole('button', { name: /Donors \+ loose/ }).click()
  await expect(total).toHaveText('60 Kč')
  await page.getByLabel('Spending limit').fill('59')
  await page.getByRole('button', { name: 'Apply' }).click()
  await expect(page.locator('.cost-label')).toHaveText('Still needed')
  await expect(page.locator('.stock-note')).toContainText('2 more pieces')
  await expect(page.locator('.stock-note')).toContainText('1 piece unavailable')
  await page.getByRole('button', { name: /3 pieces still needed/ }).click()
  await expect(page.locator('.part-list tbody tr')).toHaveCount(2)
  await page.getByRole('checkbox', { name: /Only unavailable at any budget/ }).check()
  await expect(page.locator('.part-list tbody tr')).toHaveCount(1)
  await expect(page.locator('.part-list')).toContainText('Window')
  await page.getByRole('button', { name: 'Export plan' }).click()
  await expect(page.getByText('Unavailable at any budget · CSV')).toBeVisible()
  await page.getByRole('button', { name: 'Done' }).click()
  await page.getByRole('button', { name: 'Remove limit' }).click()
  await expect(total).toHaveText('60 Kč')
  await page.reload()
  await expect(total).toHaveText('60 Kč')
  expect(calls).toHaveLength(1)
  await page.getByLabel('Delivery', { exact: true }).selectOption('pickup')
  await page.getByLabel('Inventory version').selectOption('1')
  await page.getByRole('button', { name: 'Search again' }).click()
  await expect(page.locator('.eyebrow')).toContainText('Inventory v1')
  expect(calls.at(-1)).toEqual({ set: '888-1', delivery: 'pickup', version: 1 })
  await expect(page.getByLabel('Spending limit')).toHaveValue('')
  await expect(page.getByRole('switch', { name: 'New pieces only' })).toBeChecked()
  await expect(page.getByRole('button', { name: /Donors \+ loose/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await expect(total).toHaveText('60 Kč')
  await page.getByLabel('Delivery', { exact: true }).selectOption('inventory')
  await page.getByRole('button', { name: 'Load BOM' }).click()
  await expect(page.locator('.cost-label')).toHaveText('Inventory coverage')
  await page.getByRole('button', { name: 'View BOM' }).click()
  await expect(page.getByText('Door', { exact: true })).toBeVisible()
  await expect(page.getByText('Blue (11)')).toBeVisible()
})

test('failed and canceled searches preserve the current project', async ({ page }) => {
  const box = page.getByLabel('Set number', { exact: true })
  await box.fill('bad')
  await box.press('Enter')
  await expect(page.getByRole('alert')).toContainText('Enter a set number')
  expect(calls).toHaveLength(0)
  await box.fill('9999')
  await box.press('Enter')
  await expect(page.getByRole('alert')).toContainText('No matching catalog')
  await box.fill('000')
  await box.press('Enter')
  await expect(page.getByRole('status')).toContainText('Waiting for stock')
  await page.getByRole('button', { name: 'Cancel' }).click()
  await expect(box).toBeEnabled()
  await expect(page.getByRole('button', { name: 'Find set' })).toBeVisible()
  expect(calls.map((x) => x.set)).toEqual(['9999-1', '000-1'])
  await expect(page.locator('.cost > strong')).toHaveText('€50.32')
})

test('System follows device changes. Manual choices persist. Dark and light layouts remain accessible', async ({
  page,
}) => {
  const root = page.locator('html')
  const theme = (name: string) => page.getByRole('button', { name, exact: true }).click()
  for (const scheme of ['dark', 'light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme })
    await expect(root).toHaveCSS('color-scheme', scheme)
  }
  await theme('Appearance')
  await theme('Light')
  await expect(root).toHaveCSS('color-scheme', 'light')
  await theme('Done')
  await page.reload()
  await expect(root).toHaveCSS('color-scheme', 'light')
  await page.getByLabel('Set number', { exact: true }).fill('888')
  await theme('Find set')
  await expect(page.locator('.cost > strong')).toHaveText('73 Kč')
  for (const name of ['Dark', 'Light']) {
    await theme('Appearance')
    await theme(name)
    await expect(root).toHaveCSS('color-scheme', name.toLowerCase())
    await theme('Done')
    const report = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze()
    expect(report.violations.map((v) => v.id)).toEqual([])
    for (const w of [320, 390, 800, 1366]) {
      await page.setViewportSize({ width: w, height: 850 })
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        ),
      ).toBeLessThanOrEqual(1)
    }
  }
  await theme('Appearance')
  await theme('System')
  await theme('Done')
  await expect(root).toHaveCSS('color-scheme', 'dark')
  await page.emulateMedia({ colorScheme: 'light' })
  await expect(root).toHaveCSS('color-scheme', 'light')
  expect(calls).toHaveLength(1)
})

test('local EU seller quote fills a gap, survives refresh and respects scopes and channels', async ({
  page,
}) => {
  const field = page.getByLabel('Set number', { exact: true })
  const button = (name: string | RegExp) =>
    page.getByRole('button', { name, exact: typeof name === 'string' })
  const total = page.locator('.cost > strong')
  await field.fill('10001')
  await field.press('Enter')
  await expect(page.getByText('Test Observatory', { exact: true })).toBeVisible()
  await expect(total).toHaveText('100 Kč')
  await button(/Donors \+ loose/).click()
  await expect(total).toHaveText('15 Kč')
  await expect(page.locator('.market-margin')).toContainText('85 Kč')
  await button(/^BrickLink/).click()
  const modal = page.getByRole('dialog')
  await expect(modal).toContainText('1 piece without a safe part and color match')
  await modal.getByLabel('Parts to look for').selectOption('target')
  const download = page.waitForEvent('download')
  await button(/Wanted List · 2/).click()
  const xml = await readFile(await (await download).path(), 'utf8')
  expect(xml).toContain('<ITEMID>fixture</ITEMID>')
  expect(xml).toContain('<COLOR>7</COLOR>')
  await button('Add EU quote').click()
  await modal.getByLabel('Seller', { exact: true }).fill('Test retailer')
  await modal.getByLabel('Ships from').selectOption('DE')
  await modal.getByLabel('Currency').selectOption('EUR')
  await modal.getByLabel('Shipping to CZ').fill('0.45')
  await modal.getByLabel('Unit price').fill('1')
  await modal.getByRole('checkbox').check()
  await button('Include quote').click()
  await expect(total).toHaveText('51.25 Kč')
  await expect(page.locator('.market-margin')).toContainText('48.75 Kč')
  await expect(page.getByText('All 3 pieces covered')).toBeVisible()
  const sellerCSV = page.waitForEvent('download')
  await button(/Test retailer · 1 listing · CSV/).click()
  const file = await sellerCSV
  expect(file.suggestedFilename()).toContain('Test-retailer.csv')
  expect((await readFile(await file.path(), 'utf8')).trim().split(/\r?\n/)).toEqual([
    'Part,Color,Quantity,Condition',
    'b,0,1,N',
  ])
  await button('Search again').click()
  await expect(page.getByText('Opened 10001-1.')).toBeVisible()
  await expect(total).toHaveText('51.25 Kč')
  await page.reload()
  await expect(total).toHaveText('51.25 Kč')
  await button('Model only').click()
  await expect(total).toHaveText('15 Kč')
  await expect(page.locator('.market-scope')).toContainText('1 piece excluded')
  const order = page.waitForEvent('download')
  await button(/Order 1 · 1 element · CSV/).click()
  expect(await readFile(await (await order).path(), 'utf8')).toMatch(/elementId,quantity\s+101,2/)
  await button('Full set').click()
  await expect(total).toHaveText('51.25 Kč')
  await button(/^BrickLink/).click()
  await button('Remove quote').click()
  await expect(total).toHaveText('15 Kč')
  expect(calls.map((x) => x.set)).toEqual(['10001-1', '10001-1'])
})

test('guest price imports never fill stock and retain exact coverage on a phone', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 770 })
  const field = page.getByLabel('Set number', { exact: true })
  const button = (name: string | RegExp) =>
    page.getByRole('button', { name, exact: typeof name === 'string' })
  await field.fill('10001')
  await field.press('Enter')
  await button(/Donors \+ loose/).click()
  await button(/^Brick Owl/).click()
  const modal = page.getByRole('dialog')
  await modal.getByLabel('Parts to look for').selectOption('target')
  const download = page.waitForEvent('download')
  await button(/Wishlist · 3/).click()
  expect(await readFile(await (await download).path(), 'utf8')).toContain('Part,Color,Quantity')
  await page.keyboard.press('Escape')
  await button(/^EU baskets/).click()
  const field2 = modal.getByLabel(/Paste a CZK/)
  await field2.fill('not a summary')
  await button('Read summary').click()
  await expect(modal.getByRole('alert')).toBeVisible()
  await field2.fill(
    'incl. shipping · 2 stores Total cost of parts Kč 60.00 Estimated shipping cost Kč 10.00 Total cost Kč 70.00 Assigned 2/2 part types, 3/3 items.',
  )
  await button('Read summary').click()
  await expect(modal.getByLabel('Total including shipping')).toHaveValue('70.00')
  await modal.getByLabel('EU sellers only').check()
  await button('Save estimate').click()
  await expect(page.locator('.market-estimate')).toContainText('30 Kč under whole set')
  await expect(page.locator('.market-estimate')).toContainText('EU only')
  await expect(page.locator('.cost > strong')).toHaveText('15 Kč')
  await expect(page.locator('.market-margin')).toContainText('1 missing piece')
  await page.reload()
  await expect(page.locator('.market-estimate')).toContainText('3 of 3 pieces')
  for (const width of [320, 390, 800, 1024, 1366]) {
    await page.setViewportSize({ width, height: 800 })
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      ),
    ).toBeLessThanOrEqual(1)
  }
  await button('Model only').click()
  await expect(page.locator('.market-estimate')).toHaveCount(0)
  await button('Full set').click()
  await button(/^EU baskets/).click()
  await button('Remove estimate').click()
  await expect(page.locator('.market-estimate')).toHaveCount(0)
  expect(calls).toHaveLength(1)
})
