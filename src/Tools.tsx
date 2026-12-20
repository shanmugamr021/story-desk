// Writing tools: continuity check, listen mode, contests, story timeline, publisher export and book reviews.
import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { getStory, listParts, listStories, partText, words, type Part, type Story } from './data'
import { getPlan, listBooks, listCharacters, saveIssue, type Book, type Character } from './studio'
import { askClaude, claudeLinked } from './claudeLink'
import { askInChat } from './askBus'
import { scenesOf } from './Chapter'
import { msg } from './Library'
import { Cover, coverAuthor, coverTitle } from './Extras'
import { listProjects, type Project } from './projects'
import { isTamilPara } from './scenes'
import { download, fmtDate, isTamil, safeName } from './util'
import { AZURE_VOICES, CLAUDE_VOICES, claudeVoiceReady, getVoices, isNatural, loadSettings, rankVoices, saveSettings, Speaker, voiceLabel, type Lang, type VoiceSettings } from './speech'
import {
  BASE_RULES, CONT_ASK, TIMELINE_ASK, TL_COLORS, deleteContest, deleteReview, thinaiTemplate, getCont, getRules, getTimeline, listContests, listReviews, localCheck, newId,
  saveCont, saveContest, saveReview, saveRules, saveTimeline,
  type Contest, type ContCheck, type ContItem, type Review, type SpellRule, type Timeline, type TItem,
} from './tools'

const enc = encodeURIComponent
const slink = (s: string, p?: string) => `#/s/${enc(s)}${p ? '/' + enc(p) : ''}`
const ta = (s?: string) => isTamil(s) ? 'ta' : undefined
const pen = () => { try { return localStorage.getItem('sd-pen-name') || '' } catch { return '' } }
const setPen = (v: string) => { try { localStorage.setItem('sd-pen-name', v) } catch { /* private mode */ } }

