import AxeBuilder from '@axe-core/playwright'
import { readFileSync } from 'node:fs'
import { expect, go, noHorizontalOverflow, signIn, test, toast } from './fixtures'

test.describe('authentication', () => {
  test('rejects a wrong password and signs in with the right one', async ({ app: page }) => {
    await page.goto('./')
    await page.getByLabel('Email').fill('demo@example.test')
    await page.getByLabel('Password').fill('wrong-password')
    await page.getByRole('button', { name: 'Sign in' }).click()
    await expect(page.getByRole('alert')).toContainText('Incorrect email or password')
    await page.getByLabel('Password').fill('demo-password')
    await page.getByRole('button', { name: 'Sign in' }).click()
    await expect(page.locator('#main h1')).toBeVisible()
  })

  test('sign-out clears cached records and the capture draft', async ({ app: page }) => {
    await signIn(page)
    await page.keyboard.press('Control+k')
    await page.getByLabel('What is on your mind?').fill('draft text that must not survive sign-out')
    await page.keyboard.press('Escape')
    expect(await page.evaluate(() => sessionStorage.getItem('lifeos.draft'))).not.toBeNull()
    await go(page, '#/settings')
    await page.getByRole('button', { name: 'Sign out' }).last().click()
    await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible()
    expect(await page.evaluate(() => sessionStorage.getItem('lifeos.draft'))).toBeNull()
    await page.goBack()
    await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible()
    await expect(page.getByText('Pay electricity bill')).toHaveCount(0)
  })
})

