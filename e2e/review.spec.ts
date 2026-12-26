// What the independent review of the release candidate found, each as the owner would meet it. “Now” is Monday 2026-12-28 with made-up records.
import type { Page } from '@playwright/test'
import { add, breath, expect, go, noHorizontalOverflow, openAdd, openLine, rows, setRows, signIn, test, toast } from './fixtures'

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

/** Another day for a task, through its panel. */
/** Undo in the older of two messages. A phone shows only the newest, so that one is closed first. */
const undoOlder = async (page: Page, text: string) => {
  if (page.viewportSize()!.width < 760) { await toast(page).getByRole('button', { name: 'Dismiss' }).last().click(); await breath(page) }
  await toast(page).locator('.toast', { hasText: text }).getByRole('button', { name: 'Undo' }).click()
}
const move = async (page: Page, title: string, day: string) => { const p = await openLine(page, title); await p.getByLabel('Another day').fill(day); await p.getByLabel('Another day').blur(); await expect.poll(async () => (await rows(page, 'tasks')).filter(t => t.title === title).map(t => t.focus_date)).toContain(day); await breath(page); await page.keyboard.press('Escape'); await expect(page.getByRole('dialog')).toBeHidden() }

test.describe('undo', () => {
  const task = async (page: Page, title: string) => (await rows(page, 'tasks')).filter(t => t.title === title)

  test('a deleted task comes back with its focus time, its marks, its link to Classroom and the day it was made', async ({ app }) => {
    await start(app, '09:40', '?google#/tasks')
    const [t] = await task(app, 'Plate 5: shear and moment diagrams'), sessions = await rows(app, 'focus_sessions'), items = await rows(app, 'source_items'), marks = await rows(app, 'assessments')
    const session = { ...sessions[0], id: crypto.randomUUID(), task_id: t.id }, item = items.find(i => i.kind === 'work' && !i.task_id)!, mark = marks.find(m => !m.task_id)!
    await setRows(app, 'focus_sessions', [...sessions, session])
    await setRows(app, 'source_items', items.map(i => (i.id === item.id ? { ...i, task_id: t.id } : i)))
    await setRows(app, 'assessments', marks.map(m => (m.id === mark.id ? { ...m, task_id: t.id } : m)))
    await setRows(app, 'tasks', (await rows(app, 'tasks')).map(x => (x.id === t.id ? { ...x, created_at: '2026-11-02T01:00:00.000Z' } : x)))
    await fresh(app)
    const linked = async () => [(await rows(app, 'focus_sessions')).find(r => r.id === session.id), (await rows(app, 'source_items')).find(r => r.id === item.id), (await rows(app, 'assessments')).find(r => r.id === mark.id)].map(r => r?.task_id)
    expect(await linked()).toEqual([t.id, t.id, t.id])
    await (await openLine(app, t.title as string)).getByRole('button', { name: 'All fields' }).click()
    await app.getByRole('dialog', { name: /^Edit/ }).getByRole('button', { name: 'Delete' }).click()
    await expect(toast(app)).toContainText('Deleted “Plate 5')
    await expect.poll(linked).toEqual([null, null, null])
    await toast(app).getByRole('button', { name: 'Undo' }).click()
    await expect.poll(linked).toEqual([t.id, t.id, t.id])
    expect((await task(app, t.title as string)).map(x => +new Date(x.created_at as string))).toEqual([Date.parse('2026-11-02T01:00:00.000Z')])
  })

  test('of the older of two moves leaves the newer one alone', async ({ app }) => {
    await start(app, '09:40', '#/tasks')
    const title = 'Cut balsa members', day = async () => (await task(app, title))[0].focus_date
    await move(app, title, TOM)
    await move(app, title, '2027-01-02')
    await undoOlder(app, 'moved to tomorrow')
    await expect(toast(app)).toContainText('“Cut balsa members” was changed after that, so it stays as it is now')
    expect(await day()).toBe('2027-01-02')
  })
})

