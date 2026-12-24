import { test as base, expect, type Frame, type Page } from '@playwright/test'

// Every test fails on console errors or uncaught exceptions (lesson from the workspace setup).
// `allowConsole`: messages a test causes on purpose.
export const test = base.extend<{ app: Page; allowConsole: RegExp | null }>({
  allowConsole: [null, { option: true }],
  app: async ({ page, allowConsole }, use) => {
    const problems: string[] = []
    page.on('console', m => { if (m.type() === 'error') problems.push(m.text()) })
    page.on('pageerror', e => problems.push(e.message))
    await use(page)
    expect(problems.filter(p => !allowConsole?.test(p)), 'console errors').toEqual([])
  },
})
export { expect }

/** Signs in with the synthetic demo account (memory backend only) and lands on Now. */
export async function signIn(page: Page, hash = '#/today') {
  await page.goto(`./${hash}`)
  await page.getByLabel('Email').fill('demo@example.test')
  await page.getByLabel('Password').fill('demo-password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.locator('#main h1')).toBeVisible()
}

export async function go(page: Page, hash: string) {
  await page.evaluate(h => { location.hash = h }, hash)
  await expect(page.locator('#main h1')).toBeVisible()
}

type Row = Record<string, unknown>
/** Rows as the backend holds them, to check what was really saved. */
export const rows = (page: Page, table: string) => page.evaluate(t => (window as never as { __lifeosDemo: { rows: (t: string) => Row[] } }).__lifeosDemo.rows(t), table)
export const toast = (page: Page | Frame) => page.locator('.toasts')

/** The place to type: the bar on wide screens, the sheet behind + on phones. */
export async function openAdd(page: Page | Frame) {
  const bar = page.getByRole('combobox', { name: 'Add or find' })
  await expect(bar.or(page.locator('.dock-add')).first()).toBeVisible()
  if (await bar.isVisible()) { await bar.click(); return bar }
  await page.locator('.dock-add').click()
  return page.getByLabel('What is on your mind?')
}
/** Adds one line, optionally as a kind other than the one it was read as. */
export async function add(page: Page | Frame, text: string, kind?: string) {
  const box = await openAdd(page)
  await box.fill(text)
  if (kind) await page.getByRole('group', { name: 'Save as' }).getByRole('button', { name: kind }).click()
  await page.getByRole('button', { name: 'Add', exact: true }).filter({ visible: true }).last().click()
}
/** The full form for a new task. */
export async function newTask(page: Page) {
  const box = await openAdd(page)
  await box.fill('New task, all fields')
  await page.locator('.hits').getByText('New task, all fields').click()
  const dlg = page.getByRole('dialog', { name: 'New task' })
  await expect(dlg).toBeVisible()
  return dlg
}
/** A saved task: beside the page on wide screens, a sheet on phones. */
export const panel = (page: Page | Frame) => page.locator('aside.panel, dialog[open]').last()

export async function noHorizontalOverflow(page: Page) {
  const [sw, iw] = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth])
  expect(sw, 'horizontal overflow').toBeLessThanOrEqual(iw)
}
