// The free time of the day, two weeks of load, the task beside the page, money and notes. Synthetic data, fixed clock.
import { add, breath, expect, go, line, newTask, openLine, panel, rows, saved, signIn, test, toast } from './fixtures'

const NOW = new Date('2026-12-23T02:00:00Z') // Wednesday 10:00 in Manila
const REVIEW = 'Review lecture notes on beam deflection', BILL = 'Pay electricity bill'
test.beforeEach(async ({ page }) => { await page.clock.install({ time: NOW }) })
/** What a plan may change: the day and the time, never the deadline. */
const state = async (page: Parameters<typeof rows>[0]) => (await rows(page, 'tasks')).map(t => [t.id, t.due_date, t.due_at, t.focus_date, t.scheduled_start])

test('a plan is only a suggestion until it is kept, avoids what is fixed, and comes back with Undo', async ({ app: page }) => {
  await signIn(page)
  const before = await state(page), plan = page.getByRole('region', { name: 'Suggested plan' })
  await page.getByRole('button', { name: 'Plan my day' }).first().click()
  await expect(plan).toContainText('Two tasks fit into your free time.')
  expect(await state(page)).toEqual(before)
  await plan.getByRole('button', { name: 'Keep this plan' }).click()
  await expect(toast(page)).toContainText('2 tasks have a time now')
  for (const title of [REVIEW, BILL]) {
    const t = (await saved(page, title))!, a = Date.parse(String(t.scheduled_start)), b = Date.parse(String(t.scheduled_end))
    expect(a).toBeGreaterThanOrEqual(+NOW)
    expect(b <= Date.parse('2026-12-23T07:00:00Z') || a >= Date.parse('2026-12-23T08:00:00Z'), `${title} is clear of the 3 PM meeting`).toBe(true)
  }
  expect((await state(page)).map(r => r.slice(0, 3))).toEqual(before.map(r => r.slice(0, 3))) // no deadline changed
  await toast(page).getByRole('button', { name: 'Undo' }).click()
  await expect.poll(() => state(page)).toEqual(before)
  await go(page, '#/today?plan=1')
  await plan.getByRole('button', { name: new RegExp(`^Only this\\s*: ${BILL}`) }).click() // one task of the plan can be kept alone
  await expect.poll(async () => (await saved(page, BILL))!.scheduled_start).not.toBeNull()
  expect((await saved(page, REVIEW))!.scheduled_start).toBeNull()
})

test('free time takes work without dragging, and any other time can be chosen', async ({ app: page }) => {
  await signIn(page)
  await page.getByRole('button', { name: /free$/ }).last().click()
  await expect(page.getByText(/Free from 6:45\sPM to 12:00\sAM/)).toBeVisible()
  await breath(page)
  await page.getByRole('button', { name: new RegExp(`^${BILL}`) }).last().click()
  await expect(toast(page)).toContainText(`“${BILL}” is set for`)
  await expect.poll(async () => (await saved(page, BILL))!.scheduled_start).toBe('2026-12-23T10:45:00.000Z')
  await go(page, '#/tasks')
  const time = (await openLine(page, BILL)).getByLabel(/^Time/)
  await time.selectOption({ label: await time.locator('option', { hasText: /^8:30\sPM$/ }).first().textContent() ?? '' })
  await expect.poll(async () => (await saved(page, BILL))!.scheduled_start).toBe('2026-12-23T12:30:00.000Z')
})

test('the headline is true to the records, and Later moves on', async ({ app: page }) => {
  await signIn(page)
  const next = page.getByRole('region', { name: 'Next' })
  await expect(page.locator('#main h1')).toHaveText('5 hours before Org meeting.')
  await expect(next).toContainText(REVIEW)
  await next.getByRole('button', { name: 'Later' }).click()
  await next.getByRole('button', { name: /^Not now/ }).click()
  await expect(next.getByRole('heading')).toContainText(BILL)
  await next.getByRole('button', { name: 'Done', exact: true }).click()
  await expect.poll(async () => (await saved(page, BILL))!.status).toBe('completed')
  await toast(page).getByRole('button', { name: 'Undo' }).last().click()
  await expect.poll(async () => (await saved(page, BILL))!.status).toBe('todo')
})

