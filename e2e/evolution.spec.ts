// Workflows added in 0.2.0, on the synthetic demo data. The clock is fixed so results do not depend on when the tests run.
import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'
import { expect, go, signIn, test, toast } from './fixtures'

type Row = Record<string, unknown>
const rows = (page: Page, table: string) => page.evaluate(t => (window as never as { __lifeosDemo: { rows: (t: string) => Row[] } }).__lifeosDemo.rows(t), table)
const NOW = new Date('2026-12-23T02:00:00Z') // Wednesday 10:00 in Manila

test.beforeEach(async ({ page }) => { await page.clock.install({ time: NOW }) })

test('capture reads a line, shows what it understood, and lets a fragment stay as text', async ({ app: page }) => {
  await signIn(page)
  await page.keyboard.press('Control+k')
  const dlg = page.getByRole('dialog', { name: 'Quick capture' })
  await page.keyboard.type('Quiz 3 #DEMO101 fri 9am p1 45min')
  await expect(dlg.locator('.chip-field')).toHaveCount(5)
  await expect(dlg.getByRole('button', { name: 'Requirement' })).toHaveAttribute('aria-pressed', 'true')
  await dlg.getByRole('button', { name: 'Keep “45min” as plain text' }).click()
  await dlg.getByRole('button', { name: 'Save' }).click()
  await expect(toast(page)).toContainText('Requirement added')
  const t = (await rows(page, 'tasks')).find(r => r.title === 'Quiz 3 45min')!
  expect(t).toMatchObject({ kind: 'requirement', due_at: '2026-12-25T01:00:00.000Z', priority: 4, estimate_min: null, subject_id: '00000000-0000-4000-9000-000000000101' })
  expect((await rows(page, 'academic_requirements')).find(r => r.task_id === t.id)).toMatchObject({ requirement_type: 'quiz' })
})

test('several lines become several items; an open task with the same title is pointed out', async ({ app: page }) => {
  await signIn(page)
  await page.keyboard.press('Control+k')
  const dlg = page.getByRole('dialog', { name: 'Quick capture' }), box = dlg.getByLabel('What is on your mind?')
  await box.fill('pay electricity bill')
  await expect(dlg.getByRole('status')).toContainText('You already have “Pay electricity bill” open')
  await box.fill('Print plates tomorrow\nOrg dinner sat 6-8pm\nidea for the bridge\nWatch Friday tomorrow')
  await expect(dlg.getByRole('listitem')).toHaveCount(4)
  await dlg.getByRole('button', { name: 'Keep “Watch Friday tomorrow” as typed' }).click()
  await dlg.getByRole('button', { name: 'Add 4 items' }).click()
  await expect(toast(page)).toContainText('4 items added')
  expect((await rows(page, 'inbox_items')).some(r => r.content === 'Watch Friday tomorrow')).toBe(true)
  expect((await rows(page, 'tasks')).find(r => r.title === 'Print plates')).toMatchObject({ due_date: '2026-12-24' })
  expect((await rows(page, 'events')).find(r => r.title === 'Org dinner')).toMatchObject({ start_at: '2026-12-26T10:00:00.000Z', end_at: '2026-12-26T12:00:00.000Z' })
  expect((await rows(page, 'inbox_items')).some(r => r.content === 'idea for the bridge')).toBe(true)
})

