// The library: every story as a card with its summary, with search and filters by kind.
import { useEffect, useMemo, useState } from 'react'
import { go } from './App'
import { importExtras, type MoveFile } from './studio'
import { exportLibrary, importLibrary, KINDS, listStories, newStory, type Kind, type LibraryFile, type Story } from './data'
import { download, fmtDate, isTamil, ONE } from './util'
import { pickFromDrive } from './drive'

export function Library() {
  const [list, setList] = useState<Story[] | null>(null)
  const [err, setErr] = useState('')
  const [q, setQ] = useState('')
  const [kind, setKind] = useState<Kind | 'all'>('all')
  const [sort, setSort] = useState<'order' | 'recent' | 'az'>('order')
  const [adding, setAdding] = useState(false)
  const [tools, setTools] = useState(false)
  const load = () => listStories().then(setList, e => setErr(msg(e)))
  useEffect(() => { load() }, [])

  const shown = useMemo(() => {
    const t = q.trim().toLowerCase()
    const l = (list ?? []).filter(s => (kind === 'all' || s.kind === kind) && (!t || [s.title, s.summary, s.state, s.lang].some(x => x?.toLowerCase().includes(t))))
    return sort === 'recent' ? [...l].sort((a, b) => b.updatedAt - a.updatedAt) : sort === 'az' ? [...l].sort((a, b) => a.title.localeCompare(b.title)) : l
  }, [list, q, kind, sort])

  if (err) return <div className="wrap"><p className="error">{err}</p></div>
  if (!list) return <div className="wrap"><p className="muted">Loading your library…</p></div>
  const total = list.reduce((a, s) => a + (s.words ?? 0), 0)
  return (
    <div className="wrap">
      <div className="lib-head">
        <div>
          <span className="eyebrow">{list.length} stories · {total.toLocaleString()} words</span>
          <h1>My stories</h1>
        </div>
        <div className="row">
          <button className="btn primary" onClick={() => setAdding(true)}>New story</button>
          <button className="btn ghost" onClick={() => setTools(!tools)} aria-expanded={tools}>Import and backup</button>
        </div>
      </div>
      {adding && <NewStory order={list.length + 1} onClose={() => setAdding(false)} />}
      {(tools || !list.length) && <Tools empty={!list.length} onDone={load} />}
      {list.length > 0 && <>
        <div className="filters">
          <input type="search" placeholder="Search titles and summaries" value={q} onChange={e => setQ(e.target.value)} aria-label="Search" />
          <select value={sort} onChange={e => setSort(e.target.value as typeof sort)} aria-label="Sort">
            <option value="order">My order</option><option value="recent">Recently edited</option><option value="az">A to Z</option>
          </select>
        </div>
        <div className="chips" role="tablist">
          <button role="tab" aria-selected={kind === 'all'} className={kind === 'all' ? 'on' : ''} onClick={() => setKind('all')}>All <b>{list.length}</b></button>
          {KINDS.map(k => { const n = list.filter(s => s.kind === k.id).length; return n ? <button key={k.id} role="tab" aria-selected={kind === k.id} className={kind === k.id ? 'on' : ''} onClick={() => setKind(k.id)}>{k.label} <b>{n}</b></button> : null })}
        </div>
        <ul className="cards">
          {shown.map(s => (
            <li key={s.id}>
              <a className="card story" href={`#/s/${encodeURIComponent(s.id)}`}>
                <span className="tag">{ONE[s.kind]}</span>
                <h2 lang={isTamil(s.title) ? 'ta' : undefined}>{s.title}</h2>
                {s.state && <p className="state">{s.state}</p>}
                {s.summary && <p className="sum">{s.summary}</p>}
                <p className="meta">{[s.lang, s.parts ? `${s.parts} ${s.parts === 1 ? 'part' : 'parts'}` : '', s.words ? `${s.words.toLocaleString()} words` : '', `edited ${fmtDate(s.updatedAt)}`].filter(Boolean).join(' · ')}</p>
              </a>
            </li>
          ))}
        </ul>
        {!shown.length && <p className="muted">Nothing matches.</p>}
      </>}
    </div>
  )
}

