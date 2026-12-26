// A course as a hundred points: won, still needed for the target, to spare, gone. The target is a blade that is moved along them.
// This part holds the values, the words and the hand; the light itself is drawn by src/light/meter.ts.
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent as Touch } from 'react'
import { aim, tenths, type Share } from '../domain/grades'
import { pc } from '../domain/words'
import { meter } from '../light/meter'

const clamp = (v: number, a = 0, b = 100) => Math.min(b, Math.max(a, v))
const ticks = (n: number) => `M${n} 0v${n % 10 === 0 ? 12 : n % 5 === 0 ? 8 : 5}`
const FINE = Array.from({ length: 101 }, (_, n) => n).filter(n => n % 5).map(ticks).join(''), COARSE = Array.from({ length: 21 }, (_, n) => ticks(n * 5)).join('')

export function GradeGauge({ course, target, onTarget }: { course: { parts: Share[]; got: number; open: number; lost: number }; target: number | null; onTarget: (n: number) => void }) {
  const { got, open, lost, parts } = course, a = aim(course, target ?? 0), best = got + open, set = target !== null
  const need = set ? a.need : open, spare = set ? a.spare : 0, at = [got, got + need, best].map(v => clamp(v)), edges = [0, ...at, 100], mid = (k: number) => (edges[k] + edges[k + 1]) / 2
  const shown = tenths([got, need, spare, Math.max(0, lost)]), of = (k: 'got' | 'open' | 'lost') => parts.filter(p => p[k] >= .05).map(p => [p.name, p[k]] as const)
  const rows = [
    { k: 0, key: 'got', name: 'Earned', say: 'From the marks entered so far. A new one in the same part changes it.', head: 'Earned in', of: of('got') },
    { k: 1, key: 'need', name: set ? 'Needed' : 'Still open', say: !set ? 'Nothing here is decided yet.' : a.beyond > 0 ? `With these marks, even all of it ends ${pc(a.beyond)} short of ${target}%.` : `Take an average of ${pc(a.percent ?? 0)}% on what is left.`, head: 'Still open in', of: of('open') },
    { k: 2, key: 'spare', name: 'To spare', say: `You can lose these and still finish with ${target}%.`, head: '', of: [] },
    { k: 3, key: 'lost', name: 'Lost', say: `Missed in the marks entered so far. The best result is now ${pc(best)}%.`, head: 'Lost in', of: of('lost') },
  ].map(r => ({ ...r, value: shown[r.k] })).filter(r => r.value >= .05)

  const host = useRef<HTMLDivElement>(null), stage = useRef<HTMLDivElement>(null), input = useRef<HTMLInputElement>(null), run = useRef<ReturnType<typeof meter> | null>(null), hand = useRef<{ from: number; off: number } | null>(null)
  const [lit, setLit] = useState<number | null>(null), [held, setHeld] = useState(false), tip = held ? undefined : rows.find(r => r.k === lit)
  useLayoutEffect(() => { const m = meter(host.current!, stage.current!); run.current = m; return () => { run.current = null; m.free() } }, [])
  const goal = JSON.stringify([...at, target ?? -8, a.beyond > 0 && set, tip ? lit : null])
  useLayoutEffect(() => { const [x, y, z, t, over, l] = JSON.parse(goal) as [number, number, number, number, boolean, number | null]; run.current?.set({ at: [x / 100, y / 100, z / 100, t / 100], over, lit: l }, !!hand.current) }, [goal])
  // The explanation closes with Escape and with a touch elsewhere.
  useEffect(() => {
    if (lit === null) return
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setLit(null) } }, away = (e: PointerEvent) => { if (!(e.target as Element).closest?.('.gauge')) setLit(null) }
    addEventListener('keydown', key, true); addEventListener('pointerdown', away); return () => { removeEventListener('keydown', key, true); removeEventListener('pointerdown', away) }
  }, [lit])

  const box = () => host.current!.getBoundingClientRect()
  /** The part under the pointer; a sliver can still be hit. */
  const part = (x: number) => {
    const b = box(), p = (x - b.left) / b.width * 100, near = 1200 / b.width
    return (rows.find(r => edges[r.k + 1] - edges[r.k] < near * 2 && Math.abs(p - mid(r.k)) < near) ?? rows.find(r => p >= edges[r.k] && p <= edges[r.k + 1]))?.k ?? null
  }
  const over = (e: Touch) => { if (e.pointerType === 'mouse' && !hand.current && !(e.target as Element).closest('.tip')) setLit(e.clientY - box().top < host.current!.querySelector('.blocks')!.clientHeight ? part(e.clientX) : null) }
  const tapped = (e: Touch) => { if (e.pointerType !== 'mouse' && (e.target as Element).closest('.blocks')) { const k = part(e.clientX); setLit(l => (l === k ? null : k)) } }
  const grab = (e: Touch) => {
    if (e.button !== 0 || target === null) return
    const b = box(); hand.current = { from: target, off: e.clientX - b.left - target / 100 * b.width }; e.currentTarget.setPointerCapture(e.pointerId); setHeld(true); setLit(null); input.current?.focus({ preventScroll: true }); e.preventDefault()
  }
  const drag = (e: Touch) => { const h = hand.current; if (!h) return; const b = box(); onTarget(clamp(Math.round((e.clientX - h.off - b.left) / b.width * 100), 1)) }
  const drop = () => { hand.current = null; setHeld(false) }

  return (
    <div className="gauge">
      <div className="hundred" ref={host} onPointerMove={over} onPointerLeave={e => { if (e.pointerType === 'mouse') setLit(null) }} onPointerUp={tapped} data-held={held || undefined}>
        <div className="cast" ref={stage} aria-hidden="true" />
        <div className="blocks" aria-hidden="true">{(['got', 'need', 'spare', 'lost'] as const).map((key, k) => <i key={key} className={`${key}${lit === k && !held ? ' lit' : ''}`}><b className="num">{shown[k].toFixed(1)}</b></i>)}</div>
        <div className="ruler" aria-hidden="true"><svg viewBox="0 0 100 12" preserveAspectRatio="none"><path className="fine" d={FINE} /><path d={COARSE} /></svg>{Array.from({ length: 11 }, (_, n) => <i key={n} className="num" style={{ left: `${n * 10}%` }}>{n * 10}</i>)}</div>
        {set && <>
          <input ref={input} type="range" min={1} max={100} step={1} value={target} onChange={e => onTarget(Number(e.target.value))} aria-label="Target grade in percent" aria-valuetext={`${target}%. ${a.beyond > 0 ? `Out of reach with the marks entered, the best result is ${pc(best)}%` : a.need < .005 ? 'Safe with the marks entered' : `Needs an average of ${pc(a.percent ?? 0)}% on what is left`}`} />
          <div className="hold" onPointerDown={grab} onPointerMove={drag} onPointerUp={drop} onPointerCancel={() => { const h = hand.current; drop(); if (h) onTarget(h.from) }} aria-hidden="true"><span className="num"><em>Target</em> {target}%</span></div>
        </>}
        {tip && <div className="tip" key={tip.key} style={{ '--m': mid(tip.k) } as CSSProperties} aria-hidden="true">
          <p><b>{tip.name}</b><span className="num">{tip.value.toFixed(1)} points</span></p><p>{tip.say}</p>
          {tip.of.length > 0 && <dl><dt>{tip.head}</dt>{tip.of.map(([n, v]) => <div key={n}><dt>{n}</dt><dd className="num">{v.toFixed(1)}</dd></div>)}</dl>}
        </div>}
      </div>
      <ul className="keys" aria-label="The hundred points of this course">{rows.map(r => <li key={r.key}><button type="button" onPointerEnter={e => { if (e.pointerType === 'mouse') setLit(r.k) }} onPointerLeave={e => { if (e.pointerType === 'mouse') setLit(null) }} onFocus={e => { if (e.currentTarget.matches(':focus-visible')) setLit(r.k) }} onBlur={() => setLit(null)} onClick={() => setLit(r.k)}>
        <i className={r.key} aria-hidden="true" />{r.name} <b className="num">{r.value.toFixed(1)}</b><span className="vh"> points. {r.say} {r.of.map(([n, v]) => `${n} ${v.toFixed(1)}`).join(', ')}</span></button></li>)}</ul>
    </div>
  )
}