test('two weeks: evening out is a preview, keeps deadlines, and can be undone', async ({ app: page }) => {
  await signIn(page, '#/ahead') // the old address still leads here
  const says = page.locator('#main h1'), before = await state(page), even = page.getByRole('button', { name: 'Even it out' })
  await expect(says).toHaveText('Saturday is 1 h 30 min too full.')
  await expect(page.getByRole('button', { name: /^Sat 26 ?: 6 h 30 min of work, room for 5 h/ })).toBeVisible()
  await even.click()
  await expect(says).toHaveText('Every day fits now.')
  await expect(page.getByRole('status').filter({ hasText: 'would move' })).toHaveCount(1)
  expect(await state(page)).toEqual(before) // only a preview
  await page.getByRole('button', { name: 'Leave it as it was' }).click()
  await expect(says).toHaveText('Saturday is 1 h 30 min too full.')
  await breath(page)
  await even.click()
  await breath(page)
  await page.getByRole('button', { name: 'Keep this' }).click()
  await expect(says).not.toContainText('too full')
  await expect.poll(() => state(page)).not.toEqual(before)
  expect((await state(page)).map(r => r.slice(0, 3))).toEqual(before.map(r => r.slice(0, 3))) // no deadline changed
  await toast(page).getByRole('button', { name: 'Undo' }).click()
  await expect.poll(() => state(page)).toEqual(before)
  await page.getByText('Show as a table').click()
  await expect(page.getByRole('row', { name: /^Saturday 6 h 30 min 5 h/ })).toContainText('1 h 30 min')
})

test('a task opens beside the page: day, time, length, deadline and notes save by themselves', async ({ app: page, isMobile }) => {
  await signIn(page, '#/tasks')
  const t = async () => (await rows(page, 'tasks')).find(r => String(r.title).startsWith('Plate 5'))!, p = await openLine(page, 'Plate 5')
  await p.getByRole('group', { name: 'Day to work on it' }).getByRole('button', { name: /^Fri 25/ }).click()
  await expect.poll(async () => (await t()).focus_date).toBe('2026-12-25')
  const time = p.getByLabel(/^Time/)
  await time.selectOption({ label: await time.locator('option', { hasText: /^4:30\sPM$/ }).first().textContent() ?? '' })
  await expect.poll(async () => (await t()).scheduled_start).toBe('2026-12-25T08:30:00.000Z')
  const length = p.getByRole('group', { name: 'Length' }), more = length.getByRole('button', { name: '15 minutes more' }), less = length.getByRole('button', { name: '15 minutes less' })
  for (let n = 0; n < 40 && (await t()).estimate_min !== 120; n++) { const was = (await t()).estimate_min; await (Number(was) > 120 ? less : more).click(); await expect.poll(async () => (await t()).estimate_min).not.toBe(was) }
  await expect.poll(async () => [(await t()).estimate_min, (await t()).scheduled_end]).toEqual([120, '2026-12-25T10:30:00.000Z'])
  await p.getByRole('textbox', { name: 'Notes' }).fill('Use the new template')
  await p.getByLabel('Due date').fill('2026-12-30')
  await p.getByRole('button', { name: 'Save deadline' }).click()
  await expect.poll(async () => [(await t()).notes, (await t()).due_date]).toEqual(['Use the new template', '2026-12-30'])
  await p.getByLabel('Title').fill('')
  await p.getByLabel('Title').blur()
  await expect(p.getByLabel('Title')).toHaveValue(/^Plate 5/) // a task keeps its name
  if (!isMobile) { await expect(page.locator('dialog[open]')).toHaveCount(0); await expect(line(page, 'Plot field notes')).toBeVisible() } // the page stays usable
  await page.keyboard.press('Escape')
  await expect(page.locator('.sheet, dialog[open]')).toHaveCount(0)
})

test('typing in the panel is not lost when another task is opened', async ({ app: page, isMobile }) => {
  test.skip(isMobile, 'on a phone the task covers the page')
  await signIn(page, '#/tasks')
  await (await openLine(page, 'Cut balsa members')).getByRole('textbox', { name: 'Notes' }).fill('3 mm only')
  await openLine(page, 'Plot field notes')
  await expect.poll(async () => (await saved(page, 'Cut balsa members'))!.notes).toBe('3 mm only')
})

