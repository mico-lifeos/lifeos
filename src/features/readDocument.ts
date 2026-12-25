// Opens a syllabus on this device and gives back its lines. Nothing is sent anywhere: the PDF reader comes with the app and loads only when a PDF is opened.
import { linesOf } from '../domain/pages'
import { MAX_TEXT, pack, type Line } from '../domain/syllabus'

export interface Opened { lines: Line[]; type: 'pdf' | 'docx' | 'text'; pages: number | null; hash: string; name: string; size: number; /** What was left out. */ note?: string; file?: File }
const MAX_FILE = 15 << 20, MAX_XML = 20 << 20, MAX_PAGES = 80
const no = (why: string): never => { throw new Error(why) }
const clean = (s: string) => s.replace(/[\u0000-\u0008\u000e-\u001f]/g, '')
const sha = async (b: BufferSource) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', b))].map(x => x.toString(16).padStart(2, '0')).join('')

export async function openDocument(file: File, onPage?: (at: number, of: number) => void): Promise<Opened> {
  if (file.size > MAX_FILE) no('This file is larger than 15 MB. Save a smaller copy, or only the pages of the syllabus.')
  const buf = await file.arrayBuffer().catch(() => no('This file could not be read. Is it still where it was?')), bytes = new Uint8Array(buf), head = new TextDecoder('latin1').decode(bytes.subarray(0, 1024)), hash = await sha(buf)
  const base = { name: file.name.slice(-255) || 'Syllabus', size: file.size, hash, file }
  let read: { lines: Line[]; type: Opened['type']; pages: number | null; note?: string }
  if (head.includes('%PDF-')) read = await openPdf(buf, onPage)
  else if (head.startsWith('PK\x03\x04')) read = { lines: docxLines(await unzip(buf, 'word/document.xml')), type: 'docx', pages: null }
  else if (head.startsWith('\xd0\xcf\x11\xe0')) return no('This is an older Word file, or one with a password. Save it as a DOCX or PDF without a password first.')
  else {
    let text = ''
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(buf) } catch { no('LifeOS can read PDF, Word (DOCX) and plain text files.') }
    if (/[\u0000-\u0008]/.test(text.slice(0, 4000))) no('LifeOS can read PDF, Word (DOCX) and plain text files.')
    read = { lines: textLines(text), type: 'text', pages: null }
  }
  return finish({ ...base, ...read })
}

/** Text that was pasted, for a scan or a page that cannot be opened. */
export async function openText(text: string): Promise<Opened> {
  const bytes = new TextEncoder().encode(text)
  return finish({ lines: textLines(text), type: 'text', pages: null, hash: await sha(bytes), name: 'Pasted text', size: bytes.length })
}
const textLines = (text: string): Line[] => text.split(/\r\n?|\n/).map((t, i) => ({ text: clean(t), page: null, line: i + 1 }))

function finish(o: Opened): Opened {
  if (o.lines.reduce((n, l) => n + l.text.trim().length, 0) < 30) no(o.type === 'pdf' ? 'This PDF holds pictures of pages, not text, so it cannot be read here. Open it in Word or Google Docs to turn it into text, or paste the text below.' : 'There is almost no text in this file.')
  let size = pack(o.lines).length
  if (size <= MAX_TEXT) return o
  const lines = [...o.lines]; while (size > MAX_TEXT) size -= lines.pop()!.text.length + 2
  return { ...o, lines, note: [o.note, 'The document is very long, so its last part was not read.'].filter(Boolean).join(' ') }
}

