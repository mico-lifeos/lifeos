import { readFileSync } from 'node:fs'
import { expect, go, noHorizontalOverflow, rows, signIn, test, toast } from './fixtures'

const FILES = ['syllabus.pdf', 'syllabus.docx'] as const, at = (name: string) => `e2e/fixtures/${name}`
const structural = '00000000-0000-4000-9000-000000000101'

test.describe('a syllabus, from the file to the subject', () => {
  for (const file of FILES) test(`${file} is read, checked, saved and taken back`, async ({ app }) => {
    await signIn(app, '#/study')
    await app.getByRole('button', { name: 'Add subject' }).click()
    const panel = app.getByRole('dialog', { name: 'Add a subject' })
    await panel.locator('input[type=file]').setInputFiles(at(file))
    await expect(panel.getByRole('button', { name: /^Save \d+ facts$/ })).toBeVisible({ timeout: 20_000 })

    // What was found, each with its place in the document.
    await expect(panel.getByRole('textbox', { name: 'Course code' })).toHaveValue('CE 132')
    await expect(panel.getByRole('textbox', { name: 'Name', exact: true })).toHaveValue('Soil Mechanics')
    await expect(panel.getByRole('textbox', { name: 'Instructor' })).toHaveValue('Engr. Dana Example')
    // The sentence a fact came from stands on one line, right under its field.
    const field = (await panel.getByRole('textbox', { name: 'Course code' }).boundingBox())!, from = (await panel.locator('.cite').first().boundingBox())!
    expect(from.height).toBeLessThan(30)
    expect(from.y - field.y - field.height).toBeLessThan(16)
    const lines = await panel.locator('.facts-found > li .check span').allTextContents()
    expect(lines.filter(l => l.startsWith('Save Topic'))).toHaveLength(7)
    expect(lines.filter(l => l.startsWith('Save Objective'))).toHaveLength(3)
    expect(lines.filter(l => l.startsWith('Save Category')).map(l => l.slice(15))).toEqual(['Quizzes and problem sets 25%', 'Laboratory reports 25%', 'Midterm examination 20%', 'Final examination 30%'])
    expect(lines.filter(l => l.startsWith('Save What')).map(l => l.slice(11))).toEqual(['Midterm examination, March 4, 2027', 'Laboratory report 1, February 12, 2027', 'Final examination, May 20, 2027'])
    // Its classes wait: no semester of LifeOS has the name in the document.
    const classes = panel.getByRole('checkbox', { name: /^Save Class/ })
    await expect(classes).toHaveCount(2)
    for (const c of await classes.all()) await expect(c).not.toBeChecked()

    // The semester is added here, and the classes take its days.
    await panel.getByRole('combobox', { name: 'Semester' }).selectOption({ label: 'Add “2nd Semester, 2026–2027”' })
    await panel.getByLabel('First day of the semester').fill('2027-01-18')
    await panel.getByLabel('Last day of the semester').fill('2027-05-28')
    for (const c of await classes.all()) await expect(c).toBeChecked()
    await noHorizontalOverflow(app)
    await panel.getByRole('button', { name: /^Save \d+ facts$/ }).click()

    await expect(app).toHaveURL(/#\/study\/[0-9a-f-]{36}/)
    await expect(app.getByRole('heading', { level: 1 })).toBeVisible()
    const subject = (await rows(app, 'subjects')).find(s => s.code === 'CE 132')!, own = async (table: string) => (await rows(app, table)).filter(r => r.subject_id === subject.id)
    const term = (await rows(app, 'terms')).find(t => t.id === subject.term_id)!
    expect(term).toMatchObject({ name: '2nd Semester', start_date: '2027-01-18', end_date: '2027-05-28', is_current: false })
    expect(subject).toMatchObject({ name: 'Soil Mechanics', professor: 'Engr. Dana Example', units: 4 })
    expect((await own('grading_categories')).map(c => Number(c.weight)).reduce((a, b) => a + b)).toBe(100)
    expect(await own('study_topics')).toHaveLength(7)
    const events = await own('events')
    expect(events.filter(e => e.kind === 'class').map(e => (e.recurrence as { byWeekday: number[]; until: string }).until)).toEqual(['2027-05-28', '2027-05-28'])
    expect(events.filter(e => e.kind === 'exam')).toHaveLength(2)
    expect((await own('tasks')).map(t => [t.title, t.due_date])).toEqual([['Laboratory report 1', '2027-02-12']])
    expect((await own('syllabi')).map(s => s.file_name)).toEqual([file])

    // One press takes all of it back.
    await toast(app).getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => (await rows(app, 'subjects')).some(s => s.code === 'CE 132' && !s.deleted_at)).toBe(false)
  })

  test('a scan is refused with the reason, and pasted text is read instead', async ({ app }) => {
    await signIn(app, `#/study/${structural}?edit=syllabus`)
    const panel = app.getByRole('dialog', { name: /Structural Analysis/ })
    await panel.locator('input[type=file]').setInputFiles(at('scan.pdf'))
    await expect(panel.getByRole('alert')).toContainText('pictures of pages')
    await panel.getByRole('button', { name: 'Paste its text instead' }).click()
    await panel.getByLabel('Text of the syllabus').fill('Topics\n1. Influence lines\n2. Moment distribution\nGrading: Quizzes 40%, Exams 60%')
    await panel.getByRole('button', { name: 'Read this text' }).click()
    await expect(panel.locator('.facts-found > li').first()).toBeVisible()
  })

  test('a file that is no syllabus file never reaches the reader', async ({ app }) => {
    await signIn(app, '#/study?add=subject')
    const panel = app.getByRole('dialog', { name: 'Add a subject' })
    await panel.locator('input[type=file]').setInputFiles({ name: 'notes.pdf', mimeType: 'application/pdf', buffer: Buffer.from('this is not a pdf') })
    await expect(panel.getByRole('alert')).toBeVisible()
    expect(readFileSync(at('syllabus.pdf')).subarray(0, 5).toString()).toBe('%PDF-')
  })
})

