// One story: its manuscript (chapters with scenes), any other working parts, and an archive for old drafts and chats.
// Modelled on the story writing page of AI Director Studio (SceneCraft).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { go } from './App'
import { ChapterView, dirtyRef, leaveOk, scenesOf } from './Chapter'
import { StoryAssistant } from './Assistant'
import { CatchUpCard, CharactersPage, CheckCard, HistoryView, IssuesView, PlanView } from './Extras'
import { WorldsPage } from './WorldsPage'
import { ContinuityView, TimelineView } from './Tools'
import {
  addPart, deletePart, deleteStory, getStory, KINDS, logChange, listParts, listVersions, PART_KINDS, partText, reorder, savePart, saveStory, setArchived, STATUSES, words,
  type Kind, type Part, type Story, type Version,
} from './data'
import { msg } from './Library'
import { emptyScene, textToScenes } from './scenes'
import { diff, download, exportText, exportWord, fmtDate, fmtTime, isTamil, ONE, safeName } from './util'
import { Menu } from './Menu'
import { useDrawerClose } from './Drawer'
import { StoryOptions } from './StoryTools'

type Tab = 'read' | 'write' | 'versions'
const enc = encodeURIComponent
const link = (s: string, p?: string, sc?: string) => `#/s/${enc(s)}${p ? '/' + enc(p) : ''}${sc ? '/' + enc(sc) : ''}`
const kindLabel = (k: string) => PART_KINDS.find(x => x.id === k)?.label.replace(/s$/, '').replace('Plans and note', 'Plan or note') ?? k

