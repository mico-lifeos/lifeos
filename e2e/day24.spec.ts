// The calendar's time line runs from midnight to midnight. "Now" is Monday 2026-12-28 with made-up records.
import type { Page } from '@playwright/test'
import { expect, go, noHorizontalOverflow, rows, setRows, signIn, test } from './fixtures'

const DAY = '2026-12-28', TOM = '2026-12-29'
const at = (time: string, day = DAY) => new Date(`${day}T${time}:00+08:00`), iso = (time: string, day = DAY) => at(time, day).toISOString()
const EVENTS: [string, string, string, string?][] = [
  ['Midnight call', '00:00', '01:00'], ['Early pour', '04:30', '05:30'], ['Morning class', '08:00', '09:00'],
  ['Noon meal', '12:00', '13:00'], ['Night study', '22:00', '22:45'], ['Last minute', '23:59', '00:00', TOM], ['Night bus', '23:00', '02:00', TOM],
]
/** The page has arrived: nothing in it turns or slides any more. */
const still = (page: Page) => page.waitForFunction(() => !document.getAnimations().some(a => (a.effect as KeyframeEffect | null)?.target?.closest('#main') && a.playState === 'running'))
/** Only the events above, and no task with a time. */
async function start(page: Page, time: string, view: string) {
  await page.clock.setFixedTime(at(time))
  await signIn(page)
  const one = (await rows(page, 'events')).find(e => e.title === 'Org meeting')!
  await setRows(page, 'events', EVENTS.map(([title, a, b, end]) => ({ ...one, id: crypto.randomUUID(), title, category_id: null, location: '', start_at: iso(a), end_at: iso(b, end) })))
  await setRows(page, 'tasks', (await rows(page, 'tasks')).map(t => ({ ...t, scheduled_start: null, scheduled_end: null })))
  await page.reload()
  await expect(page.locator('#main h1')).toBeAttached()
  await go(page, `#/calendar?view=${view}`)
  await expect(page.locator(`[data-column="${DAY}"]`)).toBeVisible()
  await still(page)
}
/** Where each card starts and ends, in minutes of its day, read from the screen. */
const places = (page: Page, day: string) => page.locator(`[data-column="${day}"]`).evaluate(col => {
  const o = col.querySelector('ol')!.getBoundingClientRect(), min = (y: number) => ((y - o.top) / o.height) * 1440
  return Object.fromEntries([...col.querySelectorAll('.slat')].map(s => { const r = s.getBoundingClientRect(); return [s.querySelector('b')!.textContent!, [Math.round(min(r.top)), Math.round(min(r.bottom)), Math.round(r.height)]] }))
}) as Promise<Record<string, [number, number, number]>>
const near = (got: number, want: number) => expect(Math.abs(got - want), `${got} is about ${want}`).toBeLessThanOrEqual(5)
/** What is in the scrolling window now. */
const inWindow = (page: Page, sel: string) => page.locator(sel).evaluate(e => { const r = e.getBoundingClientRect(), w = e.closest('.roll')!.getBoundingClientRect(); return r.bottom > w.top && r.top < w.bottom })
const roll = (page: Page, to: number) => page.locator('.week .roll').evaluate((e, y) => { e.scrollTop = y }, to)

for (const view of ['day', 'week']) {
  test(`${view}: every hour has its place, and midnight divides the days`, async ({ app: page, isMobile }) => {
    await start(page, '14:30', view)
    const got = await places(page, DAY)
    expect(Object.keys(got).sort()).toEqual(EVENTS.map(e => e[0]).sort())
    for (const [title, a] of EVENTS) { const [h, m] = a.split(':').map(Number) as [number, number]; if (title !== 'Last minute') near(got[title]![0], h * 60 + m) }
    near(got['Early pour']![1], 330)
    near(got['Night bus']![1], 1440)
    // One minute before midnight is still a card that can be read and pressed, inside its day.
    expect(got['Last minute']![2]).toBeGreaterThanOrEqual(18)
    expect(got['Last minute']![1]).toBeLessThanOrEqual(1441)
    // The line of the present stands at its minute, and is in view when the day opens.
    const line = await page.locator('.col .now').evaluate(e => { const o = e.closest('.col')!.querySelector('ol')!.getBoundingClientRect(), r = e.getBoundingClientRect(); return (((r.top + r.bottom) / 2 - o.top) / o.height) * 1440 })
    near(line, 870)
    expect(await inWindow(page, '.col .now')).toBe(true)
    // Its time beside it is whole, not cut by the window that scrolls.
    expect(await page.locator('.week .hours .at').evaluate(e => { const r = e.getBoundingClientRect(), w = e.closest('.roll')!.getBoundingClientRect(); return r.left >= Math.max(0, w.left) })).toBe(true)
    // Both ends can be reached.
    await roll(page, 0)
    expect(await inWindow(page, `[data-column="${DAY}"] .slat:has-text("Midnight call")`)).toBe(true)
    await roll(page, 99999)
    expect(await inWindow(page, `[data-column="${DAY}"] .slat:has-text("Last minute")`)).toBe(true)
    await expect(page.locator('.week .hours')).toContainText('12 AM')
    await noHorizontalOverflow(page)
    // The day after holds only what is left of the night bus.
    if (view === 'day' || isMobile) { await go(page, `#/calendar?view=${view}&on=${TOM}`); await still(page) }
    await expect(page.locator(`[data-column="${TOM}"] .slat`)).toHaveCount(1)
    const next = await places(page, TOM)
    near(next['Night bus']![0], 0); near(next['Night bus']![1], 120)
  })
}

