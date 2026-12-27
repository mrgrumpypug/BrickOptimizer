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
      return fixture(query)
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