test('money: one line to add, limits per category, and the sum can be checked', async ({ app: page }) => {
  const food = page.locator('.limits li', { hasText: 'Food' })
  await signIn(page, '?slow#/today') // the line is saved before the older ones were ever read: they must still be there afterwards
  await add(page, 'spent 150 food merienda')
  await expect(toast(page)).toContainText('₱150 spent on Food')
  await go(page, '#/money')
  await expect(page.locator('#main h1')).toContainText('a day until December 31')
  await expect(food).toContainText('₱4,215 left') // 4,500 - 135 - 150
  await page.getByLabel('Amount and what it was for').fill('received 500 refund')
  await page.getByLabel('Amount and what it was for').press('Enter')
  await expect.poll(async () => (await rows(page, 'money_entries')).find(r => r.amount === 500)?.kind).toBe('income')
  await page.getByLabel('Category', { exact: true }).fill('food')
  await page.getByLabel('Monthly limit').fill('200')
  await page.getByRole('button', { name: 'Set limit' }).click()
  await expect.poll(async () => (await rows(page, 'money_budgets')).filter(b => String(b.category).toLowerCase() === 'food').map(b => b.monthly_limit)).toEqual([200]) // changed, not duplicated
  await expect(food).toContainText('₱85 over') // 135 + 150 - 200
  await page.getByRole('button', { name: /^Delete ₱150/ }).click()
  await expect(food).toContainText('₱65 left')
  await toast(page).locator('.toast', { hasText: 'Deleted ₱150' }).getByRole('button', { name: 'Undo' }).click()
  await expect(food).toContainText('₱85 over')
})

test('notes: saved while typing, kept with a subject, found again, deleted with Undo', async ({ app: page }) => {
  await signIn(page, '#/notes')
  const note = async () => (await rows(page, 'notes')).find(n => n.title === 'Weir formula'), text = page.getByRole('textbox', { name: 'Text', exact: true })
  await page.getByRole('button', { name: 'New note' }).click()
  await page.getByLabel('Title').fill('Weir formula')
  await text.fill('Q = 1.84 L H^1.5')
  await page.clock.runFor(1200)
  await expect.poll(async () => (await note())?.body).toBe('Q = 1.84 L H^1.5')
  await page.getByLabel('Subject').selectOption({ label: 'DEMO 102' })
  await text.fill('Q = 1.84 L H^1.5, suppressed')
  await go(page, '#/academics/subjects/00000000-0000-4000-9000-000000000102') // leaving at once keeps the last words
  await expect.poll(async () => (await note())?.body).toBe('Q = 1.84 L H^1.5, suppressed')
  await page.getByRole('link', { name: /^Weir formula/ }).click()
  await page.getByRole('button', { name: 'Delete', exact: true }).click()
  await expect.poll(async () => !!await note()).toBe(false)
  await toast(page).getByRole('button', { name: 'Undo' }).click()
  await expect.poll(async () => !!await note()).toBe(true)
})

test('areas: what is stuck is named, and the work behind a line is one press away', async ({ app: page, isMobile }) => {
  await signIn(page, '#/projects')
  await page.getByRole('button', { name: 'New project' }).click()
  const dlg = page.getByRole('dialog', { name: 'New project' })
  await dlg.getByLabel('Name').fill('E2E idle project')
  await dlg.getByRole('button', { name: 'Save' }).click()
  await expect(page.locator('#main h1')).toHaveText('E2E idle project')
  await go(page, '#/areas')
  await expect(page.locator('#areas-say')).toHaveText('E2E idle project has no next step.')
  await expect(page.locator('.reg-row', { hasText: 'E2E idle project' })).toContainText('No next step')
  await (isMobile ? page.locator('.reg-row', { hasText: 'Plot field notes' }).getByRole('button', { name: 'Plot field notes' }) : page.getByRole('button', { name: /^Plot field notes, due/ })).first().click()
  await expect(panel(page).getByLabel('Title')).toHaveValue('Plot field notes')
})

test('the full form still covers every field for a new task', async ({ app: page }) => {
  await signIn(page)
  const dlg = await newTask(page)
  await dlg.getByLabel('Title').fill('E2E full form')
  await dlg.getByLabel('Due date').fill('2026-12-28')
  await dlg.getByText('More details').click()
  await dlg.getByLabel('Scheduled date').fill('2026-12-26')
  await dlg.getByLabel('Start time').fill('8:15 pm') // a time off the half hour, written the way people say it
  await dlg.getByLabel('Notes').fill('Typed in the form')
  await dlg.getByRole('button', { name: 'Save' }).click()
  await expect(dlg).toBeHidden()
  await expect.poll(async () => saved(page, 'E2E full form')).toMatchObject({ due_date: '2026-12-28', notes: 'Typed in the form', scheduled_start: '2026-12-26T12:15:00.000Z' })
})
