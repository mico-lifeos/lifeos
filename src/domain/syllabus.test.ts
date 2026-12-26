import { describe, expect, it } from 'vitest'
import { linesOf, type Bit } from './pages'
import { already, examsOn, missing, pack, readSyllabus, standsIn, termOf, unpack, type Found, type Have, type Line } from './syllabus'
import type { Term } from './types'

const doc = (text: string, page: number | null = 1): Line[] => text.split('\n').map((t, i) => ({ text: t, page, line: i + 1 }))
const term = { start_date: '2027-01-11', end_date: '2027-05-28' }
const of = (f: Found[], kind: Found['kind']) => f.filter(x => x.kind === kind)
const said = (f: Found[], kind: Found['kind']) => of(f, kind).map(x => x.text)

// Made-up documents in the shapes that real ones have: tables from Word, plain lines from a PDF, and one that says little.
const TABLES = `EXAMPLE STATE COLLEGE
Course Syllabus
Course Code:\tCE 411\tCredit Units:\t3 units (3 lecture)
Course Title:\tStructural Theory
Semester / Academic Year:\tSecond Semester, AY 2026-2027
Class Schedule:\tMWF 9:00 AM - 10:30 AM, RM 301
Instructor:\tEngr. Ana Example\tEmail:\tana@example.edu
Consultation Hours:\tTTh 1:00-3:00 PM
Course Description:\tThe course covers the analysis of trusses, beams and frames.
Course Outcomes
At the end of the course, the students should be able to:
CO1. Analyze statically determinate structures using
equilibrium equations
CO2. Draw influence lines for beams and trusses
CO3. Apply the moment distribution method to frames
Course Outline
Week\tTopics\tActivities\tAssessment
1\tIntroduction to Structural Analysis\vLoads and load paths\tLecture\tSeatwork
2-3\tAnalysis of Trusses\tLecture\tQuiz 1
4\tMoment Distribution Method\tLecture\tPlate 1
5\tMidterm Examination\t\t
6\tHoly Week Break\t\t
7\tInfluence Lines (continued)\tLecture\tPlate 2
Grading System
Component\tWeight
Quizzes\t30%
Major Examinations\t40%
Plates and Projects\t30%
Total\t100%
Important Dates
Midterm Examination\tMarch 8, 2027, 9:00 AM - 11:00 AM
Submission of Design Project\tMay 14, 2027
References
Hibbeler, R. C. Structural Analysis, 40% new problems, May 2, 2018`

const PLAIN = `CE 325 - Fluid Mechanics
Instructor: Dr. Ben Sample  (0917 000 0000)
Units: 2 units lecture, 1 unit laboratory
Schedule: TTh 1:00-2:30 / Room 204
COURSE OBJECTIVES:
1. Explain the properties of fluids
2. Solve open channel flow problems
COURSE CONTENT
I. Fluid Properties
II. Hydrostatic Forces
Prelim Exam
III. Bernoulli's Equation
REQUIREMENTS AND GRADING
Class Standing ............ 60%
Quizzes ................... 25%
Assignments ............... 15%
Laboratory Reports ........ 20%
Final Exam ................ 40%
Passing grade is 75%
Grading scale
97-100% = 1.00
94 - 96% = 1.25
Final Exam: May 24, 8:00 AM - 10:00 AM
Term paper due on 5/7/2027
Quiz 1 on August 3`

