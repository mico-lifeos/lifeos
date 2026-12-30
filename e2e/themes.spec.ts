import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'
import { add, expect, go, line, signIn, test, toast } from './fixtures'

const THEMES: [id: string, name: string, scheme: 'dark' | 'light'][] = [
  ['copper', 'Molten Copper', 'dark'], ['sapphire', 'Deep Sapphire', 'dark'], ['obsidian', 'Obsidian', 'dark'], ['violet', 'Cosmic Violet', 'dark'], ['emerald', 'Malachite', 'dark'],
  ['titanium', 'Liquid Titanium', 'light'], ['champagne', 'Champagne', 'light'], ['nacre', 'Mother of Pearl', 'light'],
]
const look = (page: Page) => page.evaluate(() => ({ ...document.documentElement.dataset, ground: document.documentElement.style.getPropertyValue('--ground'), hot: document.documentElement.style.getPropertyValue('--hot') }) as Record<string, string>)
// People pick a theme by pressing its picture (the radio button inside is visually hidden).
const pick = (page: Page, name: string) => page.getByRole('group', { name: 'Theme', exact: true }).locator('label', { hasText: name }).first().click()
const choose = (page: Page, group: string, name: string) => page.getByRole('group', { name: group }).getByRole('button', { name, exact: true }).click()

test.describe('themes and appearance', () => {
  test('starts with Copper at night and Titanium by day; every theme applies without reload and persists', async ({ app: page }) => {
    await page.emulateMedia({ colorScheme: 'dark' })
    await signIn(page, '#/settings')
    expect(await look(page)).toMatchObject({ look: 'copper', scheme: 'dark', appearance: 'system' })
    await page.emulateMedia({ colorScheme: 'light' })
    await expect.poll(async () => (await look(page)).look).toBe('titanium')
    const seen = new Set<string>()
    for (const [id, name, scheme] of THEMES) {
      await pick(page, name)
      const l = await look(page)
      expect(l).toMatchObject({ look: id, scheme })
      seen.add(l.ground + l.hot)
    }
    expect(seen.size, 'each theme sets its own colours').toBe(THEMES.length)
    await page.reload()
    await expect(page.locator('#main h1')).toBeVisible()
    expect(await look(page)).toMatchObject({ look: 'nacre' })
    await expect(page.getByRole('radio', { name: /^Mother of Pearl/ })).toBeChecked()
  })

  test('Dark, Light and the device: the page and the browser bar follow', async ({ app: page }) => {
    await page.emulateMedia({ colorScheme: 'light' })
    await signIn(page, '#/settings')
    await choose(page, 'Day or night', 'Dark')
    const l = await look(page)
    expect(l.scheme).toBe('dark')
    expect(await page.locator('meta[name="theme-color"]').getAttribute('content')).toBe(l.ground)
    await choose(page, 'Day or night', 'Light')
    expect((await look(page)).scheme).toBe('light')
    await choose(page, 'Day or night', 'As the device')
    expect((await look(page)).scheme).toBe('light')
    await page.emulateMedia({ colorScheme: 'dark' })
    await expect.poll(async () => (await look(page)).scheme).toBe('dark')
  })

  test('invalid or older stored preferences fall back safely, and older choices are left alone', async ({ app: page }) => {
    await page.emulateMedia({ colorScheme: 'light' })
    await page.addInitScript(() => {
      for (const [k, v] of Object.entries({ look: 'neon', theme: 'ember', day: 'copper', night: 'neon', appearance: 'purple', motion: 'cinematic', density: '1', backdrop: 'loud', keys: '5' })) localStorage.setItem(`lifeos.${k}`, v)
    })
    await signIn(page)
    expect(await look(page)).toMatchObject({ look: 'titanium', appearance: 'system', backdrop: 'moving', motion: 'standard', density: 'comfortable' })
    expect(await page.evaluate(() => [localStorage.getItem('lifeos.look'), localStorage.getItem('lifeos.theme')])).toEqual(['neon', 'ember']) // an older version would still find its own settings
  })

  test('reduced movement, chosen here or on the device, stops all of it; compact lists are tighter', async ({ app: page }) => {
    await signIn(page, '#/settings')
    const moving = () => page.evaluate(() => { const e = document.body.appendChild(document.createElement('div')); e.className = 'spinner'; const n = getComputedStyle(e).animationName; e.remove(); return n })
    expect(await moving()).toBe('turn')
    await choose(page, 'Movement of the page', 'Reduced')
    expect(await moving()).toBe('none')
    await go(page, '#/tasks') // a change of page would slide in
    expect(await page.evaluate(() => document.getAnimations().length)).toBe(0)
    await go(page, '#/settings')
    await choose(page, 'Movement of the page', 'Standard')
    await page.emulateMedia({ reducedMotion: 'reduce' })
    expect(await moving()).toBe('none')
    const row = () => page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--row'))), before = await row()
    await choose(page, 'Lists', 'Compact')
    expect(await row()).toBeLessThan(before)
  })

  test('the background can rest or be left out, and the choice stays', async ({ app: page }) => {
    await signIn(page, '#/settings')
    for (const [name, id] of [['Still', 'still'], ['Plain', 'plain']]) { await choose(page, 'Background', name); expect((await look(page)).backdrop).toBe(id) }
    await page.reload()
    await expect(page.locator('#main h1')).toBeVisible()
    expect((await look(page)).backdrop).toBe('plain')
  })

  test('work goes on after switching theme', async ({ app: page }) => {
    await signIn(page, '#/settings')
    await pick(page, 'Obsidian')
    await go(page, '#/tasks')
    await add(page, 'E2E themed task', 'Task')
    await page.getByRole('checkbox', { name: 'Complete E2E themed task' }).click()
    await expect(toast(page)).toContainText('Done: “E2E themed task”')
    await toast(page).getByRole('button', { name: 'Undo' }).last().click() // the newest one
    await expect(line(page, 'E2E themed task')).toBeVisible()
  })

  // One test for each theme, so they run in parallel. Here the ground is one colour; contrast.spec.ts measures the text on the light itself.
  for (const [id, name, scheme] of THEMES) test(`no contrast violations: ${name}`, async ({ app: page, isMobile }) => {
    test.skip(isMobile, 'colour does not depend on the screen size; the phone layout is covered by the core suite')
    test.setTimeout(90_000)
    await page.addInitScript(([t, s]) => { localStorage.setItem(s === 'dark' ? 'lifeos.night' : 'lifeos.day', t); localStorage.setItem('lifeos.appearance', s); localStorage.setItem('lifeos.backdrop', 'plain') }, [id, scheme])
    await signIn(page)
    const issues: string[] = []
    for (const r of ['#/today', '#/tasks', '#/calendar', '#/calendar?view=month', '#/study/00000000-0000-4000-9000-000000000101', '#/review', '#/money', '#/notes', '#/settings']) {
      await go(page, r)
      await page.waitForTimeout(600) // pages slide in
      for (const v of (await new AxeBuilder({ page }).withTags(['wcag2aa']).analyze()).violations) if (v.id === 'color-contrast') issues.push(...v.nodes.map(n => `${r} ${n.target.join(' ')} ${n.any[0]?.message ?? ''}`))
    }
    expect(issues).toEqual([])
  })
})