test.describe('a repeating task', () => {
  const title = 'Strength session: lower body', open = async (page: Page) => (await rows(page, 'tasks')).filter(t => t.title === title && t.status !== 'completed')
  const tick = async (page: Page) => page.getByRole('checkbox', { name: new RegExp(title) }).first().click()
  test('that is opened again has one open copy, and Undo puts both back', async ({ app }) => {
    await start(app, '09:40', '#/tasks')
    const [was] = await open(app)
    await tick(app)
    await expect.poll(async () => (await open(app)).map(t => t.id === was.id)).toEqual([false])
    const [next] = await open(app)
    await go(app, '#/tasks?view=done')
    await breath(app)
    await tick(app)
    await expect(toast(app)).toContainText('is open again. The next one waits until it is done')
    await expect.poll(async () => (await open(app)).map(t => t.id)).toEqual([was.id])
    await toast(app).locator('.toast', { hasText: 'is open again' }).getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => (await open(app)).map(t => t.id)).toEqual([next.id])
  })
  test('keeps the next one when it was changed, and says so', async ({ app }) => {
    await start(app, '09:40', '#/tasks')
    const [was] = await open(app)
    await tick(app)
    await expect(toast(app)).toContainText('comes back')
    const [next] = (await open(app)).filter(t => t.id !== was.id)
    await app.clock.setFixedTime(at('09:42'))
    await move(app, title, '2027-01-02')
    const both = async () => expect.poll(async () => (await open(app)).map(t => t.id).sort()).toEqual([was.id, next.id].sort())
    await undoOlder(app, 'comes back')
    await expect(toast(app)).toContainText('The next “Strength session: lower body” stays, because you changed it')
    await both()
  })
})

test('Study says when Classroom and the task name different days, and leads to the task', async ({ app }) => {
  await start(app, '09:40', '?google#/today')
  await go(app, `#/study/${(await rows(app, 'tasks')).find(t => t.title === 'Plate 5: shear and moment diagrams')!.subject_id}`)
  const plate = app.getByRole('region', { name: 'In Google Classroom' }).getByRole('listitem').filter({ hasText: 'Your task says' })
  await expect(plate).toHaveText(/Due Fri, Jan 1, 11:59\sPM\. Your task says Thu, Dec 31\. Compare/)
  await plate.getByRole('button', { name: 'Compare' }).click()
  await expect(app.getByText('It is due Fri, Jan 1, 11:59 PM there.')).toBeVisible()
})

test('the grade instrument says what its numbers rest on', async ({ app }) => {
  await start(app, '09:40', '#/study')
  const id = new URL(app.url()).hash.match(/study\/([^?]+)/)?.[1] ?? (await app.locator('.courses a[aria-current]').getAttribute('href'))!.match(/study\/([^?]+)/)![1]
  const cats = (await rows(app, 'grading_categories')).filter(c => c.subject_id === id), marks = (await rows(app, 'assessments')).filter(a => a.subject_id === id)
  const over = cats.filter(c => marks.some(m => m.category_id === c.id) && marks.filter(m => m.category_id === c.id).every(m => m.score != null)).map(c => c.name as string)
  expect(over.length).toBeGreaterThan(0)
  const note = app.getByText(/^Taken as finished, because every mark there has points: /)
  for (const name of over) await expect(note).toContainText(name)
  await expect(app.getByRole('list', { name: 'The hundred points of this course' }).getByRole('button').first()).toContainText('From the marks entered so far. A new one in the same part changes it.')
  // One more mark that is still to come opens the part again.
  const [first] = cats.filter(c => over.includes(c.name as string)), one = marks.find(m => m.category_id === first.id)!
  await setRows(app, 'assessments', [...(await rows(app, 'assessments')), { ...one, id: crypto.randomUUID(), title: 'One more', score: null, graded_on: null }])
  await fresh(app)
  await expect(app.getByRole('heading', { name: 'Marks' })).toBeVisible()
  await expect(note.filter({ hasText: first.name as string })).toHaveCount(0)
})

test('a time without AM or PM is a waking hour, and the add line says so', async ({ app }) => {
  await start(app)
  const add = await openAdd(app)
  await add.fill('meet Ana tomorrow 3:00')
  await expect(app.getByText('3:00 is read as 3:00 PM.')).toBeVisible()
  await add.press('Enter')
  await expect.poll(async () => JSON.stringify([...(await rows(app, 'events')), ...(await rows(app, 'tasks'))].filter(r => /meet Ana/i.test(r.title as string)).map(r => r.start_at ?? r.due_at))).toBe(JSON.stringify([iso('15:00', TOM)]))
})

test('a panel whose opener has gone leaves the focus on the page', async ({ app }) => {
  await start(app)
  const link = app.getByRole('link', { name: 'Today’s briefing' })
  await link.focus()
  await app.keyboard.press('Enter')
  await expect(app.getByRole('dialog')).toBeVisible()
  await expect(app.locator('.brief-line')).toHaveCount(0) // it was read
  await app.keyboard.press('Escape')
  await expect(app.getByRole('dialog')).toHaveCount(0)
  await expect.poll(() => app.evaluate(() => document.activeElement?.id)).toBe('main')
  // An opener that is still there gets it back, as before.
  const settings = app.getByRole('button', { name: /^Add or find/ }).first()
  if (await settings.isVisible()) { await settings.focus(); await app.keyboard.press('Enter'); await app.keyboard.press('Escape'); await expect(settings).toBeFocused() }
})

