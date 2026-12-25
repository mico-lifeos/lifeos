// Outside sources and the daily briefing, over made-up answers of Google (src/data/demoGoogle.ts). “Now” is a Monday with classes.
import type { Page } from '@playwright/test'
import { expect, go, noHorizontalOverflow, rows, signIn, test, toast } from './fixtures'

const DAY = '2026-12-28', at = (time: string) => new Date(`${DAY}T${time}:00+08:00`), fluid = '#/study/00000000-0000-4000-9000-000000000102'
const start = async (page: Page, time = '07:20', path = '?google#/today') => { await page.clock.setFixedTime(at(time)); await signIn(page, path) }
const items = async (page: Page) => Object.fromEntries((await rows(page, 'source_items')).map(r => [r.external_id as string, r]))
const close = (page: Page) => page.getByRole('dialog').getByRole('button', { name: 'Close' }).first().click()
const PARTS = ['Today', 'Due in 24 hours', 'Late', 'New and changed deadlines', 'Changes in the calendar', 'Start here', 'Prepare for', 'Room for it', 'The next seven days', 'Where this comes from']

test.describe('the daily briefing', () => {
  test('is made once after 7 AM, stands on Today until it was read, and is kept', async ({ app }) => {
    await start(app)
    const line = app.locator('.brief-line')
    await expect(line).toHaveText('Today’s briefing was made at 7:20 AM.')
    await line.getByRole('link').click()
    const panel = app.getByRole('dialog', { name: 'Good morning' })
    await expect(panel.locator('.brief-say')).toHaveText(/^Your first commitment is at 8:00\sAM: DEMO 101 lecture\.$/)
    const heads = await panel.locator('h3').allTextContents()
    expect(heads).toEqual(PARTS.filter(p => heads.includes(p))) // the owner's order, and no empty part
    expect(heads).toEqual(expect.arrayContaining(['Today', 'Late', 'New and changed deadlines', 'Changes in the calendar', 'Start here', 'The next seven days', 'Where this comes from']))
    await expect(panel.getByText(/^Google Classroom checked at 7:\d\d AM\.$/)).toBeVisible()
    await noHorizontalOverflow(app)
    await close(app)
    await expect(panel).toBeHidden()
    await expect(line).toHaveCount(0)
    await app.reload()
    await expect(app.locator('#main h1')).toBeVisible()
    await expect(line).toHaveCount(0)
    const today = (await rows(app, 'briefings')).filter(b => b.day === DAY)
    expect(today).toMatchObject([{ state: 'ready', made_by: 'open', tries: 1 }])
  })

  test('“Make it again” asks the sources first', async ({ app }) => {
    await start(app)
    await app.locator('.brief-line').getByRole('link').click()
    const panel = app.getByRole('dialog', { name: 'Good morning' })
    await expect(panel.getByText('Quiz 3: flow in pipes').first()).toBeVisible()
    await expect(panel.getByText('Problem set 5: moment distribution')).toHaveCount(0)
    await panel.getByRole('button', { name: 'Make it again' }).click()
    await expect(panel.getByText('Problem set 5: moment distribution').first()).toBeVisible()
    await expect(panel.getByText('Made at 7:20 AM, when you asked for it.')).toBeVisible()
    await expect.poll(async () => (await rows(app, 'briefings')).filter(b => b.day === DAY).map(b => [b.made_by, b.tries])).toEqual([['you', 2]])
  })

  test('waits for its time, and can be made before', async ({ app }) => {
    await start(app, '06:30', '?google#/today?brief=1')
    const panel = app.getByRole('dialog', { name: 'Good morning' })
    await expect(panel.getByText('Today’s briefing is made from 7:00 AM on.')).toBeVisible()
    expect((await rows(app, 'briefings')).filter(b => b.day === DAY)).toEqual([])
    await panel.getByRole('button', { name: 'Make it now' }).click()
    await expect(panel.locator('.brief-say')).toBeVisible()
    await expect(panel.getByText('Made at 6:30 AM, when you asked for it.')).toBeVisible()
  })

  test('its time, quiet hours and off switch are the owner’s', async ({ app }) => {
    await start(app, '07:20', '?google#/settings?part=connections')
    await expect(app.getByRole('heading', { name: 'Your briefing is made every day from 7:00 AM on.' })).toBeVisible()
    await app.getByLabel('From this time on').fill('6:15 AM')
    await app.getByLabel('From this time on').press('Tab')
    await expect(app.getByRole('heading', { name: 'Your briefing is made every day from 6:15 AM on.' })).toBeVisible()
    await app.getByLabel('Keep quiet hours, without any note on the device').click()
    await expect(app.getByLabel('Quiet from')).toHaveValue('10:00 PM')
    await app.getByLabel('Make it every day').click()
    await expect(app.getByRole('heading', { name: 'The daily briefing is switched off.' })).toBeVisible()
    await expect.poll(async () => (await rows(app, 'user_settings'))[0].brief).toEqual({ on: false, at: 375, notify: false, quiet: [1320, 360] })
  })
})