describe('reading a syllabus', () => {
  it('takes the head, the classes, the weights, the topics, the objectives and the dates from tables', () => {
    const f = readSyllabus(doc(TABLES), term)
    expect([said(f, 'code'), said(f, 'name'), said(f, 'professor'), said(f, 'term'), of(f, 'units').map(x => x.units)]).toEqual([['CE 411'], ['Structural Theory'], ['Engr. Ana Example'], ['Second Semester, AY 2026-2027'], [3]])
    expect(of(f, 'class').map(({ days, start, end, room }) => ({ days, start, end, room }))).toEqual([{ days: [1, 3, 5], start: '09:00', end: '10:30', room: 'RM 301' }]) // not the consultation hours
    expect(of(f, 'weight').map(x => [x.text, x.percent, x.on])).toEqual([['Quizzes', 30, true], ['Major Examinations', 40, true], ['Plates and Projects', 30, true]])
    expect(said(f, 'topic')).toEqual(['Introduction to Structural Analysis', 'Analysis of Trusses', 'Moment Distribution Method', 'Influence Lines'])
    expect(said(f, 'objective')).toEqual(['Analyze statically determinate structures using equilibrium equations', 'Draw influence lines for beams and trusses', 'Apply the moment distribution method to frames'])
    expect(of(f, 'date').map(({ text, date, what, start, end, type, on }) => ({ text, date, what, start, end, type, on }))).toEqual([
      { text: 'Quiz 1', date: null, what: 'exam', start: undefined, end: undefined, type: undefined, on: false }, // named for a week, without a day
      { text: 'Midterm Examination', date: '2027-03-08', what: 'exam', start: '09:00', end: '11:00', type: undefined, on: true },
      { text: 'Submission of Design Project', date: '2027-05-14', what: 'deadline', start: undefined, end: undefined, type: 'project', on: true }])
    expect(f.every(x => x.source.line >= 1 && x.source.page === 1)).toBe(true)
    expect(missing(f)).toEqual([])
  })

  it('reads plain lines, counts a part of a part once, and says what it had to assume', () => {
    const f = readSyllabus(doc(PLAIN), term)
    expect([said(f, 'code'), said(f, 'name'), said(f, 'professor')]).toEqual([['CE 325'], ['Fluid Mechanics'], ['Dr. Ben Sample']])
    expect(of(f, 'units')[0]).toMatchObject({ units: 2, on: false, note: expect.stringContaining('lecture and laboratory') })
    expect(of(f, 'class')[0]).toMatchObject({ days: [2, 4], start: '13:00', end: '14:30', note: expect.stringContaining('No AM or PM') })
    expect(said(f, 'objective')).toEqual(['Explain the properties of fluids', 'Solve open channel flow problems'])
    expect(said(f, 'topic')).toEqual(['Fluid Properties', 'Hydrostatic Forces', "Bernoulli's Equation"])
    expect(of(f, 'weight').map(x => [x.text, x.percent, x.on])).toEqual([['Class Standing', 60, false], ['Quizzes', 25, true], ['Assignments', 15, true], ['Laboratory Reports', 20, true], ['Final Exam', 40, true]])
    expect(of(f, 'date').map(({ text, date, what, note, on }) => ({ text, date, what, note, on }))).toEqual([
      { text: 'Final Exam', date: '2027-05-24', what: 'exam', note: 'The year comes from the semester', on: true },
      { text: 'Term paper', date: '2027-05-07', what: 'deadline', note: '“5/7/2027” was read as month first', on: true },
      { text: 'Quiz 1', date: null, what: 'exam', note: '“August 3” has no year', on: false }]) // outside the semester: no year is made up
  })

  it('invents nothing when the document says little', () => {
    const f = readSyllabus(doc('Welcome to the course.\nPlease read chapter 1 before we meet.\nStudents who miss 20% of the meetings will be dropped.\nSee you on Monday!'), term)
    expect(f).toEqual([])
    expect(missing(f)).toEqual(['the name of the course', 'an instructor', 'class times', 'grading weights', 'topics', 'learning objectives', 'exam days or deadlines'])
  })

  it('finds weights without a heading, two in a line, and percentages of a part', () => {
    expect(of(readSyllabus(doc('Subject: Surveying\nQuizzes 20%, Fieldwork 50%, Final Exam 30%')), 'weight').map(x => [x.text, x.percent])).toEqual([['Quizzes', 20], ['Fieldwork', 50], ['Final Exam', 30]])
    expect(of(readSyllabus(doc('Grading\n30% Quizzes\n70% Exams')), 'weight').map(x => [x.text, x.percent])).toEqual([['Quizzes', 30], ['Exams', 70]])
    const parts = of(readSyllabus(doc('Grading System\nLecture 60%\nQuizzes 40%\nExams 60%\nLaboratory 40%')), 'weight')
    expect(parts.filter(x => x.on).map(x => x.text)).toEqual(['Lecture', 'Laboratory'])
    expect(parts[1].note).toBe('A part of Lecture')
    expect(of(readSyllabus(doc('Grading System\nQuizzes 40%\nExams 55%')), 'weight').every(x => x.on)).toBe(true) // 95%: shown as it stands
  })

  it('knows what is there already', () => {
    const f = readSyllabus(doc(TABLES), term), at = (iso: string) => new Date(+new Date(iso) + 8 * 36e5).toISOString()
    const base = { user_id: '', created_at: '', updated_at: '' }
    const have = { subject: { id: 's', name: 'Structural theory', code: 'CE411', professor: 'Engr. B. Other', units: 3, objectives: 'Draw influence lines for beams and trusses' }, topics: [{ ...base, id: 't', title: 'Analysis of trusses' }],
      categories: [{ ...base, id: 'c', name: 'Quizzes', weight: 30 }, { ...base, id: 'd', name: 'Plates and Projects', weight: 20 }], tasks: [{ ...base, id: 'k', title: 'Submission of design project', due_date: '2027-05-14' }],
      events: [{ ...base, id: 'e', kind: 'class', start_at: '2027-01-11T01:00:00Z', recurrence: { byWeekday: [1, 3, 5] } }, { ...base, id: 'x', kind: 'exam', title: 'Midterm exam', start_at: '2027-03-08T01:00:00Z' }],
      day: (iso: string) => at(iso).slice(0, 10), time: (iso: string) => at(iso).slice(11, 16) } as unknown as Have
    expect(f.filter(x => already(x, have)).map(x => x.text || x.kind)).toEqual(expect.arrayContaining(['CE 411', 'Structural Theory', 'class', 'Draw influence lines for beams and trusses', 'Analysis of Trusses', 'Quizzes', 'Midterm Examination', 'Submission of Design Project']))
    const exam = f.find(x => x.text === 'Midterm Examination')!, lab = { ...exam, text: 'Laboratory Midterm', start: undefined, end: undefined }
    expect([already(lab, have), examsOn(lab, have).map(e => e.id)]).toEqual([null, ['x']]) // two exams on one day are two
    expect(already({ ...lab, start: '09:00' }, have)).toEqual({ table: 'events', id: 'x' }) // the same hour is the same exam, whatever it is called
    expect(f.filter(x => !already(x, have)).map(x => x.text)).toEqual(expect.arrayContaining(['Engr. Ana Example', 'Plates and Projects', 'Influence Lines'])) // another weight or instructor is a change, not the same
  })

  it('accepts a quote only when it stands in the document', () => {
    const lines = doc('Final examinations are held in the\nlast week of May')
    expect(standsIn(lines, 'FINAL  examinations')?.line).toBe(1)
    expect(standsIn(lines, 'held in the last week')?.line).toBe(1)
    expect(standsIn(lines, 'Final exam on May 24')).toBeNull()
  })
})