export function StoryPage({ id, partId, sceneId }: { id: string; partId?: string; sceneId?: string }) {
  const [story, setStory] = useState<Story | null | undefined>(undefined)
  const [parts, setParts] = useState<Part[]>([])
  const [err, setErr] = useState('')
  const [details, setDetails] = useState(false)
  const load = useCallback(async () => {
    try { const [s, p] = await Promise.all([getStory(id), listParts(id)]); setStory(s); setParts(p) } catch (e) { setErr(msg(e)) }
  }, [id])
  useEffect(() => { setStory(undefined); load() }, [load])
  // Remember where you were, for Home's "Pick up where you left off".
  useEffect(() => {
    const p = parts.find(x => x.id === partId)
    if (!story || !p) return
    try { localStorage.setItem('sd-last', JSON.stringify({ sid: story.id, story: story.title, pid: p.id, part: p.title, at: Date.now() })) } catch { /* private mode */ }
  }, [story, parts, partId])
  const [hideList, setHideList] = useState(() => { try { return !!localStorage.getItem('sd-hide-list') } catch { return false } })
  // On a phone the assistant covers the page, so it starts closed there.
  const [ai, setAi] = useState(() => { try { return innerWidth > 820 && !!localStorage.getItem('sd-ai-open') } catch { return false } })
  const toggleAi = (v: boolean) => { setAi(v); try { localStorage.setItem('sd-ai-open', v ? '1' : '') } catch { /* private mode */ } }
  useEffect(() => { const f = () => toggleAi(true); addEventListener('sd-ask', f); addEventListener('sd-open-ai', f); return () => { removeEventListener('sd-ask', f); removeEventListener('sd-open-ai', f) } }, [])

  if (err) return <div className="wrap"><p className="error">{err}</p><a href="#/stories">Back to the library</a></div>
  if (story === undefined) return <div className="wrap"><p className="muted">Opening…</p></div>
  if (!story) return <div className="wrap"><p>This story isn't in your library.</p><a href="#/stories">Back to the library</a></div>
  const cur = parts.find(p => p.id === partId)
  const special = partId && ['_plan', '_issues', '_fix', '_history', '_characters', '_world', '_continuity', '_timeline'].includes(partId) ? partId : undefined
  return (
    <div className="story-page">
      <nav className="crumbs">
        <button className="btn sidetoggle" title={hideList ? 'Show the chapter list' : 'Hide the chapter list'} aria-label={hideList ? 'Show the chapter list' : 'Hide the chapter list'} onClick={() => { const v = !hideList; setHideList(v); try { localStorage.setItem('sd-hide-list', v ? '1' : '') } catch { /* private mode */ } }}>{hideList ? '›' : '‹'}</button><a href="#/stories">My stories</a> <span>›</span> <a href={link(id)} lang={isTamil(story.title) ? 'ta' : undefined}>{story.title}</a>{cur && <> <span>›</span> <span>{cur.title}</span></>}{special && <> <span>›</span> <span>{special === '_plan' ? 'Story plan' : special === '_history' ? 'History' : special === '_characters' ? 'Characters' : special === '_world' ? 'World' : special === '_continuity' ? 'Continuity' : special === '_timeline' ? 'Timeline' : special === '_fix' ? 'Fix issues' : 'Issues and to-do'}</span></>}
        <span className="grow" />{!ai && <button className="btn sm aibtn" onClick={() => toggleAi(true)}>✦ Story Assistant</button>}</nav>
      <div className={`split ${hideList ? 'nolist' : ''}`}>
        <PartList story={story} parts={parts} cur={cur} special={special} sceneId={sceneId} onChange={load} />
        <section className="pane">
          {special === '_plan' ? <PlanView story={story} parts={parts} /> : special === '_issues' || special === '_fix' ? <IssuesView key={special} story={story} parts={parts} fix={special === '_fix'} /> : special === '_history' ? <HistoryView story={story} parts={parts} /> : special === '_characters' ? <CharactersPage key={story.id} storyId={story.id} embedded /> : special === '_world' ? <WorldsPage key={story.id} storyId={story.id} embedded /> : special === '_continuity' ? <ContinuityView story={story} parts={parts} /> : special === '_timeline' ? <TimelineView story={story} parts={parts} /> : cur
            ? cur.kind === 'chapter'
              ? <ChapterView key={cur.id + ':' + cur.updatedAt} story={story} part={cur} sceneId={sceneId} onSaved={load} />
              : <PartView key={cur.id} story={story} part={cur} onSaved={load} />
            : <Overview story={story} parts={parts} details={details} setDetails={setDetails} onSaved={load} />}
        </section>
      </div>
      {ai ? <StoryAssistant story={story} parts={parts} cur={cur} onChanged={load} onClose={() => toggleAi(false)} />
        : <button className="ai-launch" title="Open the Story Assistant" aria-label="Open the Story Assistant" onClick={() => toggleAi(true)}>✦</button>}
    </div>
  )
}

addEventListener('beforeunload', e => { if (dirtyRef.current) e.preventDefault() })
const guard = (e: { preventDefault: () => void }) => { if (!leaveOk()) e.preventDefault(); else dirtyRef.current = false }

