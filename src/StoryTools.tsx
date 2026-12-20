// Story options on a story's Overview: Fix issues, Clear draft and timeline, Reset to empty chapter skeleton, and Undo.
import { useEffect, useState } from 'react'
import { Menu } from './Menu'
import { msg } from './Library'
import { fmtTime } from './util'
import { PART_KINDS, type Part, type Story } from './data'
import { clearStory, DEFAULT_CHOICE, lastActive, listResets, preview, skeletonSource, undoLast, type ClearChoice, type ResetRecord } from './reset'

const enc = encodeURIComponent

export function StoryOptions({ story, parts, onDone }: { story: Story; parts: Part[]; onDone: () => void }) {
  const [dlg, setDlg] = useState<'clear' | 'skeleton' | null>(null)
  const [last, setLast] = useState<ResetRecord | undefined>()
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const load = () => listResets(story.id).then(l => setLast(lastActive(l)), () => {})
  useEffect(() => { load() }, [story.id, story.updatedAt]) // eslint-disable-line react-hooks/exhaustive-deps
  const undo = async () => {
    if (!last || !confirm(`Undo "${last.what}" from ${fmtTime(last.at)}? The ${last.archived.length} parts it moved to the Archive come back${last.created.length ? `, the ${last.created.length} empty chapters it made go to the Archive` : ''}${last.clearedTimeline && last.timeline ? ', and the old timeline returns' : ''}.`)) return
    setBusy(true); setErr('')
    try { await undoLast(story.id); await load(); onDone() } catch (e) { setErr(msg(e)) }
    setBusy(false)
  }
  return (
    <>
      <Menu label="Story options">
        <a href={`#/s/${enc(story.id)}/_fix`}>Fix issues</a>
        <button onClick={() => setDlg('clear')}>Clear draft and timeline…</button>
        <button onClick={() => setDlg('skeleton')}>Reset to empty chapter skeleton…</button>
        {last && <button onClick={undo} disabled={busy}>Undo last clear or reset</button>}
      </Menu>
      {last && (
        <p className="note slim undo-note">{last.what} on {fmtTime(last.at)}. Everything it took away is in the Archive. <button className="link" disabled={busy} onClick={undo}>{busy ? 'Undoing…' : 'Undo'}</button></p>
      )}
      {err && <p className="error">{err}</p>}
      {dlg && <ClearDialog story={story} parts={parts} skeleton={dlg === 'skeleton'} onClose={() => setDlg(null)} onDone={() => { setDlg(null); load(); onDone() }} />}
    </>
  )
}

function ClearDialog({ story, parts, skeleton, onClose, onDone }: { story: Story; parts: Part[]; skeleton: boolean; onClose: () => void; onDone: () => void }) {
  const [c, setC] = useState<ClearChoice>(DEFAULT_CHOICE)
  const [src, setSrc] = useState<Awaited<ReturnType<typeof skeletonSource>> | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  useEffect(() => { if (skeleton) skeletonSource(story.id, parts).then(setSrc, e => setErr(msg(e))) }, [skeleton, story.id, parts])
  const choice = skeleton ? { ...c, chapter: true } : c
  const pv = preview(parts, choice)
  const count = (k: Part['kind']) => parts.filter(p => !p.archived && p.kind === k).length
  const none = !pv.parts.length && !choice.timeline
  const run = async () => {
    setBusy(true); setErr('')
    try { await clearStory(story.id, choice, skeleton); onDone() } catch (e) { setErr(msg(e)); setBusy(false) }
  }
  return (
    <div className="modal-back" onMouseDown={e => { if (e.target === e.currentTarget && !busy) onClose() }}>
      <div className="card modal charform" role="dialog" aria-modal="true" aria-label={skeleton ? 'Reset to an empty chapter skeleton' : 'Clear draft and timeline'}>
        <h2>{skeleton ? 'Reset to an empty chapter skeleton' : 'Clear draft and timeline'}</h2>
        <p className="small">{skeleton
          ? <>Start the story again with empty chapters. Each chapter keeps its title, its summary and its scene titles, but no text.</>
          : <>Take the old draft out of the way so you can start fresh.</>}</p>
        {skeleton && src && (src.from === 'none'
          ? <p className="error">There are no chapters to copy. Add chapters first, or use the Story Assistant's Plan mode to turn the plan into chapters.</p>
          : <p className="small"><strong>{src.chapters.length} empty chapters</strong> from {src.from === 'live' ? 'the chapters you have now' : 'the chapters your last clear moved to the Archive'}: {src.chapters.slice(0, 6).map(p => p.title).join(', ')}{src.chapters.length > 6 ? ', …' : ''}</p>)}
        <fieldset className="clear-pick">
          <legend className="small">What to clear</legend>
          {PART_KINDS.map(k => (
            <label key={k.id} className="check"><input type="checkbox" checked={choice[k.id]} disabled={skeleton && k.id === 'chapter'} onChange={e => setC({ ...c, [k.id]: e.target.checked })} /> {k.label} <span className="muted">({count(k.id)})</span></label>
          ))}
          <label className="check"><input type="checkbox" checked={c.timeline} onChange={e => setC({ ...c, timeline: e.target.checked })} /> Timeline</label>
        </fieldset>
        <p className="note slim">Nothing is deleted. {pv.parts.length} part{pv.parts.length === 1 ? '' : 's'} ({pv.words.toLocaleString()} words) move to this story's Archive with all their versions{choice.timeline ? ', and the timeline is saved' : ''}. <strong>Undo</strong> on the story's Overview brings everything back.</p>
        {err && <p className="error">{err}</p>}
        <div className="row end">
          <button className="btn ghost" onClick={onClose} disabled={busy}>Cancel</button>
          <button className="btn primary" onClick={run} disabled={busy || none || (skeleton && (!src || src.from === 'none'))}>{busy ? 'Working…' : skeleton ? 'Reset to skeleton' : 'Clear'}</button>
        </div>
      </div>
    </div>
  )
}
