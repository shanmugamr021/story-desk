// One story: its parts in a side list, and the part open to read, write, compare versions or restore one.
// Modelled on the story writing page of AI Director Studio (SceneCraft).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { go } from './App'
import {
  addPart, deletePart, deleteStory, getStory, KINDS, listParts, listVersions, PART_KINDS, reorder, savePart, saveStory, STATUSES, words,
  type Kind, type Part, type PartKind, type Story, type Version,
} from './data'
import { msg } from './Library'
import { diff, download, exportText, exportWord, fmtDate, fmtTime, isTamil, ONE, safeName } from './util'

type Tab = 'read' | 'write' | 'versions'

export function StoryPage({ id, partId }: { id: string; partId?: string }) {
  const [story, setStory] = useState<Story | null | undefined>(undefined)
  const [parts, setParts] = useState<Part[]>([])
  const [err, setErr] = useState('')
  const [details, setDetails] = useState(false)
  const load = useCallback(async () => {
    try { const [s, p] = await Promise.all([getStory(id), listParts(id)]); setStory(s); setParts(p) } catch (e) { setErr(msg(e)) }
  }, [id])
  useEffect(() => { setStory(undefined); load() }, [load])

  if (err) return <div className="wrap"><p className="error">{err}</p><a href="#/">Back to the library</a></div>
  if (story === undefined) return <div className="wrap"><p className="muted">Opening…</p></div>
  if (!story) return <div className="wrap"><p>This story isn't in your library.</p><a href="#/">Back to the library</a></div>
  const cur = parts.find(p => p.id === partId)
  return (
    <div className="story-page">
      <nav className="crumbs"><a href="#/">My stories</a> <span>›</span> <a href={`#/s/${encodeURIComponent(id)}`} lang={isTamil(story.title) ? 'ta' : undefined}>{story.title}</a>{cur && <> <span>›</span> <span>{cur.title}</span></>}</nav>
      <div className="split">
        <PartList story={story} parts={parts} cur={cur} onChange={load} />
        <section className="pane">
          {cur ? <PartView key={cur.id} story={story} part={cur} onSaved={load} />
            : <Overview story={story} parts={parts} details={details} setDetails={setDetails} onSaved={load} />}
        </section>
      </div>
    </div>
  )
}

/** Moving away with unsaved changes asks first. */
const dirtyRef = { current: false }
const leaveOk = () => !dirtyRef.current || confirm('Discard unsaved changes?')
addEventListener('beforeunload', e => { if (dirtyRef.current) e.preventDefault() })

