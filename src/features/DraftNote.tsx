import type { Draft } from './useDraft'

/** Says when typed text is not stored yet, and asks when the same field was changed on another device. */
export function DraftNote({ d, say = v => v.trim() }: { d: Draft; say?: (v: string) => string }) {
  const theirs = d.theirs === null ? '' : say(d.theirs)
  if (d.theirs !== null) return (
    <div className="note warn" role="alert"><span>This was changed on another device{theirs ? <> to “{theirs.slice(0, 120)}{theirs.length > 120 ? '…' : ''}”</> : ' and is empty there now'}. Your text is not saved yet.</span>
      <button type="button" className="btn btn-sm" onClick={d.keepMine}>Keep mine</button><button type="button" className="btn btn-sm" onClick={d.reset}>Use the other</button></div>)
  return d.failed ? <div className="note warn" role="status"><span>Not saved yet. Your text is kept and saving is tried again.</span> <button type="button" className="btn btn-sm" onClick={() => void d.commit()}>Try now</button></div> : null
}
