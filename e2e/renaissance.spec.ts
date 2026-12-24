// The day as a road, two weeks of load, the task beside the page, money and notes. Synthetic data, fixed clock.
import { add, expect, go, newTask, panel, rows, signIn, test, toast } from './fixtures'

const NOW = new Date('2026-12-23T02:00:00Z') // Wednesday 10:00 in Manila
const REVIEW = 'Review lecture notes on beam deflection', BILL = 'Pay electricity bill'
test.beforeEach(async ({ page }) => { await page.clock.install({ time: NOW }) })

test('Now: suggested times are only suggestions until placed, avoid what is fixed, and come back with Undo', async ({ app: page }) => {
  await signIn(page)
  const road = page.getByRole('region', { name: 'Today, hour by hour' })
  await expect(road.getByRole('button', { name: /^Suggested:/ })).toHaveCount(2)
  const saved = async (title: string) => (await rows(page, 'tasks')).find(r => r.title === title)!
  expect((await saved(REVIEW)).scheduled_start).toBeNull()
  await page.getByRole('button', { name: 'Place all 2' }).click()
  await expect(toast(page)).toContainText('2 tasks placed on today')
  for (const title of [REVIEW, BILL]) {
    const t = await saved(title), a = Date.parse(String(t.scheduled_start)), b = Date.parse(String(t.scheduled_end))
    expect(a).toBeGreaterThanOrEqual(+NOW)
    expect(b <= Date.parse('2026-12-23T07:00:00Z') || a >= Date.parse('2026-12-23T08:00:00Z'), `${title} is clear of the 3 PM meeting`).toBe(true)
  }
  await expect(road.getByRole('button', { name: new RegExp(`^${REVIEW}.*Your work`) })).toBeVisible()
  await toast(page).getByRole('button', { name: 'Undo' }).click()
  await expect.poll(async () => (await saved(REVIEW)).scheduled_start).toBeNull()
  await road.getByRole('button', { name: new RegExp(`^Suggested: ${BILL}`) }).click() // one press on the road places it
  await expect(toast(page)).toContainText(`“${BILL}” is set for`)
  await expect.poll(async () => (await saved(BILL)).scheduled_start).not.toBeNull()
})

test('Now: free time takes work at an exact time, without dragging', async ({ app: page }) => {
  await signIn(page)
  await page.getByRole('button', { name: /^Free ?, 6:45 PM/ }).click()
  const dlg = page.getByRole('dialog', { name: '6:45 PM to 10 PM' })
  await dlg.getByLabel('Start at').fill('05:00')
  await expect(dlg.getByText('Choose a time from 6:45 PM')).toBeVisible()
  await expect(dlg.getByRole('button', { name: BILL })).toHaveCount(0)
  await dlg.getByLabel('Start at').fill('20:15')
  await dlg.getByRole('button', { name: new RegExp(BILL) }).click()
  await expect.poll(async () => (await rows(page, 'tasks')).find(r => r.title === BILL)!.scheduled_start).toBe('2026-12-23T12:15:00.000Z')
})

test('Now: the headline is true to the records, and Not now moves on', async ({ app: page }) => {
  await signIn(page)
  const h1 = page.locator('#main h1')
  await expect(h1).toContainText('until Org meeting')
  await expect(page.locator('.say-line')).toContainText(REVIEW)
  await page.getByRole('button', { name: 'Not now' }).click()
  await expect(page.locator('.say-line')).toContainText(BILL)
  await page.locator('.say').getByRole('button', { name: 'Done' }).click()
  await expect.poll(async () => (await rows(page, 'tasks')).find(r => r.title === BILL)!.status).toBe('completed')
  await toast(page).getByRole('button', { name: 'Undo' }).click()
  await expect.poll(async () => (await rows(page, 'tasks')).find(r => r.title === BILL)!.status).toBe('todo')
})

