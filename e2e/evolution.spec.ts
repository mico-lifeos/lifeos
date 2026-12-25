// Everyday workflows, on the synthetic demo data. The clock is fixed so results do not depend on when the tests run.
import AxeBuilder from '@axe-core/playwright'
import { breath, expect, go, line, newTask, openAdd, openLine, panel, rows, saved, setRows, signIn, test, toast } from './fixtures'

const NOW = new Date('2026-12-23T02:00:00Z') // Wednesday 10:00 in Manila
const REVIEW = 'Review lecture notes on beam deflection', BILL = 'Pay electricity bill'

test.beforeEach(async ({ page }) => { await page.clock.install({ time: NOW }) })

test('the add line shows what it understood, and lets a fragment stay as text', async ({ app: page }) => {
  await signIn(page)
  const box = await openAdd(page)
  await box.fill('Quiz 3 #DEMO101 fri 9am p1 45min')
  await expect(page.getByRole('button', { name: /^Keep “.*” as plain text$/ })).toHaveCount(5)
  await expect(page.getByRole('group', { name: 'Save as' }).getByRole('button', { name: 'Requirement' })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Keep “45min” as plain text' }).click()
  await box.press('Enter')
  await expect(toast(page)).toContainText('Requirement added')
  const t = (await saved(page, 'Quiz 3 45min'))!
  expect(t).toMatchObject({ kind: 'requirement', due_at: '2026-12-25T01:00:00.000Z', priority: 4, estimate_min: null, subject_id: '00000000-0000-4000-9000-000000000101' })
  expect((await rows(page, 'academic_requirements')).find(r => r.task_id === t.id)).toMatchObject({ requirement_type: 'quiz' })
  await toast(page).getByRole('button', { name: 'Open' }).click() // what was just added is one step away
  await expect(panel(page).getByLabel('Title')).toHaveValue('Quiz 3 45min')
})

test('several lines become several items; an open task with the same title is pointed out', async ({ app: page }) => {
  await signIn(page)
  const box = await openAdd(page)
  await box.fill('pay electricity bill')
  await page.getByRole('group', { name: 'Save as' }).getByRole('button', { name: 'Task' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'You already have “Pay electricity bill” open' })).toBeVisible()
  await box.fill('') // forgets the chosen kind
  const list = 'Print plates tomorrow\nOrg dinner sat 6-8pm\nidea for the bridge\nWatch Friday tomorrow'
  await box.evaluate((el, text) => { const d = new DataTransfer(); d.setData('text/plain', text); el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })) }, list)
  await expect(page.getByRole('list', { name: 'Items to add' }).getByRole('listitem')).toHaveCount(4)
  await page.getByRole('button', { name: 'Keep “Watch Friday tomorrow” as typed' }).click()
  await page.getByRole('group', { name: 'What you can do with this' }).getByRole('button', { name: /^Add 4 items/ }).click()
  await expect(toast(page)).toContainText('4 items added')
  expect((await rows(page, 'inbox_items')).some(r => r.content === 'Watch Friday tomorrow')).toBe(true)
  expect(await saved(page, 'Print plates')).toMatchObject({ due_date: '2026-12-24' })
  expect((await rows(page, 'events')).find(r => r.title === 'Org dinner')).toMatchObject({ start_at: '2026-12-26T10:00:00.000Z', end_at: '2026-12-26T12:00:00.000Z' })
  expect((await rows(page, 'inbox_items')).some(r => r.content === 'idea for the bridge')).toBe(true)
})

test('focus session: survives a reload, records minutes, and Finished completes the task', async ({ app: page }) => {
  await signIn(page)
  await page.getByRole('region', { name: 'Next' }).getByRole('button', { name: 'Start', exact: true }).click()
  const left = page.getByRole('timer', { name: 'Time left' })
  await expect(page.locator('#main h1')).toHaveText(REVIEW)
  await expect(left).toHaveText(/^4[45]:/)
  await expect.poll(async () => (await rows(page, 'focus_sessions')).filter(r => !r.ended_at).length).toBe(1)
  await page.reload()
  await expect(left).toBeVisible()
  await page.clock.fastForward('25:00')
  await expect(left).toHaveText(/^(19|20):/)
  await page.getByRole('button', { name: 'Finished' }).click()
  await expect(left).toHaveCount(0)
  const mine = async () => (await rows(page, 'focus_sessions')).find(r => String(r.started_at) >= NOW.toISOString())!
  await expect.poll(async () => { const s = await mine(); return Math.round((Date.parse(String(s.ended_at)) - Date.parse(String(s.started_at))) / 60000) }).toBe(25)
  await expect.poll(async () => (await saved(page, REVIEW))?.status).toBe('completed')
})

