import AxeBuilder from '@axe-core/playwright'
import { expect, go, signIn, test, toast } from './fixtures'

const THEMES = ['Aurora', 'Glacier', 'Nebula', 'Emerald', 'Eclipse', 'Ember', 'Obsidian']
const look = (page: import('@playwright/test').Page) => page.evaluate(() => ({ ...document.documentElement.dataset, primary: document.documentElement.style.getPropertyValue('--primary') }) as Record<string, string>)
// Users pick a theme by clicking its card (the radio inside is visually hidden).
const pickTheme = (page: import('@playwright/test').Page, name: string) => page.locator('label.theme-card').filter({ has: page.getByRole('radio', { name: new RegExp(`^${name}`) }) }).click()
const contrastIssues = async (page: import('@playwright/test').Page, label: string) =>
  (await new AxeBuilder({ page }).withTags(['wcag2aa']).analyze()).violations
    .filter(v => v.id === 'color-contrast').flatMap(v => v.nodes.map(n => `${label} ${n.target.join(' ')}`))

test.describe('themes and appearance', () => {
  test('defaults to Aurora dark; every theme applies without reload and persists', async ({ app: page }) => {
    await signIn(page, '#/settings')
    expect(await look(page)).toMatchObject({ palette: 'aurora', scheme: 'dark', appearance: 'dark', primary: '#5085ff' })
    const seen = new Set<string>()
    for (const name of THEMES) {
      await pickTheme(page, name)
      const l = await look(page)
      expect(l.palette).toBe(name.toLowerCase())
      seen.add(l.primary)
    }
    expect(seen.size, 'each theme sets its own primary colour').toBe(THEMES.length)
    await pickTheme(page, 'Ember')
    await page.reload()
    await expect(page.locator('#main h1')).toBeVisible()
    expect(await look(page)).toMatchObject({ palette: 'ember', scheme: 'dark' })
    await expect(page.getByRole('radio', { name: /^Ember/ })).toBeChecked()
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
    expect((await look(page)).scheme).toBe('dark')
    expect(await page.locator('meta[name="theme-color"]').getAttribute('content')).toBe('#05070d')
  })

  test('invalid or obsolete stored preferences fall back to Aurora dark', async ({ app: page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('lifeos.theme', 'neon'); localStorage.setItem('lifeos.appearance', 'purple')
      localStorage.setItem('lifeos.motion', 'wild'); localStorage.setItem('lifeos.density', '1')
    })
    await signIn(page)
    expect(await look(page)).toMatchObject({ palette: 'aurora', scheme: 'dark', motion: 'standard', density: 'comfortable', primary: '#5085ff' })
  })

  test('reduced motion and static background stop the ambient animation; compact density tightens cards', async ({ app: page }) => {
    await signIn(page, '#/settings')
    const drift = () => page.evaluate(() => getComputedStyle(document.body, '::after').animationName)
    expect(await drift()).toBe('aurora')
    await page.getByRole('group', { name: 'Background' }).getByRole('button', { name: 'Static' }).click()
    expect(await drift()).toBe('none')
    await page.getByRole('group', { name: 'Background' }).getByRole('button', { name: 'Ambient' }).click()
    await page.getByRole('group', { name: 'Motion' }).getByRole('button', { name: 'Reduced' }).click()
    expect(await drift()).toBe('none')
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--dur').trim())).toMatch(/^0m?s$/)
    const pad = () => page.locator('.card').first().evaluate(e => getComputedStyle(e).paddingTop)
    const before = await pad()
    await page.getByRole('group', { name: 'Density' }).getByRole('button', { name: 'Compact' }).click()
    expect(parseFloat(await pad())).toBeLessThan(parseFloat(before))
  })

  test('core workflow still works after switching theme', async ({ app: page }) => {
    await signIn(page, '#/settings')
    await pickTheme(page, 'Obsidian')
    await page.getByRole('group', { name: 'Appearance' }).getByRole('button', { name: 'Light' }).click()
    await go(page, '#/tasks')
    await page.getByLabel('Add a task').fill('E2E themed task')
    await page.keyboard.press('Enter')
    const row = page.locator('li.task', { hasText: 'E2E themed task' })
    await row.getByRole('checkbox', { name: 'Complete E2E themed task' }).click()
    await expect(toast(page)).toContainText('Completed')
    await toast(page).getByRole('button', { name: 'Undo' }).click()
    await expect(page.locator('li.task', { hasText: 'E2E themed task' })).toBeVisible()
  })

  // One test per theme, so they run in parallel.
  for (const name of THEMES) test(`no contrast violations: ${name}, dark and light`, async ({ app: page }, info) => {
    test.skip(!!info.project.use.isMobile, 'colour is viewport-independent; mobile layout is covered by the core suite')
    test.setTimeout(90_000)
    await signIn(page)
    const issues: string[] = []
    for (const scheme of ['dark', 'light']) {
      await page.evaluate(([t, s]) => { localStorage.setItem('lifeos.theme', t); localStorage.setItem('lifeos.appearance', s) }, [name.toLowerCase(), scheme])
      await page.reload()
      for (const r of ['#/today', '#/tasks', '#/calendar', '#/goals', '#/insights', '#/settings']) {
        await go(page, r)
        await page.waitForTimeout(100)
        issues.push(...await contrastIssues(page, `${name}/${scheme} ${r}`))
      }
    }
    expect(issues).toEqual([])
  })
})
