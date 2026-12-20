// Home: what you are working on right now. Your own to-dos, the open issues and pending sync items across stories,
// where you left off, your writing pace and an estimate for the chapter in hand, and the books you are reading.
import { addDoc, collection, deleteDoc, doc, getDocs, setDoc } from 'firebase/firestore'
import { useEffect, useMemo, useState } from 'react'
import { askClaude, claudeLinked } from './claudeLink'
import { getDb, getPace, listParts, listStories, type Part, type Story } from './data'
import { msg } from './Library'
import { scenesOf } from './Chapter'
import { scenesText } from './scenes'
import { getCheck, listBooks, listIssues, saveBook, type Book, type Issue } from './studio'
import { listProjects, progressOf, saveProject, ymOf, type Project } from './projects'
import { DEFAULT_FOCUS, focusStoryIds, focusTasks, getFocus, getToday, goodProgress, progressTasks, projectFor, refTitle, sameRef, saveFocus, saveToday, todayKey, type Focus, type FocusRef, type Task, type Today } from './today'
import { askInChat } from './askBus'
import { PlayCard } from './Play'
import { fmtTime, isTamil } from './util'
import { Menu } from './Menu'

interface Todo { id: string; text: string; done?: boolean; at: number; doneAt?: number }
const D = () => { const d = getDb(); if (!d) throw new Error('Not connected'); return d }
const todos = () => collection(D(), 'todos')
const enc = encodeURIComponent
const ACTIVE = ['drafting', 'revising']
const WRITING = ['novel', 'short']
const DAY = 86400000

/** Words a day over the last 14 days with writing, from the daily totals Story Desk keeps. */
function paceOf(days: Record<string, number>): { perDay: number; daysWithData: number } {
  const ks = Object.keys(days).sort(); if (ks.length < 2) return { perDay: 0, daysWithData: ks.length }
  const from = ks.filter(k => Date.parse(k) >= Date.now() - 14 * DAY)
  const first = from[0] ?? ks[ks.length - 2], last = ks[ks.length - 1]
  const span = Math.max(1, (Date.parse(last) - Date.parse(first)) / DAY)
  return { perDay: Math.max(0, (days[last] - days[first]) / span), daysWithData: ks.length }
}