test('the target moves by hand and by key, and the numbers follow', async ({ app }) => {
  await signIn(app, `#/study/${structural}`)
  const target = app.getByRole('slider', { name: 'Target grade in percent' }), h1 = app.getByRole('heading', { level: 1 })
  await expect(h1).toHaveText('You need 94.4% on what is left to finish with 85%.')
  await target.focus()
  for (let i = 0; i < 15; i++) await app.keyboard.press('ArrowLeft')
  await expect(h1).toHaveText('You need 61.1% on what is left to finish with 70%.')
  await expect.poll(async () => (await rows(app, 'subjects')).find(s => s.id === structural)!.target_percent).toBe(70)
  const hold = app.locator('.hold span'), bar = (await app.locator('.blocks').boundingBox())!, box = (await hold.boundingBox())!
  await app.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await app.mouse.down(); await app.mouse.move(box.x + box.width / 2 + bar.width * .15, box.y + box.height / 2, { steps: 6 }); await app.mouse.up()
  await expect(target).toHaveValue('85')
  // The four parts say what they are.
  const keys = app.getByRole('list', { name: 'The hundred points of this course' })
  await expect(keys.getByRole('button')).toHaveText([/^Earned 42\.5 points\. From the marks entered so far/, /^Needed 42\.5 points\. Take an average of 94\.4%/, /^To spare 2\.5 points\./, /^Lost 12\.5 points\./])
  await keys.getByRole('button', { name: /^Needed/ }).click()
  await expect(app.locator('.gauge .tip')).toContainText('42.5 points')
  await app.keyboard.press('Escape')
  await expect(app.locator('.gauge .tip')).toHaveCount(0)
})

test('a score is typed where it stands and can be taken back', async ({ app }) => {
  await signIn(app, `#/study/${structural}`)
  const final = app.getByRole('textbox', { name: /^Points for Final exam/ })
  await final.fill('90'); await final.press('Enter')
  await expect(app.getByRole('heading', { level: 1 })).toHaveText('You need 100% on what is left to finish with 85%.')
  await toast(app).getByRole('button', { name: 'Undo' }).click()
  await expect(app.getByRole('heading', { level: 1 })).toHaveText('You need 94.4% on what is left to finish with 85%.')
})

test('what is typed at the moment a field appears is kept', async ({ app }) => {
  await signIn(app)
  await app.evaluate(() => new MutationObserver((_, seen) => {
    const field = document.querySelector<HTMLInputElement>('input[aria-label^="Points for Final exam"]')
    if (!field) return
    seen.disconnect()
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, '90')
    field.dispatchEvent(new Event('input', { bubbles: true }))
  }).observe(document.body, { childList: true, subtree: true }))
  await go(app, `#/study/${structural}`)
  const final = app.getByRole('textbox', { name: /^Points for Final exam/ })
  await expect(final).toHaveValue('90')
  await final.press('Enter')
  await expect(app.getByRole('heading', { level: 1 })).toHaveText('You need 100% on what is left to finish with 85%.')
})

test('a subject is put away and brought back', async ({ app }) => {
  await signIn(app, `#/study/${structural}?edit=about`)
  const panel = app.getByRole('dialog', { name: /Structural Analysis/ })
  await panel.getByRole('button', { name: 'Archive', exact: true }).click()
  await expect(app.getByRole('navigation', { name: 'Subjects' }).getByRole('link', { name: 'Structural Analysis (demo)' })).toHaveCount(0)
  await toast(app).getByRole('button', { name: 'Undo' }).click()
  await expect(app.getByRole('navigation', { name: 'Subjects' }).getByRole('link', { name: 'Structural Analysis (demo)' })).toBeVisible()
})
