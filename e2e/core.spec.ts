// What LifeOS must always do, on the synthetic demo data and on whatever day the tests run.
import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { add, allFields, breath, elsewhere, expect, fetched, go, line, newTask, noHorizontalOverflow, openAdd, openLine, panel, rows, setRows, signIn, test, toast } from './fixtures'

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

  test('sign-out clears cached records and the half-typed line', async ({ app: page }) => {
    await signIn(page)
    await (await openAdd(page)).fill('draft text that must not survive sign-out')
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

/** The panel of a saved task stands where it was opened; on a phone it covers the list. */
const closePanel = async (page: Parameters<typeof panel>[0]) => {
  const close = page.locator('.sheet').getByRole('button', { name: 'Close' })
  if (await close.count()) await close.click()
  await expect(page.locator('.sheet')).toHaveCount(0)
}
const series = async (page: Parameters<typeof rows>[0], title: string) => (await rows(page, 'tasks')).filter(t => t.title === title).map(t => `${t.status}:${t.due_date}`).sort()

test.describe('tasks', () => {
  test('create, edit, complete with undo, delete with undo, persist after reload', async ({ app: page }, info) => {
    await signIn(page, '#/tasks')
    await add(page, 'E2E write report', 'Task')
    await expect(line(page, 'E2E write report')).toBeVisible()

    await openLine(page, 'E2E write report')
    const dlg = await allFields(page)
    await dlg.getByLabel('Title').fill('E2E write final report')
    await dlg.getByLabel('Priority').selectOption('3')
    await dlg.getByLabel('Due date').fill('2030-01-15')
    await dlg.getByRole('button', { name: 'Save' }).click()
    await expect(dlg).toBeHidden()
    await closePanel(page)
    const row = line(page, 'E2E write final report')
    await expect(row).toContainText('high priority')

    await row.getByRole('checkbox', { name: 'Complete E2E write final report' }).click()
    await expect(toast(page)).toContainText('Done: “E2E write final report”')
    await expect(row).toHaveCount(0) // the open list hides what is done
    await toast(page).getByRole('button', { name: 'Undo' }).last().click() // the newest one
    await expect(row).toBeVisible()

    if (!info.project.use.isMobile) await expect(page.locator('.sync')).toHaveText('Synced')
    await page.reload()
    await expect(row).toBeVisible()

    await (await openLine(page, 'E2E write final report')).getByRole('button', { name: 'Delete this task' }).click()
    await expect(row).toHaveCount(0)
    await toast(page).getByRole('button', { name: 'Undo' }).last().click()
    await expect(row).toBeVisible()
  })

  test('a repeating task makes exactly one next one, from the list and from its form', async ({ app: page }) => {
    await signIn(page, '#/tasks')
    const make = async (title: string, due: string) => {
      const dlg = await newTask(page)
      await dlg.getByLabel('Title').fill(title)
      await dlg.getByLabel('Due date').fill(due)
      await dlg.getByText('More details').click()
      await dlg.getByLabel('Repeat').selectOption('weekly')
      await dlg.getByRole('button', { name: 'Save' }).click()
      await expect(dlg).toBeHidden()
      await expect(line(page, title)).toHaveCount(1)
    }
    await make('E2E weekly reading', '2030-03-04')
    await line(page, 'E2E weekly reading').getByRole('checkbox', { name: 'Complete E2E weekly reading' }).click()
    await expect(toast(page)).toContainText('“E2E weekly reading” comes back')
    await expect(line(page, 'E2E weekly reading')).toHaveCount(1)
    expect(await series(page, 'E2E weekly reading')).toEqual(['completed:2030-03-04', 'todo:2030-03-11'])

    await make('E2E editor weekly', '2030-05-06')
    await openLine(page, 'E2E editor weekly')
    const dlg = await allFields(page)
    await dlg.getByLabel('Status').selectOption('completed')
    await dlg.getByRole('button', { name: 'Save' }).click()
    await expect(dlg).toBeHidden()
    await expect(toast(page)).toContainText('“E2E editor weekly” comes back')
    expect(await series(page, 'E2E editor weekly')).toEqual(['completed:2030-05-06', 'todo:2030-05-13'])
  })

  test('steps can be added and ticked off', async ({ app: page }) => {
    await signIn(page, '#/tasks')
    const p = await openLine(page, 'Problem set 4')
    await p.getByLabel('New step').fill('E2E check units')
    await p.getByRole('button', { name: 'Add', exact: true }).click()
    const step = p.getByRole('checkbox', { name: /E2E check units/ })
    await step.click()
    await expect(step).toBeChecked()
    expect((await rows(page, 'tasks')).find(t => t.title === 'E2E check units')).toMatchObject({ status: 'completed' })
  })

  test('failed writes are reported, rolled back and keep the input', async ({ app: page }) => {
    await signIn(page, '#/tasks')
    await page.evaluate(() => sessionStorage.setItem('lifeos-demo-fail', 'write'))
    const dlg = await newTask(page)
    await dlg.getByLabel('Title').fill('E2E must not be saved')
    await dlg.getByRole('button', { name: 'Save' }).click()
    await expect(toast(page)).toContainText('Not saved')
    await expect(dlg.locator('.form-error')).toContainText('Your input is still here')
    await expect(dlg.getByLabel('Title')).toHaveValue('E2E must not be saved')
    await expect(line(page, 'E2E must not be saved')).toHaveCount(0)
    await page.evaluate(() => sessionStorage.removeItem('lifeos-demo-fail'))
    await breath(page)
    await dlg.getByRole('button', { name: 'Save' }).click()
    await expect(dlg).toBeHidden()
    await expect(line(page, 'E2E must not be saved')).toHaveCount(1)
  })

  test('an edit made on another device is not silently overwritten', async ({ app: page }) => {
    await signIn(page, '#/tasks')
    await openLine(page, 'Cut balsa members')
    const dlg = await allFields(page)
    await dlg.getByLabel('Title').fill('Cut balsa members (my edit)')
    await elsewhere(page, 'tasks', '00000000-0000-4000-9000-000000000013', { title: 'Cut balsa members (other device)' })
    await dlg.getByRole('button', { name: 'Save' }).click()
    await expect(toast(page)).toContainText('changed on another device')
    await expect(page.getByText('Cut balsa members (other device)').first()).toBeAttached()
    await toast(page).getByRole('button', { name: 'Apply my edit' }).click()
    await expect.poll(async () => (await rows(page, 'tasks')).find(t => t.id === '00000000-0000-4000-9000-000000000013')?.title).toBe('Cut balsa members (my edit)')
  })

  test('offline: the page says so, and a change is refused with its text kept', async ({ app: page, context }) => {
    await signIn(page, '#/tasks')
    await fetched(page)
    await context.setOffline(true)
    await expect(page.locator('.net')).toBeVisible()
    await add(page, 'E2E offline task', 'Task')
    await expect(toast(page)).toContainText('offline')
    await expect(page.getByRole('combobox', { name: 'Add or find anything' })).toHaveValue('E2E offline task')
    await expect(line(page, 'E2E offline task')).toHaveCount(0)
    await context.setOffline(false)
    await expect(page.locator('.net')).toBeHidden()
  })

  test('returning to the tab does not close an open form or lose typed text', async ({ app: page }) => {
    await signIn(page, '#/tasks')
    const dlg = await newTask(page)
    await dlg.getByLabel('Title').fill('E2E half-typed')
    await page.evaluate(() => (window as never as { __lifeosDemo: { emitAuth: (e: string) => void } }).__lifeosDemo.emitAuth('SIGNED_IN'))
    await page.waitForTimeout(300)
    await expect(dlg.getByLabel('Title')).toHaveValue('E2E half-typed')
  })
})

test.describe('inbox', () => {
  test('a loose thought is kept in the inbox, then becomes a task', async ({ app: page }) => {
    await signIn(page)
    await add(page, 'E2E idea to process')
    await expect(toast(page)).toContainText('Kept in Inbox')
    await go(page, '#/tasks?view=inbox')
    const thought = page.getByRole('group', { name: 'What is “E2E idea to process”?' })
    await thought.getByRole('button', { name: 'Task', exact: true }).click()
    await expect(panel(page).getByLabel('Title')).toHaveValue('E2E idea to process') // opens at once, to say more about it
    await expect(thought).toHaveCount(0)
    await closePanel(page)
    await go(page, '#/tasks')
    await expect(line(page, 'E2E idea to process')).toBeVisible()
  })
})

test.describe('calendar', () => {
  // On a phone the week shows one day at a time, so there is no separate day view.
  const show = async (page: Parameters<typeof go>[0], view: string, phone = false) => {
    const b = page.getByRole('group', { name: 'Calendar view' }).getByRole('button', { name: phone && view === 'Day' ? 'Week' : view })
    await b.click()
    await expect(b).toHaveAttribute('aria-pressed', 'true')
  }

  test('all views render; events can be created, edited and deleted with undo', async ({ app: page, isMobile }) => {
    await signIn(page, '#/calendar')
    for (const v of ['Week', 'Month', 'Agenda', 'Day']) await show(page, v, isMobile)
    await page.getByRole('button', { name: 'New event', exact: true }).click()
    const dlg = page.getByRole('dialog', { name: 'New event' })
    await dlg.getByLabel('Title').fill('E2E study group')
    await dlg.getByLabel('Starts').fill('2 pm') // written the way people say it
    await dlg.getByLabel('Ends').fill('3:30 PM')
    await dlg.getByRole('button', { name: 'Save' }).click()
    await expect(dlg).toBeHidden()
    const ev = page.getByRole('button', { name: /E2E study group 2:00\sPM to 3:30\sPM/ })
    await expect(ev).toBeVisible()
    await ev.press('Enter')
    const edit = page.getByRole('dialog', { name: 'Edit event' })
    await edit.getByLabel('Title').fill('E2E study group (moved)')
    await edit.getByRole('button', { name: 'Save' }).click()
    await expect(edit).toBeHidden()
    const moved = page.getByRole('button', { name: /E2E study group \(moved\)/ })
    await expect(moved).toBeVisible()
    await moved.press('Enter')
    await edit.getByRole('button', { name: 'Delete' }).click()
    await expect(moved).toHaveCount(0)
    await toast(page).getByRole('button', { name: 'Undo' }).last().click()
    await expect(moved).toBeVisible()
  })

  test('a single occurrence of a weekly class can be removed without touching the series', async ({ app: page }) => {
    await signIn(page, '#/calendar')
    await show(page, 'Agenda')
    const classes = page.getByRole('button', { name: /DEMO 102 lecture/ })
    await expect(classes.nth(1)).toBeVisible()
    const before = await classes.count()
    await classes.first().click()
    const dlg = page.getByRole('dialog', { name: 'Edit event' })
    await dlg.getByRole('button', { name: 'This event only' }).click()
    await dlg.getByRole('button', { name: 'Delete' }).click()
    await expect(toast(page)).toContainText('Occurrence removed')
    await expect(classes).toHaveCount(before - 1)
  })

  test('deadlines, planned work and fixed events are told apart', async ({ app: page, isMobile }) => {
    await signIn(page, '#/calendar')
    await show(page, 'Day', isMobile)
    await expect(page.getByRole('link', { name: /Strength session: lower body 5:30\sPM to 6:45\sPM/ })).toBeVisible()
    await expect(page.getByRole('button', { name: /Org meeting 3:00\sPM to 4:00\sPM/ })).toBeVisible()
    await expect(page.getByRole('button', { name: /^\d+ due/ })).toBeVisible()
  })
})

test.describe('study', () => {
  test('school work moves through completed and submitted as separate steps', async ({ app: page }) => {
    await signIn(page, '#/tasks')
    const p = await openLine(page, 'Lab report: Reynolds experiment'), stage = (name: string) => p.getByRole('group', { name: `Stage of Lab report: Reynolds experiment: ${name}` })
    await stage('In progress').getByRole('button', { name: 'Work completed' }).click()
    await expect(stage('Work completed')).toBeVisible()
    await stage('Work completed').getByRole('button', { name: 'Submitted' }).click()
    await expect(stage('Submitted')).toBeVisible()
    await closePanel(page)
    await go(page, '#/study/all')
    await expect(line(page, 'Lab report: Reynolds experiment')).toHaveCount(0) // handed in: out of the way
    await page.getByRole('button', { name: /^Show the \d+ already handed in or waiting/ }).click()
    await expect(line(page, 'Lab report: Reynolds experiment')).toBeVisible()
  })

  test('the grade answers at once when a mark is entered', async ({ app: page }) => {
    await signIn(page, '#/study/00000000-0000-4000-9000-000000000101')
    const says = page.locator('#main h1')
    await expect(says).toHaveText('You need 94.4% on what is left to finish with 85%.')
    await expect(page.locator('#main')).toContainText('Average so far 75.6%')
    const points = page.getByLabel('Points for Final exam, out of 100')
    await points.fill('95')
    await points.press('Enter')
    await expect(page.locator('#main')).toContainText('Average so far 82.8%')
    await expect(says).toContainText('93.8%')
  })
})

test.describe('projects', () => {
  test('create a project, add and complete a milestone', async ({ app: page }) => {
    await signIn(page, '#/tasks?view=projects')
    await page.getByRole('button', { name: 'New project' }).click()
    const dlg = page.getByRole('dialog', { name: 'New project' })
    await dlg.getByLabel('Name').fill('E2E thesis proposal')
    await dlg.getByRole('button', { name: 'Save' }).click()
    await expect(page.locator('#main h1')).toContainText('E2E thesis proposal')
    await expect(page.locator('#main')).toContainText('No next step yet')
    await page.getByLabel('New milestone').fill('Outline approved')
    await page.getByRole('button', { name: 'Add', exact: true }).click()
    await page.getByRole('checkbox', { name: 'Complete milestone Outline approved' }).click()
    await expect(page.getByText('1 of 1 milestones')).toBeVisible()
  })
})

test.describe('review and settings', () => {
  test('the weekly review names what is late', async ({ app: page }) => {
    await signIn(page, '#/review')
    await expect(page.getByRole('heading', { name: 'Deal with late work' })).toBeVisible()
    await expect(line(page, 'Pay electricity bill')).toBeVisible()
  })

  test('a brand-new account can save its first setting', async ({ app: page }) => {
    await signIn(page)
    await setRows(page, 'user_settings', [])
    await page.reload()
    await go(page, '#/settings')
    await page.getByLabel('Time zone').selectOption('Asia/Tokyo')
    await expect.poll(async () => (await rows(page, 'user_settings')).map(r => r.timezone)).toEqual(['Asia/Tokyo'])
  })

  const backup = async (page: Parameters<typeof go>[0]) => {
    const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save a full backup' }).click()])
    return readFileSync(await dl.path(), 'utf8')
  }
  const choose = (page: Parameters<typeof go>[0], text: string) => page.locator('input[type=file][accept*=json]').setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(text) })

  test('a backup leaves nothing out, adds nothing twice, and another file is refused', async ({ app: page }) => {
    await signIn(page, '#/settings')
    const text = await backup(page), json = JSON.parse(text)
    expect(json.format).toBe('lifeos-export')
    expect(json.tables.tasks.length).toBeGreaterThan(5)
    expect(text).not.toContain('user_id')
    await choose(page, text)
    const dlg = page.getByRole('dialog', { name: 'Review import' })
    await expect(dlg.getByRole('button', { name: 'Import 0 records' })).toBeDisabled()
    await dlg.getByRole('button', { name: 'Cancel' }).click()
    await choose(page, '{"hello":1}')
    await expect(dlg).toContainText('not a LifeOS export')
  })

  test('restore into an empty account reproduces the data (replace mode)', async ({ app: page }) => {
    await signIn(page, '#/settings')
    const text = await backup(page), original = JSON.parse(text)
    // Wipe everything (simulates a new, empty database), then restore.
    await page.evaluate(() => { const raw = JSON.parse(sessionStorage.getItem('lifeos-demo-db')!); for (const k of Object.keys(raw)) raw[k] = []; sessionStorage.setItem('lifeos-demo-db', JSON.stringify(raw)) })
    await page.reload()
    await expect(page.locator('#main h1')).toBeVisible()
    await page.getByRole('group', { name: 'How to bring it back' }).getByRole('button', { name: 'Replace everything' }).click()
    await choose(page, text)
    await page.getByRole('dialog', { name: 'Review import' }).getByRole('button', { name: /Replace with \d+ records/ }).click()
    const sure = page.getByRole('dialog', { name: 'Replace all LifeOS data?' })
    await expect(sure.getByRole('button', { name: 'Replace everything' })).toBeDisabled() // until the word is typed
    await sure.getByLabel('Type REPLACE to confirm').fill('replace')
    await Promise.all([page.waitForEvent('download'), sure.getByRole('button', { name: 'Replace everything' }).click()])
    await expect(toast(page)).toContainText('Imported')
    const counts = await page.evaluate(() => { const raw = JSON.parse(sessionStorage.getItem('lifeos-demo-db')!); return Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, (v as unknown[]).length])) })
    for (const [t, list] of Object.entries(original.tables as Record<string, unknown[]>)) expect(counts[t], t).toBe(list.length)
  })
})