export function Home() {
  const [list, setList] = useState<Todo[] | null>(null)
  const [text, setText] = useState('')
  const [stories, setStories] = useState<Story[]>([])
  const [projects, setProjects] = useState<Project[]>([])
  const [partsBy, setPartsBy] = useState<Record<string, Part[]>>({})
  const [issuesBy, setIssuesBy] = useState<Record<string, Issue[]>>({})
  const [pendingBy, setPendingBy] = useState<Record<string, number>>({})
  const [books, setBooks] = useState<Book[]>([])
  const [err, setErr] = useState('')
  const [edit, setEdit] = useState<Project | null>(null)
  const [focus, setFocus] = useState<Focus | null>(null)
  const last = useMemo(() => { try { return JSON.parse(localStorage.getItem('sd-last') || 'null') as { sid: string; story: string; pid: string; part: string; at: number } | null } catch { return null } }, [])
  const loadTodos = () => getDocs(todos()).then(s => setList(s.docs.map(d => ({ ...(d.data() as Omit<Todo, 'id'>), id: d.id })).sort((a, b) => Number(!!a.done) - Number(!!b.done) || b.at - a.at)), e => setErr(msg(e)))
  const loadAll = async () => {
    try {
      const [ss, ps, fc] = await Promise.all([listStories(), listProjects(), getFocus().catch(() => DEFAULT_FOCUS)])
      setStories(ss); setProjects(ps); setFocus(fc)
      const ids = [...new Set([...focusStoryIds(fc.current, ps), ...ps.flatMap(p => p.storyIds), ...ss.filter(s => (WRITING.includes(s.kind) && ACTIVE.includes(s.status)) || goodProgress(s)).map(s => s.id)])].filter(id => ss.some(s => s.id === id))
      const rows = await Promise.all(ids.map(async id => [id, ...(await Promise.all([listParts(id).catch(() => []), listIssues(id).catch(() => []), getCheck(id).catch(() => null)]))] as const))
      setPartsBy(Object.fromEntries(rows.map(r => [r[0], r[1]])))
      setIssuesBy(Object.fromEntries(rows.map(r => [r[0], r[2]])))
      setPendingBy(Object.fromEntries(rows.map(r => [r[0], r[3]?.items.filter(i => i.state === 'pending').length ?? 0])))
    } catch (e) { setErr(msg(e)) }
  }
  useEffect(() => { loadTodos(); loadAll(); listBooks().then(l => setBooks(l.filter(b => b.status === 'reading')), () => {}) }, [])
  const add = async () => { const t = text.trim(); if (!t) return; setText(''); await addDoc(todos(), { text: t, at: Date.now() }); loadTodos() }
  const tick = async (t: Todo) => { await setDoc(doc(todos(), t.id), { done: !t.done, doneAt: t.done ? null : Date.now() }, { merge: true }); loadTodos() }
  const del = async (t: Todo) => { await deleteDoc(doc(todos(), t.id)); loadTodos() }
  const hour = new Date().getHours()
  const fIds = focusStoryIds(focus?.current, projects)
  const fromFocus = useMemo(() => {
    if (!fIds.length || (last && fIds.includes(last.sid))) return null
    const sid = fIds.find(id => (partsBy[id] ?? []).length) ?? fIds[0], st = stories.find(x => x.id === sid)
    const p = (partsBy[sid] ?? []).filter(x => !x.archived).sort((a, b) => Number(b.kind === 'chapter') - Number(a.kind === 'chapter') || (b.updatedAt ?? 0) - (a.updatedAt ?? 0))[0]
    return st && p ? { sid, story: st.title, pid: p.id, part: p.title, at: p.updatedAt } : null
  }, [fIds.join(), last, partsBy, stories])
  const pick = fromFocus ?? last
  const lastStory = stories.find(s => s.id === pick?.sid)
  const isFocus = (p: Project) => !!focus?.current && (sameRef(focus.current, { kind: 'project', id: p.id }) || p.storyIds.some(id => fIds.includes(id)))
  const changeFocus = async (f: Focus) => { setFocus(f); await saveFocus(f).catch(e => setErr(msg(e))); loadAll() }
  const inProjects = new Set(projects.flatMap(p => p.storyIds))
  const writing = stories.filter(s => WRITING.includes(s.kind) && ACTIVE.includes(s.status) && !inProjects.has(s.id)).sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))
  const fromStories = Object.keys(issuesBy).map(id => ({ s: stories.find(x => x.id === id), open: (issuesBy[id] ?? []).filter(i => i.status === 'open').length, pending: pendingBy[id] ?? 0 })).filter(x => x.s && (x.open || x.pending))
  return (
    <div className="home wrap">
      <header className="homehead">
        <div><span className="eyebrow">{new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}</span>
          <h1 className="ptitle2">{hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'}, Shan</h1></div>
      </header>
      {err && <p className="error">{err}</p>}
      {focus && <FocusBar focus={focus} stories={stories} projects={projects} onChange={changeFocus} />}
      <TodayHour focus={focus} projects={projects} stories={stories} partsBy={partsBy} issuesBy={issuesBy} pendingBy={pendingBy} ready={!!projects.length && !!Object.keys(partsBy).length} />

      <h2 className="eyebrow sect">Books you're making</h2>
      <div className="projgrid">{[...projects].sort((a, b) => Number(isFocus(b)) - Number(isFocus(a))).map(p => <ProjectCard key={p.id} p={p} stories={stories} partsBy={partsBy} onEdit={() => setEdit(p)} focus={isFocus(p)} parked={!!focus?.current && !isFocus(p)} />)}</div>
      {edit && <ProjectEdit p={edit} stories={stories} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); loadAll() }} />}

      <div className="homegrid">
        {pick && lastStory && <ChapterNow key={pick.pid} last={pick} story={lastStory} />}
        <section className="card hcard">
          <h2 className="subh2">To-do</h2>
          <form className="row tight addrow" onSubmit={e => { e.preventDefault(); add() }}><input value={text} onChange={e => setText(e.target.value)} placeholder="Add something to do" /><button className="btn primary sm" disabled={!text.trim()}>Add</button></form>
          {list === null ? <p className="muted small">Loading…</p> : !list.length ? <p className="muted small">Nothing here yet.</p> : (
            <ul className="todos">{list.slice(0, 30).map(t => <li key={t.id} className={t.done ? 'done' : ''}>
              <label className="check"><input type="checkbox" checked={!!t.done} onChange={() => tick(t)} /> <span>{t.text}</span></label>
              <button className="icon" title="Delete" onClick={() => del(t)}>✕</button></li>)}</ul>
          )}
          {fromStories.length > 0 && <>
            <h3 className="eyebrow hsub">From your stories</h3>
            <ul className="qlist">{fromStories.map(x => <li key={x.s!.id}>
              <a href={`#/s/${enc(x.s!.id)}/${x.open ? '_issues' : '_plan'}`} lang={isTamil(x.s!.title) ? 'ta' : undefined}>{x.s!.title}</a>
              <span className="qmeta">{[x.open ? `${x.open} issue${x.open === 1 ? '' : 's'}` : '', x.pending ? `${x.pending} to check` : ''].filter(Boolean).join(' · ')}</span>
            </li>)}</ul>
          </>}
        </section>
        <PlayCard />
        <section className="card hcard">
          <h2 className="subh2">Reading now</h2>
          {!books.length ? <p className="muted small">No book marked reading. <a href="#/books">Books</a></p> :
            <ul className="hbooks">{books.map(b => <ReadingRow key={b.id} b={b} onSaved={nb => setBooks(l => l.map(x => x.id === nb.id ? nb : x))} />)}</ul>}
        </section>
        {writing.length > 0 && <section className="card hcard">
          <h2 className="subh2">{focus?.current ? 'Other stories, parked for now' : 'Other stories in progress'}</h2>
          <ul className="qlist">{writing.map(s => <StoryRow key={s.id} s={s} />)}</ul>
          <a className="small" href="#/stories">All stories</a>
        </section>}
      </div>
    </div>
  )
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
/** One task for today, about an hour, from the project your weekly rhythm gives today. */
function TodayHour({ focus, projects, stories, partsBy, issuesBy, pendingBy, ready }: { focus: Focus | null; projects: Project[]; stories: Story[]; partsBy: Record<string, Part[]>; issuesBy: Record<string, Issue[]>; pendingBy: Record<string, number>; ready: boolean }) {
  const [t, setT] = useState<Today | null>(null)
  const [any, setAny] = useState(false)
  const [busy, setBusy] = useState(false)
  useEffect(() => { getToday().then(setT, () => setT({ date: todayKey(), skipped: [] })) }, [])
  const fc = focus?.current ?? null
  const proj = fc ? undefined : projectFor(projects)
  const pool = useMemo(() => {
    if (!ready || !focus) return []
    if (fc) return focusTasks(focus, stories, partsBy, issuesBy, projects)
    if (!proj && !any) return []
    return progressTasks(stories, partsBy, issuesBy, proj)
  }, [ready, focus, proj, projects, stories, partsBy, issuesBy, pendingBy, any])
  useEffect(() => {
    if (!t || !pool.length || t.done) return
    if (t.task && (pool.some(x => x.id === t.task!.id) || t.task.id.startsWith('claude-'))) return
    const next = pool.find(x => !t.skipped.includes(x.id)); if (!next) return
    const v = { ...t, taskId: next.id, task: next }; setT(v); saveToday(v).catch(() => {})
  }, [t, pool])
  const move = async (skip: boolean) => {
    if (!t?.task) return
    const skipped = [...t.skipped, t.task.id]
    const next = pool.find(x => !skipped.includes(x.id)) ?? pool.find(x => x.id !== t.task!.id)
    const v: Today = { ...t, skipped: skip ? skipped : [...t.skipped, t.task.id], task: next, taskId: next?.id, done: false }
    setT(v); await saveToday(v).catch(() => {})
  }
  const done = async () => { if (!t) return; const v = { ...t, done: true }; setT(v); await saveToday(v).catch(() => {}) }
  const suggest = async () => {
    if (!proj && !any && !fc) return
    setBusy(true)
    try {
      const fs = fc?.kind === 'story' ? stories.find(x => x.id === fc.id) : undefined
      const p: Project = (fc?.kind === 'project' ? projects.find(x => x.id === fc.id) : undefined)
        ?? (fs ? { ...(projects.find(x => x.storyIds.includes(fs.id)) ?? projects[0]), title: fs.title, storyIds: [fs.id], planned: [] } : proj ?? projects[0])
      const names = p.storyIds.map(id => stories.find(s => s.id === id)).filter(Boolean).map(s => `${s!.title} (${s!.status}, ${s!.words ?? 0} words)`).join('; ')
      const { value } = await askClaude(`Shan, a Tamil novelist, has one hour today for the book project "${p.title}" (${p.kind}; ${p.note ?? ''}). Its stories: ${names}. ${p.planned?.length ? `Planned but not started: ${p.planned.join('; ')}.` : ''} Suggest ONE concrete writing task he can finish in about an hour today, different from: ${t?.task?.text ?? 'none'}. Reply with only JSON {"text": string (the task, one sentence), "why": string (one sentence)}.`, { json: true })
      const v = value as { text?: string; why?: string }
      if (v?.text && t) { const task: Task = { id: `claude-${Date.now()}`, text: v.text, why: v.why ?? 'Suggested by Claude for today.', href: p.storyIds[0] ? `#/s/${enc(p.storyIds[0])}` : '#/stories', projectId: p.id }; const nt = { ...t, task, taskId: task.id, done: false }; setT(nt); await saveToday(nt).catch(() => {}) }
    } catch { /* stays as it was */ } finally { setBusy(false) }
  }
  const taskStory = stories.find(x => x.id === t?.task?.storyId)
  const projOfTask = projects.find(p => p.id === t?.task?.projectId) ?? (taskStory ? projects.find(p => p.storyIds.includes(taskStory.id)) : undefined)
  const from = taskStory?.title ?? projOfTask?.title ?? proj?.title
  const day = DAYS[new Date().getDay()]
  return (
    <section className="today">
      <div className="today-top">
        <span className="eyebrow">Today's one hour</span>
        <span className="today-meta" lang={from && isTamil(from) ? 'ta' : undefined}>{day}{fc || proj || any ? (t?.task && !t.done && from ? ` · ${from}` : proj ? ` · ${proj.title}` : '') : ' · rest day'}</span>
      </div>
      {!fc && !proj && !any ? <>
        <p className="today-task">Rest today. Your rhythm keeps {day} free.</p>
        <button className="btn" onClick={() => setAny(true)}>Find writing work anyway</button>
      </> : !t || !ready ? <p className="muted">Finding today's task…</p> : t.done ? <>
        <p className="today-task">Done for today. Well played, Shan.</p>
        <button className="btn" onClick={() => move(false)}>Give me one more</button>
      </> : !t.task ? <p className="muted">Nothing left to suggest from your books. Add planned stories to a book, or ask Claude.</p> : <>
        <p className="today-task" lang={isTamil(t.task.text) ? 'ta' : undefined}>{t.task.text}</p>
        <p className="small muted">{t.task.why}</p>
        {t.task.issue && <IssueBrief task={t.task} parts={partsBy[t.task.storyId ?? ''] ?? []} />}
        <div className="today-actions">
          <a className="btn primary" href={t.task.href}>Start</a>
          <Menu label="More">
            <button onClick={done}>Mark done</button>
            <button onClick={() => move(true)}>Skip this one</button>
            <button onClick={() => move(false)}>Find another</button>
            <button disabled={busy || !claudeLinked()} title={claudeLinked() ? '' : 'Link Claude first'} onClick={suggest}>{busy ? 'Asking Claude…' : 'Ask Claude for one'}</button>
          </Menu>
          <span className="tiny muted">About an hour</span>
        </div>
      </>}
    </section>
  )
}