test('plan my day proposes free time only, saves on approval, and undoes', async ({ app: page }) => {
  await signIn(page)
  await page.getByRole('button', { name: 'Plan my day' }).click()
  const dlg = page.getByRole('dialog', { name: 'Plan today' })
  await expect(dlg.locator('.plan-list li')).toHaveCount(2)
  await dlg.getByRole('button', { name: /Leave out Pay electricity bill/ }).click()
  await dlg.getByRole('button', { name: 'Add 1 to schedule' }).click()
  await expect(toast(page)).toContainText('1 block added')
  const t = async () => (await rows(page, 'tasks')).find(r => r.title === 'Review lecture notes on beam deflection')!
  const planned = await t()
  expect(planned.scheduled_start).toBe('2026-12-23T02:00:00.000Z')
  for (const e of [['2026-12-23T07:00:00.000Z', '2026-12-23T08:00:00.000Z']]) expect(String(planned.scheduled_end) <= e[0] || String(planned.scheduled_start) >= e[1]).toBe(true) // clear of the 3 PM meeting
  await toast(page).getByRole('button', { name: 'Undo' }).click()
  await expect.poll(async () => (await t()).scheduled_start).toBeNull()
})

test('focus session: survives a reload, records minutes, and Done completes the task', async ({ app: page }) => {
  await signIn(page)
  const card = page.locator('section', { has: page.getByRole('heading', { name: 'Next up' }) })
  const title = await card.locator('.next-title').textContent()
  await card.getByRole('button', { name: 'Start focus' }).click()
  const bar = page.getByRole('region', { name: 'Focus session' })
  await expect(bar).toContainText(title!)
  await expect.poll(async () => (await rows(page, 'focus_sessions')).filter(r => !r.ended_at).length).toBe(1)
  await page.reload()
  await expect(bar).toBeVisible()
  await page.clock.fastForward('25:00')
  await expect(bar.getByRole('timer')).toHaveAttribute('aria-label', /^25 of/)
  await bar.getByRole('button', { name: 'Done' }).click()
  await expect(bar).toHaveCount(0)
  const mine = async () => (await rows(page, 'focus_sessions')).find(r => String(r.started_at) >= NOW.toISOString())!
  await expect.poll(async () => { const s = await mine(); return Math.round((Date.parse(String(s.ended_at)) - Date.parse(String(s.started_at))) / 60000) }).toBe(25)
  const id = (await mine()).task_id
  await expect.poll(async () => (await rows(page, 'tasks')).find(r => r.id === id)?.status).toBe('completed')
})

test('a forgotten session asks how long the work took, and can be corrected later', async ({ app: page }) => {
  await signIn(page)
  await page.getByRole('button', { name: 'Start focus' }).click()
  const bar = page.getByRole('region', { name: 'Focus session' }), mine = async () => (await rows(page, 'focus_sessions')).find(r => String(r.started_at) >= NOW.toISOString()), length = async () => { const s = await mine(); return s && Math.round((Date.parse(String(s.ended_at)) - Date.parse(String(s.started_at))) / 60000) }
  await expect(bar).toBeVisible()
  await page.clock.fastForward('09:00:00')
  await bar.getByRole('button', { name: 'Stop' }).click()
  const dlg = page.getByRole('dialog', { name: 'How long did you work?' })
  await expect(dlg).toContainText('9 h')
  await page.keyboard.press('Escape') // never mind: it keeps running
  await expect(bar).toBeVisible()
  await bar.getByRole('button', { name: 'Stop' }).click()
  await dlg.getByLabel('Minutes worked').fill('50')
  await dlg.getByRole('button', { name: 'Save' }).click()
  await expect.poll(length).toBe(50)
  await go(page, '#/insights')
  await page.getByText('Recent sessions').click()
  await page.getByRole('button', { name: /^Change session/ }).first().click()
  const edit = page.getByRole('dialog', { name: 'Change this session' })
  await edit.getByLabel('Minutes worked').fill('20')
  await edit.getByRole('button', { name: 'Save' }).click()
  await expect.poll(length).toBe(20)
  await page.getByRole('button', { name: /^Change session/ }).first().click()
  await edit.getByRole('button', { name: 'Discard session' }).click()
  await expect.poll(mine).toBeUndefined()
})