function PartList({ story, parts, cur, onChange }: { story: Story; parts: Part[]; cur?: Part; onChange: () => void }) {
  const [adding, setAdding] = useState<PartKind | null>(null)
  const [title, setTitle] = useState('')
  const [busy, setBusy] = useState(false)
  const [open, setOpen] = useState(false)
  const add = async () => {
    if (!title.trim() || !adding || !leaveOk()) return
    setBusy(true)
    const p = await addPart(story.id, title.trim(), adding, parts.length)
    setBusy(false); setAdding(null); setTitle(''); dirtyRef.current = false
    await onChange(); go(story.id, p.id)
  }
  const move = async (d: -1 | 1) => {
    if (!cur) return
    const i = parts.findIndex(p => p.id === cur.id), j = i + d
    if (j < 0 || j >= parts.length) return
    const l = [...parts]; [l[i], l[j]] = [l[j], l[i]]
    await reorder(story.id, l); onChange()
  }
  return (
    <aside className={`parts ${open ? 'open' : ''}`}>
      <button className="parts-toggle btn" onClick={() => setOpen(!open)} aria-expanded={open}>{cur ? cur.title : 'Parts'} · {parts.length}</button>
      <div className="parts-body">
        <a className={`part-link ${!cur ? 'on' : ''}`} href={`#/s/${encodeURIComponent(story.id)}`} onClick={e => { if (!leaveOk()) e.preventDefault(); else dirtyRef.current = false; setOpen(false) }}>Overview</a>
        {PART_KINDS.map(k => {
          const l = parts.filter(p => p.kind === k.id)
          return l.length ? (
            <div key={k.id} className="group">
              <h4>{k.label} <span>{l.length}</span></h4>
              {l.map(p => (
                <a key={p.id} className={`part-link ${cur?.id === p.id ? 'on' : ''}`} href={`#/s/${encodeURIComponent(story.id)}/${encodeURIComponent(p.id)}`}
                  onClick={e => { if (!leaveOk()) e.preventDefault(); else dirtyRef.current = false; setOpen(false) }}>
                  <span lang={isTamil(p.title) ? 'ta' : undefined}>{p.title}</span><small>{p.words.toLocaleString()}</small>
                </a>
              ))}
            </div>
          ) : null
        })}
        {cur && <div className="row tight"><button className="btn sm" onClick={() => move(-1)} title="Move up">↑ Up</button><button className="btn sm" onClick={() => move(1)} title="Move down">↓ Down</button></div>}
        {adding ? (
          <div className="add">
            <input autoFocus placeholder={adding === 'chapter' ? 'Chapter title' : 'Title'} value={title} onChange={e => setTitle(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') add(); if (e.key === 'Escape') setAdding(null) }} />
            <select value={adding} onChange={e => setAdding(e.target.value as PartKind)} aria-label="Kind of part">{PART_KINDS.map(k => <option key={k.id} value={k.id}>{k.label.replace(/s$/, '').replace('Plans and note', 'Plan or note')}</option>)}</select>
            <div className="row tight"><button className="btn primary sm" disabled={!title.trim() || busy} onClick={add}>Add</button><button className="btn ghost sm" onClick={() => setAdding(null)}>Cancel</button></div>
          </div>
        ) : <button className="btn sm" onClick={() => setAdding('chapter')}>+ Add a chapter or part</button>}
      </div>
    </aside>
  )
}

function Overview({ story, parts, details, setDetails, onSaved }: { story: Story; parts: Part[]; details: boolean; setDetails: (b: boolean) => void; onSaved: () => void }) {
  const ta = isTamil(story.title)
  const exp = (how: 'txt' | 'doc') => {
    const name = safeName(story.title)
    if (how === 'txt') download(name + '.txt', exportText(story, parts), 'text/plain;charset=utf-8')
    else download(name + '.doc', exportWord(story, parts), 'application/msword')
  }
  const chapters = parts.filter(p => p.kind === 'chapter' || p.kind === 'draft')
  return (
    <div className="overview">
      <span className="tag">{ONE[story.kind]}</span>
      <h1 lang={ta ? 'ta' : undefined}>{story.title}</h1>
      {story.state && <p className="state">{story.state}</p>}
      {story.summary && <p className="sum big">{story.summary}</p>}
      <p className="meta">{[story.lang, story.status, `${parts.length} parts`, `${(story.words ?? 0).toLocaleString()} words`, `edited ${fmtDate(story.updatedAt)}`].filter(Boolean).join(' · ')}</p>
      {story.see && <p>This one lives inside another story: <a href={`#/s/${encodeURIComponent(story.see)}`}>open it</a>.</p>}
      <div className="row">
        {chapters[0] && <a className="btn primary" href={`#/s/${encodeURIComponent(story.id)}/${encodeURIComponent(chapters[0].id)}`}>Start reading</a>}
        <button className="btn" onClick={() => setDetails(!details)} aria-expanded={details}>Edit details</button>
        {parts.length > 0 && <><button className="btn" onClick={() => exp('doc')}>Word file</button><button className="btn" onClick={() => exp('txt')}>Text file</button></>}
        {story.folder && /^https:\/\/(drive|docs)\.google\.com\//.test(story.folder) && <a className="btn ghost" href={story.folder} target="_blank" rel="noopener noreferrer">Drive backup</a>}
      </div>
      {details && <Details story={story} onSaved={() => { setDetails(false); onSaved() }} />}
      {parts.length > 0 && (
        <table className="ptable">
          <thead><tr><th>Part</th><th>Kind</th><th>Words</th><th>Edited</th></tr></thead>
          <tbody>{parts.map(p => (
            <tr key={p.id}><td><a href={`#/s/${encodeURIComponent(story.id)}/${encodeURIComponent(p.id)}`} lang={isTamil(p.title) ? 'ta' : undefined}>{p.title}</a></td><td>{PART_KINDS.find(k => k.id === p.kind)?.label}</td><td>{p.words.toLocaleString()}</td><td>{fmtDate(p.updatedAt)}</td></tr>
          ))}</tbody>
        </table>
      )}
      {!parts.length && <p className="muted">No parts yet. Use “Add a chapter or part” to start writing.</p>}
    </div>
  )
}

function Details({ story, onSaved }: { story: Story; onSaved: () => void }) {
  const [f, setF] = useState(story)
  const [busy, setBusy] = useState(false)
  const set = <K extends keyof Story>(k: K) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value })
  const save = async () => { setBusy(true); await saveStory(f); setBusy(false); onSaved() }
  const del = async () => {
    if (prompt(`This deletes "${story.title}" and every part and version of it from Story Desk. Your Drive backup stays. Type DELETE to go on.`) !== 'DELETE') return
    await deleteStory(story.id); go()
  }
  return (
    <div className="panel">
      <label>Title<input value={f.title} onChange={set('title')} /></label>
      <div className="two">
        <label>Kind<select value={f.kind} onChange={e => setF({ ...f, kind: e.target.value as Kind })}>{KINDS.map(k => <option key={k.id} value={k.id}>{ONE[k.id]}</option>)}</select></label>
        <label>Status<select value={f.status} onChange={set('status')}>{STATUSES.map(s => <option key={s}>{s}</option>)}</select></label>
      </div>
      <label>Where it stands<input value={f.state ?? ''} onChange={set('state')} /></label>
      <label>Language<input value={f.lang ?? ''} onChange={set('lang')} /></label>
      <label>Summary<textarea rows={5} value={f.summary ?? ''} onChange={set('summary')} /></label>
      <div className="row"><button className="btn primary" disabled={!f.title.trim() || busy} onClick={save}>Save details</button><button className="btn danger" onClick={del}>Delete story</button></div>
    </div>
  )
}

function PartView({ story, part, onSaved }: { story: Story; part: Part; onSaved: () => void }) {
  const [tab, setTab] = useState<Tab>(part.kind === 'chat' ? 'read' : part.text ? 'read' : 'write')
  const [title, setTitle] = useState(part.title)
  const [text, setText] = useState(part.text)
  const [saved, setSaved] = useState(part)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [focus, setFocus] = useState(false)
  const [plain, setPlain] = useState(false)
  const dirty = title !== saved.title || text !== saved.text
  useEffect(() => { dirtyRef.current = dirty }, [dirty])
  useEffect(() => () => { dirtyRef.current = false }, [])
  const ta = isTamil(text.slice(0, 2000)) || isTamil(title)
  const save = useCallback(async () => {
    if (!dirty || !title.trim() || busy) return
    setBusy(true); setErr('')
    const next = { ...saved, title: title.trim(), text, updatedAt: Date.now() }
    try { await savePart(story.id, next, saved); setSaved({ ...next, words: words(text) }); setTitle(next.title); onSaved() } catch (e) { setErr(msg(e)) }
    setBusy(false)
  }, [dirty, title, text, saved, busy, story.id, onSaved])
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); save() }
      if (e.key === 'Escape' && focus) setFocus(false)
    }
    addEventListener('keydown', k); return () => removeEventListener('keydown', k)
  }, [save, focus])
  const del = async () => {
    if (!confirm(`Delete "${saved.title}" and its versions from Story Desk? Your Drive backup stays.`)) return
    dirtyRef.current = false
    await deletePart(story.id, part.id); onSaved(); go(story.id)
  }
  return (
    <div className={`partview ${focus ? 'focus' : ''}`}>
      {!focus && (
        <div className="tabs" role="tablist">
          {(['read', 'write', 'versions'] as Tab[]).map(t => <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>{t === 'read' ? 'Read' : t === 'write' ? 'Write' : 'Versions'}</button>)}
          <span className="grow" />
          <span className={`savestate ${dirty ? 'dirty' : ''}`}>{dirty ? 'Unsaved changes' : `Saved ${fmtTime(saved.updatedAt)}`}</span>
        </div>
      )}
      {tab === 'read' && !focus && (
        <article className={`reader ${ta ? 'ta' : ''}`} lang={ta ? 'ta' : undefined}>
          <h1>{title}</h1>
          <p className="meta">{words(text).toLocaleString()} words · <button className="link" onClick={() => setPlain(!plain)}>{plain ? 'Show formatted' : 'Show plain text'}</button></p>
          {plain ? <pre className="plain">{text}</pre> : <Prose text={text} />}
          {!text && <p className="muted">Nothing written here yet. Open Write to start.</p>}
        </article>
      )}
      {(tab === 'write' || focus) && (
        <div className="writer">
          <input className="ptitle" value={title} onChange={e => setTitle(e.target.value)} aria-label="Title" lang={ta ? 'ta' : undefined} />
          <AutoText value={text} onChange={setText} ta={ta} />
          <div className="bar">
            <span>{words(text).toLocaleString()} words</span>
            <span className={`savestate ${dirty ? 'dirty' : ''}`}>{dirty ? 'Unsaved changes' : 'Saved'}</span>
            <span className="grow" />
            <button className="btn" onClick={() => setFocus(!focus)}>{focus ? 'Leave focus' : 'Focus mode'}</button>
            {dirty && <button className="btn ghost" onClick={() => { setTitle(saved.title); setText(saved.text) }}>Undo changes</button>}
            <button className="btn primary" disabled={!dirty || !title.trim() || busy} onClick={save}>{busy ? 'Saving…' : 'Save'}</button>
          </div>
          {err && <p className="error">{err}</p>}
          {!focus && <p className="muted small">Each save keeps the text it replaces under Versions. Ctrl+S saves; Escape leaves focus mode.</p>}
        </div>
      )}
      {tab === 'versions' && !focus && <Versions story={story} part={saved} current={text} onRestore={async v => {
        if (dirty && !confirm('You have unsaved changes. Restoring replaces them. Go on?')) return
        if (!confirm(`Restore the version from ${fmtTime(v.savedAt)}? The text you have now is kept as a version too.`)) return
        const next = { ...saved, title: v.title, text: v.text, updatedAt: Date.now() }
        await savePart(story.id, next, { ...saved, text: saved.text })
        setSaved({ ...next, words: words(v.text) }); setTitle(v.title); setText(v.text); setTab('read'); onSaved()
      }} />}
      {!focus && <div className="row end"><button className="btn danger sm" onClick={del}>Delete this part</button></div>}
    </div>
  )
}

