// A chapter: its scenes in order, each scene a list of rows with English beside Tamil.
// Modelled on AI Director Studio's manuscript editor: per-row type, EN→த and த→EN, translate missing rows, versions.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { go } from './App'
import { listVersions, partText, savePart, setArchived, type Part, type Story, type Version } from './data'
import { msg } from './Library'
import { emptyRow, emptyScene, isTamilPara, rid, ROW_TYPES, rowWords, sceneWords, scenesText, scenesWords, textToScenes, type Row, type RowType, type Scene } from './scenes'
import { translate } from './translate'
import { diff, download, fmtTime, safeName } from './util'

type Tab = 'write' | 'read' | 'versions'
type Lang = 'both' | 'en' | 'ta'

/** Parts saved before scenes existed get their scenes from their text the first time they open. */
export const scenesOf = (p: Part): Scene[] => p.scenes?.length ? p.scenes : textToScenes(p.text, p.title)

export const dirtyRef = { current: false }
export const leaveOk = () => !dirtyRef.current || confirm('Discard unsaved changes?')

export function ChapterView({ story, part, sceneId, onSaved }: { story: Story; part: Part; sceneId?: string; onSaved: () => void }) {
  const [tab, setTab] = useState<Tab>('write')
  const [saved, setSaved] = useState<Part>(part)
  const [title, setTitle] = useState(part.title)
  const [scenes, setScenes] = useState<Scene[]>(() => scenesOf(part))
  const [lang, setLang] = useState<Lang>(() => (localStorage.getItem('sd-lang') as Lang) || 'both')
  const [busy, setBusy] = useState<Set<string>>(new Set())
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState('')
  const base = useMemo(() => JSON.stringify(scenesOf(saved)), [saved])
  const dirty = title !== saved.title || JSON.stringify(scenes) !== base || !saved.scenes?.length
  useEffect(() => { dirtyRef.current = dirty && !!saved.scenes?.length }, [dirty, saved.scenes])
  useEffect(() => () => { dirtyRef.current = false }, [])
  useEffect(() => { localStorage.setItem('sd-lang', lang) }, [lang])
  useEffect(() => { if (sceneId) setTimeout(() => document.getElementById('scene-' + sceneId)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60) }, [sceneId])

  const save = useCallback(async () => {
    if (!title.trim() || saving) return
    setSaving(true); setErr('')
    const next: Part = { ...saved, kind: 'chapter', title: title.trim(), scenes, updatedAt: Date.now() }
    try { await savePart(story.id, next, saved.scenes?.length ? saved : undefined); setSaved({ ...next, words: scenesWords(scenes) }); onSaved() } catch (e) { setErr(msg(e)) }
    setSaving(false)
  }, [title, scenes, saved, saving, story.id, onSaved])
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); save() } }
    addEventListener('keydown', k); return () => removeEventListener('keydown', k)
  }, [save])

  // Scene and row edits
  const setScene = (sid: string, f: (s: Scene) => Scene) => setScenes(l => l.map(s => s.id === sid ? f(s) : s))
  const setRow = (sid: string, r: Row) => setScene(sid, s => ({ ...s, rows: s.rows.map(x => x.id === r.id ? r : x) }))
  const addRowAfter = (sid: string, after: string | null, type?: RowType) => {
    const n = emptyRow(type)
    setScene(sid, s => { const i = after ? s.rows.findIndex(r => r.id === after) : s.rows.length - 1; const rows = [...s.rows]; rows.splice(i + 1, 0, n); return { ...s, rows } })
    setTimeout(() => document.querySelector<HTMLTextAreaElement>(`[data-row="${n.id}"] textarea`)?.focus(), 30)
  }
  const removeRow = (sid: string, id: string) => setScene(sid, s => ({ ...s, rows: s.rows.length > 1 ? s.rows.filter(r => r.id !== id) : [emptyRow()] }))
  const moveScene = (sid: string, d: -1 | 1) => setScenes(l => { const i = l.findIndex(s => s.id === sid), j = i + d; if (j < 0 || j >= l.length) return l; const c = [...l]; [c[i], c[j]] = [c[j], c[i]]; return c })
  const removeScene = (sid: string) => {
    const s = scenes.find(x => x.id === sid)
    if (!s || !confirm(`Remove the scene "${s.title}" from this chapter? Until you save, you can undo with Undo changes; after saving, it stays in Versions.`)) return
    setScenes(l => l.length > 1 ? l.filter(x => x.id !== sid) : [emptyScene()])
  }
  /** Starts a new scene at this row: the row and everything after it move into a new scene. */
  const splitAt = (sid: string, rowId: string) => setScenes(l => {
    const i = l.findIndex(s => s.id === sid); const s = l[i]; const k = s.rows.findIndex(r => r.id === rowId)
    if (k <= 0) return l
    const name = prompt('Title of the new scene', `Scene ${i + 2}`); if (name === null) return l
    const c = [...l]; c.splice(i, 1, { ...s, rows: s.rows.slice(0, k) }, { id: rid(), title: name.trim() || `Scene ${i + 2}`, rows: s.rows.slice(k) }); return c
  })
  const joinNext = (sid: string) => setScenes(l => {
    const i = l.findIndex(s => s.id === sid); if (i < 0 || i >= l.length - 1) return l
    const c = [...l]; c.splice(i, 2, { ...l[i], rows: [...l[i].rows, ...l[i + 1].rows] }); return c
  })

  const tr = async (scene: Scene, r: Row, from: 'en' | 'ta') => {
    setBusy(b => new Set(b).add(r.id)); setErr('')
    try {
      const out = await translate(from === 'en' ? r.en : r.ta, from, r.type, `Story: ${story.title}\nChapter: ${title}\nScene: ${scene.title}`)
      setScenes(l => l.map(s => s.id !== scene.id ? s : { ...s, rows: s.rows.map(x => x.id === r.id ? { ...x, ...(from === 'en' ? { ta: out.ta } : { en: out.en }) } : x) }))
    } catch (e) { setErr(msg(e)); throw e } finally { setBusy(b => { const n = new Set(b); n.delete(r.id); return n }) }
  }
  const trMissing = async (scene: Scene) => {
    const todo = scene.rows.filter(r => (r.en.trim() && !r.ta.trim()) || (r.ta.trim() && !r.en.trim()))
    if (!todo.length) { setErr('Every row in this scene already has both languages.'); return }
    for (const r of todo) { try { await tr(scene, r, r.en.trim() ? 'en' : 'ta') } catch { break } }
  }

  const exp = (how: 'txt' | 'doc', l: Lang) => {
    const body = scenesText(scenes, l)
    const name = safeName(`${story.title} - ${title}`)
    if (how === 'txt') download(name + '.txt', `${title}\n\n${body.replace(/^## /gm, '')}`, 'text/plain;charset=utf-8')
    else {
      const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;')
      const html = `<html><head><meta charset="utf-8"><title>${esc(title)}</title></head><body style="font-family:'Noto Serif Tamil',Georgia,serif"><h1>${esc(title)}</h1>${scenes.map(s => `<h2>${esc(s.title)}</h2>${s.rows.map(r => (l === 'en' ? [r.en || r.ta] : l === 'ta' ? [r.ta || r.en] : [r.en, r.ta]).filter(Boolean).map(t => `<p>${esc(t).replace(/\n/g, '<br>')}</p>`).join('')).join('')}`).join('')}</body></html>`
      download(name + '.doc', html, 'application/msword')
    }
  }
  const words = scenesWords(scenes)
  const showEn = lang !== 'ta', showTa = lang !== 'en'

  return (
    <div className="chapter">
      <div className="tabs" role="tablist">
        {(['write', 'read', 'versions'] as Tab[]).map(t => <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>{t === 'write' ? 'Write' : t === 'read' ? 'Read' : 'Versions'}</button>)}
        <span className="grow" />
        <div className="seg" role="group" aria-label="Languages shown">
          {(['both', 'en', 'ta'] as Lang[]).map(l => <button key={l} className={lang === l ? 'on' : ''} onClick={() => setLang(l)}>{l === 'both' ? 'Both' : l === 'en' ? 'English' : 'தமிழ்'}</button>)}
        </div>
      </div>
      {err && <p className="error">{err}</p>}

      {tab === 'write' && (
        <div className={`writer2 cols-${lang}`}>
          <input className="ptitle" value={title} onChange={e => setTitle(e.target.value)} aria-label="Chapter title" lang={isTamilPara(title) ? 'ta' : undefined} />
          {!saved.scenes?.length && <p className="note">This chapter was split into scenes and paragraphs from its text. Check it, then Save to keep this layout.</p>}
          {scenes.map((s, si) => (
            <section key={s.id} id={'scene-' + s.id} className="scene">
              <header className="scene-h">
                <input className="stitle" value={s.title} onChange={e => setScene(s.id, x => ({ ...x, title: e.target.value }))} aria-label="Scene title" lang={isTamilPara(s.title) ? 'ta' : undefined} />
                <span className="muted small">{sceneWords(s).toLocaleString()} words</span>
                <button className="btn sm" title="Translate every row that has only one language" onClick={() => trMissing(s)} disabled={s.rows.some(r => busy.has(r.id))}>Translate missing</button>
                <button className="icon" title="Move scene up" onClick={() => moveScene(s.id, -1)} disabled={si === 0}>↑</button>
                <button className="icon" title="Move scene down" onClick={() => moveScene(s.id, 1)} disabled={si === scenes.length - 1}>↓</button>
                {si < scenes.length - 1 && <button className="icon" title="Join with the next scene" onClick={() => joinNext(s.id)}>⤓</button>}
                <button className="icon danger" title="Remove scene" onClick={() => removeScene(s.id)}>✕</button>
              </header>
              <div className="cols-h" aria-hidden>{showEn && <span>English</span>}{showTa && <span lang="ta">தமிழ்</span>}</div>
              {s.rows.map((r, ri) => (
                <div key={r.id} className={`row2 t-${r.type}`} data-row={r.id}>
                  <div className="row-tools">
                    <select value={r.type} onChange={e => setRow(s.id, { ...r, type: e.target.value as RowType })} aria-label="Kind of paragraph">{ROW_TYPES.map(t => <option key={t}>{t}</option>)}</select>
                    <button className="tool" title="Translate English to Tamil" disabled={busy.has(r.id) || !r.en.trim()} onClick={() => tr(s, r, 'en').catch(() => {})}>{busy.has(r.id) ? '…' : 'EN→த'}</button>
                    <button className="tool" title="Translate Tamil to English" disabled={busy.has(r.id) || !r.ta.trim()} onClick={() => tr(s, r, 'ta').catch(() => {})}>{busy.has(r.id) ? '…' : 'த→EN'}</button>
                    <button className="tool" title="Add a paragraph below" onClick={() => addRowAfter(s.id, r.id, r.type)}>＋</button>
                    {ri > 0 && <button className="tool" title="Start a new scene from this paragraph" onClick={() => splitAt(s.id, r.id)}>✂</button>}
                    <button className="tool" title="Delete this paragraph" onClick={() => removeRow(s.id, r.id)}>✕</button>
                    <span className="muted tiny">{rowWords(r) || ''}</span>
                  </div>
                  <div className="cells">
                    {showEn && <Cell value={r.en} lang="en" onChange={v => setRow(s.id, { ...r, en: v })} onEnter={() => addRowAfter(s.id, r.id, r.type)} />}
                    {showTa && <Cell value={r.ta} lang="ta" onChange={v => setRow(s.id, { ...r, ta: v })} onEnter={() => addRowAfter(s.id, r.id, r.type)} />}
                  </div>
                </div>
              ))}
              <button className="btn ghost sm" onClick={() => addRowAfter(s.id, null)}>＋ Paragraph</button>
            </section>
          ))}
          <button className="btn" onClick={() => { const n = emptyScene(`Scene ${scenes.length + 1}`); setScenes(l => [...l, n]); setTimeout(() => document.getElementById('scene-' + n.id)?.scrollIntoView({ behavior: 'smooth' }), 50) }}>＋ Add a scene</button>
          <div className="bar">
            <span>{words.toLocaleString()} words · {scenes.length} scenes</span>
            <span className={`savestate ${dirty ? 'dirty' : ''}`}>{dirty ? 'Unsaved changes' : `Saved ${fmtTime(saved.updatedAt)}`}</span>
            <span className="grow" />
            {dirty && saved.scenes?.length ? <button className="btn ghost" onClick={() => { setTitle(saved.title); setScenes(scenesOf(saved)) }}>Undo changes</button> : null}
            <button className="btn primary" disabled={!dirty || !title.trim() || saving} onClick={save}>{saving ? 'Saving…' : 'Save chapter'}</button>
          </div>
          <p className="muted small">Enter adds a new paragraph below; Shift+Enter makes a line break inside one. Ctrl+S saves. Each save keeps the old chapter under Versions.</p>
        </div>
      )}

      {tab === 'read' && (
        <article className={`reader ${lang === 'ta' ? 'ta' : ''}`}>
          <h1 lang={isTamilPara(title) ? 'ta' : undefined}>{title}</h1>
          <p className="meta">{words.toLocaleString()} words · <button className="link" onClick={() => exp('doc', lang)}>Word file</button> · <button className="link" onClick={() => exp('txt', lang)}>Text file</button></p>
          {scenes.map(s => (
            <section key={s.id} id={'scene-' + s.id}>
              <h2 lang={isTamilPara(s.title) ? 'ta' : undefined}>{s.title}</h2>
              {s.rows.map(r => lang === 'both' && r.en && r.ta
                ? <div key={r.id} className="pairread"><p>{r.en}</p><p lang="ta">{r.ta}</p></div>
                : <p key={r.id} lang={(lang === 'ta' ? r.ta || r.en : r.en || r.ta) === r.ta ? 'ta' : undefined}>{lang === 'ta' ? r.ta || r.en : r.en || r.ta}</p>)}
            </section>
          ))}
        </article>
      )}

      {tab === 'versions' && <ChapterVersions story={story} part={saved} now={scenesText(scenes)} onRestore={v => {
        if (dirty && saved.scenes?.length && !confirm('You have unsaved changes. Restoring replaces them. Go on?')) return
        setTitle(v.title); setScenes(v.scenes?.length ? v.scenes : textToScenes(v.text, v.title)); setTab('write')
      }} />}

      <div className="row end">
        {saved.archived
          ? <button className="btn sm" onClick={async () => { await setArchived(story.id, part.id, false); onSaved() }}>Restore from archive</button>
          : <button className="btn ghost sm" onClick={async () => { if (!leaveOk()) return; dirtyRef.current = false; await setArchived(story.id, part.id, true); onSaved(); go(story.id) }}>Move chapter to archive</button>}
      </div>
    </div>
  )
}