function PartList({ story, parts, cur, special, sceneId, onChange }: { story: Story; parts: Part[]; cur?: Part; special?: string; sceneId?: string; onChange: () => void }) {
  const [busy, setBusy] = useState(false)
  const [open, setOpen] = useState(false)
  const body = useRef<HTMLDivElement>(null)
  const phone = useMemo(() => matchMedia('(max-width: 820px)'), [])
  useDrawerClose(open && phone.matches, () => setOpen(false), body)
  const [otherOpen, setOtherOpen] = useState(false)
  const [arch, setArch] = useState(!!cur?.archived)
  const chapters = parts.filter(p => !p.archived && p.kind === 'chapter')
  const others = parts.filter(p => !p.archived && p.kind !== 'chapter')
  const archived = parts.filter(p => p.archived)
  const add = async () => {
    if (!leaveOk()) return
    const name = prompt('Chapter title', `Chapter ${chapters.length + 1}`); if (!name?.trim()) return
    setBusy(true)
    const p = await addPart(story.id, name.trim(), 'chapter', parts.length, [emptyScene('Scene 1')])
    setBusy(false); dirtyRef.current = false
    await onChange(); go(story.id, p.id)
  }
  const move = async (d: -1 | 1) => {
    if (!cur) return
    const l = [...parts], i = l.findIndex(p => p.id === cur.id)
    const peers = l.filter(p => !!p.archived === !!cur.archived && (p.kind === 'chapter') === (cur.kind === 'chapter'))
    const k = peers.findIndex(p => p.id === cur.id), other = peers[k + d]
    if (!other) return
    const j = l.findIndex(p => p.id === other.id); [l[i], l[j]] = [l[j], l[i]]
    await reorder(story.id, l); onChange()
  }
  const item = (p: Part) => (
    <div key={p.id}>
      <a className={`part-link ${cur?.id === p.id && !sceneId ? 'on' : ''}`} href={link(story.id, p.id)} onClick={e => { guard(e); setOpen(false) }}>
        <span lang={isTamil(p.title) ? 'ta' : undefined}>{p.title}</span><small>{p.words.toLocaleString()}</small>
      </a>
      {p.kind === 'chapter' && !p.archived && (cur?.id === p.id || chapters.length <= 3) && (
        <div className="scene-links">
          {scenesOf(p).map(s => <a key={s.id} className={`scene-link ${sceneId === s.id ? 'on' : ''}`} href={link(story.id, p.id, s.id)} onClick={e => { if (cur?.id !== p.id) guard(e); setOpen(false) }} lang={isTamil(s.title) ? 'ta' : undefined}>{s.title}</a>)}
        </div>
      )}
    </div>
  )
  return (
    <aside className={`parts ${open ? 'open' : ''}`} onMouseDown={e => { if (open && e.target === e.currentTarget) setOpen(false) }}>
      <button className="parts-toggle btn" onClick={() => setOpen(!open)} aria-expanded={open}><span aria-hidden>☰</span> <span className="pt-label">{cur ? cur.title : special ? 'Story menu' : 'Overview'}</span> <span className="muted">· {chapters.length} chapters</span></button>
      <div className="parts-body" ref={body}>
        <div className="drawer-head parts-head"><strong lang={isTamil(story.title) ? 'ta' : undefined}>{story.title}</strong><button className="icon" onClick={() => setOpen(false)} aria-label="Close the story menu">✕</button></div>
        <a className={`part-link ${!cur && !special ? 'on' : ''}`} href={link(story.id)} onClick={e => { guard(e); setOpen(false) }}>Overview</a>
        <a className={`part-link ${special === '_plan' ? 'on' : ''}`} href={link(story.id, '_plan')} onClick={e => { guard(e); setOpen(false) }}>Story plan</a>
        <a className={`part-link ${special === '_issues' || special === '_fix' ? 'on' : ''}`} href={link(story.id, '_issues')} onClick={e => { guard(e); setOpen(false) }}>Issues and to-do</a>
        <a className={`part-link ${special === '_history' ? 'on' : ''}`} href={link(story.id, '_history')} onClick={e => { guard(e); setOpen(false) }}>History</a>
        <a className={`part-link ${special === '_characters' ? 'on' : ''}`} href={link(story.id, '_characters')} onClick={e => { guard(e); setOpen(false) }}>Characters</a>
        <a className={`part-link ${special === '_world' ? 'on' : ''}`} href={link(story.id, '_world')} onClick={e => { guard(e); setOpen(false) }}>World</a>
        <a className={`part-link ${special === '_continuity' ? 'on' : ''}`} href={link(story.id, '_continuity')} onClick={e => { guard(e); setOpen(false) }}>Continuity</a>
        <a className={`part-link ${special === '_timeline' ? 'on' : ''}`} href={link(story.id, '_timeline')} onClick={e => { guard(e); setOpen(false) }}>Timeline</a>
        <div className="group">
          <h4>Manuscript <span>{chapters.length}</span></h4>
          {chapters.map(item)}
          {!chapters.length && <p className="muted tiny pad">No chapters yet.</p>}
        </div>
        {others.length > 0 && (
          <div className="group">
            <button className="arch-toggle" onClick={() => setOtherOpen(!otherOpen)} aria-expanded={otherOpen || others.some(p => p.id === cur?.id)}>{otherOpen || others.some(p => p.id === cur?.id) ? '▾' : '▸'} Other parts <span>{others.length}</span></button>
            {(otherOpen || others.some(p => p.id === cur?.id)) && others.map(item)}
          </div>
        )}
        {cur && <div className="row tight"><button className="btn sm" onClick={() => move(-1)} title="Move up">↑ Up</button><button className="btn sm" onClick={() => move(1)} title="Move down">↓ Down</button></div>}
        <button className="btn sm" disabled={busy} onClick={add}>+ Add a chapter</button>
        {archived.length > 0 && (
          <div className="group archive">
            <button className="arch-toggle" onClick={() => setArch(!arch)} aria-expanded={arch}>{arch ? '▾' : '▸'} Archive <span>{archived.length}</span></button>
            {arch && archived.map(item)}
          </div>
        )}
      </div>
    </aside>
  )
}

