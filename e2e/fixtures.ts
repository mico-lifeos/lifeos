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

/** Signs in with the synthetic demo account (memory backend only) and lands on Today. */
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

export type Rec = Record<string, unknown>
type Demo = { __lifeosDemo: { rows: (t: string) => Rec[]; touch: (t: string, k: unknown, p: object) => void; setRows: (t: string, r: unknown[]) => void; emitAuth: (e: string) => void } }
/** Rows as the backend holds them, to check what was really saved. */
export const rows = (page: Page, table: string) => page.evaluate(t => (window as never as Demo).__lifeosDemo.rows(t), table)
export const setRows = (page: Page, table: string, list: unknown[]) => page.evaluate(([t, r]) => (window as never as Demo).__lifeosDemo.setRows(t as string, r as unknown[]), [table, list] as const)
/** Another device changes a record. This one sees it at its next reading. */
export const elsewhere = (page: Page, table: string, id: unknown, patch: object) => page.evaluate(([t, k, p]) => (window as never as Demo).__lifeosDemo.touch(t as string, k, p as object), [table, id, patch] as const)
export const saved = async (page: Page, title: string) => (await rows(page, 'tasks')).find(t => t.title === title)
export const toast = (page: Page | Frame) => page.locator('.toasts')

/** The one place to add or find anything: the same on every screen. */
export async function openAdd(page: Page | Frame) {
  await page.getByRole('button', { name: 'Add or find' }).click()
  const box = page.getByRole('combobox', { name: 'Add or find anything' })
  await expect(box).toBeFocused()
  return box
}
/** Adds one line, optionally as a kind other than the one it was read as. */
export async function add(page: Page | Frame, text: string, kind?: string) {
  const box = await openAdd(page)
  await box.fill(text)
  if (kind) { await page.getByRole('group', { name: 'Save as' }).getByRole('button', { name: kind, exact: true }).click(); await box.focus() }
  await box.press('Enter')
}
/** The full form for a new task. */
export async function newTask(page: Page) {
  const box = await openAdd(page)
  await box.fill('New task, all fields')
  await page.getByRole('option', { name: /^New task, all fields/ }).click()
  const dlg = page.getByRole('dialog', { name: 'New task' })
  await expect(dlg).toBeVisible()
  return dlg
}
/** The line of a task in a list. */
export const line = (page: Page | Frame, title: string) => page.locator('.trow', { hasText: title })
/** A saved task: beside the page on wide screens, in its place on phones. */
export const panel = (page: Page | Frame) => page.locator('.sheet, dialog[open]').last()
/** A few seconds after the start every page and font has been fetched, so that nothing needs the network any more. */
export const fetched = (page: Page) => page.waitForFunction(() => {
  const w = window as never as { seen?: [number, number] }, n = performance.getEntriesByType('resource').length
  if (![...document.fonts].every(f => f.status === 'loaded') || w.seen?.[0] !== n) { w.seen = [n, performance.now()]; return false }
  return performance.now() - w.seen[1] > 1000
}, null, { polling: 100 })
/** Two presses at the same place within a blink count as one, so a test that is faster than a hand waits between them. */
export const breath = (page: Page | Frame) => page.waitForTimeout(450)
export async function openLine(page: Page | Frame, title: string) {
  await line(page, title).locator('[data-main]').first().click()
  await expect(panel(page).getByLabel('Title')).toHaveValue(new RegExp(title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
  return panel(page)
}
/** Its full form. */
export async function allFields(page: Page) {
  await panel(page).getByRole('button', { name: 'All fields' }).click()
  const dlg = page.getByRole('dialog', { name: 'Edit task' })
  await expect(dlg).toBeVisible()
  return dlg
}

export async function noHorizontalOverflow(page: Page) {
  // Against the window that was asked for: innerWidth grows with a page that is too wide on a phone. A page that slides in may be wider for a moment.
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth), { message: 'horizontal overflow', timeout: 2000 }).toBeLessThanOrEqual(page.viewportSize()!.width)
}