test.describe('layout and accessibility', () => {
  const ID = '00000000-0000-4000-9000-000000000'
  const pages = {
    'today and tasks': ['#/today', '#/today?plan=1', '#/tasks', '#/tasks?view=today', '#/tasks?view=inbox', '#/tasks?view=done', '#/tasks?view=projects', `#/tasks?view=project&id=${ID}200`],
    'calendar and focus': ['#/calendar', '#/calendar?view=day', '#/calendar?view=month', '#/calendar?view=agenda', '#/focus', '#/nowhere'],
    'study and review': [`#/study/${ID}101`, `#/study/${ID}103`, '#/study/all', '#/review', '#/review?part=goals', '#/review?part=areas'],
    'money, notes and settings': ['#/money', '#/notes', `#/notes/${ID}600`, '#/settings', '#/settings?part=connections'],
  }
  for (const look of ['light', 'dark']) for (const [name, routes] of Object.entries(pages))
    test(`${name}, ${look}: nothing wider than the screen, no serious axe violation`, async ({ app: page, browserName }, info) => {
      test.setTimeout(120_000)
      await page.addInitScript(x => { localStorage.setItem('lifeos.appearance', x); localStorage.setItem('lifeos.density', x === 'dark' ? 'compact' : 'comfortable') }, look)
      await signIn(page)
      const found: string[] = []
      for (const r of routes) {
        await go(page, r)
        await page.waitForTimeout(700) // the page has arrived: half-faded text has no contrast to judge
        await page.waitForFunction(() => new Promise(done => { const y = scrollY; setTimeout(() => done(y === scrollY), 200) })) // and rests: a row gliding under the header is half covered
        await noHorizontalOverflow(page)
        const seen = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()
        for (const v of seen.violations) if (v.impact === 'serious' || v.impact === 'critical') found.push(`${r} ${v.id}: ${v.nodes.slice(0, 3).map(n => n.target.join(' ')).join(' | ')}`)
        // Playwright's WebKit screenshot injects a style that our CSP (style-src 'self') refuses, logging a console error.
        if (browserName !== 'webkit') await page.screenshot({ path: info.outputPath(`${info.project.name}-${look}-${r.replace(/[#/?=&]+/g, '_').replace(/^_/, '').replace(ID, '')}.png`), fullPage: true })
      }
      expect(found).toEqual([])
    })

  test('keyboard: Ctrl+K and / open the add line, Escape leaves it', async ({ app: page }) => {
    await signIn(page)
    const dlg = page.getByRole('dialog', { name: 'Add or find' })
    for (const key of ['Control+k', '/']) {
      await page.keyboard.press(key)
      await expect(dlg.getByRole('combobox', { name: 'Add or find anything' })).toBeFocused()
      await page.keyboard.press('Escape')
      await expect(dlg).toHaveCount(0)
    }
  })

  test('phone: five places within reach of the thumb and one add button', async ({ app: page }, info) => {
    test.skip(!info.project.use.isMobile, 'phone layout only')
    await signIn(page)
    const nav = page.getByRole('navigation', { name: 'Pages' }), high = page.viewportSize()!.height
    for (const place of ['Tasks', 'Calendar', 'Study', 'Review', 'Today']) {
      const link = nav.getByRole('link', { name: place, exact: true })
      expect((await link.boundingBox())!.y, place).toBeGreaterThan(high * .8)
      await link.click()
      await expect(link).toHaveAttribute('aria-current', 'page')
      await expect(page.locator('#main h1')).toBeVisible()
      await expect(page.getByRole('button', { name: 'Add or find' })).toHaveCount(1)
    }
  })

  test('phone: a page without a place at the bottom still shows its name and its menu', async ({ app: page }, info) => {
    test.skip(!info.project.use.isMobile, 'phone layout only')
    await signIn(page, '#/money')
    const menu = page.getByRole('button', { name: 'Money options' })
    await expect(menu).toBeInViewport()
    await menu.click()
    await page.getByRole('banner').getByRole('link', { name: 'Notes' }).click()
    await expect(page.getByRole('button', { name: 'Notes options' })).toBeInViewport()
  })

  test('touch targets are large enough on a phone', async ({ app: page }, info) => {
    test.skip(!info.project.use.isMobile, 'phone layout only')
    await signIn(page)
    const found: string[] = []
    for (const r of ['#/today', '#/tasks', '#/calendar', `#/study/${ID}101`, '#/review', '#/money', '#/notes', '#/settings']) {
      await go(page, r)
      // WCAG 2.2 asks for 24 px; anything that is the main way to do something here should pass that with room.
      found.push(...await page.evaluate(where => [...document.querySelectorAll<HTMLElement>('#main button, #main input, #main select, nav a, nav button, header a, header button')].filter(e => e.offsetParent && !e.closest('.vh')).map(e => ({ e, r: e.getBoundingClientRect() }))
        .filter(({ e, r }) => (r.height < 34 || r.width < 24) && !e.matches('.linkish, .live, .vh, [type=checkbox], [type=radio], [role=checkbox]')).map(({ e, r }) => `${where} ${e.textContent || e.getAttribute('aria-label')} ${Math.round(r.width)}x${Math.round(r.height)}`), r))
    }
    expect(found).toEqual([])
  })
})

