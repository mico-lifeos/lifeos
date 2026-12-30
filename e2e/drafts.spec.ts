// Typed text is never lost: not to a failed save, another device, another page, or a slow server. Synthetic data, fixed clock.
import type { Page } from '@playwright/test'
import { add, elsewhere, expect, go, openAdd, openLine, rows, saved, signIn, test, toast } from './fixtures'

const NOW = new Date('2026-12-23T02:00:00Z') // Wednesday 10:00 in Manila
// The background stays plain: with a clock that is wound on by minutes, every picture of those minutes would be drawn.
test.beforeEach(async ({ page }) => { await page.clock.install({ time: NOW }); await page.addInitScript(() => localStorage.setItem('lifeos.backdrop', 'plain')) })

/** This device reads again a minute after another one changed something. */
const readAgain = (page: Page) => page.clock.runFor(61_000)
const text = (page: Page) => page.getByRole('textbox', { name: 'Text', exact: true })
const note = async (page: Page, id: unknown) => (await rows(page, 'notes')).find(n => n.id === id)
async function newNote(page: Page, title: string, body: string) {
  await signIn(page, '#/notes')
  await page.getByRole('button', { name: 'New note' }).click()
  await expect(page.getByLabel('Title')).toBeFocused() // its name can be typed at once
  await page.getByLabel('Title').fill(title)
  await text(page).fill(body)
  await page.clock.runFor(1200)
  await expect.poll(async () => (await rows(page, 'notes')).find(n => n.title === title)?.body).toBe(body)
  return (await rows(page, 'notes')).find(n => n.title === title)!.id
}

test('an open note takes over what another device wrote, and never overwrites it', async ({ app: page }) => {
  const id = await newNote(page, 'Shared', 'first')
  await elsewhere(page, 'notes', id, { body: 'longer, from the phone' })
  await readAgain(page)
  await expect(text(page)).toHaveValue('longer, from the phone')
  await page.getByLabel('Title').fill('Shared notes') // saving the title leaves the text alone
  await page.clock.runFor(4000)
  await expect.poll(async () => (await note(page, id))?.title).toBe('Shared notes')
  expect((await note(page, id))?.body).toBe('longer, from the phone')
})

test('a note changed in two places asks which text to keep', async ({ app: page }) => {
  const id = await newNote(page, 'Two places', 'first')
  await elsewhere(page, 'notes', id, { body: 'from the phone' })
  await text(page).fill('typed here')
  await page.clock.runFor(4000)
  const ask = page.getByRole('alert').filter({ hasText: 'changed on another device to “from the phone”' })
  await expect(ask).toBeVisible()
  await expect(text(page)).toHaveValue('typed here')
  await page.clock.runFor(30_000)
  expect((await note(page, id))?.body).toBe('from the phone') // nothing is overwritten while the question is open
  await ask.getByRole('button', { name: 'Keep mine' }).click()
  await expect.poll(async () => (await note(page, id))?.body).toBe('typed here')
  await expect(ask).toHaveCount(0)
})

test('a note typed without a connection survives leaving the page and is saved later', async ({ app: page, context }) => {
  const id = await newNote(page, 'Train', 'before the tunnel')
  await page.waitForFunction(() => [...document.fonts].every(f => f.status === 'loaded'))
  await context.setOffline(true)
  await text(page).fill('in the tunnel')
  await page.clock.runFor(1200)
  await expect(page.getByText('Not saved yet. Your text is kept')).toBeVisible()
  await go(page, '#/notes')
  await go(page, `#/notes/${id}`)
  await expect(text(page)).toHaveValue('in the tunnel')
  await context.setOffline(false)
  await page.clock.runFor(16_000)
  await expect.poll(async () => (await note(page, id))?.body).toBe('in the tunnel')
  await expect(page.getByText('Not saved yet. Your text is kept')).toHaveCount(0)
})

test('the task panel keeps what was typed when saving fails, and when the task changes elsewhere', async ({ app: page, context }) => {
  await signIn(page, '#/tasks')
  const task = async () => (await saved(page, 'Cut balsa members'))!, p = await openLine(page, 'Cut balsa members'), notes = p.getByRole('textbox', { name: 'Notes' }), { id } = await task()
  await context.setOffline(true)
  await notes.fill('3 mm only')
  await p.getByLabel('Title').focus()
  await expect(p.getByText('Not saved yet. Your text is kept')).toBeVisible()
  await expect(notes).toHaveValue('3 mm only')
  await context.setOffline(false)
  await page.clock.runFor(16_000)
  await expect.poll(async () => (await task()).notes).toBe('3 mm only')
  await notes.fill('3 mm only, cut twice') // still typing when the task changes on another device
  await elsewhere(page, 'tasks', id, { priority: 3 })
  await readAgain(page)
  await expect(notes).toHaveValue('3 mm only, cut twice')
  await p.getByLabel('Due date').fill('2026-12-30')
  await page.keyboard.press('Escape') // closing saves both, the deadline too
  await expect.poll(async () => { const t = await task(); return [t.notes, t.due_date, t.priority] }).toEqual(['3 mm only, cut twice', '2026-12-30', 3])
})

