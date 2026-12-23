import { test as base, expect, type Page } from '@playwright/test'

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

export const toast = (page: Page) => page.locator('.toasts')
export async function noHorizontalOverflow(page: Page) {
  const [sw, iw] = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth])
  expect(sw, 'horizontal overflow').toBeLessThanOrEqual(iw)
}
