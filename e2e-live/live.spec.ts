// Real app + real lifeos-dev backend. Two browser contexts act as two devices of the same owner.
import { createClient } from '@supabase/supabase-js'
import { expect, test, type Browser, type Page } from '@playwright/test'

const env = process.env
const TAG = `live-ui-${Date.now().toString(36)}`
const OWNER = { email: env.LIFEOS_LIVE_OWNER_EMAIL!, password: env.LIFEOS_LIVE_OWNER_PASSWORD! }
const INTRUDER = { email: env.LIFEOS_LIVE_INTRUDER_EMAIL!, password: env.LIFEOS_LIVE_INTRUDER_PASSWORD! }

async function device(browser: Browser, who = OWNER, hash = '#/tasks') {
  const ctx = await browser.newContext()
  const page = await ctx.newPage()
  const errors: string[] = []
  page.on('pageerror', e => errors.push(e.message))
  await page.goto(`./${hash}`)
  await page.getByLabel('Email').fill(who.email)
  await page.getByLabel('Password').fill(who.password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  return { ctx, page, errors }
}
const toast = (p: Page) => p.locator('.toasts')
const row = (p: Page, title: string) => p.locator('li.task', { hasText: title })
async function synced(p: Page) { await expect(p.locator('.sidebar .sync')).toHaveText('Synced') }

test.afterAll(async () => {
  const c = createClient(env.LIFEOS_LIVE_URL!, env.LIFEOS_LIVE_KEY!, { auth: { persistSession: false } })
  await c.auth.signInWithPassword(OWNER)
  await c.from('tasks').delete().like('title', `${TAG}%`)
  await c.from('events').delete().like('title', `${TAG}%`)
  await c.auth.signOut({ scope: 'local' })
})

test('unauthorized account sees the refusal screen and no data', async ({ browser }) => {
  const { page, ctx } = await device(browser, INTRUDER)
  await expect(page.getByRole('heading', { name: 'This account is not authorized' })).toBeVisible()
  await expect(page.locator('#main')).toHaveCount(0)
  await ctx.close()
})

test('create, edit, persist across devices, delete', async ({ browser }) => {
  const a = await device(browser)
  await expect(a.page.locator('#main h1')).toHaveText('Tasks')
  await a.page.getByLabel('Add a task').fill(`${TAG} report`)
  await a.page.keyboard.press('Enter')
  await expect(row(a.page, `${TAG} report`)).toBeVisible()
  await synced(a.page)
  const b = await device(browser)
  await expect(row(b.page, `${TAG} report`)).toBeVisible() // second device sees it after sign-in
  await row(a.page, `${TAG} report`).locator('.task-main').click()
  await a.page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click()
  await expect(row(a.page, `${TAG} report`)).toHaveCount(0)
  await synced(a.page)
  await b.page.reload()
  await expect(b.page.locator('#main h1')).toHaveText('Tasks')
  await expect(row(b.page, `${TAG} report`)).toHaveCount(0)
  expect([...a.errors, ...b.errors]).toEqual([])
  await a.ctx.close(); await b.ctx.close()
})

test('an edit from another device is detected, never silently overwritten, and can be applied deliberately', async ({ browser }) => {
  const a = await device(browser)
  await a.page.getByLabel('Add a task').fill(`${TAG} conflict`)
  await a.page.keyboard.press('Enter')
  await synced(a.page)
  const b = await device(browser)
  await expect(row(b.page, `${TAG} conflict`)).toBeVisible()
  // Device A opens the editor with the old version; device B renames and saves first.
  await row(a.page, `${TAG} conflict`).locator('.task-main').click()
  await a.page.getByRole('dialog').getByLabel('Title').fill(`${TAG} conflict from A`)
  await row(b.page, `${TAG} conflict`).locator('.task-main').click()
  await b.page.getByRole('dialog').getByLabel('Title').fill(`${TAG} conflict from B`)
  await b.page.getByRole('dialog').getByRole('button', { name: 'Save' }).click()
  await synced(b.page)
  await a.page.getByRole('dialog').getByRole('button', { name: 'Save' }).click()
  await expect(toast(a.page)).toContainText('changed on another device')
  await expect(row(a.page, `${TAG} conflict from B`)).toBeVisible()
  await toast(a.page).getByRole('button', { name: 'Apply my edit' }).click()
  await expect(row(a.page, `${TAG} conflict from A`)).toBeVisible()
  await synced(a.page)
  await b.page.reload()
  await expect(row(b.page, `${TAG} conflict from A`)).toBeVisible()
  expect([...a.errors, ...b.errors]).toEqual([])
  await a.ctx.close(); await b.ctx.close()
})

test('completing the same repeating task on two devices at once creates one next occurrence', async ({ browser }) => {
  const a = await device(browser)
  await a.page.getByRole('button', { name: 'New task' }).click()
  const dlg = a.page.getByRole('dialog', { name: 'New task' })
  await dlg.getByLabel('Title').fill(`${TAG} weekly`)
  await dlg.getByLabel('Due date').fill('2031-02-03')
  await dlg.getByText('More details').click()
  await dlg.getByLabel('Repeat').selectOption('weekly')
  await dlg.getByRole('button', { name: 'Save' }).click()
  await synced(a.page)
  const b = await device(browser)
  await expect(row(b.page, `${TAG} weekly`)).toHaveCount(1)
  await Promise.all([
    row(a.page, `${TAG} weekly`).getByRole('checkbox', { name: `Complete ${TAG} weekly` }).click(),
    row(b.page, `${TAG} weekly`).getByRole('checkbox', { name: `Complete ${TAG} weekly` }).click(),
  ])
  await synced(a.page); await synced(b.page)
  const c = createClient(env.LIFEOS_LIVE_URL!, env.LIFEOS_LIVE_KEY!, { auth: { persistSession: false } })
  await c.auth.signInWithPassword(OWNER)
  const { data } = await c.from('tasks').select('status,due_date').eq('title', `${TAG} weekly`).order('due_date')
  await c.auth.signOut({ scope: 'local' })
  expect(data).toEqual([{ status: 'completed', due_date: '2031-02-03' }, { status: 'todo', due_date: '2031-02-10' }])
  expect([...a.errors, ...b.errors]).toEqual([])
  await a.ctx.close(); await b.ctx.close()
})

test('a failed write (network down) is refused visibly and nothing is saved', async ({ browser }) => {
  const a = await device(browser)
  await expect(a.page.locator('#main h1')).toHaveText('Tasks')
  await a.ctx.setOffline(true)
  await a.page.getByLabel('Add a task').fill(`${TAG} offline`)
  await a.page.keyboard.press('Enter')
  await expect(toast(a.page)).toContainText('offline')
  await a.ctx.setOffline(false)
  await a.page.reload()
  await expect(a.page.locator('#main h1')).toHaveText('Tasks')
  await expect(row(a.page, `${TAG} offline`)).toHaveCount(0)
  await a.ctx.close()
})

test('a request the server rejects is rolled back with an error and Retry', async ({ browser }) => {
  const a = await device(browser)
  await expect(a.page.locator('#main h1')).toHaveText('Tasks')
  // Make the next task write fail at the network layer while the browser still reports "online".
  await a.page.route('**/rest/v1/tasks*', r => (r.request().method() === 'POST' ? r.abort('failed') : r.continue()))
  await a.page.getByLabel('Add a task').fill(`${TAG} rejected`)
  await a.page.keyboard.press('Enter')
  await expect(toast(a.page)).toContainText(/not saved/i)
  await expect(row(a.page, `${TAG} rejected`)).toHaveCount(0)
  await a.page.unroute('**/rest/v1/tasks*')
  await toast(a.page).getByRole('button', { name: 'Retry' }).click()
  await expect(row(a.page, `${TAG} rejected`)).toBeVisible()
  await synced(a.page)
  await a.ctx.close()
})

test('sign-out clears data; the back button does not reveal it', async ({ browser }) => {
  const a = await device(browser)
  await a.page.getByLabel('Add a task').fill(`${TAG} private`)
  await a.page.keyboard.press('Enter')
  await synced(a.page)
  await a.page.getByRole('button', { name: 'Sign out' }).click()
  await expect(a.page.getByRole('button', { name: 'Sign in' })).toBeVisible()
  await a.page.goBack()
  await expect(a.page.getByText(`${TAG} private`)).toHaveCount(0)
  await a.page.goto('./#/tasks') // back to the app origin to inspect its storage
  await expect(a.page.getByRole('button', { name: 'Sign in' })).toBeVisible()
  const stored = await a.page.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }))
  expect(stored).not.toContain(TAG)
  expect(stored).not.toMatch(/sb-.*-auth-token/)
  await a.ctx.close()
})