test('a half-typed step waits for its task', async ({ app: page }) => {
  await signIn(page, '#/tasks')
  await (await openLine(page, 'Cut balsa members')).getByLabel('New step').fill('Sand the ends')
  await page.keyboard.press('Escape')
  await expect(page.locator('.sheet')).toHaveCount(0)
  await expect((await openLine(page, 'Cut balsa members')).getByLabel('New step')).toHaveValue('Sand the ends')
})

test('a new block is as long as the free stretch it was offered in', async ({ app: page }) => {
  await signIn(page, '#/tasks')
  await elsewhere(page, 'tasks', '00000000-0000-4000-9000-000000000013', { estimate_min: 600 }) // longer than any stretch left today
  await readAgain(page)
  const p = await openLine(page, 'Cut balsa members'), t = async () => (await saved(page, 'Cut balsa members'))!, time = p.getByLabel(/^Time/)
  await p.getByRole('group', { name: 'Day to work on it' }).getByRole('button', { name: /^Today/ }).click()
  await expect.poll(async () => (await t()).focus_date).toBe('2026-12-23')
  await time.selectOption(await time.locator('optgroup[label^="Free"] option').first().getAttribute('value'))
  await expect(toast(page)).toContainText('of 10 h')
  const { scheduled_start: a, scheduled_end: b } = await t(), start = Date.parse(String(a)), end = Date.parse(String(b))
  expect(end - start).toBeLessThan(600 * 60_000)
  expect(end <= Date.parse('2026-12-23T07:00:00Z') || start >= Date.parse('2026-12-23T08:00:00Z'), 'clear of the 3 PM meeting').toBe(true)
  await expect(p.getByText(/^Overlaps/)).toHaveCount(0)
})

test('what was just added is named, and Undo takes it back', async ({ app: page }) => {
  await signIn(page)
  await add(page, 'Buy graph paper tomorrow', 'Task')
  await expect(toast(page)).toContainText('Task added: “Buy graph paper”. Due tomorrow')
  await toast(page).getByRole('button', { name: 'Undo' }).click()
  await expect.poll(async () => !!await saved(page, 'Buy graph paper')).toBe(false)
})

test('a line about hours, counts or scores is not read as money', async ({ app: page }) => {
  await signIn(page)
  const box = await openAdd(page), money = page.getByRole('group', { name: 'Save as' }).getByRole('button', { name: 'Money' })
  for (const l of ['spend 2 hours on thesis friday', 'got 3 quizzes', 'paid 2 bills', 'spent 150 lunch friday']) { await box.fill(l); await expect(money, l).toHaveAttribute('aria-pressed', 'false') }
  await box.fill('spent 150 lunch today')
  await expect(money).toHaveAttribute('aria-pressed', 'true')
})

test('late in the evening, what is left goes to tomorrow in one press', async ({ app: page }) => {
  await page.clock.setSystemTime(new Date('2026-12-23T14:20:00Z')) // 10:20 PM
  await signIn(page)
  await expect(page.locator('#main h1')).toHaveText('Today is done.')
  const due = async () => (await rows(page, 'tasks')).map(t => [t.id, t.due_date, t.due_at]), before = await due(), press = page.getByRole('button', { name: /^Do (the other \d+ tasks|the last task) tomorrow$/ })
  await press.click()
  await expect(toast(page)).toContainText('for tomorrow. Deadlines stay as they are.')
  await expect.poll(async () => (await rows(page, 'tasks')).filter(t => t.focus_date === '2026-12-24').length).toBeGreaterThan(0)
  expect(await due()).toEqual(before)
  await toast(page).getByRole('button', { name: 'Undo' }).click()
  await expect(press).toBeVisible()
})

test('evening out two weeks keeps the keyboard where the decision is', async ({ app: page }) => {
  await signIn(page, '#/review')
  await page.getByRole('button', { name: 'Even it out' }).press('Enter')
  await expect(page.getByRole('button', { name: 'Keep this' })).toBeFocused()
  await expect(page.getByRole('status').filter({ hasText: 'would move' })).toHaveCount(1)
})
