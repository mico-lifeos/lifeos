import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'
import { add, expect, go, signIn, test, toast } from './fixtures'

const THEMES = ['Road', 'Plain', 'Guide sign'], ID: Record<string, string> = { Road: 'road', Plain: 'plain', 'Guide sign': 'guide' }
const look = (page: Page) => page.evaluate(() => ({ ...document.documentElement.dataset, bg: document.documentElement.style.getPropertyValue('--bg'), road: document.documentElement.style.getPropertyValue('--road') }) as Record<string, string>)
// Users pick a theme by clicking its card (the radio inside is visually hidden).
const pickTheme = (page: Page, name: string) => page.locator('label.theme-card').filter({ has: page.getByRole('radio', { name }) }).click()

test.describe('themes and appearance', () => {
  test('starts as Road and follows the device; every theme applies without reload and persists', async ({ app: page }) => {
    await page.emulateMedia({ colorScheme: 'light' })
    await signIn(page, '#/settings')
    expect(await look(page)).toMatchObject({ palette: 'road', scheme: 'light', appearance: 'system' })
    const seen = new Set<string>()
    for (const name of THEMES) {
      await pickTheme(page, name)
      const l = await look(page)
      expect(l.palette).toBe(ID[name])
      seen.add(l.bg + l.road)
    }
    expect(seen.size, 'each theme sets its own colours').toBe(THEMES.length)
    await page.reload()
    await expect(page.locator('#main h1')).toBeVisible()
    expect(await look(page)).toMatchObject({ palette: 'guide' })
    await expect(page.getByRole('radio', { name: 'Guide sign' })).toBeChecked()
  })

  test('Dark, Light and System follow the setting and the device', async ({ app: page }) => {
    await page.emulateMedia({ colorScheme: 'light' })
    await signIn(page, '#/settings')
    const group = page.getByRole('group', { name: 'Appearance' })
    await group.getByRole('button', { name: 'Light' }).click()
    expect((await look(page)).scheme).toBe('light')
    await group.getByRole('button', { name: 'System' }).click()
    expect((await look(page)).scheme).toBe('light')
    await page.emulateMedia({ colorScheme: 'dark' })
    await expect.poll(async () => (await look(page)).scheme).toBe('dark')
    await group.getByRole('button', { name: 'Dark' }).click()
    await page.emulateMedia({ colorScheme: 'light' })
    const l = await look(page)
    expect(l.scheme).toBe('dark')
    expect(await page.locator('meta[name="theme-color"]').getAttribute('content')).toBe(l.bg)
  })

  test('invalid or older stored preferences fall back safely, and the old theme choice is left alone', async ({ app: page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('lifeos.look', 'neon'); localStorage.setItem('lifeos.theme', 'ember'); localStorage.setItem('lifeos.appearance', 'purple')
      localStorage.setItem('lifeos.motion', 'cinematic'); localStorage.setItem('lifeos.density', '1')
    })
    await signIn(page)
    expect(await look(page)).toMatchObject({ palette: 'road', appearance: 'system', motion: 'standard', density: 'comfortable' })
    expect(await page.evaluate(() => localStorage.getItem('lifeos.theme'))).toBe('ember') // an older version would still find its own setting
  })

  test('reduced motion, chosen here or on the device, stops all movement; compact density tightens rows', async ({ app: page }) => {
    await signIn(page, '#/settings')
    const moving = () => page.evaluate(() => { const e = document.body.appendChild(document.createElement('div')); e.className = 'spinner'; const n = getComputedStyle(e).animationName; e.remove(); return n })
    expect(await moving()).toBe('turn')
    await page.getByRole('group', { name: 'Motion' }).getByRole('button', { name: 'Reduced' }).click()
    expect(await moving()).toBe('none')
    await page.getByRole('group', { name: 'Motion' }).getByRole('button', { name: 'Standard' }).click()
    await page.emulateMedia({ reducedMotion: 'reduce' })
    expect(await moving()).toBe('none')
    const row = () => page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--row')))
    const before = await row()
    await page.getByRole('group', { name: 'Density' }).getByRole('button', { name: 'Compact' }).click()
    expect(await row()).toBeLessThan(before)
  })

  test('work goes on after switching theme', async ({ app: page }) => {
    await signIn(page, '#/settings')
    await pickTheme(page, 'Plain')
    await page.getByRole('group', { name: 'Appearance' }).getByRole('button', { name: 'Dark' }).click()
    await go(page, '#/tasks')
    await add(page, 'E2E themed task', 'Task')
    await page.getByRole('checkbox', { name: 'Complete E2E themed task' }).click()
    await expect(toast(page)).toContainText('Completed')
    await toast(page).getByRole('button', { name: 'Undo' }).last().click() // the newest one
    await expect(page.locator('li.task', { hasText: 'E2E themed task' })).toBeVisible()
  })

  // One test per theme and scheme, so they run in parallel.
  for (const name of THEMES) for (const scheme of ['dark', 'light']) test(`no contrast violations: ${name}, ${scheme}`, async ({ app: page }, info) => {
    test.skip(!!info.project.use.isMobile, 'colour does not depend on the screen size; the phone layout is covered by the core suite')
    test.setTimeout(90_000)
    await page.addInitScript(([t, s]) => { localStorage.setItem('lifeos.look', t); localStorage.setItem('lifeos.appearance', s) }, [ID[name], scheme])
    await signIn(page)
    const issues: string[] = []
    for (const r of ['#/today', '#/ahead', '#/areas', '#/money', '#/tasks', '#/calendar', '#/goals', '#/insights', '#/settings']) {
      await go(page, r)
      await page.waitForTimeout(100)
      for (const v of (await new AxeBuilder({ page }).withTags(['wcag2aa']).analyze()).violations) if (v.id === 'color-contrast') issues.push(...v.nodes.map(n => `${name}/${scheme} ${r} ${n.target.join(' ')}`))
    }
    expect(issues).toEqual([])
  })
})
