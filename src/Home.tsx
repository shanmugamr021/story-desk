// Home: what you are working on right now. Your own to-dos, the open issues and pending sync items across stories,
// where you left off, your writing pace and an estimate for the chapter in hand, and the books you are reading.
import { addDoc, collection, deleteDoc, doc, getDocs, setDoc } from 'firebase/firestore'
import { useEffect, useMemo, useState } from 'react'
import { askClaude, claudeLinked } from './claudeLink'
import { getDb, getPace, listParts, listStories, type Part, type Story } from './data'
import { msg } from './Library'
import { scenesOf } from './Chapter'
import { scenesText } from './scenes'
import { getCheck, listBooks, listIssues, saveBook, type Book } from './studio'
import { fmtTime, isTamil } from './util'

interface Todo { id: string; text: string; done?: boolean; at: number; doneAt?: number }
const D = () => { const d = getDb(); if (!d) throw new Error('Not connected'); return d }
const todos = () => collection(D(), 'todos')
const enc = encodeURIComponent
const ACTIVE = ['drafting', 'revising', 'idea']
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
  const [work, setWork] = useState<{ s: Story; open: number; pending: number }[]>([])
  const [books, setBooks] = useState<Book[]>([])
  const [err, setErr] = useState('')
  const last = useMemo(() => { try { return JSON.parse(localStorage.getItem('sd-last') || 'null') as { sid: string; story: string; pid: string; part: string; at: number } | null } catch { return null } }, [])
  const loadTodos = () => getDocs(todos()).then(s => setList(s.docs.map(d => ({ ...(d.data() as Omit<Todo, 'id'>), id: d.id })).sort((a, b) => Number(!!a.done) - Number(!!b.done) || b.at - a.at)), e => setErr(msg(e)))
  useEffect(() => {
    loadTodos()
    listStories().then(async ss => {
      setStories(ss)
      const act = ss.filter(s => ACTIVE.includes(s.status)).sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0)).slice(0, 6)
      setWork(await Promise.all(act.map(async s => {
        const [is, ck] = await Promise.all([listIssues(s.id).catch(() => []), getCheck(s.id).catch(() => null)])
        return { s, open: is.filter(i => i.status === 'open').length, pending: ck?.items.filter(i => i.state === 'pending').length ?? 0 }
      })))
    }, e => setErr(msg(e)))
    listBooks().then(l => setBooks(l.filter(b => b.status === 'reading')), () => {})
  }, [])
  const add = async () => { const t = text.trim(); if (!t) return; setText(''); await addDoc(todos(), { text: t, at: Date.now() }); loadTodos() }
  const tick = async (t: Todo) => { await setDoc(doc(todos(), t.id), { done: !t.done, doneAt: t.done ? null : Date.now() }, { merge: true }); loadTodos() }
  const del = async (t: Todo) => { await deleteDoc(doc(todos(), t.id)); loadTodos() }
  const hour = new Date().getHours()
  const lastStory = stories.find(s => s.id === last?.sid)
  return (
    <div className="home wrap">
      <h1 className="ptitle2">{hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'}, Shan</h1>
      <p className="muted small">{new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })} · what you're working on now</p>
      {err && <p className="error">{err}</p>}
      <div className="homegrid">
        {last && lastStory && <ChapterNow last={last} story={lastStory} />}

        <section className="card hcard">
          <h2 className="subh2">To-do</h2>
          <form className="row tight" onSubmit={e => { e.preventDefault(); add() }}><input value={text} onChange={e => setText(e.target.value)} placeholder="Add something to do" /><button className="btn primary sm" disabled={!text.trim()}>Add</button></form>
          {list === null ? <p className="muted small">Loading…</p> : !list.length ? <p className="muted small">Nothing here yet.</p> : (
            <ul className="todos">{list.slice(0, 30).map(t => <li key={t.id} className={t.done ? 'done' : ''}>
              <label className="check"><input type="checkbox" checked={!!t.done} onChange={() => tick(t)} /> <span>{t.text}</span></label>
              <button className="icon" title="Delete" onClick={() => del(t)}>✕</button></li>)}</ul>
          )}
          {work.some(w => w.open || w.pending) && <>
            <h3 className="tiny muted hsub">From your stories</h3>
            <ul className="hlinks">{work.filter(w => w.open || w.pending).map(w => <li key={w.s.id}>
              <span lang={isTamil(w.s.title) ? 'ta' : undefined}>{w.s.title}</span>
              {w.open > 0 && <a href={`#/s/${enc(w.s.id)}/_issues`}>{w.open} open issue{w.open === 1 ? '' : 's'}</a>}
              {w.pending > 0 && <a href={`#/s/${enc(w.s.id)}/_plan`}>{w.pending} to check from sync</a>}
            </li>)}</ul>
          </>}
        </section>

        <section className="card hcard">
          <h2 className="subh2">Writing now</h2>
          {!work.length ? <p className="muted small">No story is marked drafting or revising. Set a story's status under Edit details.</p> :
            <ul className="hstories">{work.map(w => <StoryRow key={w.s.id} s={w.s} />)}</ul>}
          <a className="small" href="#/stories">All stories</a>
        </section>

        <section className="card hcard">
          <h2 className="subh2">Reading now</h2>
          {!books.length ? <p className="muted small">No book marked reading. <a href="#/books">Books</a></p> :
            <ul className="hbooks">{books.map(b => <ReadingRow key={b.id} b={b} onSaved={nb => setBooks(l => l.map(x => x.id === nb.id ? nb : x))} />)}</ul>}
        </section>
      </div>
    </div>
  )
}

function StoryRow({ s }: { s: Story }) {
  const [pace, setPace] = useState<{ perDay: number; daysWithData: number } | null>(null)
  useEffect(() => { getPace(s.id).then(d => setPace(paceOf(d)), () => {}) }, [s.id])
  return (
    <li>
      <a href={`#/s/${enc(s.id)}`} lang={isTamil(s.title) ? 'ta' : undefined}><strong>{s.title}</strong></a>
      <span className="muted small"> · {s.status} · {(s.words ?? 0).toLocaleString()} words · {s.parts ?? 0} parts · edited {fmtTime(s.updatedAt)}</span>
      {pace && <div className="tiny muted">{pace.perDay >= 1 ? `About ${Math.round(pace.perDay).toLocaleString()} words a day lately` : pace.daysWithData < 2 ? 'Your pace shows after a few days of saving' : 'No new words in the last two weeks'}</div>}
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
      <h2 className="subh2">Pick up where you left off</h2>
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