test('a forgotten session asks how long the work took, and can be corrected later', async ({ app: page }) => {
  await signIn(page)
  await page.getByRole('region', { name: 'Next' }).getByRole('button', { name: 'Start', exact: true }).click()
  const mine = async () => (await rows(page, 'focus_sessions')).find(r => String(r.started_at) >= NOW.toISOString()), length = async () => { const s = await mine(); return s && Math.round((Date.parse(String(s.ended_at)) - Date.parse(String(s.started_at))) / 60000) }
  await expect(page.getByRole('timer')).toBeVisible()
  await page.clock.fastForward('09:00:00')
  await page.getByRole('button', { name: 'Stop here' }).click()
  const dlg = page.getByRole('dialog', { name: 'How long did you work?' })
  await expect(dlg).toContainText('9 h')
  await page.keyboard.press('Escape') // never mind: it keeps running
  await expect(dlg).toHaveCount(0)
  await expect(page.getByRole('timer', { name: 'Time over' })).toBeVisible()
  await page.getByRole('button', { name: 'Stop here' }).click()
  await dlg.getByLabel('Minutes worked').fill('50')
  await breath(page)
  await dlg.getByRole('button', { name: 'Save' }).click()
  await expect.poll(length).toBe(50)
  await go(page, '#/review?part=estimates')
  await page.getByText('Recent focus sessions').click()
  await page.getByRole('button', { name: /^Change session/ }).first().click()
  const edit = page.getByRole('dialog', { name: 'Change this session' })
  await edit.getByLabel('Minutes worked').fill('20')
  await edit.getByRole('button', { name: 'Save' }).click()
  await expect.poll(length).toBe(20)
  await page.getByRole('button', { name: /^Change session/ }).first().click()
  await edit.getByRole('button', { name: 'Discard session' }).click()
  await expect.poll(mine).toBeUndefined()
})

test.describe('a screen that can be touched', () => {
  test.use({ hasTouch: true })
  test('a finger never presses a button that is not to be seen', async ({ app: page, isMobile }) => {
    test.skip(isMobile, 'phones have no such buttons')
    await signIn(page, '#/tasks')
    const row = line(page, 'Plot field notes'), before = await saved(page, 'Plot field notes'), at = (await row.locator('.when').boundingBox())!
    for (const x of [at.x + 4, at.x + at.width / 2, at.x + at.width - 4]) await page.touchscreen.tap(x, at.y + at.height / 2)
    await breath(page)
    expect(await saved(page, 'Plot field notes')).toEqual(before)
    await expect(row.locator('.when')).toHaveCSS('opacity', '1')
    await expect(toast(page)).toBeEmpty()
  })
})

test('a late task moves in one step and back; keys on a button move nothing', async ({ app: page, isMobile }) => {
  await signIn(page)
  const due = async () => (await saved(page, BILL))!.due_date, before = await due(), main = line(page, BILL).locator('[data-main]').first()
  const undo = async () => { await toast(page).getByRole('button', { name: 'Undo' }).last().click(); await expect.poll(due).toBe(before) }
  if (!isMobile) { // on a phone the row opens the task, where the days are
    const press = line(page, BILL).getByRole('button', { name: /^Tomorrow/ })
    await press.focus()
    for (const k of ['ArrowDown', 'ArrowDown', 't']) await page.keyboard.press(k)
    expect(await due()).toBe(before)
    await line(page, BILL).hover() // the buttons show where the mouse is
    await press.click()
    await expect(toast(page)).toContainText(`“${BILL}” is due tomorrow now`)
    expect(await due()).toBe('2026-12-24')
    await undo()
    await main.focus() // on the line itself one key is enough
    await page.keyboard.press('t')
    await expect.poll(due).toBe('2026-12-24')
    await undo()
    await page.evaluate(() => localStorage.setItem('lifeos.keys', 'off')) // unless single keys are switched off
    await main.focus()
    await page.keyboard.press('t')
    await page.waitForTimeout(200)
    expect(await due()).toBe(before)
  }
  const day = (await openLine(page, BILL)).getByLabel('Another day')
  await day.fill('2027-01-09')
  await day.blur()
  await expect.poll(due).toBe('2027-01-09')
  await undo()
})