describe('what a document looks like', () => {
  const pages = (...texts: string[]) => texts.flatMap((t, i) => doc(t, i + 1))
  const FOOT = (n: number) => `Example State College, Department of Civil Engineering\tPage ${n} of 2`

  it('leaves out the head and foot of the pages and keeps the days of the exams out of the topics', () => {
    const f = readSyllabus(pages(`Course Title\tSoil Mechanics\nLaboratory\tF 8:00 AM - 11:00 AM, Soils Lab\nCourse Outline\n1. Origin of soils\n${FOOT(1)}`, `2. Shear strength of soils\n3. Midterm examination\nImportant Dates\n• Midterm examination: March 4, 2027, 1:00 PM - 2:30 PM\n• Laboratory report 1 due: February 12, 2027\n${FOOT(2)}`), term)
    expect(said(f, 'topic')).toEqual(['Origin of soils', 'Shear strength of soils'])
    expect(of(f, 'class').map(({ days, start, end, room }) => ({ days, start, end, room }))).toEqual([{ days: [5], start: '08:00', end: '11:00', room: 'Soils Lab' }])
    expect(of(f, 'date').map(x => [x.text, x.date, x.what])).toEqual([['Midterm examination', '2027-03-04', 'exam'], ['Laboratory report 1', '2027-02-12', 'deadline']])
  })

  it('names an exam once when the outline gives its week and a later list its day', () => {
    const f = readSyllabus(doc('Course Outline\nWeek\tTopics\tRequirements\n7\tMidterm Examination\t\n8\tConsolidation\tQuiz 2\nImportant Dates\nMidterm examination: March 4, 2027'), term)
    expect(of(f, 'date').map(x => [x.text, x.date])).toEqual([['Quiz 2', null], ['Midterm examination', '2027-03-04']])
  })

  it('reads a heading and its weights out of one row of a table', () => {
    const f = readSyllabus(doc('Course Title\tSoil Mechanics\nGrading System\tQuizzes 30%\vMajor exams 50%\vPlates 20%'), term)
    expect(of(f, 'weight').map(x => [x.text, x.percent])).toEqual([['Quizzes', 30], ['Major exams', 50], ['Plates', 20]])
  })

  it('gives a day without a year only when the semester is known', () => {
    expect(of(readSyllabus(doc('Final Exam: May 24')), 'date')).toMatchObject([{ date: null, on: false, note: '“May 24” has no year' }])
    expect(of(readSyllabus(doc('Final Exam: May 24'), term), 'date')).toMatchObject([{ date: '2027-05-24', on: true }])
  })

  it('knows a semester by its number and its years, and does not guess', () => {
    const terms = [{ id: 'a', name: '1st Semester', school_year: '2026–2027' }, { id: 'b', name: 'Second Semester', school_year: '2026-2027' }, { id: 'c', name: '2nd Semester', school_year: '2025-2026' }] as Term[]
    expect(['Second Semester, AY 2026-2027', '2nd Sem', 'First Semester AY 2027-2028', 'Midyear 2027', 'AY 2026-2027'].map(t => termOf(t, terms)?.id ?? null)).toEqual(['b', 'b', null, null, null])
  })

  it('keeps the text with its pages and gives it back unchanged', () => {
    const lines = [...doc('one\ttwo\nthree', 1), ...doc('four', 2), ...doc('five\nsix', 4)]
    expect(unpack(pack(lines), true)).toEqual(lines)
    expect(unpack(pack(doc('a\n\nb', null)), false)).toEqual(doc('a\n\nb', null))
  })

  it('puts the pieces of a PDF page back into lines, cells and wrapped cells', () => {
    const bit = (text: string, x: number, y: number, w = text.length * 5): Bit => ({ text, x, y, w, h: 10 })
    const page = linesOf([bit('Topics', 100, 700), bit('Week', 50, 700), bit('Index properties and classification of soils', 100, 680, 215), bit('2-3', 50, 680), bit('Report 1', 340, 680), bit('according to the unified system', 100, 667, 155), bit('Shear', 100, 640, 24), bit('strength', 127, 640, 40), bit('8', 50, 640)], 3)
    expect(page).toEqual([{ text: 'Week\tTopics', page: 3, line: 1 }, { text: '2-3\tIndex properties and classification of soils according to the unified system\tReport 1', page: 3, line: 2 }, { text: '8\tShear strength', page: 3, line: 3 }])
  })
})