test.describe('Google Calendar and Classroom', () => {
  test('“Check now” brings what is new, once', async ({ app }) => {
    await start(app, '07:20', '?google#/settings?part=connections')
    await expect(app.getByRole('heading', { name: 'LifeOS reads Google Calendar and Google Classroom.' })).toBeVisible()
    const before = await items(app)
    expect(before.ps5).toBeUndefined()
    await app.getByRole('button', { name: 'Check now' }).click()
    await expect.poll(async () => (await items(app)).ps5?.title).toBe('Problem set 5: moment distribution')
    await expect.poll(async () => (await items(app)).dentist?.start_at).toBe('2026-12-30T07:30:00.000Z')
    const after = await rows(app, 'source_items')
    expect(new Set(after.map(r => `${r.source} ${r.container_id} ${r.external_id}`)).size).toBe(after.length)
    expect((await items(app)).ps5.baseline).toBe(false)
  })

  test('coursework becomes a task and stands there once; undo takes it back', async ({ app }) => {
    await start(app, '07:20', `?google${fluid}`)
    const list = app.getByRole('region', { name: 'In Google Classroom' })
    await list.getByRole('button', { name: 'Quiz 3: flow in pipes' }).click()
    const panel = app.getByRole('dialog', { name: 'Quiz 3: flow in pipes' })
    await expect(panel.getByRole('link', { name: 'Open in Google Classroom' })).toHaveAttribute('href', 'https://classroom.google.com/')
    await noHorizontalOverflow(app)
    await panel.getByRole('button', { name: 'Add to tasks' }).click()
    const task = async () => (await rows(app, 'tasks')).filter(t => t.title === 'Quiz 3: flow in pipes')
    await expect.poll(async () => (await task()).map(t => t.due_at)).toEqual(['2026-12-30T02:00:00.000Z'])
    await expect.poll(async () => (await items(app)).quiz3.task_id).toBe((await task())[0].id)
    await toast(app).getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => (await task()).length).toBe(0)
    expect((await items(app)).quiz3.task_id).toBeNull()
  })

  test('a deadline that moved there is offered, never taken over by itself', async ({ app }) => {
    await start(app)
    await app.evaluate(() => { location.hash = '#/today?task=00000000-0000-4000-9000-000000000023' })
    const part = app.getByRole('region', { name: 'Google Classroom' }), due = async () => (await rows(app, 'tasks')).filter(t => t.title === 'Plate 5: shear and moment diagrams').map(t => [t.due_date, t.due_at])
    await expect(part.getByText('It is due Fri, Jan 1, 11:59 PM there.')).toBeVisible()
    expect(await due()).toEqual([['2026-12-31', null]])
    await part.getByRole('button', { name: 'Use that deadline' }).click()
    await expect.poll(due).toEqual([[null, '2027-01-01T15:59:00.000Z']])
    await toast(app).getByRole('button', { name: 'Undo' }).click()
    await expect.poll(due).toEqual([['2026-12-31', null]])
  })

  test('something hidden stays away until it is shown again', async ({ app }) => {
    await start(app, '07:20', `?google${fluid}`)
    const line = app.getByRole('region', { name: 'In Google Classroom' }).getByRole('button', { name: 'Quiz 3: flow in pipes' })
    await line.click()
    await app.getByRole('dialog').getByRole('button', { name: 'Hide in LifeOS' }).click()
    await expect(line).toHaveCount(0)
    await go(app, '#/settings?part=connections')
    await app.getByText('One hidden').click()
    await app.getByRole('button', { name: 'Show again Quiz 3: flow in pipes' }).click()
    await expect.poll(async () => (await items(app)).quiz3.hidden).toBe(false)
  })

  test('a paused calendar is not shown, and is named as paused', async ({ app }) => {
    await start(app, '07:20', '?google#/calendar?view=day')
    await expect(app.locator('#main').getByText('Consultation: bridge model').first()).toBeVisible()
    await go(app, '#/settings?part=connections')
    await app.getByRole('button', { name: 'Pause Google Calendar' }).click()
    await expect(app.getByRole('button', { name: 'Go on Google Calendar' })).toBeVisible()
    await go(app, '#/calendar?view=day')
    await expect(app.locator('#main').getByText('Consultation: bridge model')).toHaveCount(0)
  })

  test('without a connection, a pasted Classroom list is read, checked, saved and taken back', async ({ app }) => {
    await start(app, '07:20', '?google#/settings?part=connections')
    await app.getByRole('button', { name: 'Remove Google Classroom' }).click()
    await app.getByRole('dialog').getByRole('button', { name: 'Remove', exact: true }).click()
    await app.getByRole('button', { name: 'Paste a Classroom list' }).click()
    const panel = app.getByRole('dialog', { name: 'Paste a Classroom list' })
    await panel.getByLabel('From the To-do page of Google Classroom').fill('Problem set 6: trusses\nStructural Analysis\nTomorrow, 11:59 PM\nLab 4: orifice\nFluid Mechanics\nMissing')
    await expect(panel.getByRole('heading', { name: 'Two assignments. Check each one before you save.' })).toBeVisible()
    await expect(panel.getByLabel('Time of Problem set 6: trusses')).toHaveValue('11:59 PM')
    await expect(panel.getByText('One has no deadline. Nothing was filled in.')).toBeVisible()
    await noHorizontalOverflow(app)
    await panel.getByRole('button', { name: 'Save 2 assignments' }).click()
    const pasted = async () => (await rows(app, 'source_items')).filter(r => r.source === 'classroom_list').map(r => [r.title, r.due_at, r.status])
    await expect.poll(pasted).toEqual([['Problem set 6: trusses', '2026-12-29T15:59:00.000Z', 'assigned'], ['Lab 4: orifice', null, 'missing']])
    await expect(app.getByText(/^You pasted this list|pasted/i).first()).toBeVisible()
    await toast(app).getByRole('button', { name: 'Undo' }).last().click()
    await expect.poll(pasted).toEqual([])
    await expect.poll(async () => (await rows(app, 'source_state')).filter(s => s.source === 'classroom_list')).toEqual([])
  })

  test('without any source LifeOS says so and claims nothing', async ({ app }) => {
    await start(app, '07:20', '#/today?brief=1')
    const panel = app.getByRole('dialog', { name: 'Good morning' })
    await expect(panel.getByText('No outside calendar or Classroom is connected.')).toBeVisible()
    await close(app)
    await go(app, '#/settings?part=connections')
    await expect(app.getByRole('heading', { name: 'No outside calendar is connected.' })).toBeVisible()
    await expect(app.getByText(/That needs the server part of LifeOS, which is not switched on\./)).toBeVisible()
  })
})