test('Ahead: levelling is a preview, keeps deadlines, and can be undone', async ({ app: page }) => {
  await signIn(page, '#/ahead')
  await expect(page.locator('#main h1')).toContainText('Saturday, Dec 26 has 6 h 30 min of work and room for 5 h')
  const before = (await rows(page, 'tasks')).map(t => [t.id, t.due_date, t.due_at, t.focus_date])
  await page.getByRole('button', { name: 'Level the load' }).click()
  await expect(page.locator('#main h1')).toContainText('every day would fit')
  expect((await rows(page, 'tasks')).map(t => [t.id, t.due_date, t.due_at, t.focus_date])).toEqual(before) // only a preview
  await page.getByRole('button', { name: 'Put everything back' }).click()
  await expect(page.locator('#main h1')).toContainText('6 h 30 min')
  await page.getByRole('button', { name: 'Level the load' }).click()
  await page.getByRole('button', { name: 'Keep these moves' }).click()
  await expect(page.locator('#main h1')).toContainText('Every day fits')
  const after = (await rows(page, 'tasks')).map(t => [t.id, t.due_date, t.due_at, t.focus_date])
  expect(after.map(r => r.slice(0, 3))).toEqual(before.map(r => r.slice(0, 3))) // no deadline changed
  expect(after).not.toEqual(before)
  await toast(page).getByRole('button', { name: 'Undo' }).click()
  await expect.poll(async () => (await rows(page, 'tasks')).map(t => [t.id, t.due_date, t.due_at, t.focus_date])).toEqual(before)
  await page.getByText('Show as a table').click()
  await expect(page.getByRole('row', { name: /Sat, Dec 26/ })).toContainText('1 h 30 min')
})