// ================= Continuity =================
const KIND_LABEL: Record<string, string> = { spelling: 'Spelling rule', name: 'Name', timeline: 'Timeline slip', thread: 'Dropped thread', other: 'Other' }
export function ContinuityView({ story, parts }: { story: Story; parts: Part[] }) {
  const chapters = useMemo(() => parts.filter(p => p.kind === 'chapter' && !p.archived).map(p => ({ ...p, scenes: scenesOf(p) })), [parts])
  const [check, setCheck] = useState<ContCheck | null | undefined>(undefined)
  const [rules, setRules] = useState<SpellRule[]>([])
  const [cast, setCast] = useState<Character[]>([])
  const [busy, setBusy] = useState('')
  const [err, setErr] = useState('')
  const [editRules, setEditRules] = useState(false)
  useEffect(() => {
    Promise.all([getCont(story.id), getRules(), listCharacters()]).then(([c, r, ch]) => { setCheck(c); setRules(r); setCast(ch.filter(x => x.storyIds?.includes(story.id))) }, e => setErr(msg(e)))
  }, [story.id])
  const keepStates = (old: ContItem[] | undefined, fresh: ContItem[]) => fresh.map(i => ({ ...i, state: old?.find(o => o.id === i.id)?.state ?? 'open' }))
  const runLocal = async () => {
    const items = keepStates(check?.local, localCheck(chapters, [...BASE_RULES, ...rules], cast))
    const c: ContCheck = { ...(check ?? {}), at: Date.now(), local: items }
    setCheck(c); await saveCont(story.id, c).catch(e => setErr(msg(e)))
  }
  const runClaude = async () => {
    setBusy('Claude is reading every chapter…'); setErr('')
    try {
      const tl = await getTimeline(story.id)
      const tlText = tl ? tl.items.filter(i => i.partId).map(i => `${parts.find(p => p.id === i.partId)?.title}: ${i.land}, ${tl.unit} ${i.year}`).join('; ') : ''
      let body = chapters.map(p => `## ${p.title}\n${partText(p)}`).join('\n\n')
      if (body.length > 170000) body = body.slice(0, 170000) + '\n[The rest is cut for length.]'
      const castText = cast.map(c => `${c.name}${c.otherNames ? ` (also ${c.otherNames})` : ''}${c.role ? ': ' + c.role : ''}`).join('; ')
      const { value } = await askClaude(CONT_ASK(story.title, castText, tlText, body), { json: true, careful: true })
      const raw = (value as { items?: { kind?: string; title?: string; detail?: string; chapter?: string }[] })?.items ?? []
      const items: ContItem[] = raw.filter(x => x?.title).map(x => ({ id: 'cl-' + newId(), kind: (['timeline', 'name', 'thread'].includes(x.kind ?? '') ? x.kind : 'other') as ContItem['kind'], title: String(x.title), detail: x.detail ? String(x.detail) : undefined, chapterId: chapters.find(c => c.title.trim() === String(x.chapter ?? '').trim())?.id, state: 'open' }))
      const c: ContCheck = { ...(check ?? { local: [] }), at: check?.at ?? Date.now(), claude: items, claudeAt: Date.now() }
      setCheck(c); await saveCont(story.id, c)
    } catch (e) { setErr(msg(e)) } finally { setBusy('') }
  }
  const setState = async (it: ContItem, state: ContItem['state']) => {
    if (!check) return
    if (state === 'added') await saveIssue(story.id, { title: it.title, detail: it.detail, kind: 'continuity', chapterId: it.chapterId, status: 'open', at: Date.now() }, `Added from Continuity: ${it.title}`)
    const upd = (l?: ContItem[]) => l?.map(x => x.id === it.id ? { ...x, state } : x)
    const c = { ...check, local: upd(check.local) ?? [], claude: upd(check.claude) }
    setCheck(c); await saveCont(story.id, c).catch(e => setErr(msg(e)))
  }
  const all = [...(check?.local ?? []), ...(check?.claude ?? [])]
  const open = all.filter(i => (i.state ?? 'open') === 'open')
  const doneN = all.length - open.length
  const chTitle = (id?: string) => chapters.find(c => c.id === id)?.title
  return (
    <div className="tool-page">
      <h1 className="ptitle2">Continuity check</h1>
      <p className="muted small">Checks names and spellings, your own spelling rules, timeline slips and dropped threads across {chapters.length} chapter{chapters.length === 1 ? '' : 's'}.</p>
      <div className="row tight">
        <button className="btn primary" onClick={runLocal} disabled={!chapters.length}>Check names and spellings</button>
        <button className="btn" onClick={runClaude} disabled={!!busy || !claudeLinked() || !chapters.length} title={claudeLinked() ? '' : 'Open Story Desk from the Claude translator page to use this'}>Ask Claude for timeline slips and dropped threads</button>
        <button className="btn ghost" onClick={() => setEditRules(!editRules)} aria-expanded={editRules}>Spelling rules</button>
      </div>
      {!claudeLinked() && <p className="tiny muted">The timeline and dropped-thread check needs Claude: open Story Desk from the Claude translator page. The name and spelling check works without it.</p>}
      {busy && <p className="note slim">{busy}</p>}
      {err && <p className="error">{err}</p>}
      {editRules && <RulesEditor rules={rules} onSave={async r => { await saveRules(r); setRules(r); setEditRules(false) }} />}
      {check === undefined ? <p className="muted">Loading…</p> : !check ? <p className="muted">No check yet. Press a button above.</p> : (
        <>
          <p className="tiny muted">Names and spellings checked {fmtDate(check.at)}{check.claudeAt ? ` · Claude checked ${fmtDate(check.claudeAt)}` : ''} · {open.length} open{doneN ? `, ${doneN} handled` : ''}{!cast.length ? ' · No characters are linked to this story, so names were taken from the text. Link characters on the Characters page for a closer check.' : ''}</p>
          {!open.length && <p className="note slim">Nothing open. {all.length ? 'Everything found has been handled.' : 'No problems found.'}</p>}
          <ul className="cont-list">
            {open.map(it => (
              <li key={it.id} className={`card cont k-${it.kind}`}>
                <div className="row between tight"><span className="tag">{KIND_LABEL[it.kind]}</span>{it.chapterId && <a className="small" href={slink(story.id, it.chapterId)} lang={ta(chTitle(it.chapterId))}>{chTitle(it.chapterId)}</a>}</div>
                <strong lang={ta(it.title)}>{it.title}</strong>
                {it.detail && <p className="small" lang={ta(it.detail)}>{it.detail}</p>}
                <div className="row tight">
                  <button className="btn sm" onClick={() => setState(it, 'added')}>Add as issue</button>
                  <button className="btn sm ghost" onClick={() => askInChat(`Continuity question about "${it.title}". ${it.detail ?? ''} How should I fix this?`)}>Ask in chat</button>
                  <button className="link small" onClick={() => setState(it, 'dismissed')}>Dismiss</button>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}
function RulesEditor({ rules, onSave }: { rules: SpellRule[]; onSave: (r: SpellRule[]) => Promise<void> }) {
  const [list, setList] = useState<SpellRule[]>(rules.length ? rules : [{ wrong: '', right: '' }])
  return (
    <div className="card rules">
      <p className="tiny muted">Your spelling rules, checked in every story: the wrong spelling, then the right one.</p>
      {list.map((r, i) => (
        <div key={i} className="row tight"><input placeholder="Wrong" value={r.wrong} onChange={e => setList(list.map((x, j) => j === i ? { ...x, wrong: e.target.value } : x))} />
          <span>→</span><input placeholder="Right" value={r.right} onChange={e => setList(list.map((x, j) => j === i ? { ...x, right: e.target.value } : x))} />
          <button className="icon" title="Remove" onClick={() => setList(list.filter((_, j) => j !== i))}>✕</button></div>
      ))}
      <div className="row tight"><button className="btn sm" onClick={() => setList([...list, { wrong: '', right: '' }])}>+ Add a rule</button><button className="btn sm primary" onClick={() => onSave(list.filter(r => r.wrong.trim() && r.right.trim()))}>Save rules</button></div>
    </div>
  )
}

// ================= Listen =================
export type Para = { id: string; text: string }
/** A slim player fixed to the foot of the screen. Voice, language and speed sit behind the settings button. */
export function ListenPlayer({ paras, lang, onLang, onAt, onClose }: { paras: Para[]; lang: Lang; onLang: (l: Lang) => void; onAt: (id: string | null) => void; onClose: () => void }) {
  const [s, setS] = useState<VoiceSettings>(loadSettings)
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([])
  const [state, setState] = useState<'idle' | 'playing' | 'paused'>('idle')
  const [idx, setIdx] = useState(0)
  const [gear, setGear] = useState(false)
  const [err, setErr] = useState('')
  const sp = useRef<Speaker | null>(null)
  const run = useRef(0)
  useEffect(() => { getVoices().then(setVoices); const f = () => setVoices(speechSynthesis.getVoices()); speechSynthesis?.addEventListener?.('voiceschanged', f); return () => { speechSynthesis?.removeEventListener?.('voiceschanged', f) } }, [])
  useEffect(() => { if (sp.current) { sp.current.s = s; sp.current.voices = voices } else sp.current = new Speaker(s, voices) }, [s, voices])
  useEffect(() => () => { run.current++; sp.current?.stop(); onAt(null) }, [onAt])
  const upd = (n: VoiceSettings) => { setS(n); saveSettings(n) }
  const play = async (from = idx) => {
    const sk = sp.current; if (!sk || !paras.length) return
    const me = ++run.current; sk.stop(); setErr(''); setState('playing')
    for (let i = Math.max(0, Math.min(from, paras.length - 1)); i < paras.length; i++) {
      if (me !== run.current) return
      setIdx(i); onAt(paras[i].id)
      if (paras[i + 1]) sk.prefetch(paras[i + 1].text, lang)
      try { await sk.speak(paras[i].text, lang) } catch (e) { if (me === run.current) { setErr(msg(e)); setState('idle') } return }
    }
    if (me === run.current) { setState('idle'); setIdx(0); onAt(null) }
  }
  const stop = () => { run.current++; sp.current?.stop(); setState('idle'); onAt(null) }
  const ranked = rankVoices(voices, lang)
  const bv = sp.current?.browserVoice(lang) ?? ranked[0]
  const azureOn = s.engine === 'azure' && !!s.azure.key && !!s.azure.region
  const robotic = s.engine !== 'claude' && !azureOn && voices.length > 0 && !isNatural(bv, lang)
  const preview = async () => { stop(); const sk = sp.current; if (!sk) return; try { await sk.speak(lang === 'ta' ? 'வணக்கம். இது என் கதையின் ஒரு பகுதி.' : 'Hello. This is how your story will sound.', lang) } catch (e) { setErr(msg(e)) } }
  return createPortal(
    <div className="player" role="region" aria-label="Listen">
      <div className="player-row">
        {state === 'playing' ? <button className="pbtn main" title="Pause" onClick={() => { sp.current?.pause(); setState('paused') }}>⏸</button>
          : state === 'paused' ? <button className="pbtn main" title="Resume" onClick={() => { sp.current?.resume(); setState('playing') }}>▶</button>
          : <button className="pbtn main" title="Play" onClick={() => play()} disabled={!paras.length}>▶</button>}
        <button className="pbtn" title="Back one paragraph" onClick={() => play(idx - 1)} disabled={!paras.length}>⏮</button>
        <button className="pbtn" title="Next paragraph" onClick={() => play(idx + 1)} disabled={!paras.length}>⏭</button>
        <span className="player-pos tiny">{paras.length ? `${idx + 1} / ${paras.length}` : 'Nothing to read'}</span>
        <span className="player-bar"><i style={{ width: `${paras.length ? Math.round(((idx + (state === 'idle' && idx === 0 ? 0 : 1)) / paras.length) * 100) : 0}%` }} /></span>
        <span className="seg sm"><button aria-pressed={lang === 'ta'} onClick={() => { stop(); onLang('ta') }}>த</button><button aria-pressed={lang === 'en'} onClick={() => { stop(); onLang('en') }}>EN</button></span>
        <button className={`pbtn ${gear ? 'on' : ''}`} title="Voice and speed" aria-expanded={gear} onClick={() => setGear(!gear)}>⚙</button>
        <button className="pbtn" title="Close the player" onClick={() => { stop(); onClose() }}>✕</button>
      </div>
      {err && <p className="tiny error">{err}</p>}
      {robotic && !gear && <p className="tiny warn player-tip">These voices sound robotic. Open Story Desk in Microsoft Edge for natural voices, or add an Azure voice in ⚙.</p>}
      {gear && (
        <div className="player-gear">
          <span className="seg sm">{(import.meta.env.MODE === 'claude' || claudeVoiceReady()) && <button aria-pressed={s.engine === 'claude'} onClick={() => upd({ ...s, engine: 'claude' })}>Claude voice</button>}<button aria-pressed={s.engine === 'browser'} onClick={() => upd({ ...s, engine: 'browser' })}>Browser voices</button><button aria-pressed={s.engine === 'azure'} onClick={() => upd({ ...s, engine: 'azure' })}>Azure neural</button></span>
          {s.engine === 'claude' ? (
            <label className="inl tiny">Voice<select value={s.claudeVoice ?? ''} onChange={e => upd({ ...s, claudeVoice: e.target.value })}><option value="">Your Claude voice</option>{CLAUDE_VOICES.map(v => <option key={v.id} value={v.id}>{v.label}</option>)}</select></label>
          ) : s.engine === 'browser' ? (
            <label className="inl tiny">Voice<select value={bv?.name ?? ''} onChange={e => upd({ ...s, browser: { ...s.browser, [lang]: e.target.value } })}>{ranked.map(v => <option key={v.name} value={v.name}>{voiceLabel(v)}{isNatural(v, lang) ? ' ✓' : ''}</option>)}</select></label>
          ) : (
            <>
              <label className="inl tiny">Voice<select value={s.azure[lang]} onChange={e => upd({ ...s, azure: { ...s.azure, [lang]: e.target.value } })}>{AZURE_VOICES[lang].map(v => <option key={v.id} value={v.id}>{v.label}</option>)}</select></label>
              <label className="inl tiny">Key<input type="password" autoComplete="off" defaultValue={s.azure.key} placeholder="Azure Speech key" onBlur={e => upd({ ...s, azure: { ...s.azure, key: e.target.value.trim() } })} /></label>
              <label className="inl tiny">Region<input defaultValue={s.azure.region} placeholder="centralindia" onBlur={e => upd({ ...s, azure: { ...s.azure, region: e.target.value.trim() } })} /></label>
            </>)}
          <label className="inl tiny">Speed<select value={s.rate} onChange={e => upd({ ...s, rate: Number(e.target.value) })}>{[0.75, 0.9, 1, 1.1, 1.25, 1.5].map(r => <option key={r} value={r}>{r}×</option>)}</select></label>
          <button className="btn sm" onClick={preview}>Preview</button>
          <p className="tiny muted">{s.engine === 'claude' ? (claudeVoiceReady() ? 'Claude reads your story aloud. Pick a voice, or keep your own Claude voice.' : 'Claude\'s voice is not available in this view, so the browser\'s voices read instead.') : s.engine === 'azure' ? 'Azure reads the chapter with your own Speech resource; the free tier covers about 500,000 characters a month. The key stays in this browser only. The text goes to Microsoft to be spoken.' : 'Voices marked ✓ sound natural. Edge has free natural voices for Tamil and English (Pallavi, Valluvar, Neerja, Prabhat); online voices send the text to Microsoft or Google to be spoken.'}</p>
        </div>)}
    </div>,
    document.body,
  )
}

// ================= Manuscript building (contest entries and publisher export) =================
interface Section { title: string; sub?: { title?: string; paras: string[] }[] }
const escH = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
/** A story's chapters as clean paragraphs in one language, scenes split by a break. */
export function storyParas(parts: Part[], lang: 'ta' | 'en', only?: string[]): { title?: string; paras: string[] }[] {
  let ch = parts.filter(p => !p.archived && p.kind === 'chapter')
  if (!ch.length) ch = parts.filter(p => !p.archived && p.kind === 'draft').slice(0, 1)
  if (only?.length) ch = ch.filter(p => only.includes(p.id))
  return ch.map(p => {
    const scenes = scenesOf(p)
    const paras: string[] = []
    scenes.forEach((s, i) => {
      if (i > 0 && paras.length) paras.push('* * *')
      for (const r of s.rows) { const t = (lang === 'ta' ? r.ta || r.en : r.en || r.ta).trim(); if (t) paras.push(t) }
    })
    return { title: ch.length > 1 ? p.title : undefined, paras }
  })
}
export const countParas = (s: { paras: string[] }[]) => s.reduce((a, x) => a + x.paras.filter(p => p !== '* * *').reduce((b, p) => b + words(p), 0), 0)
interface Opts { title: string; subtitle?: string; author?: string; contents?: boolean; titlePage?: boolean; spacing?: number; pt?: number; note?: string }
function bookHtml(o: Opts, sections: Section[], forPrint: boolean): string {
  const brk = forPrint ? '<div class="pb"></div>' : '<br clear="all" style="mso-special-character:line-break;page-break-before:always">'
  const para = (p: string) => p === '* * *' ? '<p class="brk">* * *</p>' : `<p${isTamilPara(p) ? ' lang="ta"' : ''}>${escH(p).replace(/\n/g, '<br>')}</p>`
  const head = o.titlePage
    ? `<div class="tp"><h1${isTamil(o.title) ? ' lang="ta"' : ''}>${escH(o.title)}</h1>${o.subtitle ? `<p class="sub">${escH(o.subtitle)}</p>` : ''}${o.author ? `<p class="by">${escH(o.author)}</p>` : ''}${o.note ? `<p class="note">${escH(o.note)}</p>` : ''}</div>${brk}`
    : `<h1${isTamil(o.title) ? ' lang="ta"' : ''}>${escH(o.title)}</h1>${o.author ? `<p class="by">${escH(o.author)}</p>` : ''}`
  const toc = o.contents && sections.length > 1 ? `<h2 class="toc-h">பொருளடக்கம் · Contents</h2><ol class="toc">${sections.map(s => `<li${isTamil(s.title) ? ' lang="ta"' : ''}>${escH(s.title)}</li>`).join('')}</ol>${brk}` : ''
  const body = sections.map((s, i) => `${i ? brk : ''}${sections.length > 1 || o.titlePage ? `<h2${isTamil(s.title) ? ' lang="ta"' : ''}>${escH(s.title)}</h2>` : ''}${(s.sub ?? []).map(x => `${x.title ? `<h3${isTamil(x.title) ? ' lang="ta"' : ''}>${escH(x.title)}</h3>` : ''}${x.paras.map(para).join('')}`).join('')}`).join('')
  const pt = o.pt ?? 12, lh = o.spacing ?? 1.5
  const css = `body{font-family:'Noto Serif Tamil','Noto Serif','Times New Roman',serif;font-size:${pt}pt;line-height:${lh};color:#111;margin:0}
h1{font-size:${pt + 12}pt;text-align:center;margin:0 0 12pt}h2{font-size:${pt + 5}pt;text-align:center;margin:24pt 0 18pt}h3{font-size:${pt + 2}pt;margin:18pt 0 10pt}
p{margin:0 0 ${Math.round(pt * 0.6)}pt;text-align:justify;text-indent:1.5em}p.brk{text-align:center;text-indent:0;margin:12pt 0}
.tp{text-align:center;padding-top:30%}.tp p{text-indent:0;text-align:center}.sub{font-size:${pt + 3}pt}.by{font-size:${pt + 2}pt;margin-top:24pt;text-align:center;text-indent:0}.note{margin-top:30pt;font-style:italic}
.toc{line-height:2}.toc-h{margin-top:0}`
  const print = `@page{size:A4;margin:25mm 22mm;@bottom-center{content:counter(page);font-size:10pt}}.pb{break-after:page}.bar{position:sticky;top:0;background:#f4f4f4;padding:10px;font:14px system-ui;text-align:center;border-bottom:1px solid #ddd}@media print{.bar{display:none}}`
  return `<!doctype html><html><head><meta charset="utf-8"><title>${escH(o.title)}</title>${forPrint ? '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Noto+Serif+Tamil:wght@400;700&family=Noto+Serif:wght@400;700&display=swap">' : ''}<style>${css}${forPrint ? print : ''}</style></head><body>${forPrint ? '<div class="bar">Choose <b>Save as PDF</b> in the print window to make a PDF. <button onclick="print()">Print or save as PDF</button></div>' : ''}${head}${toc}${body}</body></html>`
}
export function exportBook(how: 'doc' | 'pdf' | 'txt', o: Opts, sections: Section[]) {
  const name = safeName(o.title)
  if (how === 'txt') return download(name + '.txt', [o.title, o.author ?? '', '', ...sections.flatMap(s => [sections.length > 1 ? s.title : '', '', ...(s.sub ?? []).flatMap(x => [x.title ?? '', ...x.paras.flatMap(p => [p, ''])])])].filter((x, i, a) => x || a[i - 1]).join('\n'), 'text/plain;charset=utf-8')
  if (how === 'doc') return download(name + '.doc', bookHtml(o, sections, false), 'application/msword')
  const w = window.open('', '_blank')
  if (!w) { alert('Your browser blocked the print window. Allow pop-ups for Story Desk and try again.'); return }
  w.document.write(bookHtml(o, sections, true)); w.document.close()
  setTimeout(() => { try { w.focus(); w.print() } catch { /* closed */ } }, 1200)
}

// ================= Contests =================
const STATUS_LABEL: Record<Contest['status'], string> = { thinking: 'Thinking about it', writing: 'Writing', sent: 'Sent', result: 'Result out' }
const daysTo = (d: string) => Math.ceil((new Date(d + 'T23:59:59').getTime() - Date.now()) / 86400000)
export function ContestsPage() {
  const [list, setList] = useState<Contest[] | null>(null)
  const [stories, setStories] = useState<Story[]>([])
  const [edit, setEdit] = useState<Contest | null>(null)
  const [err, setErr] = useState('')
  const load = () => Promise.all([listContests(), listStories()]).then(([c, s]) => { setList(c); setStories(s) }, e => setErr(msg(e)))
  useEffect(() => { load() }, [])
  const upd = async (c: Contest) => { setList(l => l?.map(x => x.id === c.id ? c : x) ?? l); await saveContest(c).catch(e => setErr(msg(e))) }
  const open = (list ?? []).filter(c => c.status !== 'result')
  return (
    <div className="wrap tool-page">
      <div className="row between"><h1 className="ptitle2">Contests</h1><button className="btn primary" onClick={() => setEdit({ id: newId(), name: '', status: 'thinking', order: (list?.length ?? 0) })}>Add a contest</button></div>
      <p className="muted small">Pick a contest and a story: you see the word limit, a live word count and the days left, and you can export a clean entry file.</p>
      {err && <p className="error">{err}</p>}
      {list === null ? <p className="muted">Loading…</p> : (
        <div className="contests">
          {[...open, ...list.filter(c => c.status === 'result')].map(c => <ContestCard key={c.id} c={c} stories={stories} onChange={upd} onEdit={() => setEdit(c)} />)}
        </div>
      )}
      {edit && <ContestEdit c={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); load() }} onDelete={async () => { if (confirm(`Delete ${edit.name}?`)) { await deleteContest(edit.id); setEdit(null); load() } }} />}
    </div>
  )
}
function ContestCard({ c, stories, onChange, onEdit }: { c: Contest; stories: Story[]; onChange: (c: Contest) => void; onEdit: () => void }) {
  const [parts, setParts] = useState<Part[] | null>(null)
  const [named, setNamed] = useState(false)
  const [author, setAuthor] = useState(pen)
  useEffect(() => { setParts(null); if (c.storyId) listParts(c.storyId).then(setParts, () => setParts([])) }, [c.storyId])
  const story = stories.find(s => s.id === c.storyId)
  const lang = c.entryLang ?? ((story && isTamil(story.title)) || /tamil|தமிழ்/i.test(c.lang ?? '') || isTamil(c.name) ? 'ta' : 'en')
  const chapters = (parts ?? []).filter(p => p.kind === 'chapter' && !p.archived)
  const chosen = c.partIds?.length ? c.partIds : undefined
  const secs = parts ? storyParas(parts, lang, chosen) : []
  const n = countParas(secs)
  const over = c.maxWords && n > c.maxWords, under = c.minWords && n < c.minWords
  const left = c.deadline ? daysTo(c.deadline) : undefined
  const exp = (how: 'doc' | 'pdf' | 'txt') => story && exportBook(how, { title: story.title, author: named ? author.trim() : undefined }, [{ title: story.title, sub: secs }])
  return (
    <section className={`card contest st-${c.status}`}>
      <div className="row between tight"><span className="tag">{STATUS_LABEL[c.status]}</span><button className="link small" onClick={onEdit}>Edit</button></div>
      <h3 lang={ta(c.name)}>{c.url && /^https:\/\//.test(c.url) ? <a href={c.url} target="_blank" rel="noopener noreferrer">{c.name}</a> : c.name}</h3>
      <p className={`small ${left !== undefined && left >= 0 && left <= 7 ? 'warn' : 'muted'}`}>{c.deadline ? (left! < 0 ? `Deadline passed on ${fmtDate(Date.parse(c.deadline))}` : left === 0 ? 'Due today' : `Due ${fmtDate(Date.parse(c.deadline))}, ${left} day${left === 1 ? '' : 's'} left`) : 'Deadline not filled in yet'}{(c.minWords || c.maxWords) ? ` · ${c.minWords ? c.minWords.toLocaleString() + ' to ' : 'up to '}${c.maxWords ? c.maxWords.toLocaleString() : 'any'} words` : ' · no word limit filled in'}{c.lang ? ` · ${c.lang}` : ''}</p>
      {c.note && <p className="small" lang={ta(c.note)}>{c.note}</p>}
      {c.rules && <details className="small"><summary>Rules</summary><p lang={ta(c.rules)} className="pre">{c.rules}</p></details>}
      <div className="two">
        <label>Story<select value={c.storyId ?? ''} onChange={e => onChange({ ...c, storyId: e.target.value || undefined, partIds: undefined })}><option value="">Pick a story</option>{stories.filter(s => s.kind === 'short' || s.kind === 'novel' || s.id === c.storyId).map(s => <option key={s.id} value={s.id}>{s.title}</option>)}</select></label>
        <label>Entry language<select value={lang} onChange={e => onChange({ ...c, entryLang: e.target.value as 'ta' | 'en' })}><option value="ta">தமிழ்</option><option value="en">English</option></select></label>
      </div>
      {story && chapters.length > 1 && (
        <details className="small"><summary>Chapters in the entry ({chosen?.length ?? chapters.length} of {chapters.length})</summary>
          {chapters.map(p => <label key={p.id} className="check"><input type="checkbox" checked={!chosen || chosen.includes(p.id)} onChange={e => { const cur = chosen ?? chapters.map(x => x.id); const next = e.target.checked ? [...cur, p.id] : cur.filter(x => x !== p.id); onChange({ ...c, partIds: next.length === chapters.length ? undefined : next }) }} /><span lang={ta(p.title)}>{p.title}</span></label>)}
        </details>)}
      {story && (parts === null ? <p className="tiny muted">Counting…</p> : (
        <>
          <div className="count-line"><b className={over ? 'bad' : under ? 'warn' : 'good'}>{n.toLocaleString()}</b> words{c.maxWords ? ` of ${c.maxWords.toLocaleString()}` : ''}{over ? ` · ${(n - c.maxWords!).toLocaleString()} over the limit` : under ? ` · ${(c.minWords! - n).toLocaleString()} short of the minimum` : ''}</div>
          {c.maxWords ? <div className="proj-bar"><i className={over ? 'bad' : ''} style={{ width: `${Math.min(100, Math.round((n / c.maxWords) * 100))}%` }} /></div> : null}
          <div className="row tight"><label className="check small"><input type="checkbox" checked={named} onChange={e => setNamed(e.target.checked)} />Put my name on the entry</label>
            {named && <input className="sm" placeholder="Name to print" value={author} onChange={e => { setAuthor(e.target.value); setPen(e.target.value) }} />}</div>
          <p className="tiny muted">Many contests judge without names, so the name is off unless you tick it. The file has only the title and the story: no notes, no English beside the Tamil.</p>
          <div className="row tight"><button className="btn sm primary" onClick={() => exp('doc')}>Entry as Word file</button><button className="btn sm" onClick={() => exp('pdf')}>Print or PDF</button><button className="btn sm ghost" onClick={() => exp('txt')}>Text file</button><a className="btn sm ghost" href={slink(story.id)}>Open the story</a></div>
        </>))}
      <label className="inl small">Status<select value={c.status} onChange={e => onChange({ ...c, status: e.target.value as Contest['status'] })}>{Object.entries(STATUS_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
    </section>
  )
}
function ContestEdit({ c, onClose, onSaved, onDelete }: { c: Contest; onClose: () => void; onSaved: () => void; onDelete: () => void }) {
  const [f, setF] = useState<Contest>(c)
  const num = (v: string) => v ? Math.max(0, Number(v)) || undefined : undefined
  return (
    <div className="modal-back" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="card modal charform" role="dialog" aria-modal="true" aria-label="Contest">
        <div className="row between tight"><strong>{c.name ? 'Edit contest' : 'Add a contest'}</strong><button className="icon" onClick={onClose} title="Close">✕</button></div>
        <label>Name<input value={f.name} onChange={e => setF({ ...f, name: e.target.value })} autoFocus={!c.name} /></label>
        <label>Web page<input value={f.url ?? ''} placeholder="https://" onChange={e => setF({ ...f, url: e.target.value || undefined })} /></label>
        <div className="two"><label>Deadline<input type="date" value={f.deadline ?? ''} onChange={e => setF({ ...f, deadline: e.target.value || undefined })} /></label><label>Language<input value={f.lang ?? ''} onChange={e => setF({ ...f, lang: e.target.value || undefined })} /></label></div>
        <div className="two"><label>Fewest words<input type="number" min={0} value={f.minWords ?? ''} onChange={e => setF({ ...f, minWords: num(e.target.value) })} /></label><label>Most words<input type="number" min={0} value={f.maxWords ?? ''} onChange={e => setF({ ...f, maxWords: num(e.target.value) })} /></label></div>
        <label>Rules<textarea rows={4} value={f.rules ?? ''} onChange={e => setF({ ...f, rules: e.target.value || undefined })} /></label>
        <label>Note<textarea rows={2} value={f.note ?? ''} onChange={e => setF({ ...f, note: e.target.value || undefined })} /></label>
        <div className="row tight"><button className="btn primary" disabled={!f.name.trim()} onClick={async () => { await saveContest({ ...f, name: f.name.trim() }); onSaved() }}>Save</button><button className="btn ghost" onClick={onClose}>Cancel</button>{c.name && <button className="link danger" onClick={onDelete}>Delete</button>}</div>
      </div>
    </div>
  )
}

// ================= Timeline =================
export function TimelineView({ story, parts }: { story: Story; parts: Part[] }) {
  const [t, setT] = useState<Timeline | null | undefined>(undefined)
  const [edit, setEdit] = useState<TItem | null>(null)
  const [lands, setLands] = useState(false)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState('')
  useEffect(() => { getTimeline(story.id).then(setT, e => setErr(msg(e))) }, [story.id])
  const chapters = parts.filter(p => p.kind === 'chapter' && !p.archived)
  const save = async (n: Timeline) => { setT(n); await saveTimeline(story.id, n).catch(e => setErr(msg(e))) }
  if (t === undefined) return <p className="muted">Loading…</p>
  const fiveLands = story.id === 'five-lands' || /five lands|ஐந்திணை/i.test(story.title)
  const build = async () => {
    if (t && !confirm('Replace this timeline with a new one built from the story?')) return
    setBusy('Claude is reading the story…'); setErr('')
    try {
      let body = chapters.map(p => `## ${p.title}\n${partText({ ...p, scenes: scenesOf(p) })}`).join('\n\n')
      if (!chapters.length) body = parts.filter(p => !p.archived && p.kind !== 'chat').map(p => `## ${p.title}\n${partText(p)}`).join('\n\n')
      if (body.length > 150000) body = body.slice(0, 150000) + '\n[cut for length]'
      const plan = (await getPlan(story.id).catch(() => null))?.text ?? ''
      const { value } = await askClaude(TIMELINE_ASK(story.title, story.summary ?? '', plan.slice(0, 8000), body), { json: true, careful: true })
      const v = value as { unit?: string; periods?: { name: string; from: number; to: number; note?: string }[]; places?: { name: string }[]; labels?: Record<string, string>; events?: { title: string; place?: string; when: number; chapter?: string; note?: string }[] }
      if (!v?.events?.length) throw new Error('Claude found no events. Try again, or start empty.')
      const lands = (v.places ?? []).map((pl, i) => ({ id: 'pl' + i, name: pl.name, color: TL_COLORS[i % TL_COLORS.length] }))
      const landOf = (n?: string) => lands.find(l => l.name.toLowerCase() === (n ?? '').toLowerCase())?.id ?? lands[0]?.id ?? 'all'
      const next: Timeline = {
        unit: v.unit ?? '', placeWord: 'Place', labels: v.labels ?? {}, lands,
        eras: (v.periods ?? []).map((e, i) => ({ id: 'pe' + i, name: e.name, from: Number(e.from) || 0, to: Number(e.to) || Number(e.from) || 0, note: e.note })),
        items: v.events.map((e, i) => ({ id: newId(), title: e.title, land: landOf(e.place), year: Number(e.when) || 0, partId: chapters.find(c => c.title.trim() === (e.chapter ?? '').trim())?.id, note: e.note, order: i + 1 })),
      }
      await save(next)
    } catch (e) { setErr(msg(e)) } finally { setBusy('') }
  }
  if (!t) return (
    <div className="tool-page">
      <h1 className="ptitle2">Timeline</h1>
      <p className="muted small">The story's own timeline: its periods, places and events, with each chapter pinned where it happens.</p>
      <div className="row tight">
        <button className="btn primary" onClick={build} disabled={!!busy || !claudeLinked()} title={claudeLinked() ? '' : 'Open Story Desk from the Claude translator page to use this'}>Build from the story</button>
        {fiveLands && <button className="btn" onClick={() => save(thinaiTemplate())}>Start with the five Tamil lands</button>}
        <button className="btn ghost" onClick={() => save({ unit: '', placeWord: 'Place', lands: [{ id: 'main', name: 'Main place', color: '#60a5fa' }], eras: [], items: [] })}>Start empty</button></div>
      {!claudeLinked() && <p className="tiny muted">Building from the story needs Claude: open Story Desk from the Claude translator page.</p>}
      {busy && <p className="note slim">{busy}</p>}
      {err && <p className="error">{err}</p>}
    </div>
  )
  const years = [...new Set([...t.items.map(i => i.year), ...t.eras.filter(e => e.to - e.from <= 30).flatMap(e => Array.from({ length: e.to - e.from + 1 }, (_, k) => e.from + k))])].sort((a, b) => a - b)
  const pw = t.placeWord ?? (fiveLands ? 'Land' : 'Place')
  const rows = [...(t.items.some(i => i.land === 'all') ? [{ id: 'all', name: pw === 'Land' ? 'All lands' : 'Everywhere', color: '#888' }] : []), ...t.lands]
  const pinned = new Set(t.items.map(i => i.partId).filter(Boolean))
  const loose = chapters.filter(p => !pinned.has(p.id))
  const eraOf = (y: number) => t.eras.find(e => y >= e.from && y <= e.to)
  const setItem = (it: TItem) => save({ ...t, items: t.items.some(x => x.id === it.id) ? t.items.map(x => x.id === it.id ? it : x) : [...t.items, it] })
  return (
    <div className="tool-page timeline">
      <div className="row between"><h1 className="ptitle2">Timeline</h1><div className="row tight"><button className="btn sm" onClick={() => setEdit({ id: newId(), title: '', land: t.lands[0]?.id ?? 'all', year: years[years.length - 1] ?? 0, order: t.items.length + 1 })}>+ Add a pin</button><button className="btn sm ghost" onClick={() => setLands(!lands)} aria-expanded={lands}>{pw === 'Land' ? 'Lands and eras' : 'Places and periods'}</button>{claudeLinked() && <button className="btn sm ghost" onClick={build} disabled={!!busy}>Rebuild from the story</button>}</div></div>
      {busy && <p className="note slim">{busy}</p>}
      {err && <p className="error">{err}</p>}
      <div className="eras">{t.eras.map((e, i) => (
        <div key={e.id} className={`era ${e.to - e.from > 30 ? 'gap' : ''}`}>{i > 0 && <span className="era-arrow" aria-hidden>→</span>}
          <div><strong>{e.name}</strong>{t.unit && <span className="tiny muted"> {t.unit} {e.from}{e.to !== e.from ? `–${e.to}` : ''}{e.to - e.from > 30 ? ` · ${(e.to - e.from + 1).toLocaleString()} years` : ''}</span>}{e.note && <p className="tiny">{e.note}</p>}</div></div>))}</div>
      <div className="tl-scroll">
        <table className="tl-grid">
          <thead><tr><th>{pw}</th>{years.map(y => <th key={y} title={eraOf(y)?.name}>{t.labels?.[String(y)] ?? `${t.unit} ${y}`.trim()}<span className="tiny muted">{eraOf(y)?.name}</span></th>)}</tr></thead>
          <tbody>{rows.map(l => (
            <tr key={l.id}><th style={{ ['--c' as string]: l.color }} className="tl-land"><span>{l.name}</span>{'ta' in l && l.ta && <span lang="ta" className="tiny">{l.ta}</span>}{'heroine' in l && l.heroine && <span className="tiny muted" lang={ta(l.heroine)}>{l.heroine}</span>}</th>
              {years.map(y => <td key={y}>{t.items.filter(i => i.land === l.id && i.year === y).sort((a, b) => a.order - b.order).map(i => {
                const p = parts.find(x => x.id === i.partId)
                return <button key={i.id} className={`tl-chip ${p ? 'real' : 'planned'}`} style={{ ['--c' as string]: l.color }} title={[p ? `In ${p.title}` : 'Planned, not written yet', i.note].filter(Boolean).join(' · ')} onClick={() => setEdit(i)} lang={ta(p?.title ?? i.title)}>{i.title || p?.title}</button>
              })}</td>)}
            </tr>))}</tbody>
        </table>
      </div>
      <p className="tiny muted">Solid pins are written chapters; dashed pins are planned. Press a pin to move it, rename it or link it to a chapter.</p>
      {loose.length > 0 && (
        <div className="card"><strong className="small">Chapters not pinned yet</strong>
          <ul className="tl-loose">{loose.map(p => (
            <li key={p.id}><span lang={ta(p.title)}>{p.title}</span>
              <select aria-label="Pin to" value="" onChange={e => { const slot = t.items.find(i => i.id === e.target.value); if (slot) setItem({ ...slot, partId: p.id }); else if (e.target.value === 'new') setEdit({ id: newId(), title: p.title, land: t.lands[0]?.id ?? 'all', year: years[years.length - 1] ?? 0, partId: p.id, order: t.items.length + 1 }) }}>
                <option value="">Pin to…</option><option value="new">A new pin</option>{t.items.filter(i => !i.partId).map(i => <option key={i.id} value={i.id}>{i.title} ({t.unit} {i.year})</option>)}</select></li>))}</ul>
        </div>)}
      {lands && <LandsEditor t={t} onSave={n => { save(n); setLands(false) }} />}
      {edit && <PinEdit t={t} it={edit} chapters={chapters} onClose={() => setEdit(null)} onSave={it => { setItem(it); setEdit(null) }} onDelete={() => { save({ ...t, items: t.items.filter(x => x.id !== edit.id) }); setEdit(null) }} />}
    </div>
  )
}
function PinEdit({ t, it, chapters, onClose, onSave, onDelete }: { t: Timeline; it: TItem; chapters: Part[]; onClose: () => void; onSave: (i: TItem) => void; onDelete: () => void }) {
  const [f, setF] = useState(it)
  return (
    <div className="modal-back" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="card modal charform" role="dialog" aria-modal="true" aria-label="Pin">
        <div className="row between tight"><strong>Pin</strong><button className="icon" onClick={onClose} title="Close">✕</button></div>
        <label>Title<input value={f.title} onChange={e => setF({ ...f, title: e.target.value })} /></label>
        <div className="two"><label>Land<select value={f.land} onChange={e => setF({ ...f, land: e.target.value })}><option value="all">All lands</option>{t.lands.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}</select></label>
          <label>Year ({t.unit})<input type="number" value={f.year} onChange={e => setF({ ...f, year: Number(e.target.value) || 0 })} /></label></div>
        <label>Written chapter<select value={f.partId ?? ''} onChange={e => setF({ ...f, partId: e.target.value || undefined })}><option value="">Not written yet</option>{chapters.map(p => <option key={p.id} value={p.id}>{p.title}</option>)}</select></label>
        <label>Note<textarea rows={2} value={f.note ?? ''} onChange={e => setF({ ...f, note: e.target.value || undefined })} /></label>
        <div className="row tight"><button className="btn primary" onClick={() => onSave({ ...f, title: f.title.trim() || chapters.find(p => p.id === f.partId)?.title || 'Untitled' })}>Save</button><button className="btn ghost" onClick={onClose}>Cancel</button><button className="link danger" onClick={onDelete}>Remove pin</button></div>
      </div>
    </div>
  )
}
function LandsEditor({ t, onSave }: { t: Timeline; onSave: (t: Timeline) => void }) {
  const [f, setF] = useState(t)
  return (
    <div className="card rules">
      <strong className="small">Lands</strong>
      {f.lands.map((l, i) => (
        <div key={l.id} className="row tight"><input type="color" value={l.color} onChange={e => setF({ ...f, lands: f.lands.map((x, j) => j === i ? { ...x, color: e.target.value } : x) })} aria-label="Colour" />
          <input value={l.name} onChange={e => setF({ ...f, lands: f.lands.map((x, j) => j === i ? { ...x, name: e.target.value } : x) })} aria-label="Land" />
          <input lang="ta" value={l.ta ?? ''} placeholder="தமிழ்" onChange={e => setF({ ...f, lands: f.lands.map((x, j) => j === i ? { ...x, ta: e.target.value } : x) })} aria-label="Tamil name" />
          <input value={l.heroine ?? ''} placeholder="Heroine" onChange={e => setF({ ...f, lands: f.lands.map((x, j) => j === i ? { ...x, heroine: e.target.value } : x) })} aria-label="Heroine" /></div>))}
      <button className="btn sm" onClick={() => setF({ ...f, lands: [...f.lands, { id: newId(), name: 'New land', color: '#888888' }] })}>+ Add a land</button>
      <strong className="small">Eras</strong>
      {f.eras.map((e, i) => (
        <div key={e.id} className="row tight"><input value={e.name} onChange={x => setF({ ...f, eras: f.eras.map((y, j) => j === i ? { ...y, name: x.target.value } : y) })} aria-label="Era" />
          <input type="number" className="num" value={e.from} onChange={x => setF({ ...f, eras: f.eras.map((y, j) => j === i ? { ...y, from: Number(x.target.value) || 0 } : y) })} aria-label="From" />
          <input type="number" className="num" value={e.to} onChange={x => setF({ ...f, eras: f.eras.map((y, j) => j === i ? { ...y, to: Number(x.target.value) || 0 } : y) })} aria-label="To" />
          <input className="grow" value={e.note ?? ''} placeholder="Note" onChange={x => setF({ ...f, eras: f.eras.map((y, j) => j === i ? { ...y, note: x.target.value } : y) })} aria-label="Note" /></div>))}
      <div className="row tight"><button className="btn sm" onClick={() => setF({ ...f, eras: [...f.eras, { id: newId(), name: 'New era', from: 0, to: 0 }] })}>+ Add an era</button>
        <label className="inl small">Year unit<input className="num" value={f.unit} onChange={e => setF({ ...f, unit: e.target.value })} /></label>
        <button className="btn sm primary" onClick={() => onSave(f)}>Save</button></div>
    </div>
  )
}

// ================= Publisher export =================
export function ExportPage({ projectId }: { projectId?: string }) {
  const [projects, setProjects] = useState<Project[]>([])
  const [pid, setPid] = useState(projectId ?? 'boundaries')
  const [stories, setStories] = useState<Story[]>([])
  const [partsBy, setPartsBy] = useState<Record<string, Part[]>>({})
  const [order, setOrder] = useState<string[]>([])
  const [skip, setSkip] = useState<Set<string>>(new Set())
  const [lang, setLang] = useState<'ta' | 'en'>('ta')
  const [o, setO] = useState({ title: '', subtitle: '', author: pen(), note: '', contents: true, spacing: 1.5, pt: 12 })
  const [err, setErr] = useState('')
  useEffect(() => { Promise.all([listProjects(), listStories()]).then(([p, s]) => { setProjects(p); setStories(s) }, e => setErr(msg(e))) }, [])
  const p = projects.find(x => x.id === pid)
  useEffect(() => {
    if (!p) return
    setOrder(p.storyIds); setSkip(new Set()); setLang(/english/i.test(p.lang ?? '') ? 'en' : 'ta')
    setO(x => ({ ...x, title: p.title.replace(/\s*\([^)]*\)\s*$/, '') || p.title, subtitle: p.kind === 'collection' ? (/english/i.test(p.lang ?? '') ? 'Short stories' : 'சிறுகதைகள்') : (/english/i.test(p.lang ?? '') ? 'A novel' : 'நாவல்') }))
    Promise.all(p.storyIds.map(id => listParts(id).then(ps => [id, ps] as const, () => [id, [] as Part[]] as const))).then(l => setPartsBy(Object.fromEntries(l)))
  }, [p?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  const used = order.filter(id => !skip.has(id) && stories.some(s => s.id === id))
  const sections: Section[] = used.map(id => { const s = stories.find(x => x.id === id)!; return { title: s.title.replace(/\s*\((?=[A-Za-z])[^)]*\)\s*$/, ''), sub: storyParas(partsBy[id] ?? [], lang) } })
  const total = sections.reduce((a, s) => a + countParas(s.sub ?? []), 0)
  const move = (id: string, d: number) => { const i = order.indexOf(id), j = i + d; if (j < 0 || j >= order.length) return; const n = [...order]; [n[i], n[j]] = [n[j], n[i]]; setOrder(n) }
  const opts = { ...o, title: o.title.trim() || 'Manuscript', titlePage: true, author: o.author.trim() || undefined, subtitle: o.subtitle.trim() || undefined, note: o.note.trim() || undefined }
  return (
    <div className="wrap tool-page">
      <nav className="crumbs"><a href="#/">Home</a> <span>›</span> <span>Manuscript for a publisher</span></nav>
      <h1 className="ptitle2">Manuscript for a publisher</h1>
      <p className="muted small">A clean manuscript with a title page, contents and each story on a new page, as a Word file or a PDF. It is made in your browser; the text doesn't go anywhere else.</p>
      {err && <p className="error">{err}</p>}
      <label className="inl">Book<select value={pid} onChange={e => setPid(e.target.value)}>{projects.map(x => <option key={x.id} value={x.id}>{x.title}</option>)}</select></label>
      {p && (
        <div className="export-grid">
          <section className="card">
            <strong className="small">{p.kind === 'collection' ? 'Stories, in book order' : 'Manuscript'}</strong>
            <ol className="ex-list">{order.map((id, i) => { const s = stories.find(x => x.id === id); if (!s) return null; const n = countParas(storyParas(partsBy[id] ?? [], lang)); return (
              <li key={id} className={skip.has(id) ? 'off' : ''}><label className="check"><input type="checkbox" checked={!skip.has(id)} onChange={e => { const n2 = new Set(skip); if (e.target.checked) n2.delete(id); else n2.add(id); setSkip(n2) }} /><span lang={ta(s.title)}>{s.title}</span></label>
                <span className="tiny muted">{partsBy[id] ? `${n.toLocaleString()} words` : '…'} · {s.status}{s.status !== 'finished' && s.status !== 'submitted' && s.status !== 'published' ? ' (draft)' : ''}</span>
                <span className="row tight"><button className="icon" title="Up" disabled={i === 0} onClick={() => move(id, -1)}>↑</button><button className="icon" title="Down" disabled={i === order.length - 1} onClick={() => move(id, 1)}>↓</button></span></li>) })}</ol>
            {(p.planned ?? []).length > 0 && <p className="tiny muted">Still planned, not in the file: {p.planned!.join('; ')}.</p>}
            <p className="small"><strong>{total.toLocaleString()} words</strong> in {used.length} {p.kind === 'collection' ? 'stories' : 'parts'}</p>
          </section>
          <section className="card charform">
            <label>Title<input value={o.title} onChange={e => setO({ ...o, title: e.target.value })} lang={ta(o.title)} /></label>
            <label>Subtitle<input value={o.subtitle} onChange={e => setO({ ...o, subtitle: e.target.value })} lang={ta(o.subtitle)} /></label>
            <label>Author name<input value={o.author} onChange={e => { setO({ ...o, author: e.target.value }); setPen(e.target.value) }} /></label>
            <label>A line on the title page (optional)<input value={o.note} onChange={e => setO({ ...o, note: e.target.value })} /></label>
            <div className="two"><label>Language<select value={lang} onChange={e => setLang(e.target.value as 'ta' | 'en')}><option value="ta">தமிழ்</option><option value="en">English</option></select></label>
              <label>Line spacing<select value={o.spacing} onChange={e => setO({ ...o, spacing: Number(e.target.value) })}><option value={1.5}>1.5</option><option value={2}>Double</option></select></label></div>
            <div className="two"><label>Text size<select value={o.pt} onChange={e => setO({ ...o, pt: Number(e.target.value) })}>{[11, 12, 13].map(n => <option key={n} value={n}>{n} pt</option>)}</select></label>
              <label className="check small"><input type="checkbox" checked={o.contents} onChange={e => setO({ ...o, contents: e.target.checked })} />Contents page</label></div>
            <div className="row tight"><button className="btn primary" disabled={!used.length} onClick={() => exportBook('doc', opts, sections)}>Word file</button><button className="btn" disabled={!used.length} onClick={() => exportBook('pdf', opts, sections)}>Print or PDF</button></div>
            <p className="tiny muted">For a PDF, choose Save as PDF in the print window. Page numbers show at the foot of each page.</p>
          </section>
        </div>)}
    </div>
  )
}

// ================= Book reviews =================
const today = () => new Date().toLocaleDateString('en-CA')
const stars = (r?: number) => r ? '★'.repeat(Math.round(r)) + '☆'.repeat(5 - Math.round(r)) : ''
export function ReviewEditor({ r, books, onClose, onSaved }: { r: Partial<Review>; books: Book[]; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState<Partial<Review>>({ state: 'draft', written: today(), lang: isTamil(r.bookTitle) ? 'Tamil' : 'English', ...r })
  const [busy, setBusy] = useState(false)
  const book = books.find(b => b.id === f.bookId) ?? books.find(b => b.title === f.bookTitle)
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }; addEventListener('keydown', k); return () => removeEventListener('keydown', k) }, [onClose])
  const save = async () => {
    if (!f.bookTitle?.trim() || !f.text?.trim()) return
    setBusy(true)
    try { await saveReview({ id: f.id, at: f.at, bookId: book?.id, bookTitle: f.bookTitle.trim(), author: f.author ?? book?.author, text: f.text, rating: f.rating, lang: f.lang, state: f.state ?? 'draft', written: f.written, source: f.source ?? 'here' }); onSaved() } finally { setBusy(false) }
  }
  return (
    <div className="modal-back top" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="card modal charform review-edit" role="dialog" aria-modal="true" aria-label="Book review">
        <div className="row between tight"><strong>{f.id ? 'Your review' : 'Write a review'}</strong><button className="icon" onClick={onClose} title="Close">✕</button></div>
        <label>Book<input list="sd-booklist" value={f.bookTitle ?? ''} onChange={e => { const b = books.find(x => x.title === e.target.value); setF({ ...f, bookTitle: e.target.value, bookId: b?.id, author: b?.author ?? f.author }) }} lang={ta(f.bookTitle)} />
          <datalist id="sd-booklist">{books.map(b => <option key={b.id} value={b.title} />)}</datalist></label>
        {f.bookTitle && !book && <p className="tiny muted">This book isn't on your shelf; the review is kept on its own.</p>}
        <div className="two"><label>Rating<select value={f.rating ?? ''} onChange={e => setF({ ...f, rating: e.target.value ? Number(e.target.value) : undefined })}><option value="">None</option>{[1, 2, 3, 3.5, 4, 4.5, 5].map(n => <option key={n} value={n}>{n} stars</option>)}</select></label>
          <label>Written on<input type="date" value={f.written ?? ''} onChange={e => setF({ ...f, written: e.target.value || undefined })} /></label></div>
        <div className="two"><label>Language<select value={f.lang ?? 'English'} onChange={e => setF({ ...f, lang: e.target.value })}><option>Tamil</option><option>English</option></select></label>
          <label>State<select value={f.state} onChange={e => setF({ ...f, state: e.target.value as Review['state'] })}><option value="draft">Draft</option><option value="finished">Finished</option></select></label></div>
        <label>Review<textarea rows={12} value={f.text ?? ''} onChange={e => setF({ ...f, text: e.target.value })} lang={f.lang === 'Tamil' ? 'ta' : undefined} /></label>
        <p className="tiny muted">{words(f.text ?? '').toLocaleString()} words{f.source === 'gemini' ? ' · brought in from Gemini' : f.source === 'paste' ? ' · pasted in' : ''}</p>
        <div className="row tight"><button className="btn primary" disabled={busy || !f.bookTitle?.trim() || !f.text?.trim()} onClick={save}>Save</button>
          {f.text && <button className="btn ghost" onClick={() => navigator.clipboard.writeText(f.text!).catch(() => {})}>Copy text</button>}
          <button className="btn ghost" onClick={onClose}>Cancel</button>
          {f.id && <button className="link danger" onClick={async () => { if (confirm('Delete this review?')) { await deleteReview(f.id!); onSaved() } }}>Delete</button>}</div>
      </div>
    </div>
  )
}
/** The reviews of one book, inside the book's popup. */
export function BookReviews({ book, books }: { book: Book; books: Book[] }) {
  const [list, setList] = useState<Review[] | null>(null)
  const [edit, setEdit] = useState<Partial<Review> | null>(null)
  const load = () => listReviews().then(l => setList(l.filter(r => r.bookId === book.id || (!r.bookId && r.bookTitle === book.title))), () => setList([]))
  useEffect(() => { load() }, [book.id]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="bookrev">
      <div className="row between tight"><span className="tiny muted">Your reviews</span><button className="btn sm" onClick={() => setEdit({ bookId: book.id, bookTitle: book.title, author: book.author, rating: book.rating })}>Write a review</button></div>
      {list?.map(r => <button key={r.id} className="revrow" onClick={() => setEdit(r)}><span className="small">{r.written ? fmtDate(Date.parse(r.written)) : r.source === 'gemini' ? 'From Gemini' : fmtDate(r.at)} · {r.state === 'draft' ? 'draft' : 'finished'}{r.rating ? ' · ' + stars(r.rating) : ''}</span><span className="tiny muted clamp2" lang={r.lang === 'Tamil' ? 'ta' : undefined}>{r.text}</span></button>)}
      {edit && <ReviewEditor r={edit} books={books} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); load() }} />}
    </div>
  )
}
export function ReviewsPage() {
  const [list, setList] = useState<Review[] | null>(null)
  const [books, setBooks] = useState<Book[]>([])
  const [edit, setEdit] = useState<Partial<Review> | null>(null)
  const [q, setQ] = useState('')
  const [st, setSt] = useState('')
  const [lng, setLng] = useState('')
  const [sort, setSort] = useState<'date' | 'book' | 'rating'>('date')
  const [paste, setPaste] = useState(false)
  const [err, setErr] = useState('')
  const load = () => Promise.all([listReviews(), listBooks()]).then(([r, b]) => { setList(r); setBooks(b) }, e => setErr(msg(e)))
  useEffect(() => { load() }, [])
  const when = (r: Review) => Date.parse(r.written ?? '') || r.at
  const shown = (list ?? []).filter(r => (!st || r.state === st) && (!lng || r.lang === lng) && (!q || `${r.bookTitle} ${r.author ?? ''} ${r.text}`.toLowerCase().includes(q.toLowerCase())))
    .sort((a, b) => sort === 'book' ? coverTitle(a.bookTitle).localeCompare(coverTitle(b.bookTitle)) : sort === 'rating' ? (b.rating ?? 0) - (a.rating ?? 0) || when(b) - when(a) : when(b) - when(a))
  const bookOf = (r: Review) => books.find(b => b.id === r.bookId)
  return (
    <div className="wrap tool-page">
      <nav className="crumbs"><a href="#/books">Books</a> <span>›</span> <span>Reviews</span></nav>
      <div className="row between"><h1 className="ptitle2">Book reviews</h1><div className="row tight"><button className="btn" onClick={() => setPaste(!paste)}>Paste in a review</button><button className="btn primary" onClick={() => setEdit({})}>Write a review</button></div></div>
      {paste && <PasteReview books={books} onDone={() => { setPaste(false); load() }} />}
      <div className="row tight revtools"><input value={q} onChange={e => setQ(e.target.value)} placeholder="Search reviews" />
        <select aria-label="State" value={st} onChange={e => setSt(e.target.value)}><option value="">Drafts and finished</option><option value="draft">Drafts</option><option value="finished">Finished</option></select>
        <select aria-label="Language" value={lng} onChange={e => setLng(e.target.value)}><option value="">Both languages</option><option>Tamil</option><option>English</option></select>
        <label className="inl">Sort<select value={sort} onChange={e => setSort(e.target.value as typeof sort)}><option value="date">Newest first</option><option value="book">Book title</option><option value="rating">Rating</option></select></label>
        <span className="muted small">{shown.length} of {list?.length ?? 0}</span></div>
      {err && <p className="error">{err}</p>}
      {list === null ? <p className="muted">Loading…</p> : !shown.length ? <p className="muted">No reviews yet. Write one here, or open a book on your shelf and press Write a review.</p> : (
        <ul className="revlist">{shown.map(r => { const b = bookOf(r); return (
          <li key={r.id}><button className="card revcard" onClick={() => setEdit(r)}>
            <span className="bk-thumb"><Cover b={{ title: r.bookTitle, author: r.author ?? b?.author ?? '', cover: b?.cover }} /></span>
            <span className="grow"><strong lang={ta(r.bookTitle)}>{r.bookTitle}</strong>{(r.author ?? b?.author) && <span className="muted small"> · {coverAuthor(r.author ?? b?.author)}</span>}
              <span className="small block">{r.written ? fmtDate(Date.parse(r.written)) : r.source === 'gemini' ? 'From Gemini, date not noted' : fmtDate(r.at)}{r.rating ? ' · ' + stars(r.rating) : ''} · <span className={`pill tiny ${r.state}`}>{r.state}</span>{r.lang ? ` · ${r.lang}` : ''}</span>
              <span className="small clamp3" lang={r.lang === 'Tamil' ? 'ta' : undefined}>{r.text}</span></span>
          </button></li>) })}</ul>)}
      {edit && <ReviewEditor r={edit} books={books} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); load() }} />}
    </div>
  )
}
function PasteReview({ books, onDone }: { books: Book[]; onDone: () => void }) {
  const [title, setTitle] = useState('')
  const [text, setText] = useState('')
  const [date, setDate] = useState('')
  const b = books.find(x => x.title === title)
  return (
    <div className="card charform">
      <p className="small">Paste a review you wrote elsewhere, such as in Gemini, and pick its book. It is saved as a finished review; you can change that after.</p>
      <div className="two"><label>Book<input list="sd-booklist2" value={title} onChange={e => setTitle(e.target.value)} lang={ta(title)} /><datalist id="sd-booklist2">{books.map(x => <option key={x.id} value={x.title} />)}</datalist></label>
        <label>Written on (if you know)<input type="date" value={date} onChange={e => setDate(e.target.value)} /></label></div>
      <label>Review<textarea rows={8} value={text} onChange={e => setText(e.target.value)} /></label>
      <div className="row tight"><button className="btn primary" disabled={!title.trim() || !text.trim()} onClick={async () => { await saveReview({ bookId: b?.id, bookTitle: title.trim(), author: b?.author, text: text.trim(), rating: b?.rating, lang: isTamil(text) ? 'Tamil' : 'English', state: 'finished', written: date || undefined, source: 'paste' }); onDone() }}>Save review</button><button className="btn ghost" onClick={onDone}>Cancel</button></div>
    </div>
  )
}
export async function storyTitle(id: string) { return (await getStory(id))?.title ?? id }