test('free time reaches from midnight to midnight, and takes an event late at night', async ({ app: page }) => {
  await start(page, '14:30', 'day')
  await go(page, `#/calendar?view=day&on=2026-12-30`)
  const free = page.locator('[data-column="2026-12-30"] .gap button').first()
  await expect(free).toHaveAccessibleName(/^(24 hours|1 day) free/)
  await go(page, `#/calendar?view=day&on=${TOM}`)
  const gap = page.locator(`[data-column="${TOM}"] .gap button`)
  await expect(gap).toHaveCount(1)
  await expect(gap).toHaveAccessibleName(/^22 hours free/)
  // What it offers opens where the eye is, though the stretch began hours above.
  await roll(page, 99999)
  await gap.click({ position: { x: 40, y: (await gap.boundingBox())!.height - 30 } })
  const pop = (await page.locator('.gap .pop').boundingBox())!, box = (await page.locator('.week .roll').boundingBox())!
  expect(pop.y).toBeGreaterThanOrEqual(box.y)
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'New event', exact: true }).click()
  const dlg = page.getByRole('dialog', { name: 'New event' })
  await dlg.getByLabel('Title').fill('Concrete watch')
  await dlg.getByLabel('Starts').fill('11:30 PM')
  await dlg.getByLabel('Ends').fill('12:30 AM')
  await dlg.getByRole('button', { name: 'Save' }).click()
  await expect(dlg).toBeHidden()
  const kept = (await rows(page, 'events')).find(e => e.title === 'Concrete watch')!
  expect([kept.start_at, kept.end_at].map(x => new Date(String(x)).toISOString())).toEqual([iso('23:30', TOM), iso('00:30', '2026-12-30')])
  const card = page.locator(`[data-column="${TOM}"] .slat`, { hasText: 'Concrete watch' })
  await expect(card).toBeAttached()
  await go(page, '#/calendar?view=day&on=2026-12-30')
  near((await places(page, '2026-12-30'))['Concrete watch']![1], 30)
})

for (const [time, minute] of [['00:05', 5], ['23:50', 1430]] as const) {
  test(`the present is followed at ${time}, in the calendar and on Today`, async ({ app: page, isMobile }) => {
    await start(page, time, 'day')
    near(await page.locator('.col .now').evaluate(e => { const o = e.closest('.col')!.querySelector('ol')!.getBoundingClientRect(), r = e.getBoundingClientRect(); return (((r.top + r.bottom) / 2 - o.top) / o.height) * 1440 }), minute)
    expect(await inWindow(page, '.col .now')).toBe(true)
    if (isMobile) return
    await go(page, '#/today')
    await expect(page.locator('.rail .now')).toBeAttached()
    expect(await inWindow(page, '.rail .now')).toBe(true)
  })
}

test('an event is taken to another hour with the mouse, past the edge of what is in view', async ({ app: page, isMobile }) => {
  test.skip(isMobile, 'Dragging is for the mouse. Fingers use the time fields.')
  await start(page, '14:30', 'day')
  await roll(page, 0)
  const card = page.locator(`[data-column="${DAY}"] .slat`, { hasText: 'Early pour' }), b = (await card.boundingBox())!, w = (await page.locator('.week .roll').boundingBox())!
  await page.mouse.move(b.x + 60, b.y + 6)
  await page.mouse.down()
  await page.mouse.move(b.x + 70, w.y + w.height - 12, { steps: 8 })
  await expect.poll(() => page.locator('.week .roll').evaluate(e => Math.round(e.scrollHeight - e.clientHeight - e.scrollTop))).toBeLessThanOrEqual(1)
  await page.mouse.up()
  const moved = async () => { const e = (await rows(page, 'events')).find(e => e.title === 'Early pour')!; return [new Date(String(e.start_at)), new Date(String(e.end_at))] as const }
  await expect.poll(async () => +(await moved())[0]).toBeGreaterThan(+at('22:00'))
  const [a, z] = await moved()
  expect(+z - +a).toBe(3600_000) // it keeps its length, over midnight too
  expect(+a).toBeLessThan(+at('00:00', TOM))
})