test('an overdue task moves in one step and back; keys alone move nothing', async ({ app: page }) => {
  await signIn(page)
  const due = async () => (await rows(page, 'tasks')).find(r => r.title === 'Pay electricity bill')!.due_date, before = await due()
  await page.getByRole('button', { name: 'Move Pay electricity bill' }).focus()
  for (const k of ['ArrowDown', 'ArrowDown', 't']) await page.keyboard.press(k)
  expect(await due()).toBe(before)
  await page.keyboard.press('Enter')
  const dlg = page.getByRole('dialog', { name: 'Move Pay electricity bill' })
  await dlg.getByLabel('Another day').fill('2027-01-09')
  await dlg.getByRole('button', { name: 'Move', exact: true }).click()
  await expect.poll(due).toBe('2027-01-09')
  await toast(page).getByRole('button', { name: 'Undo' }).click()
  await expect.poll(due).toBe(before)
  await page.getByRole('button', { name: 'Move Pay electricity bill' }).click()
  await dlg.getByRole('button', { name: /^Tomorrow/ }).click()
  await expect(toast(page)).toContainText('moved to Tomorrow')
  await expect(page.locator('#overdue')).toHaveCount(0)
  await toast(page).getByRole('button', { name: 'Undo' }).click()
  await expect(page.locator('#overdue')).toContainText('Pay electricity bill')
})

