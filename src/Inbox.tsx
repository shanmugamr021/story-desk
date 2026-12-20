// The inbox page: chapters from other Claude chats wait here until you accept them into a story or skip them.
import { useEffect, useState } from 'react'
import { listParts, listStories, type Part, type Story } from './data'
import { pickInboxFiles } from './drive'
import { acceptInbox, addToInbox, listInbox, matchChapter, matchStory, parseInbox, payloadScenes, skipInbox, type InboxAction, type InboxItem } from './inbox'
import { msg } from './Library'
import { scenesText, scenesWords } from './scenes'
import { fmtTime } from './util'

export function InboxPage() {
  const [items, setItems] = useState<InboxItem[] | null>(null)
  const [stories, setStories] = useState<Story[]>([])
  const [busy, setBusy] = useState('')
  const [note, setNote] = useState('')
  const [err, setErr] = useState('')
  const load = () => listInbox().then(setItems, e => { setErr(msg(e)); setItems([]) })
  useEffect(() => { load(); listStories().then(setStories, () => {}) }, [])
  const check = async () => {
    setErr(''); setNote(''); setBusy('Opening your Drive inbox…')
    try {
      const files = await pickInboxFiles()
      if (files) { const r = await addToInbox(files); setNote(r.added ? `${r.added} new item${r.added === 1 ? '' : 's'} to review below.` : 'Those files are already here.'); load() }
    } catch (e) { setErr(msg(e)) } finally { setBusy('') }
  }
  const pending = (items ?? []).filter(i => i.state === 'pending')
  const done = (items ?? []).filter(i => i.state !== 'pending')
  return (
    <div className="inboxpage wrap">
      <nav className="crumbs"><a href="#/stories">My stories</a> <span>›</span> <span>Inbox</span></nav>
      <h1 className="ptitle2">Inbox</h1>
      <p className="muted small">Chapters played in your Story writing chat arrive in the private "00 Story Desk inbox" folder in My Stories on Drive. Bring them in here, check each one, then accept it into its story or skip it. Accepting keeps the chapter as it was under Versions.</p>
      <div className="row tight"><button className="btn primary" disabled={!!busy} onClick={check}>{busy ? 'Opening…' : 'Check the Drive inbox'}</button>{note && <span className="muted small">{note}</span>}</div>
      {err && <p className="error">{err}</p>}
      {!items ? <p className="muted">Loading…</p> : !pending.length && <p className="muted">Nothing waiting. New chapters show here after you check the Drive inbox.</p>}
      {pending.map(it => <InboxCard key={it.id} it={it} stories={stories} onDone={load} />)}
      {done.length > 0 && (
        <details className="planversions"><summary className="subh2">Done · {done.length}</summary>
          <ul className="hlist">{done.map(i => <li key={i.id}><span className="tiny muted">{fmtTime(i.doneAt ?? i.at)}</span><span>{i.state === 'accepted' ? i.doneNote : `Skipped: ${i.name}`}</span></li>)}</ul>
        </details>
      )}
    </div>
  )
}

function InboxCard({ it, stories, onDone }: { it: InboxItem; stories: Story[]; onDone: () => void }) {
  const { p, error } = parseInbox(it.raw)
  const [sid, setSid] = useState('')
  const [parts, setParts] = useState<Part[]>([])
  const [cid, setCid] = useState('')
  const [action, setAction] = useState<InboxAction>('add_scenes')
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(it.error ?? error ?? '')
  useEffect(() => { if (p && stories.length && !sid) setSid(matchStory(p, stories)?.id ?? '') }, [stories]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!sid) { setParts([]); return }
    listParts(sid).then(l => { setParts(l); const c = p && matchChapter(p, l); setCid(c?.id ?? ''); setAction(c ? (p?.action === 'replace_chapter' ? 'replace_chapter' : 'add_scenes') : 'new_chapter') }, e => setErr(msg(e)))
  }, [sid]) // eslint-disable-line react-hooks/exhaustive-deps
  const chapters = parts.filter(q => q.kind === 'chapter' && !q.archived).sort((a, b) => a.order - b.order)
  const scenes = p ? payloadScenes(p, p.chapter ?? it.name) : []
  const story = stories.find(s => s.id === sid)
  const accept = async () => {
    if (!story) return
    if (action === 'replace_chapter' && !confirm('Replace the whole chapter with this text? The chapter as it is now is kept under Versions.')) return
    setBusy(true); setErr('')
    try { await acceptInbox(it, story, action === 'new_chapter' ? '' : cid, action); onDone() } catch (e) { setErr(msg(e)) } finally { setBusy(false) }
  }
  return (
    <div className="card inboxcard">
      <div className="row between tight"><strong>{p?.chapter || it.name}</strong><span className="tiny muted">{fmtTime(it.at)}{p?.source ? ` · ${p.source}` : ''}</span></div>
      {p && <p className="muted small">{scenes.length} scene{scenes.length === 1 ? '' : 's'} · {scenesWords(scenes).toLocaleString()} words{p.issues?.length ? ` · ${p.issues.length} issue${p.issues.length === 1 ? '' : 's'}` : ''}{p.story && !story ? ` · for "${p.story}", not found: pick the story` : ''}</p>}
      {p && (
        <div className="row tight">
          <select value={sid} onChange={e => setSid(e.target.value)} aria-label="Story"><option value="">Pick the story</option>{stories.map(s => <option key={s.id} value={s.id}>{s.title}</option>)}</select>
          <select value={action === 'new_chapter' ? '' : cid} disabled={!sid} onChange={e => { setCid(e.target.value); setAction(e.target.value ? 'add_scenes' : 'new_chapter') }} aria-label="Chapter">
            <option value="">New chapter{p.chapter ? `: ${p.chapter}` : ''}</option>
            {chapters.map((c, i) => <option key={c.id} value={c.id}>{i + 1}. {c.title}</option>)}
          </select>
          {action !== 'new_chapter' && <select value={action} onChange={e => setAction(e.target.value as InboxAction)} aria-label="How"><option value="add_scenes">Add as new scenes</option><option value="replace_chapter">Replace the chapter</option></select>}
        </div>
      )}
      {p && <button className="btn ghost sm" onClick={() => setOpen(!open)}>{open ? 'Hide the text' : 'Read it first'}</button>}
      {open && <pre className="plain inboxtext">{scenesText(scenes)}</pre>}
      {err && <p className="error">{err}</p>}
      <div className="row tight">
        <button className="btn primary sm" disabled={busy || !p || !sid} onClick={accept}>{busy ? 'Saving…' : 'Accept into the story'}</button>
        <button className="btn ghost sm" disabled={busy} onClick={async () => { await skipInbox(it); onDone() }}>Skip</button>
      </div>
    </div>
  )
}
