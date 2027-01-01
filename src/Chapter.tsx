// A chapter: its scenes in order, each scene a list of rows with English beside Tamil.
// Modelled on AI Director Studio's manuscript editor: per-row type, EN→த and த→EN, translate missing rows, versions.
// Translation goes through Claude: rows are copied to the clipboard for the translator page, and its answer is pasted back.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { go } from './App'
import { auth, listVersions, partText, savePart, setArchived, type Part, type Story, type Version } from './data'
import { msg } from './Library'
import { emptyRow, emptyScene, isTamilPara, rid, ROW_TYPES, rowWords, sceneWords, scenesText, scenesWords, textToScenes, unwrap, type Row, type RowType, type Scene } from './scenes'
import { translatorUrl } from './config'
import { ArtPanel } from './Art'
import { listCharacters, listImages, type Img } from './studio'
import { claudeLinked, openedByTranslator, translateViaClaude } from './claudeLink'
import { diff, download, fmtTime, safeName } from './util'
import { WorldNotes } from './BibleForms'
import { listWorlds, type World } from './worlds'
import { describeSend, filmFile, saveStudioSettings, sendToStudio, studioSettings } from './film'
import { ListenPlayer } from './Tools'

type Tab = 'write' | 'read' | 'versions'
type Lang = 'both' | 'en' | 'ta'

/** Parts saved before scenes existed get their scenes from their text the first time they open. */
export const scenesOf = (p: Part): Scene[] => p.scenes?.length
  ? p.scenes.map(s => ({ ...s, rows: s.rows.map(r => ({ ...r, en: unwrap(r.en), ta: unwrap(r.ta) })) }))
  : textToScenes(p.text, p.title)

export const dirtyRef = { current: false }
export const leaveOk = () => !dirtyRef.current || confirm('Discard unsaved changes?')