test('a task opens beside the page: day, time, length, deadline and notes save by themselves', async ({ app: page }, info) => {
  await signIn(page, '#/ahead')
  const opener = page.getByRole('button', { name: /^Plate 5/ }).first(), t = async () => (await rows(page, 'tasks')).find(r => String(r.title).startsWith('Plate 5'))!
  await opener.click()
  const p = panel(page)
  await p.getByRole('group', { name: 'Day to work on it' }).getByRole('button', { name: /^Fri 25/ }).click()
  await expect.poll(async () => (await t()).focus_date).toBe('2026-12-25')
  await p.getByLabel('Another start time').fill('16:30')
  await p.getByRole('button', { name: 'Set time' }).click()
  await expect.poll(async () => (await t()).scheduled_start).toBe('2026-12-25T08:30:00.000Z')
  await p.getByRole('group', { name: 'Length' }).getByRole('button', { name: '2h', exact: true }).click()
  await expect.poll(async () => [(await t()).estimate_min, (await t()).scheduled_end]).toEqual([120, '2026-12-25T10:30:00.000Z'])
  await p.getByRole('textbox', { name: 'Notes' }).fill('Use the new template')
  await p.getByLabel('Due date').fill('2026-12-30')
  await p.getByRole('button', { name: 'Save deadline' }).click()
  await expect.poll(async () => [(await t()).notes, (await t()).due_date]).toEqual(['Use the new template', '2026-12-30'])
  await p.getByLabel('Title').fill('')
  await p.getByLabel('Title').blur()
  await expect(p.getByLabel('Title')).toHaveValue(/^Plate 5/) // a task keeps its name
  if (!info.project.use.isMobile) { await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Areas' })).toBeEnabled(); await expect(page.locator('dialog[open]')).toHaveCount(0) } // the page stays usable
  await page.keyboard.press('Escape')
  await expect(page.locator('aside.panel, dialog[open]')).toHaveCount(0)
})

test('typing in the panel is not lost when another page is opened', async ({ app: page }, info) => {
  test.skip(!!info.project.use.isMobile, 'on a phone the sheet covers the page')
  await signIn(page, '#/tasks')
  await page.locator('.task-main', { hasText: 'Cut balsa members' }).click()
  await panel(page).getByRole('textbox', { name: 'Notes' }).fill('3 mm only')
  await page.locator('.task-main', { hasText: 'Plot field notes' }).click()
  await expect.poll(async () => (await rows(page, 'tasks')).find(r => r.title === 'Cut balsa members')!.notes).toBe('3 mm only')
  await expect(panel(page).getByLabel('Title')).toHaveValue('Plot field notes')
})

test('money: one line to add, limits per category, and the sum can be checked', async ({ app: page }) => {
  await signIn(page)
  await add(page, 'spent 150 food merienda')
  await expect(toast(page)).toContainText('₱150 spent on Food')
  await go(page, '#/money')
  await expect(page.locator('#main h1')).toContainText('a day until Dec 31')
  await page.getByLabel('Amount and what it was for').fill('received 500 refund')
  await page.getByRole('button', { name: 'Add', exact: true }).first().click()
  await expect.poll(async () => (await rows(page, 'money_entries')).find(r => r.note === 'refund' || r.category === 'Refund' || r.amount === 500)?.kind).toBe('income')
  await page.getByLabel('Category', { exact: true }).fill('food')
  await page.getByLabel('Monthly limit').fill('200')
  await page.getByRole('button', { name: 'Set limit' }).click()
  await expect.poll(async () => (await rows(page, 'money_budgets')).filter(b => String(b.category).toLowerCase() === 'food').map(b => b.monthly_limit)).toEqual([200]) // changed, not duplicated
  await expect(page.locator('.limits li', { hasText: 'Food' })).toContainText('₱85 over') // 135 + 150 - 200
  await page.getByRole('button', { name: /^Delete ₱150/ }).click()
  await expect(page.locator('.limits li', { hasText: 'Food' })).toContainText('₱65 left')
  await expect(toast(page)).toContainText('Deleted ₱150')
  await toast(page).filter({ hasText: 'Deleted' }).locator('.toast', { hasText: 'Deleted' }).getByRole('button', { name: 'Undo' }).click()
  await expect(page.locator('.limits li', { hasText: 'Food' })).toContainText('₱85 over')
})

test('notes: saved while typing, kept with a subject, found again, deleted with Undo', async ({ app: page }) => {
  await signIn(page, '#/notes')
  await page.getByRole('button', { name: 'Note', exact: true }).click()
  await page.getByLabel('Title').fill('Weir formula')
  await page.getByLabel('Text', { exact: true }).fill('Q = 1.84 L H^1.5')
  await page.clock.runFor(1200)
  await expect.poll(async () => (await rows(page, 'notes')).find(n => n.title === 'Weir formula')?.body).toBe('Q = 1.84 L H^1.5')
  await page.getByLabel('Subject').selectOption({ label: 'DEMO 102' })
  await page.getByLabel('Text', { exact: true }).fill('Q = 1.84 L H^1.5, suppressed')
  await go(page, '#/academics/subjects/00000000-0000-4000-9000-000000000102') // leaving at once keeps the last words
  await expect.poll(async () => (await rows(page, 'notes')).find(n => n.title === 'Weir formula')?.body).toBe('Q = 1.84 L H^1.5, suppressed')
  await page.getByRole('tab', { name: 'Topics' }).click()
  await page.getByRole('link', { name: 'Weir formula' }).click()
  await page.locator('.note-foot').getByRole('button', { name: 'Delete' }).click()
  await expect.poll(async () => (await rows(page, 'notes')).some(n => n.title === 'Weir formula')).toBe(false)
  await toast(page).getByRole('button', { name: 'Undo' }).click()
  await expect.poll(async () => (await rows(page, 'notes')).some(n => n.title === 'Weir formula')).toBe(true)
})

test('Areas: what is stuck is named, and marks open the work behind them', async ({ app: page }, info) => {
  await signIn(page, '#/projects')
  await page.getByRole('button', { name: 'New project' }).click()
  const dlg = page.getByRole('dialog', { name: 'New project' })
  await dlg.getByLabel('Name').fill('E2E idle project')
  await dlg.getByRole('button', { name: 'Save' }).click()
  await expect(page.locator('#main h1')).toHaveText('E2E idle project')
  await go(page, '#/areas')
  await expect(page.locator('#main h1')).toHaveText('1 project has no next step.')
  await expect(page.locator('.reg-row', { hasText: 'E2E idle project' })).toContainText('No next step')
  if (info.project.use.isMobile) await page.locator('.reg-row', { hasText: 'DEMO 103' }).getByRole('button', { name: 'Plot field notes' }).click()
  else await page.getByRole('button', { name: /^Plot field notes, due/ }).click()
  await expect(panel(page).getByLabel('Title')).toHaveValue('Plot field notes')
})

test('the full form still covers every field for a new task', async ({ app: page }) => {
  await signIn(page)
  const dlg = await newTask(page)
  await dlg.getByLabel('Title').fill('E2E full form')
  await dlg.getByLabel('Due date').fill('2026-12-28')
  await dlg.getByRole('button', { name: 'Save' }).click()
  await expect(dlg).toBeHidden()
  await expect.poll(async () => (await rows(page, 'tasks')).find(r => r.title === 'E2E full form')?.due_date).toBe('2026-12-28')
})
