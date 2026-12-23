// Counts the user actions (clicks, fields filled, choices, key presses) that common jobs take in two builds of LifeOS, and checks that
// both end with the same saved record. Lab measurement on synthetic data; it says nothing about how long a person takes.
// Usage: node scripts/workflow-cost.mjs old=http://localhost:5176/lifeos/ new=http://localhost:5186/lifeos/
import { chromium } from '@playwright/test'

const NOW = new Date('2026-12-23T02:00:00Z')
const rows = (p, t) => p.evaluate(x => window.__lifeosDemo.rows(x), t)
async function session(url) {
  const b = await chromium.launch(), p = await b.newPage({ viewport: { width: 1366, height: 860 }, timezoneId: 'Asia/Manila', locale: 'en-PH' })
  await p.clock.install({ time: NOW })
  await p.goto(url)
  await p.getByLabel('Email').fill('demo@example.test'); await p.getByLabel('Password').fill('demo-password'); await p.getByRole('button', { name: 'Sign in' }).click(); await p.locator('#main h1').waitFor()
  let n = 0
  return { b, p, act: async f => { n++; await f }, count: () => n }
}
const JOBS = {
  'Capture a quiz with subject, day, time, priority and effort': {
    check: async p => { const t = (await rows(p, 'tasks')).find(r => r.title === 'Quiz 3'), r = (await rows(p, 'academic_requirements')).find(x => x.task_id === t?.id); return t && [t.kind, t.due_at, t.priority, t.estimate_min, t.subject_id, r?.requirement_type].join('|') },
    old: async ({ p, act }) => {
      const d = p.getByRole('dialog')
      await act(p.keyboard.press('Control+k')); await act(d.getByLabel('Note, idea or link').click()); await act(d.getByRole('button', { name: 'Requirement' }).click()); await act(d.getByLabel('Title').fill('Quiz 3'))
      await act(d.getByLabel(/^Due date/).fill('2026-12-25')); await act(d.getByRole('button', { name: 'Continue' }).click())
      await act(d.getByLabel('Due time').fill('09:00')); await act(d.getByLabel('Priority').selectOption('4')); await act(d.getByLabel('Requirement type').selectOption('quiz'))
      await act(d.getByLabel('Subject').selectOption({ index: 1 })); await act(d.getByLabel('Estimated effort (minutes)').fill('45')); await act(d.getByRole('button', { name: 'Save' }).click())
    },
    new: async ({ p, act }) => { await act(p.keyboard.press('Control+k')); await act(p.keyboard.type('Quiz 3 #DEMO101 fri 9am p1 45min')); await act(p.keyboard.press('Enter')) },
  },
  'Move an overdue task to tomorrow': {
    check: async p => (await rows(p, 'tasks')).find(r => r.title === 'Pay electricity bill').due_date,
    old: async ({ p, act }) => { const d = p.getByRole('dialog'); await act(p.locator('#overdue .task-main').first().click()); await act(d.getByLabel('Due date').fill('2026-12-24')); await act(d.getByRole('button', { name: 'Save' }).click()) },
    new: async ({ p, act }) => { await act(p.getByRole('button', { name: 'Move Pay electricity bill' }).click()); await act(p.getByRole('dialog').getByRole('button', { name: /^Tomorrow/ }).click()) },
  },
  'Give two of today’s tasks a time': {
    check: async p => (await rows(p, 'tasks')).filter(r => ['Pay electricity bill', 'Review lecture notes on beam deflection'].includes(r.title) && r.scheduled_start).length,
    old: async ({ p, act }) => { const d = p.getByRole('dialog'); for (const [t, h] of [['Review lecture notes', '10:00'], ['Pay electricity', '11:10']]) { await act(p.locator('.task-main', { hasText: t }).first().click()); await act(d.getByLabel('Scheduled date').fill('2026-12-23')); await act(d.getByLabel('Start time').fill(h)); await act(d.getByLabel('Block length (minutes)').fill('45')); await act(d.getByRole('button', { name: 'Save' }).click()); await d.waitFor({ state: 'hidden' }) } },
    new: async ({ p, act }) => { await act(p.getByRole('button', { name: 'Plan my day' }).click()); await act(p.getByRole('button', { name: /^Add \d to schedule/ }).click()) },
  },
  'Set up two subjects with their weekly classes': {
    check: async p => { const s = (await rows(p, 'subjects')).filter(r => ['CE 411', 'MATH 101'].includes(r.code)); const e = (await rows(p, 'events')).filter(x => s.some(y => y.id === x.subject_id)); return `${s.length} subjects, ${e.length} meetings, ${e.map(x => x.recurrence.byWeekday.join('')).sort().join('/')}` },
    old: async ({ p, act }) => {
      const d = p.getByRole('dialog')
      for (const [code, name, units, days, a, z, room] of [['CE 411', 'Structural Theory', '3', ['Mon', 'Wed', 'Fri'], '07:00', '08:00', 'RM 301'], ['MATH 101', 'Calculus', '4', ['Tue', 'Thu'], '13:00', '14:30', 'LB 204']]) {
        await act(p.evaluate(() => { location.hash = '#/academics' })); await act(p.getByRole('button', { name: 'Subject', exact: true }).click())
        await act(d.getByLabel('Subject code').fill(code)); await act(d.getByLabel('Units').fill(units)); await act(d.getByLabel('Subject name').fill(name)); await act(d.getByRole('button', { name: 'Save' }).click())
        await act(p.getByRole('tab', { name: 'Class schedule' }).click()); for (const x of days) await act(p.getByRole('group', { name: 'Class days' }).getByRole('button', { name: x }).click())
        await act(p.getByLabel('Starts').fill(a)); await act(p.getByLabel('Ends').fill(z)); await act(p.getByLabel('Room').fill(room)); await act(p.getByRole('button', { name: 'Add to calendar' }).click()); await p.waitForTimeout(200)
      }
    },
    new: async ({ p, act }) => { await act(p.evaluate(() => { location.hash = '#/academics' })); await act(p.getByRole('button', { name: 'Paste schedule' }).click()); await act(p.getByLabel(/Your registration form/).fill('CE 411\tStructural Theory\t3\tMWF 7:00AM-8:00AM\tRM 301\nMATH 101 | Calculus | 4 | TTH 1:00-2:30 PM | LB 204')); await act(p.getByRole('button', { name: 'Add 2 subjects' }).click()) },
  },
}
const urls = Object.fromEntries(process.argv.slice(2).map(a => [a.slice(0, a.indexOf('=')), a.slice(a.indexOf('=') + 1)]))
const results = await Promise.all(Object.entries(JOBS).map(async ([name, j]) => {
  const out = { job: name }
  for (const v of ['old', 'new']) { const s = await session(urls[v]); try { await j[v](s); await s.p.waitForTimeout(400); out[v] = s.count(); out[`${v}_result`] = String(await j.check(s.p)) } catch (e) { out[v] = `failed: ${e.message.split('\n')[0]}` } await s.b.close() }
  return out
}))
for (const r of results) console.log(`${r.job}\n  old ${r.old} actions, new ${r.new} actions, same result: ${r.old_result === r.new_result} (${r.new_result})${r.old_result === r.new_result ? '' : ` old: ${r.old_result}`}`)