function NewStory({ order, onClose }: { order: number; onClose: () => void }) {
  const [title, setTitle] = useState('')
  const [kind, setKind] = useState<Kind>('short')
  const [busy, setBusy] = useState(false)
  const create = async () => { if (!title.trim()) return; setBusy(true); const id = await newStory(title.trim(), kind, order); go(id) }
  return (
    <div className="panel">
      <h3>New story</h3>
      <label>Title<input autoFocus value={title} onChange={e => setTitle(e.target.value)} onKeyDown={e => e.key === 'Enter' && create()} /></label>
      <label>Kind<select value={kind} onChange={e => setKind(e.target.value as Kind)}>{KINDS.map(k => <option key={k.id} value={k.id}>{k.label}</option>)}</select></label>
      <div className="row"><button className="btn primary" disabled={!title.trim() || busy} onClick={create}>Create</button><button className="btn ghost" onClick={onClose}>Cancel</button></div>
    </div>
  )
}

function Tools({ empty, onDone }: { empty: boolean; onDone: () => void }) {
  const [step, setStep] = useState('')
  const [err, setErr] = useState('')
  const pick = async (f?: File) => { if (f) await load(() => f.text()) }
  const fromDrive = () => load(async () => { setStep('Opening your Drive…'); const t = await pickFromDrive(); if (t === null) setStep(''); return t })
  const load = async (get: () => Promise<string | null>) => {
    setErr('')
    try {
      const text = await get()
      if (text === null) return
      const data = JSON.parse(text) as LibraryFile
      const refresh = !empty && (data.version ?? 1) >= 2 && confirm('Update your stories to the new layout from this file? Stories you have not changed since loading them are replaced with the new version (chapters, scenes, archive). Any story you have edited stays exactly as it is.')
      const r = await importLibrary(data, (d, t, title) => setStep(title ? `Loading ${d + 1} of ${t}: ${title}` : 'Finishing…'), refresh)
      const x = data as LibraryFile & MoveFile
      const e = x.characters || x.issues || x.books || x.chapterNotes ? await importExtras(x, w => setStep(`Loading ${w}…`)) : null
      setStep([
        e && [e.characters && `${e.characters} characters`, e.issues && `${e.issues} to-do and fixes`, e.notes && `${e.notes} chapter notes`, e.books && `${e.books} books`].filter(Boolean).join(', ') + (e.characters + e.issues + e.notes + e.books ? ' added' : 'Nothing new from Life Quest'),
        r.added && `${r.added} stories added`, r.replaced && `${r.replaced} updated to the new layout`,
        r.skipped && `${r.skipped} you already had were left as they are`,
        r.kept.length && `${r.kept.length} you had edited were kept as they are (${r.kept.join(', ')})`,
      ].filter(Boolean).join('; ') + '.')
      onDone()
    } catch (e) { setErr(msg(e)); setStep('') }
  }
  const backupDrive = async () => {
    setErr(''); setStep('Making a full backup…')
    try {
      const m = await import('./claude/migrate')
      const o = await m.fullExport(t => setStep(`Making a full backup… ${t}`))
      setStep('Saving it to your Google Drive…')
      await m.backupToDrive(JSON.stringify(o), `story-desk-full-backup-${new Date().toLocaleDateString('en-CA')}.json`)
      setStep('Saved to your Google Drive, in My Stories.')
    } catch (e) { setErr(msg(e)); setStep('') }
  }
  const backup = async () => { setStep('Making the backup…'); download(`story-desk-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(await exportLibrary()), 'application/json'); setStep('Backup downloaded.') }
  return (
    <div className="panel">
      <h3>{empty ? 'Load your library' : 'Import and backup'}</h3>
      {empty && <p>Your library is empty. Pick <b>story-desk-library.json</b> from your My Stories folder to load all your stories.</p>}
      {import.meta.env.MODE !== 'claude' && <div className="row"><button className="btn primary" onClick={fromDrive}>Load from Google Drive</button></div>}
      <label className="file">Or pick a downloaded file<input type="file" accept=".json,application/json" onChange={e => pick(e.target.files?.[0])} /></label>
      <p className="muted small">Stories you already have are left as they are, so loading the same file twice is safe.</p>
      {!empty && (import.meta.env.MODE === 'claude' ? <button className="btn" onClick={backupDrive}>Save a full backup to Google Drive</button> : <button className="btn" onClick={backup}>Download a backup of everything</button>)}
      {step && <p>{step}</p>}
      {err && <p className="error">{err}</p>}
    </div>
  )
}

export const msg = (e: unknown) => {
  const m = String((e as Error)?.message ?? e)
  return /permission|insufficient/i.test(m) ? 'This Google account cannot open this library. Sign out and sign in with your own account.' : m
}