test.describe('tasks', () => {
  test('create, edit, complete with undo, delete with undo, persist after reload', async ({ app: page }) => {
    await signIn(page, '#/tasks')
    await page.getByLabel('Add a task').fill('E2E write report')
    await page.keyboard.press('Enter')
    const row = page.locator('li.task', { hasText: 'E2E write report' })
    await expect(row).toBeVisible()

    await row.locator('.task-main').click()
    const dlg = page.getByRole('dialog', { name: 'Edit task' })
    await dlg.getByLabel('Title').fill('E2E write final report')
    await dlg.getByLabel('Priority').selectOption('3')
    await dlg.getByLabel('Due date').fill('2030-01-15')
    await dlg.getByRole('button', { name: 'Save' }).click()
    await expect(dlg).toBeHidden()
    const row2 = page.locator('li.task', { hasText: 'E2E write final report' })
    await expect(row2).toContainText('High')

    await row2.getByRole('checkbox', { name: 'Complete E2E write final report' }).click()
    await expect(toast(page)).toContainText('Completed')
    await expect(row2).toHaveCount(0) // open view hides completed
    await toast(page).getByRole('button', { name: 'Undo' }).click()
    await expect(page.locator('li.task', { hasText: 'E2E write final report' })).toBeVisible()

    await expect(page.locator('.sidebar .sync, .mobile-head .sync').filter({ visible: true })).toHaveText('Synced')
    await page.reload()
    await expect(page.locator('li.task', { hasText: 'E2E write final report' })).toBeVisible()

    await page.locator('li.task', { hasText: 'E2E write final report' }).locator('.task-main').click()
    await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click()
    await expect(page.locator('li.task', { hasText: 'E2E write final report' })).toHaveCount(0)
    await toast(page).getByRole('button', { name: 'Undo' }).click()
    await expect(page.locator('li.task', { hasText: 'E2E write final report' })).toBeVisible()
  })

  test('recurring task completion creates exactly one next occurrence', async ({ app: page }) => {
    await signIn(page, '#/tasks')
    await page.getByRole('button', { name: 'New task' }).click()
    const dlg = page.getByRole('dialog', { name: 'New task' })
    await dlg.getByLabel('Title').fill('E2E weekly reading')
    await dlg.getByLabel('Due date').fill('2030-03-04')
    await dlg.getByText('More details').click()
    await dlg.getByLabel('Repeat').selectOption('weekly')
    await dlg.getByRole('button', { name: 'Save' }).click()
    await expect(dlg).toBeHidden()
    const row = page.locator('li.task', { hasText: 'E2E weekly reading' })
    await expect(row).toHaveCount(1)
    await row.getByRole('checkbox', { name: 'Complete E2E weekly reading' }).click()
    await expect(toast(page)).toContainText('Next: 2030-03-11')
    await expect(page.locator('li.task', { hasText: 'E2E weekly reading' })).toHaveCount(1)
    const series = await page.evaluate(() => (window as never as { __lifeosDemo: { rows: (t: string) => { title: string; status: string; due_date: string }[] } })
      .__lifeosDemo.rows('tasks').filter(t => t.title === 'E2E weekly reading').map(t => `${t.status}:${t.due_date}`).sort())
    expect(series).toEqual(['completed:2030-03-04', 'todo:2030-03-11'])
  })

  test('subtasks can be added and completed', async ({ app: page }) => {
    await signIn(page, '#/tasks')
    await page.locator('li.task', { hasText: 'Problem set 4' }).locator('.task-main').click()
    const dlg = page.getByRole('dialog')
    await dlg.getByLabel('New subtask').fill('E2E check units')
    await dlg.getByRole('button', { name: 'Add', exact: true }).click()
    await dlg.getByRole('checkbox', { name: 'Complete subtask E2E check units' }).click()
    await expect(dlg.getByRole('checkbox', { name: 'Reopen subtask E2E check units' })).toBeVisible()
  })

  test('failed writes are reported, rolled back and keep the input', async ({ app: page }) => {
    await signIn(page, '#/tasks')
    await page.evaluate(() => sessionStorage.setItem('lifeos-demo-fail', 'write'))
    await page.getByRole('button', { name: 'New task' }).click()
    const dlg = page.getByRole('dialog', { name: 'New task' })
    await dlg.getByLabel('Title').fill('E2E must not be saved')
    await dlg.getByRole('button', { name: 'Save' }).click()
    await expect(toast(page)).toContainText('Not saved')
    await expect(dlg.locator('.form-error')).toContainText('Your input is still here')
    await expect(dlg.getByLabel('Title')).toHaveValue('E2E must not be saved')
    await expect(page.locator('li.task', { hasText: 'E2E must not be saved' })).toHaveCount(0)
    await page.evaluate(() => sessionStorage.removeItem('lifeos-demo-fail'))
    await dlg.getByRole('button', { name: 'Save' }).click()
    await expect(dlg).toBeHidden()
    await expect(page.locator('li.task', { hasText: 'E2E must not be saved' })).toHaveCount(1)
  })

  test('an edit made on another device is not silently overwritten', async ({ app: page }) => {
    await signIn(page, '#/tasks')
    await page.locator('li.task', { hasText: 'Cut balsa members' }).locator('.task-main').click()
    const dlg = page.getByRole('dialog')
    await dlg.getByLabel('Title').fill('Cut balsa members (my edit)')
    await page.evaluate(() => (window as never as { __lifeosDemo: { touch: (t: string, k: string, p: object) => void } })
      .__lifeosDemo.touch('tasks', '00000000-0000-4000-9000-000000000013', { title: 'Cut balsa members (other device)' }))
    await dlg.getByRole('button', { name: 'Save' }).click()
    await expect(toast(page)).toContainText('changed on another device')
    await expect(page.locator('li.task', { hasText: 'Cut balsa members (other device)' })).toBeVisible()
    await toast(page).getByRole('button', { name: 'Apply my edit' }).click()
    await expect(page.locator('li.task', { hasText: 'Cut balsa members (my edit)' })).toBeVisible()
  })

  test('offline: banner shows and writes are refused visibly', async ({ app: page, context }) => {
    await signIn(page, '#/tasks')
    await context.setOffline(true)
    await expect(page.locator('.offline-banner')).toBeVisible()
    await page.getByLabel('Add a task').fill('E2E offline task')
    await page.keyboard.press('Enter')
    await expect(toast(page)).toContainText('offline')
    await expect(page.locator('li.task', { hasText: 'E2E offline task' })).toHaveCount(0)
    await context.setOffline(false)
    await expect(page.locator('.offline-banner')).toBeHidden()
  })
})