function Overview({ story, parts, details, setDetails, onSaved }: { story: Story; parts: Part[]; details: boolean; setDetails: (b: boolean) => void; onSaved: () => void }) {
  const ta = isTamil(story.title)
  const live = parts.filter(p => !p.archived)
  const chapters = live.filter(p => p.kind === 'chapter')
  const nArch = parts.length - live.length
  const exp = (how: 'txt' | 'doc') => {
    const name = safeName(story.title)
    const body = live.map(p => ({ ...p, text: partText(p.kind === 'chapter' ? { ...p, scenes: scenesOf(p) } : p) }))
    if (how === 'txt') download(name + '.txt', exportText(story, body), 'text/plain;charset=utf-8')
    else download(name + '.doc', exportWord(story, body), 'application/msword')
  }
  const first = chapters[0] ?? live[0]
  return (
    <div className="overview">
      <span className="eyebrow">{ONE[story.kind]}</span>
      <h1 lang={ta ? 'ta' : undefined}>{story.title}</h1>
      {story.state && <p className="state">{story.state}</p>}
      {story.summary && <p className="sum big">{story.summary}</p>}
      <p className="meta">{[story.lang, story.status, `${chapters.length} chapters`, `${(story.words ?? 0).toLocaleString()} words`, nArch ? `${nArch} in archive` : '', `edited ${fmtDate(story.updatedAt)}`].filter(Boolean).join(' · ')}</p>
      {story.see && <p>This one lives inside another story: <a href={link(story.see)}>open it</a>.</p>}
      <div className="row actions1">
        {first && <a className="btn primary" href={link(story.id, first.id)}>{chapters.length ? 'Open the manuscript' : 'Open'}</a>}
        <button className="btn" onClick={() => setDetails(!details)} aria-expanded={details}>Edit details</button>
        {(live.length > 0 || story.folder) && <Menu label="Download">
          {live.length > 0 && <><button onClick={() => exp('doc')}>Word file</button><button onClick={() => exp('txt')}>Text file</button></>}
          {story.folder && /^https:\/\/(drive|docs)\.google\.com\//.test(story.folder) && <a href={story.folder} target="_blank" rel="noopener noreferrer">Drive backup ↗</a>}
        </Menu>}
        <StoryOptions story={story} parts={parts} onDone={onSaved} />
      </div>
      <CatchUpCard story={story} parts={parts} />
      <CheckCard story={story} />
      {details && <Details story={story} onSaved={() => { setDetails(false); onSaved() }} />}
      {live.length > 0 && (
        <table className="ptable">
          <thead><tr><th>Part</th><th>Kind</th><th>Words</th><th>Edited</th></tr></thead>
          <tbody>{live.map(p => (
            <tr key={p.id}><td><a href={link(story.id, p.id)} lang={isTamil(p.title) ? 'ta' : undefined}>{p.title}</a>{p.kind === 'chapter' && <span className="muted small"> · {scenesOf(p).length} scenes</span>}</td><td>{p.kind === 'chapter' ? 'Chapter' : kindLabel(p.kind)}</td><td>{p.words.toLocaleString()}</td><td>{fmtDate(p.updatedAt)}</td></tr>
          ))}</tbody>
        </table>
      )}
      {!live.length && <p className="muted">No chapters yet. Use “Add a chapter” to start writing{nArch ? ', or open something from the archive' : ''}.</p>}
    </div>
  )
}

function Details({ story, onSaved }: { story: Story; onSaved: () => void }) {
  const [f, setF] = useState(story)
  const [busy, setBusy] = useState(false)
  const set = <K extends keyof Story>(k: K) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value })
  const save = async () => {
    setBusy(true); await saveStory(f)
    const changed = (['title', 'summary', 'kind', 'status', 'state', 'lang'] as const).filter(k => (f as any)[k] !== (story as any)[k])
    if (changed.length) await logChange(story.id, `Edited the story details: ${changed.join(', ')}`)
    setBusy(false); onSaved()
  }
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
  const toChapter = async () => {
    if (!leaveOk() || !confirm(`Turn "${saved.title}" into a chapter? Its text is split into scenes and paragraphs, and the text as it is now stays under Versions.`)) return
    dirtyRef.current = false
    await savePart(story.id, { ...saved, kind: 'chapter', scenes: textToScenes(saved.text, saved.title), updatedAt: Date.now() }, saved, 'Turned into a chapter')
    onSaved()
  }
  const del = async () => {
    if (!confirm(`Delete "${saved.title}" and its versions from Story Desk for good? This can't be undone here. Your Drive backup stays.`)) return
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
        await savePart(story.id, next, { ...saved, text: saved.text }, `Restored the version from ${fmtTime(v.savedAt)}`)
        setSaved({ ...next, words: words(v.text) }); setTitle(v.title); setText(v.text); setTab('read'); onSaved()
      }} />}
      {!focus && (
        <div className="row end">
          {saved.archived ? <>
            <button className="btn sm" onClick={async () => { await setArchived(story.id, part.id, false); onSaved() }}>Restore from archive</button>
            <button className="btn danger sm" onClick={del}>Delete for good</button>
          </> : <>
            <button className="btn sm" title="Turn this text into a chapter with scenes and English | Tamil paragraphs" onClick={toChapter}>Use as a chapter</button>
            <button className="btn ghost sm" onClick={async () => { if (!leaveOk()) return; dirtyRef.current = false; await setArchived(story.id, part.id, true); onSaved(); go(story.id) }}>Move to archive</button>
          </>}
        </div>
      )}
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
    const lines = b.split('\n').filter(l => l.trim())
    if (lines.length > 1 && lines.every(l => l.trim().startsWith('|'))) {
      const rows = lines.filter(l => !/^\|[\s:|-]+\|?$/.test(l.trim())).map(l => l.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim()))
      return <div key={i} className="tablewrap"><table className="ptable md"><thead><tr>{rows[0].map((c, j) => <th key={j}>{inline(c)}</th>)}</tr></thead><tbody>{rows.slice(1).map((r, k) => <tr key={k}>{r.map((c, j) => <td key={j}>{inline(c)}</td>)}</tr>)}</tbody></table></div>
    }
    if (lines.length && lines.every(l => /^\s*[-*]\s+/.test(l))) return <ul key={i}>{lines.map((l, j) => <li key={j}>{inline(l.replace(/^\s*[-*]\s+/, ''))}</li>)}</ul>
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
        <li key={v.id}><button className={sel?.id === v.id ? 'on' : ''} onClick={() => { setSel(v); setCmp(false) }}>{fmtTime(v.savedAt)}<small>{v.words.toLocaleString()} words{v.note ? ` · ${v.note}` : ''}</small></button></li>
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