// ================= A book you are making =================
/** A collection or novel as a book: its stories (or chapters) numbered in order, planned ones after, and open places up to the target. */
export function BookPage({ projectId }: { projectId: string }) {
  const [p, setP] = useState<Project | null | undefined>(undefined)
  const [stories, setStories] = useState<Story[]>([])
  const [partsBy, setPartsBy] = useState<Record<string, Part[]>>({})
  const [err, setErr] = useState('')
  useEffect(() => {
    Promise.all([listProjects(), listStories()]).then(async ([ps, ss]) => {
      const x = ps.find(y => y.id === projectId) ?? null; setP(x); setStories(ss)
      if (x) setPartsBy(Object.fromEntries(await Promise.all(x.storyIds.map(id => listParts(id).then(l => [id, l] as const, () => [id, [] as Part[]] as const)))))
    }, e => setErr(msg(e)))
  }, [projectId])
  if (err) return <div className="wrap"><p className="error">{err}</p></div>
  if (p === undefined) return <div className="wrap"><p className="muted">Opening…</p></div>
  if (!p) return <div className="wrap"><p>This book isn't in your list.</p><a href="#/">Home</a></div>
  const lang: 'ta' | 'en' = /english/i.test(p.lang ?? '') ? 'en' : 'ta'
  const items = p.storyIds.map(id => stories.find(s => s.id === id)).filter(Boolean) as Story[]
  const done = (s: Story) => ['finished', 'submitted', 'published'].includes(s.status)
  const novel = p.kind === 'novel'
  const chapters = novel ? (partsBy[p.storyIds[0]] ?? []).filter(x => x.kind === 'chapter' && !x.archived) : []
  const rows = novel ? chapters.length : items.length + (p.planned?.length ?? 0)
  const open = Math.max(0, p.target - rows)
  return (
    <div className="wrap tool-page book">
      <nav className="crumbs"><a href="#/">Home</a> <span>›</span> <span lang={ta(p.title)}>{p.title}</span></nav>
      <div className="row between"><div><span className="tag">{novel ? 'novel' : 'short story collection'}</span><h1 className="ptitle2" lang={ta(p.title)}>{p.title}</h1></div>
        <a className="btn" href={`#/export/${encodeURIComponent(p.id)}`}>Manuscript</a></div>
      {p.note && <p className="small muted">{p.note}</p>}
      <p className="small"><strong>{novel ? `${chapters.length} of ${p.target} chapters` : `${items.filter(done).length} of ${p.target} stories finished`}</strong>{novel ? '' : ` · ${items.length} written or started, ${p.planned?.length ?? 0} planned, ${open} still open`}</p>
      <ol className="toc-list">
        {novel ? chapters.map(c => (
          <li key={c.id}><a href={`#/s/${encodeURIComponent(p.storyIds[0])}/${encodeURIComponent(c.id)}`} lang={ta(c.title)}>{c.title}</a><span className="tiny muted">{c.words.toLocaleString()} words</span></li>
        )) : items.map((s, i) => { const w = countParas(storyParas(partsBy[s.id] ?? [], lang)); return (
          <li key={s.id}><a href={`#/s/${encodeURIComponent(s.id)}`} lang={ta(s.title)}>{s.title}</a>{i === 0 && <span className="tiny pill">title story</span>}<span className={`tiny pill s-${s.status}`}>{s.status}</span><span className="tiny muted">{partsBy[s.id] ? `${w.toLocaleString()} words` : ''}</span></li>) })}
        {!novel && (p.planned ?? []).map((t, i) => <li key={'p' + i} className="planned"><span>{t}</span><span className="tiny pill">planned</span></li>)}
        {Array.from({ length: open }, (_, i) => <li key={'o' + i} className="open"><span className="muted">{novel ? 'Chapter' : 'Story'} not chosen yet</span></li>)}
      </ol>
      <p className="tiny muted">{novel ? 'Each written chapter of the manuscript is a chapter of the book.' : 'Each story is one chapter of the book, in this order. Change the order, the target or the planned stories with Edit on its Home card.'}</p>
    </div>
  )
}