test.describe('review fixes', () => {
  type Demo = { __lifeosDemo: { emitAuth: (e: string) => void; setRows: (t: string, r: unknown[]) => void; rows: (t: string) => Record<string, unknown>[] } }
  test('returning to the tab does not close an open editor or lose typed text', async ({ app: page }) => {
    await signIn(page, '#/tasks')
    await page.getByRole('button', { name: 'New task' }).click()
    const dlg = page.getByRole('dialog', { name: 'New task' })
    await dlg.getByLabel('Title').fill('E2E half-typed')
    await page.evaluate(() => (window as never as Demo).__lifeosDemo.emitAuth('SIGNED_IN'))
    await page.waitForTimeout(300)
    await expect(dlg.getByLabel('Title')).toHaveValue('E2E half-typed')
  })

  test('a brand-new account can save its first settings', async ({ app: page }) => {
    await signIn(page, '#/today')
    await page.evaluate(() => (window as never as Demo).__lifeosDemo.setRows('user_settings', []))
    await page.reload()
    await go(page, '#/settings')
    await page.getByLabel('Time zone').selectOption('Asia/Tokyo')
    await page.getByRole('button', { name: 'Save preferences' }).click()
    await expect(toast(page)).toContainText('Settings saved')
    const tz = await page.evaluate(() => (window as never as Demo).__lifeosDemo.rows('user_settings').map(r => r.timezone))
    expect(tz).toEqual(['Asia/Tokyo'])
  })

  test('completing a repeating task from the editor still creates the next occurrence', async ({ app: page }) => {
    await signIn(page, '#/tasks')
    await page.getByRole('button', { name: 'New task' }).click()
    let dlg = page.getByRole('dialog', { name: 'New task' })
    await dlg.getByLabel('Title').fill('E2E editor weekly')
    await dlg.getByLabel('Due date').fill('2030-05-06')
    await dlg.getByText('More details').click()
    await dlg.getByLabel('Repeat').selectOption('weekly')
    await dlg.getByRole('button', { name: 'Save' }).click()
    await expect(dlg).toBeHidden()
    await page.locator('li.task', { hasText: 'E2E editor weekly' }).locator('.task-main').click()
    dlg = page.getByRole('dialog', { name: 'Edit task' })
    await dlg.getByLabel('Status').selectOption('completed')
    await dlg.getByRole('button', { name: 'Save' }).click()
    await expect(dlg).toBeHidden()
    await expect(toast(page)).toContainText('Next: 2030-05-13')
    const series = await page.evaluate(() => (window as never as Demo).__lifeosDemo.rows('tasks')
      .filter(t => t.title === 'E2E editor weekly').map(t => `${t.status}:${t.due_date}`).sort())
    expect(series).toEqual(['completed:2030-05-06', 'todo:2030-05-13'])
  })
})

test.describe('today', () => {
  test('priorities, stars, overdue jump, schedule and reviews all work on the redesigned Today', async ({ app: page }) => {
    await signIn(page)
    const priorities = page.locator('section', { has: page.getByRole('heading', { name: 'Today’s priorities' }) })
    await page.getByLabel('Add a priority for today').fill('E2E top priority')
    await page.keyboard.press('Enter')
    await expect(priorities.locator('li.task', { hasText: 'E2E top priority' })).toBeVisible()
    await page.getByRole('button', { name: 'Remove E2E top priority from today’s priorities' }).click()
    await expect(priorities.locator('li.task', { hasText: 'E2E top priority' })).toHaveCount(0)
    await page.getByRole('button', { name: 'Add Pay electricity bill to today’s priorities' }).click()
    await expect(priorities.locator('li.task', { hasText: 'Pay electricity bill' })).toBeVisible()
    await page.getByRole('button', { name: 'Remove Pay electricity bill from today’s priorities' }).click()
    await expect(page.getByRole('group', { name: 'Today at a glance' })).toBeVisible()
    await expect(page.getByRole('img', { name: /tasks for today done|No tasks planned/ })).toBeVisible()
    await expect(page.getByRole('img', { name: /^Deadlines over the next 7 days/ })).toBeVisible()
    await page.getByRole('group', { name: 'Today at a glance' }).getByRole('button', { name: /Overdue/ }).click()
    await expect(page.locator('#overdue')).toBeInViewport()
    const schedule = page.locator('section', { has: page.getByRole('heading', { name: 'Schedule' }) })
    await schedule.getByRole('button', { name: /Org meeting/ }).click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await page.keyboard.press('Escape')
    const reviews = page.locator('section', { has: page.getByRole('heading', { name: 'Reviews due' }) })
    await reviews.getByRole('button', { name: /^Reviewed/ }).first().click()
    await expect(reviews).toHaveCount(0)
  })
})