test('Today can be rearranged, keeps the arrangement, and resets', async ({ app: page }) => {
  await signIn(page)
  const heads = () => page.locator('.main-col > section h2').allTextContents()
  await page.getByRole('button', { name: 'Customize Today' }).click()
  const dlg = page.getByRole('dialog', { name: 'Customize Today' })
  await dlg.getByRole('button', { name: 'Move Today’s priorities up' }).click()
  await dlg.getByRole('checkbox', { name: 'Upcoming deadlines' }).uncheck()
  await dlg.getByRole('button', { name: 'Save' }).click()
  await expect(dlg).toBeHidden()
  await page.reload()
  await expect(page.locator('#main h1')).toBeVisible()
  expect((await heads()).slice(0, 2)).toEqual(['Today’s priorities', 'Next up'])
  await expect(page.getByRole('heading', { name: 'Upcoming deadlines' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Customize Today' }).click()
  await dlg.getByRole('button', { name: 'Reset to default' }).click()
  await expect(page.getByRole('heading', { name: 'Upcoming deadlines' })).toBeVisible()
})

test('search finds records and pages from the keyboard', async ({ app: page }) => {
  await signIn(page)
  await page.locator('body').press('/')
  const box = page.getByRole('combobox', { name: 'Search' })
  await expect(box).toBeFocused()
  await page.keyboard.type('beam')
  await expect(page.getByRole('option').first()).not.toContainText('Done') // open work before finished work
  await box.fill('insi')
  await page.keyboard.press('Enter')
  await expect(page.locator('#main h1')).toHaveText('Insights')
})

test('goals and habits: create, link, log once per day, archive', async ({ app: page }) => {
  await signIn(page, '#/goals')
  await page.getByRole('button', { name: 'Goal', exact: true }).click()
  const g = page.getByRole('dialog', { name: 'New goal' })
  await expect(g.getByLabel('Goal', { exact: true })).toBeFocused()
  await page.keyboard.type('E2E goal')
  await g.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('article', { name: 'E2E goal' })).toContainText('No measure yet')
  await page.getByRole('button', { name: 'Habit', exact: true }).click()
  const h = page.getByRole('dialog', { name: 'New habit' })
  await page.keyboard.type('E2E habit')
  await h.getByRole('button', { name: 'Set weekdays' }).click()
  await h.getByRole('button', { name: 'Save' }).click()
  await expect(h.getByRole('alert')).toContainText('Pick at least one weekday')
  await h.getByRole('button', { name: 'Wed' }).click()
  await h.getByRole('button', { name: 'Save' }).click()
  await go(page, '#/today')
  const box = page.getByRole('checkbox', { name: 'E2E habit, today' })
  await box.click()
  await expect(box).toHaveAttribute('aria-checked', 'true')
  const id = (await rows(page, 'habits')).find(r => r.name === 'E2E habit')!.id
  await expect.poll(async () => (await rows(page, 'habit_logs')).filter(r => r.habit_id === id).length).toBe(1)
  await box.click()
  await expect.poll(async () => (await rows(page, 'habit_logs')).filter(r => r.habit_id === id).length).toBe(0)
})

test('a pasted schedule sets up subjects and classes, and pasting it again adds nothing', async ({ app: page }) => {
  await signIn(page, '#/academics')
  const paste = async () => {
    await page.getByRole('button', { name: 'Paste schedule' }).click()
    const dlg = page.getByRole('dialog', { name: 'Paste a class schedule' })
    await dlg.getByLabel(/Your registration form/).fill('CE 411\tStructural Theory\t3\tMWF 7:00AM-8:00AM\tRM 301\nMATH 101 | Calculus | 4 | TTH 1:00-2:30 PM | LB 204')
    await dlg.getByRole('button', { name: 'Add 2 subjects' }).click()
    await expect(dlg).toBeHidden()
  }
  const count = async () => [(await rows(page, 'subjects')).length, (await rows(page, 'events')).length]
  const before = await count()
  await paste()
  expect(await count()).toEqual([before[0] + 2, before[1] + 2])
  const e = (await rows(page, 'events')).find(r => r.title === 'CE 411 class')!
  expect(e).toMatchObject({ kind: 'class', location: 'RM 301', recurrence: { freq: 'weekly', byWeekday: [1, 3, 5] } })
  await paste()
  expect(await count()).toEqual([before[0] + 2, before[1] + 2])
  await page.getByRole('button', { name: 'Paste schedule' }).click()
  const dlg = page.getByRole('dialog', { name: 'Paste a class schedule' })
  await dlg.getByLabel(/Your registration form/).fill('CE 412 Hydraulics MWF 1:00-2:30')
  await expect(dlg.locator('.note.warn')).toContainText('has no AM or PM')
  await dlg.getByLabel('First day of classes').fill('')
  await dlg.getByRole('button', { name: 'Add 1 subject' }).click()
  await expect(dlg.getByRole('alert')).toContainText('Set the first day of classes')
})

test('insights match the known demo records', async ({ app: page }) => {
  await signIn(page, '#/insights')
  // Demo: 7 tasks finished in the last 30 days; 485 tracked minutes; 6 tasks with estimate and tracked time, median 1.33.
  await expect(page.getByRole('region', { name: 'Tasks completed' }).locator('.big-num')).toHaveText('7')
  await expect(page.getByRole('region', { name: 'Tracked focus' }).locator('.big-num')).toHaveText('8 h 5 min')
  await expect(page.getByRole('region', { name: 'Finished on time' })).toContainText('6 of 8 deadlines')
  await expect(page.locator('section', { has: page.getByRole('heading', { name: 'Estimates against real time' }) })).toContainText('1.33×')
})

test('leaving a form with changes asks first, inside the app', async ({ app: page }) => {
  await signIn(page, '#/tasks')
  await page.getByRole('button', { name: 'New task' }).click()
  await page.keyboard.type('Half-written')
  await page.keyboard.press('Escape')
  const sure = page.getByRole('dialog', { name: 'Discard unsaved changes?' })
  await expect(sure.getByRole('button', { name: 'Cancel' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog', { name: 'New task' }).getByLabel('Title')).toHaveValue('Half-written')
  await page.keyboard.press('Escape')
  await sure.getByRole('button', { name: 'Discard' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('connecting Claude: asks the signed-in owner, and refuses anyone posing as Claude', async ({ app: page }) => {
  await page.goto('./?authorization_id=claude')
  await expect(page.getByLabel('Password')).toBeVisible() // sign in first; the request is kept
  await page.getByLabel('Email').fill('demo@example.test')
  await page.getByLabel('Password').fill('demo-password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('heading', { name: 'Let Claude use your LifeOS?' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Do not allow' })).toBeVisible()
  await page.goto('./?authorization_id=impostor')
  await expect(page.getByRole('alert')).toContainText('is not Claude')
  await expect(page.getByRole('button', { name: 'Allow Claude' })).toHaveCount(0)
  await page.goto('./?authorization_id=used')
  await expect(page.getByRole('alert')).toContainText('expired or was already used')
})

test('the website creates the code for the artifact, and takes back what a chat changed', async ({ app: page }) => {
  await page.goto('./?connector#/today')
  await page.getByLabel('Email').fill('demo@example.test')
  await page.getByLabel('Password').fill('demo-password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.locator('#main h1').waitFor()
  const task = (await rows(page, 'tasks')).find(r => r.title === 'Pay electricity bill')!
  await page.evaluate(([key, at, priority]) => (window as any).__lifeosDemo.setRows('activity', [{ id: '70000000-0000-4000-8000-000000000001', source: 'connector', action: 'update_task', summary: 'Pay electricity bill: priority 4', undone_at: null, created_at: '2026-12-23T01:00:00.000Z', updated_at: '2026-12-23T01:00:00.000Z',
    undo: { ops: [{ op: 'update', table: 'tasks', key, patch: { priority: priority === 1 ? 2 : 1 }, at }] } }]), [task.id, task.updated_at, task.priority] as const)
  await go(page, '#/settings')
  await page.getByRole('button', { name: 'Create a code' }).click()
  await expect(page.getByLabel('Code for the artifact')).toHaveValue(/^demo0code/)
  await expect(page.getByText('from a chat')).toBeVisible()
  await page.getByRole('button', { name: 'Undo: Pay electricity bill: priority 4' }).click()
  await expect(toast(page)).toContainText('Undone')
  expect((await rows(page, 'tasks')).find(r => r.id === task.id)!.priority).toBe(task.priority === 1 ? 2 : 1)
})

test.describe('a page that cannot be fetched', () => {
  test.use({ serviceWorkers: 'block', allowConsole: /Failed to load resource|ERR_FAILED|dynamically imported module|Goals/ }) // the service worker would answer from its copy
  test('says so and offers a reload, instead of blaming the records', async ({ app: page }) => {
    await page.route(/assets\/Goals/, r => r.abort())
    await signIn(page)
    await go(page, '#/goals')
    await expect(page.getByRole('heading', { name: 'This page could not be loaded' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Reload LifeOS' })).toBeVisible()
    await page.unroute(/assets\/Goals/)
    await page.getByRole('button', { name: 'Reload LifeOS' }).click()
    await expect(page.getByRole('heading', { name: 'Goals and habits' }).first()).toBeVisible()
  })
})

test('the new dialogs have no serious accessibility problem, dark and light', async ({ app: page }) => {
  await signIn(page)
  const found: string[] = [], scan = async (what: string) => {
    for (const x of (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()).violations) if (x.impact === 'serious' || x.impact === 'critical') found.push(`${what}: ${x.id} ${x.nodes.map(n => n.target.join(' ')).slice(0, 3).join(' | ')}`)
  }
  for (const look of ['dark', 'light']) {
    await page.evaluate(x => localStorage.setItem('lifeos.appearance', x), look)
    await page.reload()
    await page.getByRole('button', { name: 'Move Pay electricity bill' }).click()
    await page.waitForTimeout(400)
    await scan(`${look} move`)
    await page.keyboard.press('Escape')
    await page.keyboard.press('Control+k')
    await page.getByLabel('What is on your mind?').fill('Print plates tomorrow\nsite visit jan 26-28')
    await page.waitForTimeout(400)
    await scan(`${look} capture`)
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: 'Plan my day' }).click()
    await page.waitForTimeout(400)
    await scan(`${look} plan`)
    await page.keyboard.press('Escape')
  }
  expect(found).toEqual([])
})