/** A paragraph box that grows with its text. Enter adds a new paragraph; Shift+Enter breaks the line. */
function Cell({ value, lang, onChange, onEnter }: { value: string; lang: 'en' | 'ta'; onChange: (s: string) => void; onEnter: () => void }) {
  const ref = useRef<HTMLTextAreaElement>(null)
  useEffect(() => { const t = ref.current; if (t) { t.style.height = 'auto'; t.style.height = t.scrollHeight + 2 + 'px' } }, [value])
  return <textarea ref={ref} rows={1} className={`cell ${lang}`} lang={lang} value={value} placeholder={lang === 'en' ? 'English' : 'தமிழ்'} spellCheck={lang === 'en'}
    onChange={e => onChange(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); onEnter() } }} />
}

function ChapterVersions({ story, part, now, onRestore }: { story: Story; part: Part; now: string; onRestore: (v: Version) => void }) {
  const [list, setList] = useState<Version[] | null>(null)
  const [sel, setSel] = useState<Version | null>(null)
  useEffect(() => { listVersions(story.id, part.id).then(setList, () => setList([])) }, [story.id, part.id, part.updatedAt])
  if (!list) return <p className="muted">Loading versions…</p>
  if (!list.length) return <p className="muted">No earlier versions yet. Each time you save, the chapter as it was is kept here.</p>
  const d = sel ? diff(partText(sel), now) : null
  return (
    <div className="versions">
      <ul className="vlist">{list.map(v => <li key={v.id}><button className={sel?.id === v.id ? 'on' : ''} onClick={() => setSel(v)}>{fmtTime(v.savedAt)}<small>{v.words.toLocaleString()} words</small></button></li>)}</ul>
      {sel && d && (
        <div className="vview">
          <div className="row"><button className="btn primary" onClick={() => onRestore(sel)}>Restore this version</button></div>
          <pre className="diff">{d.map((l, i) => <div key={i} className={l.t}>{l.t === 'add' ? '+ ' : l.t === 'del' ? '− ' : '  '}{l.s}</div>)}</pre>
          <p className="muted small">Lines marked − are only in this version; lines marked + are only in the chapter as it is now. Restoring puts it back in the editor for you to save.</p>
        </div>
      )}
    </div>
  )
}