test.describe('when something breaks', () => {
  test.use({ allowConsole: /simulated/ })
  /** Fails like a record no one thought of: whatever reads a date after 2030 stops. */
  const trap = (page: Page) => page.addInitScript(() => {
    const real = Object.getOwnPropertyDescriptor(Intl.DateTimeFormat.prototype, 'format')!.get!
    Object.defineProperty(Intl.DateTimeFormat.prototype, 'format', { get() { const f = real.call(this); return (d: Date) => { if (Number(d) > Date.UTC(2031, 0)) throw new Error('simulated'); return f(d) } } })
  })

  test('a record that cannot be read leaves the frame, the settings and the backup', async ({ app: page }) => {
    await trap(page)
    await signIn(page, '#/tasks')
    const [first, ...rest] = await rows(page, 'tasks')
    await setRows(page, 'tasks', [{ ...first, due_date: null, due_at: '2031-05-05T04:00:00Z' }, ...rest])
    await page.reload()
    await expect(page.getByRole('heading', { name: 'This page could not be shown.' })).toBeVisible()
    await page.getByRole('link', { name: 'Back up in Settings' }).click()
    const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save a full backup' }).click()])
    expect(file.suggestedFilename()).toMatch(/^lifeos-export-.*\.json$/)
    await go(page, '#/notes')
    await expect(page.locator('#main h1')).toContainText('kept in plain words')
  })

  test('when not even the frame can be drawn, the backup can still be saved', async ({ app: page }) => {
    await signIn(page)
    await page.evaluate(() => { Object.defineProperty(Intl.DateTimeFormat.prototype, 'format', { get() { throw new Error('simulated') } }); document.dispatchEvent(new Event('visibilitychange')) }) // the clock ticks at once, and the header writes the date
    await expect(page.getByRole('heading', { name: 'LifeOS could not be shown.' })).toBeVisible()
    const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save a full backup' }).click()])
    expect(file.suggestedFilename()).toMatch(/^lifeos-export-.*\.json$/)
  })
})