/** The one book or story you are finishing now, what comes after it, and a way to change it. */
function FocusBar({ focus, stories, projects, onChange }: { focus: Focus; stories: Story[]; projects: Project[]; onChange: (f: Focus) => void }) {
  const title = (r: FocusRef) => refTitle(r, stories, projects)
  const cur = focus.current
  const options: FocusRef[] = [
    ...projects.map(p => ({ kind: 'project' as const, id: p.id })),
    ...stories.filter(s => WRITING.includes(s.kind) && !['finished', 'submitted', 'published'].includes(s.status)).map(s => ({ kind: 'story' as const, id: s.id })),
  ].filter(r => !sameRef(r, cur))
  const advance = () => onChange({ ...focus, current: focus.next[0] ?? null, next: focus.next.slice(1), firstIssue: undefined })
  const pick = (r: FocusRef) => onChange({ ...focus, current: r, next: [...(cur ? [cur] : []), ...focus.next.filter(x => !sameRef(x, r))], firstIssue: undefined })
  return (
    <div className="focusbar">
      <div className="focus-main">
        <span className="eyebrow">Focus</span>
        {cur ? <strong lang={isTamil(title(cur)) ? 'ta' : undefined}>{title(cur)}</strong> : <strong>None, following your weekly days</strong>}
        {focus.next.length > 0 && <span className="tiny muted focus-next">Then: {focus.next.map(title).join(' → ')}</span>}
      </div>
      <Menu label="Change focus" title="Change focus">
        {cur && focus.next[0] && <button onClick={advance}>Draft done, move on to {title(focus.next[0])}</button>}
        {options.map(r => <button key={r.kind + r.id} onClick={() => pick(r)}>Focus on {title(r)}</button>)}
        {cur && <button onClick={() => onChange({ ...focus, current: null, next: [cur, ...focus.next] })}>No focus: follow my weekly days</button>}
      </Menu>
    </div>
  )
}