test('Today can be rearranged, keeps the arrangement, and resets', async ({ app: page }) => {
  await signIn(page)
  const heads = () => page.locator('.below h2').allTextContents(), due = page.getByRole('heading', { name: 'Coming due' }), dlg = page.getByRole('dialog', { name: 'Arrange Today' })
  const at = (list: string[], name: RegExp) => list.findIndex(x => name.test(x))
  await expect(due).toBeVisible()
  const first = await heads()
  expect(at(first, /^Habits/)).toBeLessThan(at(first, /thoughts to sort/))
  await go(page, '#/today?arrange=1')
  await dlg.getByRole('button', { name: 'Move Inbox up' }).click()
  await dlg.getByRole('checkbox', { name: 'Deadlines' }).click()
  await dlg.getByRole('button', { name: 'Save' }).click()
  await expect(dlg).toHaveCount(0)
  await page.reload()
  await expect(page.getByRole('heading', { name: /thoughts to sort/ })).toBeVisible()
  const list = await heads()
  expect(at(list, /thoughts to sort/)).toBeLessThan(at(list, /^Habits/))
  await expect(due).toHaveCount(0)
  await go(page, '#/today?arrange=1')
  await dlg.getByRole('button', { name: 'Reset to default' }).click()
  await expect(due).toBeVisible()
  expect(await heads()).toEqual(first)
})