async function openPdf(buf: ArrayBuffer, onPage?: (at: number, of: number) => void) {
  // The older build also runs on phones that miss the newest browser functions.
  const [pdf, worker] = await Promise.all([import('pdfjs-dist/legacy/build/pdf.min.mjs'), import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')]).catch(() => no('The PDF reader could not be loaded. Check the connection and try again.'))
  pdf.GlobalWorkerOptions.workerSrc = worker.default
  const task = pdf.getDocument({ data: new Uint8Array(buf.slice(0)), disableFontFace: true, verbosity: 0 })
  try {
    const doc = await task.promise, count = Math.min(doc.numPages, MAX_PAGES), lines: Line[] = []
    for (let n = 1; n <= count; n++) {
      onPage?.(n, count)
      const page = await doc.getPage(n), { items } = await page.getTextContent()
      lines.push(...linesOf(items.flatMap(i => 'str' in i && Math.abs(i.transform[1]) < .01 ? [{ text: clean(i.str), x: i.transform[4], y: i.transform[5], w: i.width, h: Math.abs(i.transform[3]) || i.height }] : []), n))
      page.cleanup()
    }
    return { lines, type: 'pdf' as const, pages: doc.numPages, ...(doc.numPages > count && { note: `Only the first ${count} of ${doc.numPages} pages were read.` }) }
  } catch (e) {
    return no((e as Error)?.name === 'PasswordException' ? 'This PDF has a password. Save a copy without it first.' : 'This PDF could not be opened. It may be damaged.')
  } finally { void task.destroy() }
}

/** One file out of a ZIP archive, which is what a DOCX is. */
async function unzip(buf: ArrayBuffer, name: string): Promise<string> {
  const bad = 'This Word file could not be opened. Save it again as DOCX, or as PDF.', v = new DataView(buf)
  try {
    let end = buf.byteLength - 22; while (v.getUint32(end, true) !== 0x06054b50) end-- // throws at the start of a file without one
    for (let n = v.getUint16(end + 10, true), at = v.getUint32(end + 16, true); n > 0 && v.getUint32(at, true) === 0x02014b50; n--) {
      const method = v.getUint16(at + 10, true), size = v.getUint32(at + 20, true), long = v.getUint16(at + 28, true), from = v.getUint32(at + 42, true)
      if (new TextDecoder().decode(new Uint8Array(buf, at + 46, long)) === name) {
        const raw = new Uint8Array(buf, from + 30 + v.getUint16(from + 26, true) + v.getUint16(from + 28, true), size)
        const reader = (method === 8 ? new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw')) : new Blob([raw]).stream()).getReader(), parts: Uint8Array<ArrayBuffer>[] = []
        for (let sum = 0; ;) { const { done, value } = await reader.read(); if (done) break; parts.push(value as Uint8Array<ArrayBuffer>); if ((sum += value.length) > MAX_XML) { void reader.cancel(); throw new Error('large') } }
        return new Blob(parts).text()
      }
      at += 46 + long + v.getUint16(at + 30, true) + v.getUint16(at + 32, true)
    }
  } catch { /* told below */ }
  return no(bad)
}

/** The paragraphs and tables of a Word document, in order. */
function docxLines(xml: string): Line[] {
  const doc = /<!DOCTYPE/i.test(xml.slice(0, 2000)) ? null : new DOMParser().parseFromString(xml, 'application/xml'), body = doc?.getElementsByTagNameNS('*', 'body')[0]
  if (!body || doc.getElementsByTagName('parsererror').length) return no('This Word file could not be opened. Save it again as DOCX, or as PDF.')
  const out: Line[] = [], push = (text: string) => { if (text.trim()) out.push({ text: clean(text), page: null, line: out.length + 1 }) }
  const only = (e: Element, name: string) => [...e.children].find(c => c.localName === name), val = (e?: Element) => e?.getAttribute('w:val') ?? ''
  const words = (p: Element): string => [...p.children].map(c => { switch (c.localName) {
    case 't': return c.textContent ?? ''
    case 'tab': return '\t'
    case 'br': case 'cr': return '\v'
    case 'noBreakHyphen': return '-'
    case 'pPr': case 'rPr': case 'del': case 'moveFrom': case 'instrText': case 'Fallback': return ''
    case 'p': return `${words(c)}\v`
    default: return words(c)
  } }).join('')
  /** A paragraph's own text. The number or dot of a list is not in the file, so it is put back as a dot. */
  const text = (p: Element) => { const props = only(p, 'pPr'), list = props && only(props, 'numPr'), style = props && val(only(props, 'pStyle')); return (list ? val(only(list, 'numId')) !== '0' : /^List(?:Bullet|Number)/.test(style || '')) ? `• ${words(p)}` : words(p) }
  const inside = (e: Element, name: string): Element[] => [...e.children].flatMap(c => (c.localName === name ? [c] : ['sdt', 'sdtContent', 'ins', 'customXml', 'smartTag'].includes(c.localName) ? inside(c, name) : []))
  const cell = (tc: Element): string[] => [...tc.children].flatMap(c => (c.localName === 'p' ? text(c).replaceAll('\t', ' ').split('\v') : c.localName === 'tbl' ? inside(c, 'tr').map(r => inside(r, 'tc').flatMap(cell).join(' ')) : ['sdt', 'sdtContent'].includes(c.localName) ? cell(c) : [])).filter(t => t.trim())
  const walk = (e: Element) => { for (const c of e.children) {
    if (c.localName === 'p') text(c).split('\v').forEach(push)
    else if (c.localName === 'tbl') for (const row of inside(c, 'tr')) {
      const cells = inside(row, 'tc').flatMap(tc => { const props = only(tc, 'tcPr'), span = Number(val(props && only(props, 'gridSpan'))) || 1; return [cell(tc), ...Array.from({ length: Math.min(span, 30) - 1 }, () => [])] }), full = cells.filter(c => c.length)
      if (full.length === 1) full[0].forEach(push); else push(cells.map(c => c.join('\v')).join('\t'))
    }
    else if (['sdt', 'sdtContent', 'ins', 'customXml', 'smartTag'].includes(c.localName)) walk(c)
  } }
  walk(body)
  return out
}