export function ChapterView({ story, part, sceneId, onSaved }: { story: Story; part: Part; sceneId?: string; onSaved: () => void }) {
  const [tab, setTab] = useState<Tab>('write')
  const [saved, setSaved] = useState<Part>(part)
  const [title, setTitle] = useState(part.title)
  const [scenes, setScenes] = useState<Scene[]>(() => scenesOf(part))
  const [lang, setLang] = useState<Lang>(() => (localStorage.getItem('sd-lang') as Lang) || 'both')
  const [tr, setTr] = useState<{ sceneId: string; count: number; copied: boolean; paste: boolean; text: string; note: string; auto?: boolean } | null>(null)
  const scenesRef = useRef(scenes); scenesRef.current = scenes
  const [folded, setFolded] = useState<Set<string>>(new Set())
  const fold = (id: string) => setFolded(f => { const n = new Set(f); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const [noteOff, setNoteOff] = useState(false)
  const [focus, setFocus] = useState(false)
  const [art, setArt] = useState<Scene | null>(null)
  // Uploaded pictures for this chapter's scenes, newest first, shown like illustrations in a printed book.
  const [pics, setPics] = useState<Img[]>([])
  useEffect(() => { if (!art) listImages({ storyId: story.id }).then(l => setPics(l.filter(i => i.chapterId === part.id && i.kind === 'upload')), () => {}) }, [story.id, part.id, art])
  const [zoom, setZoom] = useState<Img | null>(null)
  const [hear, setHear] = useState<'ta' | 'en'>(() => (localStorage.getItem('sd-hear') as 'ta' | 'en') || (lang === 'en' ? 'en' : 'ta'))
  const [speaking, setSpeaking] = useState<string | null>(null)
  const [listen, setListen] = useState(() => localStorage.getItem('sd-listen-open') === '1')
  const showListen = (v: boolean) => { setListen(v); localStorage.setItem('sd-listen-open', v ? '1' : '') }
  const onAt = useCallback((id: string | null) => { setSpeaking(id); if (id) document.querySelector(`[data-rid="${id}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }) }, [])
  const hearParas = useMemo(() => scenes.flatMap(s => s.rows.map(r => ({ id: r.id, text: (hear === 'ta' ? r.ta || r.en : r.en || r.ta).trim() }))).filter(p => p.text), [scenes, hear])
  const picFor = (sid?: string) => pics.filter(i => (sid ? i.sceneId === sid : !i.sceneId))
  const [cast, setCast] = useState('')
  useEffect(() => { if (art && !cast) listCharacters().then(l => setCast(l.filter(c => c.storyIds.includes(story.id)).map(c => `${c.name}${c.look ? ': ' + c.look : ''}`).join('; ') || ' '), () => {}) }, [art, cast, story.id])
  useEffect(() => { document.body.classList.toggle('sd-focus', focus); return () => document.body.classList.remove('sd-focus') }, [focus])
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState('')
  const [sendNote, setSendNote] = useState('')
  const [worlds, setWorlds] = useState<World[]>([])
  useEffect(() => { listWorlds().then(l => setWorlds(l.filter(w => w.storyIds.includes(story.id))), () => {}) }, [story.id])
  const base = useMemo(() => JSON.stringify(scenesOf(saved)), [saved])
  const dirty = title !== saved.title || JSON.stringify(scenes) !== base || !saved.scenes?.length || base !== JSON.stringify(saved.scenes)
  // Only your own edits hold you on the page; the automatic line joining alone doesn't.
  const edited = title !== saved.title || JSON.stringify(scenes) !== base
  useEffect(() => { dirtyRef.current = edited && !!saved.scenes?.length }, [edited, saved.scenes])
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

  /** Copies the rows to translate as JSON for the Claude translator page. */
  const sendToClaude = (scene: Scene, rows: { r: Row; from: 'en' | 'ta' }[]) => {
    setErr('')
    if (!rows.length) { setErr('Every paragraph in this scene already has both English and Tamil.'); return }
    const payload = JSON.stringify({ format: 'story-desk-translate', story: story.title, chapter: title, scene: scene.title, sceneId: scene.id,
      rows: rows.map(({ r, from }) => ({ id: r.id, type: r.type, from, text: from === 'en' ? r.en : r.ta })) })
    const base = { sceneId: scene.id, count: rows.length, paste: false, text: '', note: '' }
    if (claudeLinked()) {
      setTr({ ...base, copied: false, auto: true, note: import.meta.env.MODE === 'claude' ? 'Claude is translating… (the first time, Claude asks to be allowed)' : 'Claude is translating… (the first time, allow Claude in the translator tab)' })
      translateViaClaude(JSON.parse(payload), (d, t) => setTr(x => x && x.auto ? { ...x, note: `Claude is translating… ${Math.min(d, t)} of ${t}` } : x))
        .then(rows => applyRows(rows), e => setTr(x => x && { ...x, note: msg(e) }))
      return
    }
    navigator.clipboard.writeText(payload).then(() => setTr({ ...base, copied: true }), () => setTr({ ...base, copied: false, text: payload }))
  }
  const trMissing = (scene: Scene) => sendToClaude(scene, scene.rows
    .filter(r => (r.en.trim() && !r.ta.trim()) || (r.ta.trim() && !r.en.trim()))
    .map(r => ({ r, from: r.en.trim() ? 'en' as const : 'ta' as const })))
  /** Puts the translator's answer into the matching paragraphs, by their ids. */
  const applyTranslations = (raw: string) => {
    let j: { format?: string; rows?: { id?: string; en?: string; ta?: string }[] }
    try { j = JSON.parse(raw.trim()) } catch { setTr(t => t && { ...t, paste: true, note: 'That is not the translator\'s answer. Press Copy on the translator page, then try again.' }); return }
    if (j?.format !== 'story-desk-translated' || !Array.isArray(j.rows)) { setTr(t => t && { ...t, paste: true, note: 'That is not the translator\'s answer. Press Copy on the translator page, then try again.' }); return }
    applyRows(j.rows)
  }
  const applyRows = (list: { id?: string; en?: string; ta?: string }[]) => {
    const got = new Map(list.filter(x => x && x.id).map(x => [String(x.id), x]))
    const n = scenesRef.current.reduce((k, s) => k + s.rows.filter(r => got.has(r.id)).length, 0)
    setScenes(l => l.map(s => ({ ...s, rows: s.rows.map(r => {
      const x = got.get(r.id); if (!x) return r
      return { ...r, ...(typeof x.en === 'string' && x.en.trim() ? { en: x.en.trim() } : {}), ...(typeof x.ta === 'string' && x.ta.trim() ? { ta: x.ta.trim() } : {}) }
    }) })))
    setTr(t => t && { ...t, paste: false, text: '', note: n ? `Filled ${n} paragraph${n > 1 ? 's' : ''}. Check them, then Save chapter.` : 'None of those paragraphs are in this chapter. Copy the answer for this scene and try again.' })
  }
  const pasteTranslations = () => {
    if (!navigator.clipboard?.readText) { setTr(t => t && { ...t, paste: true, note: '' }); return }
    navigator.clipboard.readText().then(applyTranslations, () => setTr(t => t && { ...t, paste: true, note: '' }))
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
  /** Film file: this chapter and the story's characters, for the Film planner page. */
  const expFilm = async (l: Lang) => {
    try {
      const cast = await listCharacters().catch(() => [])
      const file = filmFile(story, { id: part.id, title }, scenes, cast, l)
      download(safeName(`${story.title} - ${title}`) + '.film.json', JSON.stringify(file, null, 2), 'application/json')
    } catch (e) { setErr(e instanceof Error ? e.message : 'Could not make the film file.') }
  }
  /** Sends this chapter to the video studio; the first time, asks for its address and send key (kept on this device). */
  const sendFilm = async (l: Lang, setup = false) => {
    let { url, key } = studioSettings()
    if (setup || !url) {
      const u = prompt('Video studio address (for example http://localhost:4000)', url || 'http://localhost:4000'); if (!u) return
      const k = prompt('Send key (leave empty to use your Google sign-in)', key); if (k === null) return
      saveStudioSettings(u, k); ({ url, key } = studioSettings())
      if (setup) { setSendNote('Video studio settings saved on this device.'); return }
    }
    setSendNote('Sending…'); setErr('')
    try {
      const cast = await listCharacters().catch(() => [])
      setSendNote(describeSend(await sendToStudio(filmFile(story, { id: part.id, title }, scenes, cast, l), fetch, async () => (await auth?.currentUser?.getIdToken()) ?? null)))
    } catch (e) { setSendNote(''); setErr(e instanceof Error ? e.message : 'Could not send.') }
  }
  const words = scenesWords(scenes)
  const showEn = lang !== 'ta', showTa = lang !== 'en'

  return (
    <div className="chapter">
      <div className="tabs" role="tablist">
        {(['write', 'read', 'versions'] as Tab[]).map(t => <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>{t === 'write' ? 'Write' : t === 'read' ? 'Read' : 'Versions'}</button>)}
        <span className="grow" />
        <button className={`tool wide ${focus ? 'on' : ''}`} title="Hide everything but the page" onClick={() => setFocus(!focus)}>{focus ? 'Exit focus' : 'Focus'}</button>
        <div className="seg" role="group" aria-label="Languages shown">
          {(['both', 'en', 'ta'] as Lang[]).map(l => <button key={l} className={lang === l ? 'on' : ''} onClick={() => setLang(l)}>{l === 'both' ? 'Both' : l === 'en' ? 'English' : 'தமிழ்'}</button>)}
        </div>
      </div>
      {err && <p className="error">{err}</p>}
      {tab === 'write' && <WorldNotes worlds={worlds} />}
      {sendNote && <p className="note slim" role="status">{sendNote} <button className="link" onClick={() => setSendNote('')}>Hide</button></p>}

      {tab === 'write' && (
        <div className={`writer2 cols-${lang}`}>
          <input className="ptitle" value={title} onChange={e => setTitle(e.target.value)} aria-label="Chapter title" lang={isTamilPara(title) ? 'ta' : undefined} />
          {!saved.scenes?.length && !noteOff && <p className="note slim">Split into scenes and paragraphs from the old text. Save to keep this layout. <button className="link" onClick={() => setNoteOff(true)}>Hide</button></p>}
          {saved.scenes?.length && base !== JSON.stringify(saved.scenes) && !noteOff ? <p className="note slim">I joined lines that were broken in the middle of sentences. Save to keep it. <button className="link" onClick={() => setNoteOff(true)}>Hide</button></p> : null}
          {scenes.map((s, si) => (
            <section key={s.id} id={'scene-' + s.id} className={`scene ${folded.has(s.id) ? 'folded' : ''}`}>
              {!folded.has(s.id) && picFor(s.id)[0] && <Illustration img={picFor(s.id)[0]} more={picFor(s.id).length - 1} small onOpen={() => setArt(s)} />}
              <header className="scene-h">
                <button className="fold" title={folded.has(s.id) ? 'Show this scene' : 'Fold this scene'} aria-expanded={!folded.has(s.id)} onClick={() => fold(s.id)}>{folded.has(s.id) ? '▸' : '▾'}</button>
                <input className="stitle" value={s.title} onChange={e => setScene(s.id, x => ({ ...x, title: e.target.value }))} aria-label="Scene title" lang={isTamilPara(s.title) ? 'ta' : undefined} />
                <span className="muted small">{sceneWords(s).toLocaleString()} words</span>
                <span className="scene-tools">
                <button className="icon" title="Images and illustration prompt for this scene" onClick={() => setArt(s)}>🖼</button>
                <button className="tool wide" title="Translate every paragraph that has only one language, with Claude" onClick={() => trMissing(s)}>EN ⇄ த Translate</button>
                <button className="icon" title="Move scene up" onClick={() => moveScene(s.id, -1)} disabled={si === 0}>↑</button>
                <button className="icon" title="Move scene down" onClick={() => moveScene(s.id, 1)} disabled={si === scenes.length - 1}>↓</button>
                {si < scenes.length - 1 && <button className="icon" title="Join with the next scene" onClick={() => joinNext(s.id)}>⤓</button>}
                <button className="icon danger" title="Remove scene" onClick={() => removeScene(s.id)}>✕</button>
                </span>
              </header>
              {tr?.sceneId === s.id && (
                <div className="trpanel">
                  {tr.auto ? <p>{import.meta.env.MODE === 'claude' ? `Claude is translating ${tr.count} paragraph${tr.count > 1 ? 's' : ''}.` : `Sent ${tr.count} paragraph${tr.count > 1 ? 's' : ''} to the Claude translator tab.`}</p> : <p>{tr.copied ? `Copied ${tr.count} paragraph${tr.count > 1 ? 's' : ''} for Claude.` : `Your browser didn't let me copy. Select the box below and copy it.`} {openedByTranslator() ? ' Go to your Claude translator tab, paste, press Translate, then Copy. Come back here and press Paste translations. To skip this next time, press "Open Story Desk linked to Claude" there.' : ' Open the translator, paste, press Translate, then Copy. Come back here and press Paste translations.'}</p>}
                  {!tr.auto && !tr.copied && tr.text && <textarea className="trbox" readOnly value={tr.text} onFocus={e => e.currentTarget.select()} />}
                  {!tr.auto && <div className="row">
                    {!openedByTranslator() && <a className="btn primary sm" href={translatorUrl} target="_blank" rel="noopener">Open the Claude translator</a>}
                    <button className="btn sm" onClick={pasteTranslations}>Paste translations</button>
                    <button className="btn ghost sm" onClick={() => setTr(null)}>Close</button>
                  </div>}
                  {tr.auto && <div className="row"><button className="btn ghost sm" onClick={() => setTr(null)}>Close</button></div>}
                  {tr.paste && <textarea className="trbox" placeholder="Paste the translator's answer here" onChange={e => e.target.value.trim() && applyTranslations(e.target.value)} />}
                  {tr.note && <p className="muted small">{tr.note}</p>}
                </div>
              )}
              <div className="cols-h" aria-hidden>{showEn && <span>English</span>}{showTa && <span lang="ta">தமிழ்</span>}</div>
              {s.rows.map((r, ri) => (
                <div key={r.id} className={`row2 t-${r.type}`} data-row={r.id}>
                  <div className="row-tools">
                    <select value={r.type} onChange={e => setRow(s.id, { ...r, type: e.target.value as RowType })} aria-label="Kind of paragraph">{ROW_TYPES.map(t => <option key={t}>{t}</option>)}</select>
                    <button className="tool" title="Translate this English paragraph to Tamil with Claude" disabled={!r.en.trim()} onClick={() => sendToClaude(s, [{ r, from: 'en' }])}>EN→த</button>
                    <button className="tool" title="Translate this Tamil paragraph to English with Claude" disabled={!r.ta.trim()} onClick={() => sendToClaude(s, [{ r, from: 'ta' }])}>த→EN</button>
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

      {zoom && <div className="lightbox" role="dialog" aria-label={zoom.title} onClick={() => setZoom(null)}><img src={zoom.data} alt={zoom.title} /></div>}
      {art && <ArtPanel target={{ kind: 'scene', storyId: story.id, chapterId: part.id, sceneId: art.id, title: art.title, text: scenesText([art], 'en'), cast: cast.trim() }} onClose={() => setArt(null)} />}

      {tab === 'read' && (
        <article className={`reader ${lang === 'ta' ? 'ta' : ''}`}>
          <h1 lang={isTamilPara(title) ? 'ta' : undefined}>{title}</h1>
          {picFor()[0] && <Illustration img={picFor()[0]} onOpen={() => setZoom(picFor()[0])} />}
          <p className="meta">{words.toLocaleString()} words · <button className="link" onClick={() => exp('doc', lang)}>Word file</button> · <button className="link" onClick={() => exp('txt', lang)}>Text file</button> · <button className="link" title="For the Film planner page" onClick={() => void expFilm(lang)}>Film file</button> · {import.meta.env.MODE !== 'claude' && <><button className="link" title="Send this chapter to the video studio (sending again updates it)" onClick={() => void sendFilm(lang)}>Send to video studio</button> <button className="link" title="Change the video studio address or send key" aria-label="Video studio settings" onClick={() => void sendFilm(lang, true)}>⚙</button> · </>}<button className="link" aria-pressed={listen} onClick={() => showListen(!listen)}>🔊 Listen</button></p>
          {listen && <ListenPlayer paras={hearParas} lang={hear} onLang={l => { setHear(l); localStorage.setItem('sd-hear', l) }} onAt={onAt} onClose={() => showListen(false)} />}
          {scenes.map(s => (
            <section key={s.id} id={'scene-' + s.id}>
              {!(scenes.length === 1 && s.title.trim() === title.trim()) && <h2 lang={isTamilPara(s.title) ? 'ta' : undefined}>{s.title}</h2>}
              {picFor(s.id)[0] && <Illustration img={picFor(s.id)[0]} onOpen={() => setZoom(picFor(s.id)[0])} />}
              {s.rows.map(r => lang === 'both' && r.en && r.ta
                ? <div key={r.id} data-rid={r.id} className={`pairread ${speaking === r.id ? 'speaking' : ''}`}><p>{r.en}</p><p lang="ta">{r.ta}</p></div>
                : <p key={r.id} data-rid={r.id} className={speaking === r.id ? 'speaking' : undefined} lang={(lang === 'ta' ? r.ta || r.en : r.en || r.ta) === r.ta ? 'ta' : undefined}>{lang === 'ta' ? r.ta || r.en : r.en || r.ta}</p>)}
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

/** A picture set into the page like a book illustration. */
function Illustration({ img, more = 0, small, onOpen }: { img: Img; more?: number; small?: boolean; onOpen: () => void }) {
  // A file name like "Gemini_Generated_Image_x1y2" or "IMG_2041" is not a caption.
  const cap = /^(gemini[_ ]generated|img[_-]?\d|image[_ -]?\d|photo[_ -]?\d|pxl_|dsc|screenshot|chatgpt image)/i.test(img.title) || /[_-][0-9a-z]{8,}$/i.test(img.title) ? '' : img.title
  return (
    <figure className={`illus ${small ? 'small' : ''}`}>
      <button className="illus-img" onClick={onOpen} title={small ? 'Open the images for this scene' : 'See it larger'}><img src={img.data} alt={img.title} loading="lazy" /></button>
      {(cap || more > 0) && <figcaption>{cap}{cap && more > 0 ? ' · ' : ''}{more > 0 ? `${more} more in 🖼` : ''}</figcaption>}
    </figure>
  )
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
      <ul className="vlist">{list.map(v => <li key={v.id}><button className={sel?.id === v.id ? 'on' : ''} onClick={() => setSel(v)}>{fmtTime(v.savedAt)}<small>{v.words.toLocaleString()} words{v.note ? ` · ${v.note}` : ''}</small></button></li>)}</ul>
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