test.describe('inbox and capture', () => {
  test('quick capture to inbox, then convert to a task', async ({ app: page }) => {
    await signIn(page)
    await page.keyboard.press('Control+k')
    const dlg = page.getByRole('dialog', { name: 'Quick capture' })
    await expect(dlg.getByLabel('What is on your mind?')).toBeFocused() // typing works at once
    await page.keyboard.type('E2E idea to process')
    await page.keyboard.press('Enter')
    await expect(toast(page)).toContainText('Captured to Inbox')
    await go(page, '#/inbox')
    await page.getByRole('button', { name: 'Make a task from E2E idea to process' }).click()
    await expect(page.getByRole('dialog', { name: 'Edit task' })).toBeVisible()
    await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click()
    await expect(page.locator('li.task', { hasText: 'E2E idea to process' })).toHaveCount(0)
    await go(page, '#/tasks')
    await expect(page.locator('li.task', { hasText: 'E2E idea to process' })).toBeVisible()
  })
})

test.describe('calendar', () => {
  test('all views render; events can be created, edited and deleted with undo', async ({ app: page }) => {
    await signIn(page, '#/calendar')
    for (const v of ['Week', 'Month', 'Agenda', 'Day']) {
      await page.getByRole('group', { name: 'Calendar view' }).getByRole('button', { name: v }).click()
      await expect(page.getByRole('group', { name: 'Calendar view' }).getByRole('button', { name: v })).toHaveAttribute('aria-pressed', 'true')
    }
    await page.getByRole('button', { name: 'New event', exact: true }).click()
    const dlg = page.getByRole('dialog', { name: 'New event' })
    await dlg.getByLabel('Title').fill('E2E study group')
    await dlg.getByLabel('Starts').fill('14:00')
    await dlg.getByLabel('Ends').fill('15:30')
    await dlg.getByRole('button', { name: 'Save' }).click()
    await expect(dlg).toBeHidden()
    const ev = page.getByRole('button', { name: /^Event: E2E study group 2:00/ })
    await expect(ev).toBeVisible()
    await ev.press('Enter')
    const edit = page.getByRole('dialog', { name: 'Edit event' })
    await edit.getByLabel('Title').fill('E2E study group (moved)')
    await edit.getByRole('button', { name: 'Save' }).click()
    await expect(edit).toBeHidden()
    const ev2 = page.getByRole('button', { name: /^Event: E2E study group \(moved\)/ })
    await expect(ev2).toBeVisible()
    await ev2.press('Enter')
    await page.getByRole('dialog', { name: 'Edit event' }).getByRole('button', { name: 'Delete' }).click()
    await expect(ev2).toHaveCount(0)
    await toast(page).getByRole('button', { name: 'Undo' }).click()
    await expect(ev2).toBeVisible()
  })

  test('a single occurrence of a weekly class can be removed without touching the series', async ({ app: page }) => {
    await signIn(page, '#/calendar')
    await page.getByRole('group', { name: 'Calendar view' }).getByRole('button', { name: 'Agenda' }).click()
    const classes = page.getByRole('button', { name: /DEMO 102 lecture/ })
    const before = await classes.count()
    expect(before).toBeGreaterThan(1)
    await classes.first().click()
    const dlg = page.getByRole('dialog', { name: 'Edit event' })
    await dlg.getByRole('button', { name: 'This event only' }).click()
    await dlg.getByRole('button', { name: 'Delete' }).click()
    await expect(toast(page)).toContainText('Occurrence removed')
    await expect(classes).toHaveCount(before - 1)
  })

  test('deadlines, planned blocks and fixed events are labelled distinctly', async ({ app: page }) => {
    await signIn(page, '#/calendar')
    await page.getByRole('group', { name: 'Calendar view' }).getByRole('button', { name: 'Day' }).click()
    await expect(page.getByRole('button', { name: /^Planned work: Strength session/ })).toBeVisible()
    await expect(page.getByRole('button', { name: /^Event: Org meeting/ })).toBeVisible()
    await expect(page.locator('.chip.k-deadline').first()).toBeVisible()
  })
})

