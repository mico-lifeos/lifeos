// What the independent review of the release candidate found, each as the owner would meet it. “Now” is Monday 2026-12-28 with made-up records.
import type { Page } from '@playwright/test'
import { expect, go, noHorizontalOverflow, openAdd, rows, setRows, signIn, test } from './fixtures'

const DAY = '2026-12-28', TOM = '2026-12-29', at = (time: string, day = DAY) => new Date(`${day}T${time}:00+08:00`), iso = (time: string, day = DAY) => at(time, day).toISOString()
const start = async (page: Page, time = '09:40', path = '#/today') => { await page.clock.setFixedTime(at(time)); await signIn(page, path) }
const change = async (page: Page, table: string, title: string, patch: object) => setRows(page, table, (await rows(page, table)).map(r => (r.title === title ? { ...r, ...patch } : r)))
/** Another event like one of the sample, with its own values. */
const event = async (page: Page, x: object) => { const all = await rows(page, 'events'), one = all.find(e => e.title === 'Org meeting')!; await setRows(page, 'events', [...all, { ...one, id: crypto.randomUUID(), category_id: null, ...x }]) }
/** Rows written past the app are read again when the page loads. */
const fresh = async (page: Page) => { await page.reload(); await expect(page.locator('#main h1')).toBeAttached() }

test.describe('exams', () => {
  test('one kept as school work stands in its day at its hour, and is never offered as work', async ({ app, isMobile }) => {
    await start(app)
    await change(app, 'tasks', 'Final exam', { due_at: iso('13:00') })
    await fresh(app)
    const day = app.locator(isMobile ? '.day-list, .daylist, .page' : '.rail').first()
    await expect(day.getByText('Final exam').first()).toBeVisible()
    await expect(app.locator('.also').getByText('Final exam')).toHaveCount(0)
    await go(app, '#/today?plan=1')
    await expect(app.getByRole('region', { name: 'Suggested plan' })).toBeVisible()
    await expect(app.getByRole('region', { name: 'Suggested plan' }).getByText('Final exam')).toHaveCount(0)
    await go(app, '#/calendar?view=day')
    await expect(app.locator('#main').getByText('Final exam').first()).toBeVisible()
    await noHorizontalOverflow(app)
  })

  test('one from a syllabus is announced before its day, and stands over the day itself', async ({ app }) => {
    await start(app, '22:30')
    await event(app, { title: 'Midterm Examination', kind: 'exam', all_day: true, start_at: null, end_at: null, start_date: TOM, end_date: TOM })
    await fresh(app)
    await expect(app.getByText(/^Midterm Examination is tomorrow\.$/)).toBeVisible()
    await expect(app.locator('.below').getByText('Midterm Examination')).toBeVisible()
    await app.clock.setFixedTime(at('07:10', TOM))
    await fresh(app)
    await expect(app.locator('.all-day')).toHaveText('All day: Midterm Examination.')
    await app.locator('.all-day').getByRole('button').click()
    await expect(app.getByRole('dialog')).toBeVisible()
  })
})

test.describe('questions', () => {
  const ask = async (page: Page, q: string) => { const box = await openAdd(page); await box.fill(q); await box.press('Enter'); return page.getByRole('region', { name: 'Answer' }) }
  test('about the next class or exam and about a named day are answered, and add nothing', async ({ app }) => {
    await start(app)
    const before = (await rows(app, 'tasks')).length
    for (const [q, head] of [['When is my next class?', /^DEMO 102 lecture is tomorrow at 10:00\sAM\.$/], ['What is my next exam?', /^Final exam is on Sat, Jan 9 at 8:00\sAM\.$/], ['What do I have on Friday?', /^Friday starts with /], ['What is due tomorrow?', /^1 deadline tomorrow\.$/]] as const) {
      await expect((await ask(app, q)).getByRole('heading')).toHaveText(head)
      await app.keyboard.press('Escape')
      await expect(app.locator('#q')).toBeHidden()
    }
    expect((await rows(app, 'tasks')).length).toBe(before)
  })
  test('that nothing here can answer say so instead of becoming a task', async ({ app }) => {
    await start(app)
    const before = (await rows(app, 'tasks')).length
    await expect((await ask(app, 'What is the capital of Peru?')).getByRole('heading')).toHaveText('LifeOS cannot answer that by itself.')
    expect((await rows(app, 'tasks')).length).toBe(before)
  })
})

test('late work that only Classroom knows is named beside the number of late tasks', async ({ app }) => {
  await start(app, '07:20', '?google#/tasks')
  await expect(app.locator('h1')).toContainText('one late')
  const also = app.locator('.also-late')
  await expect(also).toContainText(/^Google Classroom also lists .+ as late\.$/)
  await go(app, '#/today')
  await expect(app.locator('.also-late')).toBeVisible()
  await also.getByRole('button').first().click()
  await expect(app.getByRole('dialog').getByText('Google Classroom').first()).toBeVisible()
})