/** What an issue is, in its own words, and a way to see the chapter around it or ask about it in chat. */
function IssueBrief({ task, parts }: { task: Task; parts: Part[] }) {
  const [more, setMore] = useState(false)
  const i = task.issue!, ch = parts.find(p => p.id === i.chapterId)
  const excerpt = ch ? scenesText(scenesOf(ch), 'en').replace(/^## .*$/gm, '').replace(/\n{3,}/g, '\n\n').trim() : ''
  const ask = () => {
    try { localStorage.setItem('sd-ai-open', '1') } catch { /* private mode */ }
    askInChat(`Help me fix this issue in ${ch ? `"${ch.title}"` : 'the story'}: ${i.title}. ${i.detail ?? ''}\n\nExplain what is wrong with examples from the text, then give two or three ways to fix it.`)
    location.hash = task.href
  }
  return (
    <div className="issuebrief">
      <p className="small"><span className="tag">{i.kind || 'issue'}</span> {i.detail || 'No note was saved with this issue.'}</p>
      <div className="row tight"><button className="link small" onClick={() => setMore(!more)} aria-expanded={more}>{more ? 'Hide the context' : 'Show more context'}</button><button className="link small" onClick={ask}>Ask in chat</button></div>
      {more && <div className="issuectx small">{ch ? <><strong>{ch.title}</strong> · {ch.words.toLocaleString()} words<div className="catchup-body">{excerpt.slice(0, 2500)}{excerpt.length > 2500 ? ' …' : ''}</div></> : <p className="muted">This issue isn't tied to one chapter. Ask in chat to get Claude's reading of it across the story.</p>}</div>}
    </div>
  )
}

function ProjectCard({ p, stories, partsBy, onEdit, focus, parked }: { p: Project; stories: Story[]; partsBy: Record<string, Part[]>; onEdit: () => void; focus?: boolean; parked?: boolean }) {
  const pr = progressOf(p, stories, partsBy)
  const pct = Math.round((pr.done / Math.max(1, pr.total)) * 100)
  const late = p.due && ymOf(pr.finishAt) > p.due
  const items = p.storyIds.map(id => stories.find(s => s.id === id)).filter(Boolean) as Story[]
  const [open, setOpen] = useState(false)
  const rows = [...items.map(s => ({ key: s.id, title: s.title, href: `#/s/${enc(s.id)}`, state: s.status })), ...(p.planned ?? []).map((t, i) => ({ key: 'p' + i, title: t, href: '', state: 'planned' }))]
  return (
    <section className={`card proj${focus ? ' isfocus' : ''}${parked ? ' parked' : ''}`}>
      <div className="proj-head">
        <span className="eyebrow">{p.kind === 'novel' ? 'Novel' : 'Story collection'}{focus ? <span className="focuspill">Focus</span> : parked ? <span className="parkpill">Parked</span> : null}</span>
        <Menu icon title={`More for ${p.title}`}>
          <a href={`#/export/${enc(p.id)}`}>Manuscript</a>
          <button onClick={onEdit}>Edit book</button>
        </Menu>
      </div>
      <a className="proj-title" href={`#/book/${enc(p.id)}`} lang={isTamil(p.title) ? 'ta' : undefined}>{p.title}</a>
      {p.note && <p className="small muted proj-note">{p.note}</p>}
      <div className="proj-bar"><i className={late ? 'bad' : ''} style={{ width: `${pct}%` }} /></div>
      <div className="proj-figs"><strong>{pr.done} of {pr.total} {pr.unit}</strong><span className={late ? 'warn' : 'muted'}>{pr.hoursLeft ? `Draft done ~${pr.finishAt.toLocaleDateString(undefined, { month: 'short', year: 'numeric' })}` : 'All planned pieces done'}</span></div>
      <p className="tiny muted">{p.days.length ? `${p.days.map(d => DAYS[d]).join(', ')}, one hour each` : 'No writing days set'}{p.due ? ` · aim ${new Date(p.due + '-01').toLocaleDateString(undefined, { month: 'short', year: 'numeric' })}` : ''}</p>
      {rows.length > 0 && <>
        <ul className="qlist">{(open ? rows : rows.slice(0, 3)).map(r => <li key={r.key} className={r.state === 'planned' ? 'planned' : ''}>
          {r.href ? <a href={r.href} lang={isTamil(r.title) ? 'ta' : undefined}>{r.title}</a> : <span lang={isTamil(r.title) ? 'ta' : undefined}>{r.title}</span>}
          <span className={`qmeta s-${r.state}`}>{r.state}</span></li>)}</ul>
        {rows.length > 3 && <button className="link small" onClick={() => setOpen(!open)}>{open ? 'Show fewer' : `Show all ${rows.length}`}</button>}
      </>}
    </section>
  )
}

function ProjectEdit({ p, stories, onClose, onSaved }: { p: Project; stories: Story[]; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState<Project>({ ...p, planned: p.planned ?? [] })
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState(false)
  const pick = stories.filter(s => !q || s.title.toLowerCase().includes(q.toLowerCase()))
  const save = async () => { setBusy(true); try { await saveProject({ ...f, planned: (f.planned ?? []).map(x => x.trim()).filter(Boolean) }); onSaved() } finally { setBusy(false) } }
  return (
    <div className="modal-back" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="card modal charform" role="dialog" aria-modal="true" aria-label={`Edit ${p.title}`}>
        <div className="row between tight"><strong>Edit book</strong><button className="icon" onClick={onClose} title="Close">✕</button></div>
        <label>Title<input value={f.title} onChange={e => setF({ ...f, title: e.target.value })} /></label>
        <div className="two">
          <label>Kind<select value={f.kind} onChange={e => setF({ ...f, kind: e.target.value as Project['kind'] })}><option value="collection">Short story collection</option><option value="novel">Novel</option></select></label>
          <label>{f.kind === 'novel' ? 'Target chapters' : 'Target stories'}<input type="number" min={1} value={f.target} onChange={e => setF({ ...f, target: Number(e.target.value) || 1 })} /></label>
        </div>
        <div className="two">
          <label>Aim to finish (month)<input type="month" value={f.due ?? ''} onChange={e => setF({ ...f, due: e.target.value || undefined })} /></label>
          <div><span className="tiny muted">Writing days</span><div className="row tight">{DAYS.map((d, i) => <label key={d} className="check small"><input type="checkbox" checked={f.days.includes(i)} onChange={e => setF({ ...f, days: e.target.checked ? [...f.days, i].sort() : f.days.filter(x => x !== i) })} />{d}</label>)}</div></div>
        </div>
        <label>About it<textarea rows={2} value={f.note ?? ''} onChange={e => setF({ ...f, note: e.target.value })} /></label>
        <span className="tiny muted">Stories in this book{f.kind === 'novel' ? ' (the first one is the manuscript)' : ''}</span>
        <input placeholder="Search your stories" value={q} onChange={e => setQ(e.target.value)} />
        <div className="storypick">{pick.map(s => <label key={s.id} className="check"><input type="checkbox" checked={f.storyIds.includes(s.id)} onChange={e => setF({ ...f, storyIds: e.target.checked ? [...f.storyIds, s.id] : f.storyIds.filter(x => x !== s.id) })} /><span lang={isTamil(s.title) ? 'ta' : undefined}>{s.title}</span></label>)}</div>
        {f.kind === 'collection' && <label>Planned stories, not written yet (one a line)<textarea rows={3} value={(f.planned ?? []).join('\n')} onChange={e => setF({ ...f, planned: e.target.value.split('\n') })} /></label>}
        <div className="row tight"><button className="btn primary" disabled={busy || !f.title.trim()} onClick={save}>{busy ? 'Saving…' : 'Save'}</button><button className="btn ghost" onClick={onClose}>Cancel</button></div>
      </div>
    </div>
  )
}

function StoryRow({ s }: { s: Story }) {
  const [pace, setPace] = useState<{ perDay: number; daysWithData: number } | null>(null)
  useEffect(() => { getPace(s.id).then(d => setPace(paceOf(d)), () => {}) }, [s.id])
  return (
    <li title={`${s.status} · ${s.parts ?? 0} parts · edited ${fmtTime(s.updatedAt)}`}>
      <a href={`#/s/${enc(s.id)}`} lang={isTamil(s.title) ? 'ta' : undefined}>{s.title}</a>
      <span className="qmeta">{(s.words ?? 0).toLocaleString()} words{pace && pace.perDay >= 1 ? ` · ${Math.round(pace.perDay).toLocaleString()}/day` : ''}</span>
    </li>
  )
}

/** The chapter you were last in: how long it is, how long chapters usually are here, the time left at your pace, and next steps. */
function ChapterNow({ last, story }: { last: { sid: string; story: string; pid: string; part: string; at: number }; story: Story }) {
  const [parts, setParts] = useState<Part[]>([])
  const [pace, setPace] = useState(0)
  const [steps, setSteps] = useState<{ text: string; at: number } | null>(() => { try { return JSON.parse(localStorage.getItem(`sd-next-${last.pid}`) || 'null') } catch { return null } })
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  useEffect(() => { listParts(last.sid).then(setParts, () => {}); getPace(last.sid).then(d => setPace(paceOf(d).perDay), () => {}) }, [last.sid])
  const ch = parts.find(p => p.id === last.pid)
  const others = parts.filter(p => p.kind === 'chapter' && !p.archived && p.id !== last.pid && p.words > 300)
  const avg = others.length ? Math.round(others.reduce((a, p) => a + p.words, 0) / others.length) : 0
  const left = ch && avg ? Math.max(0, avg - ch.words) : 0
  const ask = async () => {
    if (!ch) return
    setBusy(true); setErr('')
    try {
      const { text } = await askClaude(`Shan is writing "${story.title}" and is in the chapter "${ch.title}" (${ch.words} words; his chapters run about ${avg || 'unknown'} words). In plain text with no Markdown symbols, give him three to five short, concrete next steps to finish this chapter well, in order, one per line starting with a number. Base them on the chapter text below and what the story needs next.\n\n${scenesText(scenesOf(ch), 'en').slice(0, 60000)}`)
      const v = { text: (text ?? '').trim(), at: Date.now() }; setSteps(v); try { localStorage.setItem(`sd-next-${last.pid}`, JSON.stringify(v)) } catch { /* private mode */ }
    } catch (e) { setErr(msg(e)) } finally { setBusy(false) }
  }
  return (
    <section className="card hcard hnow">
      <span className="eyebrow">Pick up where you left off</span>
      <a className="hnow-title" href={`#/s/${enc(last.sid)}/${enc(last.pid)}`}><span lang={isTamil(last.part) ? 'ta' : undefined}>{last.part}</span> <span className="muted">· {last.story}</span></a>
      <p className="tiny muted">Opened {fmtTime(last.at)}</p>
      {ch && ch.kind === 'chapter' && <div className="figs">
        <div className="fig"><b>{ch.words.toLocaleString()}</b><span>words now</span></div>
        {avg > 0 && <div className="fig"><b>{avg.toLocaleString()}</b><span>a chapter here</span></div>}
        {avg > 0 && <div className="fig"><b>{left ? (pace >= 1 ? `${Math.max(1, Math.ceil(left / pace))} d` : `${left.toLocaleString()}`) : 'done'}</b><span>{left ? (pace >= 1 ? `left at ${Math.round(pace)} words a day` : 'words to go') : 'about full length'}</span></div>}
      </div>}
      {steps?.text ? <div className="catchup-body small">{steps.text}</div> : <p className="muted small">Claude can read this chapter and suggest how to finish it.</p>}
      {err && <p className="error">{err}</p>}
      <div className="row tight">
        <a className="btn primary sm" href={`#/s/${enc(last.sid)}/${enc(last.pid)}`}>Continue writing</a>
        {ch?.kind === 'chapter' && <button className="btn sm" disabled={busy || !claudeLinked()} title={claudeLinked() ? '' : 'Link Claude first'} onClick={ask}>{busy ? 'Thinking…' : steps ? 'New next steps' : 'How to finish this chapter'}</button>}
      </div>
    </section>
  )
}

function ReadingRow({ b, onSaved }: { b: Book; onSaved: (b: Book) => void }) {
  const [pg, setPg] = useState(String(b.progress ?? ''))
  const days = b.start ? Math.max(1, (Date.now() - Date.parse(b.start)) / DAY) : 0
  const perDay = days && b.progress ? b.progress / days : 0
  const left = b.pages && b.progress != null ? b.pages - b.progress : 0
  const pct = b.pages ? Math.min(100, Math.round(((b.progress ?? 0) / b.pages) * 100)) : 0
  const save = async () => { const n = Number(pg); if (!Number.isFinite(n) || n === b.progress) return; const nb = { ...b, progress: n }; await saveBook(nb); onSaved(nb) }
  return (
    <li>
      <strong lang={isTamil(b.title) ? 'ta' : undefined}>{b.title}</strong> <span className="muted small">{b.author}</span>
      {b.pages ? <div className="bk-bar"><i style={{ width: `${pct}%` }} /></div> : null}
      <div className="row tight small">
        <label className="inl">Page<input className="pg" inputMode="numeric" value={pg} onChange={e => setPg(e.target.value)} onBlur={save} /></label>
        <span className="muted">{b.pages ? `of ${b.pages} · ${pct}%` : 'add the page count in Books'}{left > 0 && perDay >= 1 ? ` · about ${Math.ceil(left / perDay)} days left at ${Math.round(perDay)} pages a day` : ''}</span>
      </div>
    </li>
  )
}