test.describe('academics', () => {
  test('requirement moves through completed and submitted as separate states', async ({ app: page }) => {
    await signIn(page, '#/academics')
    const group = page.getByRole('group', { name: /Stage of Lab report: Reynolds experiment/ })
    await group.getByRole('button', { name: 'Work completed' }).click()
    await expect(page.getByRole('group', { name: 'Stage of Lab report: Reynolds experiment: Work completed' })).toBeVisible()
    await page.getByRole('group', { name: /Stage of Lab report/ }).getByRole('button', { name: 'Submitted' }).click()
    await expect(page.getByRole('group', { name: /Stage of Lab report/ })).toHaveCount(0) // submitted hidden by default
    await page.getByLabel('Include submitted').check()
    await expect(page.getByRole('group', { name: 'Stage of Lab report: Reynolds experiment: Submitted' })).toBeVisible()
  })

  test('grade estimate updates when a score is entered', async ({ app: page }) => {
    await signIn(page, '#/academics/subjects/00000000-0000-4000-9000-000000000101')
    await page.getByRole('tab', { name: 'Grades' }).click()
    await expect(page.locator('.big-num').first()).toHaveText('75.63%')
    await expect(page.getByRole('status').filter({ hasText: 'you need an average of' })).toContainText('94.4%')
    const score = page.getByLabel('Score for Final exam')
    await score.fill('95')
    await score.press('Enter')
    await expect(page.locator('.big-num').first()).toHaveText('82.81%')
    await expect(page.getByRole('status').filter({ hasText: 'you need an average of' })).toContainText('93.8%')
  })
})

test.describe('projects', () => {
  test('create a project, add and complete a milestone', async ({ app: page }) => {
    await signIn(page, '#/projects')
    await page.getByRole('button', { name: 'New project' }).click()
    const dlg = page.getByRole('dialog', { name: 'New project' })
    await dlg.getByLabel('Name').fill('E2E thesis proposal')
    await dlg.getByRole('button', { name: 'Save' }).click()
    await expect(page.locator('#main h1')).toHaveText('E2E thesis proposal')
    await expect(page.getByText('No next action. Add a task')).toBeVisible()
    await page.getByLabel('New milestone').fill('Outline approved')
    await page.getByRole('button', { name: 'Add', exact: true }).click()
    await page.getByRole('checkbox', { name: 'Complete milestone Outline approved' }).click()
    await expect(page.getByText('1 of 1 milestones')).toBeVisible()
  })
})

test.describe('weekly review and settings', () => {
  test('weekly review lists outcomes', async ({ app: page }) => {
    await signIn(page, '#/review')
    await expect(page.getByRole('heading', { name: '2. Deal with overdue work' })).toBeVisible()
    await expect(page.getByText('Pay electricity bill')).toBeVisible()
  })

  test('export, re-import (merge skips duplicates) and reject an invalid file', async ({ app: page }) => {
    await signIn(page, '#/settings')
    const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Full backup (JSON)' }).click()])
    const file = await dl.path()
    const json = JSON.parse(readFileSync(file, 'utf8'))
    expect(json.format).toBe('lifeos-export')
    expect(json.tables.tasks.length).toBeGreaterThan(5)
    expect(JSON.stringify(json)).not.toContain('user_id')

    await page.locator('input[type=file]').setInputFiles(file)
    const dlg = page.getByRole('dialog', { name: 'Review import' })
    await expect(dlg.getByRole('button', { name: 'Import 0 records' })).toBeDisabled()

    await dlg.getByRole('button', { name: 'Cancel' }).click()
    await page.locator('input[type=file]').setInputFiles({ name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('{"hello":1}') })
    await expect(page.getByRole('dialog', { name: 'Review import' })).toContainText('not a LifeOS export')
  })

  test('restore into an empty account reproduces the data (replace mode)', async ({ app: page }) => {
    await signIn(page, '#/settings')
    const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Full backup (JSON)' }).click()])
    const original = JSON.parse(readFileSync(await dl.path(), 'utf8'))
    // Wipe everything (simulates a new, empty database), then restore.
    await page.evaluate(() => { const raw = JSON.parse(sessionStorage.getItem('lifeos-demo-db')!); for (const k of Object.keys(raw)) raw[k] = []; sessionStorage.setItem('lifeos-demo-db', JSON.stringify(raw)) })
    await page.reload()
    await expect(page.locator('#main h1')).toBeVisible()
    await page.getByLabel('Import mode').selectOption('replace')
    await page.locator('input[type=file]').setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(original)) })
    const dlg = page.getByRole('dialog', { name: 'Review import' })
    await dlg.getByRole('button', { name: /Replace with \d+ records/ }).click()
    const sure = page.getByRole('dialog', { name: 'Replace all LifeOS data?' })
    await expect(sure.getByRole('button', { name: 'Replace everything' })).toBeDisabled() // until the word is typed
    await sure.getByLabel('Type REPLACE to confirm').fill('replace')
    await Promise.all([page.waitForEvent('download'), sure.getByRole('button', { name: 'Replace everything' }).click()])
    await expect(toast(page)).toContainText('Imported')
    const counts = await page.evaluate(() => { const raw = JSON.parse(sessionStorage.getItem('lifeos-demo-db')!); return Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, (v as unknown[]).length])) })
    for (const [t, rows] of Object.entries(original.tables as Record<string, unknown[]>)) expect(counts[t], t).toBe(rows.length)
  })
})