/** Text with markdown-style headings, bold and italics shown as such; everything else as written. */
function Prose({ text }: { text: string }) {
  const blocks = useMemo(() => text.split(/\n{2,}/).slice(0, 4000), [text])
  return <div className="prose">{blocks.map((b, i) => {
    const h = b.match(/^(#{1,4})\s+(.*)$/s)
    if (h) return h[1].length <= 2 ? <h2 key={i}>{inline(h[2])}</h2> : <h3 key={i}>{inline(h[2])}</h3>
    if (/^-{3,}$/.test(b.trim())) return <hr key={i} />
    return <p key={i}>{b.split('\n').map((l, j) => <span key={j}>{j > 0 && <br />}{inline(l)}</span>)}</p>
  })}</div>
}
function inline(s: string) {
  const out: React.ReactNode[] = []
  const re = /(\*\*[^*]+\*\*|\*[^*\s][^*]*\*|_[^_\s][^_]*_)/g
  let last = 0, m: RegExpExecArray | null, k = 0
  while ((m = re.exec(s))) {
    if (m.index > last) out.push(s.slice(last, m.index))
    const t = m[0]
    out.push(t.startsWith('**') ? <strong key={k++}>{t.slice(2, -2)}</strong> : <em key={k++}>{t.slice(1, -1)}</em>)
    last = m.index + t.length
  }
  if (last < s.length) out.push(s.slice(last))
  return out
}

function AutoText({ value, onChange, ta }: { value: string; onChange: (s: string) => void; ta: boolean }) {
  const ref = useRef<HTMLTextAreaElement>(null)
  useEffect(() => { const t = ref.current; if (t) { t.style.height = 'auto'; t.style.height = Math.max(320, t.scrollHeight + 4) + 'px' } }, [value])
  return <textarea ref={ref} className={`body ${ta ? 'ta' : ''}`} lang={ta ? 'ta' : undefined} value={value} onChange={e => onChange(e.target.value)} spellCheck aria-label="Text" />
}

function Versions({ story, part, current, onRestore }: { story: Story; part: Part; current: string; onRestore: (v: Version) => void }) {
  const [list, setList] = useState<Version[] | null>(null)
  const [sel, setSel] = useState<Version | null>(null)
  const [cmp, setCmp] = useState(false)
  useEffect(() => { listVersions(story.id, part.id).then(setList, () => setList([])) }, [story.id, part.id, part.updatedAt])
  if (!list) return <p className="muted">Loading versions…</p>
  if (!list.length) return <p className="muted">No earlier versions yet. Each time you save, the text it replaces is kept here.</p>
  const d = sel && cmp ? diff(sel.text, current) : null
  return (
    <div className="versions">
      <ul className="vlist">{list.map(v => (
        <li key={v.id}><button className={sel?.id === v.id ? 'on' : ''} onClick={() => { setSel(v); setCmp(false) }}>{fmtTime(v.savedAt)}<small>{v.words.toLocaleString()} words</small></button></li>
      ))}</ul>
      {sel && (
        <div className="vview">
          <div className="row">
            <button className="btn" onClick={() => setCmp(!cmp)}>{cmp ? 'Show this version' : 'Compare with now'}</button>
            <button className="btn" onClick={() => navigator.clipboard?.writeText(sel.text)}>Copy this version</button>
            <button className="btn primary" onClick={() => onRestore(sel)}>Restore this version</button>
          </div>
          {d ? <pre className="diff">{d.map((l, i) => <div key={i} className={l.t}>{l.t === 'add' ? '+ ' : l.t === 'del' ? '− ' : '  '}{l.s}</div>)}</pre>
            : <pre className="plain" lang={isTamil(sel.text.slice(0, 2000)) ? 'ta' : undefined}>{sel.text}</pre>}
          {d && <p className="muted small">Lines marked − are only in this version; lines marked + are only in the text you have now.</p>}
        </div>
      )}
    </div>
  )
}