test('the add line also finds records and pages', async ({ app: page }) => {
  await signIn(page)
  const box = await openAdd(page)
  await box.fill('beam')
  await expect(page.getByRole('option', { name: new RegExp(REVIEW) })).toBeVisible()
  await box.fill('insights') // the old name still finds the page
  await expect(page.getByRole('option', { name: /^Review\s*Page/ })).toBeVisible()
  await box.fill('sett')
  await box.press('Enter') // the start of something that exists opens it
  await expect(page).toHaveURL(/#\/settings/)
  await expect(page.locator('dialog[open]')).toHaveCount(0)
})

test('goals and habits: create, log once per day, take the log back', async ({ app: page }) => {
  await signIn(page, '#/review?part=goals')
  await page.getByRole('button', { name: 'Add a goal' }).click()
  const g = page.getByRole('dialog', { name: 'New goal' })
  await expect(g.getByLabel('Goal', { exact: true })).toBeFocused()
  await page.keyboard.type('E2E goal')
  await g.getByRole('button', { name: 'Save' }).click()
  await expect(g).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Three active goals.' })).toBeVisible()
  await expect(page.locator('#main')).toContainText('E2E goal')
  await page.getByRole('button', { name: 'Add a habit' }).click()
  const h = page.getByRole('dialog', { name: 'New habit' })
  await expect(h.getByLabel('Habit', { exact: true })).toBeFocused()
  await page.keyboard.type('E2E habit')
  await h.getByRole('button', { name: 'Set weekdays' }).click()
  await h.getByRole('button', { name: 'Save' }).click()
  await expect(h.getByRole('alert')).toContainText('Pick at least one weekday')
  await h.getByRole('button', { name: 'Wed' }).click()
  await h.getByRole('button', { name: 'Save' }).click()
  await expect(h).toHaveCount(0)
  await go(page, '#/today')
  const box = page.getByRole('checkbox', { name: 'E2E habit, today' }), id = (await rows(page, 'habits')).find(r => r.name === 'E2E habit')!.id, logs = async () => (await rows(page, 'habit_logs')).filter(r => r.habit_id === id).length
  await box.click()
  await expect(box).toBeChecked()
  await expect.poll(logs).toBe(1)
  await breath(page)
  await box.click()
  await expect.poll(logs).toBe(0)
})

test('a pasted schedule sets up subjects and classes, and pasting it again adds nothing', async ({ app: page }) => {
  await signIn(page, '#/study')
  const dlg = page.getByRole('dialog', { name: 'Paste a class schedule' }), text = dlg.getByLabel(/Your registration form/)
  const paste = async () => {
    await go(page, '#/study?add=schedule')
    await text.fill('CE 411\tStructural Theory\t3\tMWF 7:00AM-8:00AM\tRM 301\nMATH 101 | Calculus | 4 | TTH 1:00-2:30 PM | LB 204')
    await dlg.getByRole('button', { name: 'Add 2 subjects' }).click()
    await expect(dlg).toHaveCount(0)
  }
  const count = async () => [(await rows(page, 'subjects')).length, (await rows(page, 'events')).length], before = await count()
  await paste()
  expect(await count()).toEqual([before[0] + 2, before[1] + 2])
  expect((await rows(page, 'events')).find(r => r.title === 'CE 411 class')).toMatchObject({ kind: 'class', location: 'RM 301', recurrence: { freq: 'weekly', byWeekday: [1, 3, 5] } })
  await paste()
  expect(await count()).toEqual([before[0] + 2, before[1] + 2])
  await go(page, '#/study?add=schedule')
  await text.fill('CE 412 Hydraulics MWF 1:00-2:30')
  await expect(dlg.locator('.note.warn')).toContainText('has no AM or PM')
  await dlg.getByLabel('First day of classes').fill('')
  await dlg.getByRole('button', { name: 'Add 1 subject' }).click()
  await expect(dlg.getByRole('alert')).toContainText('Set the first day of classes')
})

test('Review matches the known demo records', async ({ app: page }) => {
  await signIn(page, '#/review')
  // Demo: 7 tasks finished in the last 30 days; 485 tracked minutes; 6 tasks with estimate and tracked time, median 1.33.
  const m = page.locator('#measures')
  await expect(m.locator('h2')).toContainText('7 tasks done in the last 30 days')
  await expect(m).toContainText('8 h 5 min')
  await expect(m).toContainText('6 of 8 deadlines')
  await expect(page.getByRole('heading', { name: 'Work takes you 33% longer than you plan.' })).toBeVisible()
})

test('leaving a form with changes asks first, inside the app', async ({ app: page }) => {
  await signIn(page, '#/tasks')
  const dlg = await newTask(page)
  await dlg.getByLabel('Title').fill('Half-written')
  await page.keyboard.press('Escape')
  const sure = page.getByRole('dialog', { name: 'Discard unsaved changes?' })
  await expect(sure.getByRole('button', { name: 'Cancel' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(dlg.getByLabel('Title')).toHaveValue('Half-written')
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
  await expect(page.getByRole('button', { name: 'Allow Claude' })).toBeVisible()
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
  const task = (await saved(page, BILL))!, was = task.priority === 1 ? 2 : 1
  await setRows(page, 'activity', [{ id: '70000000-0000-4000-8000-000000000001', source: 'connector', action: 'update_task', summary: `${BILL}: priority 4`, undone_at: null, created_at: '2026-12-23T01:00:00.000Z', updated_at: '2026-12-23T01:00:00.000Z',
    undo: { ops: [{ op: 'update', table: 'tasks', key: task.id, patch: { priority: was }, at: task.updated_at }] } }])
  await go(page, '#/settings?part=connections')
  await page.getByRole('button', { name: 'Create a code' }).click()
  await expect(page.getByLabel('Code for the artifact')).toHaveValue(/^demo0code/)
  await expect(page.getByText('from a chat')).toBeVisible()
  await page.getByRole('button', { name: `Undo: ${BILL}: priority 4` }).click()
  await expect(toast(page)).toContainText('Undone')
  expect((await saved(page, BILL))!.priority).toBe(was)
})

test.describe('a page that cannot be fetched', () => {
  test.use({ serviceWorkers: 'block', allowConsole: /Failed to load resource|ERR_FAILED|dynamically imported module|Importing a module script failed|Money/ }) // the service worker would answer from its copy
  test('says so and offers a reload, instead of blaming the records', async ({ app: page }) => {
    await page.route(/assets\/Money/, r => r.abort())
    await signIn(page)
    await go(page, '#/money')
    await expect(page.getByRole('heading', { name: 'This page could not be loaded' })).toBeVisible()
    await page.unroute(/assets\/Money/)
    await page.getByRole('button', { name: 'Reload LifeOS' }).click()
    await expect(page.getByLabel('Amount and what it was for')).toBeVisible()
  })
})

for (const look of ['dark', 'light']) test(`panels and lists that open have no serious accessibility problem, ${look}`, async ({ app: page }) => {
  test.setTimeout(90_000)
  await page.addInitScript(x => localStorage.setItem('lifeos.appearance', x), look)
  await signIn(page)
  const found: string[] = [], scan = async (what: string) => {
    await page.waitForTimeout(700)
    for (const x of (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()).violations) if (x.impact === 'serious' || x.impact === 'critical') found.push(`${what}: ${x.id} ${x.nodes.map(n => n.target.join(' ')).slice(0, 3).join(' | ')}`)
  }
  await (await openAdd(page)).fill('Print plates tomorrow')
  await scan('add')
  for (let n = 0; n < 2; n++) if (await page.locator('dialog[open]').count()) await page.keyboard.press('Escape')
  await page.getByRole('button', { name: /free$/ }).last().click()
  await scan('free time')
  await page.keyboard.press('Escape')
  await openLine(page, BILL)
  await scan('task')
  for (const [what, hash] of [['plan', '#/today?plan=1'], ['briefing', '#/today?brief=1'], ['subject', '#/study?add=subject'], ['schedule', '#/study?add=schedule']]) { await page.goto(`./${hash}`); await expect(page.locator('#main')).toBeVisible(); await scan(what) }
  await page.goto('./#/calendar')
  await page.getByRole('button', { name: 'New event', exact: true }).click()
  await scan('event')
  expect(found).toEqual([])
})