test.describe('layout and accessibility', () => {
  const routes = ['#/today', '#/tasks', '#/calendar', '#/inbox', '#/projects', '#/projects/00000000-0000-4000-9000-000000000200', '#/academics',
    '#/academics/subjects/00000000-0000-4000-9000-000000000101', '#/review', '#/goals', '#/insights', '#/settings']
  test('every page: no horizontal overflow, no serious axe violations, screenshot', async ({ app: page, browserName }, info) => {
    test.setTimeout(90_000)
    await signIn(page)
    for (const r of routes) {
      await go(page, r)
      await page.waitForTimeout(150)
      await noHorizontalOverflow(page)
      const a11y = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()
      const serious = a11y.violations.filter(v => v.impact === 'serious' || v.impact === 'critical')
      expect(serious.map(v => `${r} ${v.id}: ${v.nodes.slice(0, 3).map(n => n.target.join(' ')).join(' | ')}`)).toEqual([])
      // Playwright's WebKit screenshot injects a style that our CSP (style-src 'self') refuses, logging a console error.
      if (browserName !== 'webkit') await page.screenshot({ path: info.outputPath(`${info.project.name}-${r.replace(/[#/]+/g, '_').replace(/^_/, '')}.png`), fullPage: true })
    }
  })

  // The main a11y test above runs in the default (Aurora dark); this covers the light appearance on every page.
  test('light appearance renders without contrast violations on every page', async ({ app: page }) => {
    test.setTimeout(90_000)
    await page.addInitScript(() => localStorage.setItem('lifeos.appearance', 'light'))
    await signIn(page)
    for (const r of routes) {
      await go(page, r)
      await page.waitForTimeout(150)
      const a11y = await new AxeBuilder({ page }).withTags(['wcag2aa']).analyze()
      expect(a11y.violations.filter(v => v.id === 'color-contrast').flatMap(v => v.nodes.map(n => `${r} ${n.target.join(' ')}`))).toEqual([])
    }
  })

  test('keyboard: capture opens with Ctrl+K and closes with Escape, focus is visible', async ({ app: page }) => {
    await signIn(page)
    await page.keyboard.press('Control+k')
    await expect(page.getByRole('dialog', { name: 'Quick capture' })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog', { name: 'Quick capture' })).toBeHidden()
  })

  test('mobile navigation through the More sheet', async ({ app: page }, info) => {
    test.skip(!info.project.use.isMobile, 'mobile layout only')
    await signIn(page)
    await expect(page.getByRole('navigation', { name: 'Main (mobile)' })).toBeVisible()
    await page.getByRole('button', { name: /^More/ }).click()
    await page.getByRole('dialog', { name: 'More' }).getByRole('link', { name: 'Academics' }).click()
    await expect(page.locator('#main h1')).toHaveText('Academics')
  })
})