test.describe('the calendar', () => {
  test('keeps every day of the week within a phone', async ({ app }) => {
    test.skip(app.viewportSize()!.width >= 760, 'phones only')
    await start(app, '09:40', '?google#/calendar')
    for (let i = 0; i < 7; i++) {
      await go(app, `#/calendar?on=${new Date(Date.UTC(2026, 11, 28 + i)).toISOString().slice(0, 10)}`)
      await expect(app.locator('.slat, .gap').first()).toBeAttached()
      await noHorizontalOverflow(app)
    }
  })

  test('cuts no time and no place in the week, and what overlaps keeps its time', async ({ app }) => {
    test.skip(app.viewportSize()!.width < 1000, 'a phone shows one day at a time')
    await app.setViewportSize({ width: 1440, height: 900 })
    await start(app, '09:40', '?google#/calendar')
    await expect(app.locator('.week .slat', { hasText: 'Site visit: flyover works' })).toBeVisible()
    const blocks = await app.evaluate(() => [...document.querySelectorAll<HTMLElement>('.week .slat')].map(s => {
      const box = s.getBoundingClientRect(), facts = [...s.querySelectorAll('.num > i:not(.flag)')].map(i => {
        const r = document.createRange(); r.selectNodeContents(i); const t = r.getBoundingClientRect(), line = i.getBoundingClientRect()
        const away = t.top >= line.bottom - 2 || t.left >= box.right - 1 || t.top >= box.bottom - 2
        return { text: i.textContent!.replace(/^[, ]+/, ''), whole: !away && t.right <= box.right + 1 && t.bottom <= box.bottom + 3, away }
      })
      return { title: s.querySelector('b')!.textContent!, high: box.height, shown: facts.filter(f => f.whole).map(f => f.text), cut: facts.filter(f => !f.whole && !f.away).map(f => f.text) }
    }))
    expect(blocks.length).toBeGreaterThan(10)
    expect(blocks.filter(b => b.cut.length)).toEqual([])
    expect(blocks.find(b => b.title === 'Site visit: flyover works')!.shown).toEqual(['2:00 PM', 'to 5:00 PM', 'North gate'])
    for (const b of blocks.filter(b => b.high > 70 && b.title !== 'DEMO 103 field work')) expect(b.shown, b.title).toContainEqual(expect.stringMatching(/^\d+:\d\d\s[AP]M$/))
  })

  test('names the lectures whole in the month, with their time', async ({ app }) => {
    test.skip(app.viewportSize()!.width < 1000, 'a phone shows dots in the month')
    await app.setViewportSize({ width: 1440, height: 900 })
    await start(app, '09:40', '#/calendar?view=month')
    const first = app.locator('.month td').filter({ hasText: 'DEMO 101 lecture' }).first()
    await expect(first.locator('em')).toHaveText('8:00 AM')
    expect(await first.locator('b', { hasText: 'DEMO 101' }).evaluate(b => b.scrollWidth <= b.clientWidth && b.scrollHeight <= b.clientHeight + 2)).toBe(true)
  })
})

test('on a phone the add line stops before the close button, and only the newest message stands over the work', async ({ app }) => {
  test.skip(app.viewportSize()!.width >= 760, 'phones only')
  await start(app)
  const box = await openAdd(app)
  await box.fill('Quiz 2 DEMO 102 Friday 9am')
  const [words, x] = await Promise.all([box.evaluate((e: HTMLInputElement) => { const r = e.getBoundingClientRect(); return { right: r.right - parseFloat(getComputedStyle(e).paddingRight), whole: e.scrollWidth <= e.clientWidth } }), app.locator('.find-close').boundingBox()])
  expect(words.whole).toBe(true)
  expect(words.right).toBeLessThanOrEqual(x!.x + 4)
  await box.press('Enter')
  await expect(app.locator('.toast:visible')).toHaveCount(1)
  await add(app, 'Buy graph paper tomorrow')
  await expect(app.locator('.toast:visible')).toHaveCount(1)
  await expect(app.locator('.toast:visible')).toContainText('Buy graph paper')
})
