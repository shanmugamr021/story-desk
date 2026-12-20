// Story Play: scene-writing practice as a game. Story Desk invents a fictional heroine and a setting; you play a hero
// and try to win her over, line by line. Claude plays her, moves an affinity meter, and coaches the scene craft.
// Fiction between two adult characters: warm, never explicit, never a real person.
import { collection, deleteDoc, doc, getDocs, limit, orderBy, query, setDoc } from 'firebase/firestore'
import { Mic } from './claude/Mic'
import { useEffect, useRef, useState } from 'react'
import { askClaude, claudeLinked, onLinkChange } from './claudeLink'
import { addPart, getDb, listParts, listStories, newStory, type Story } from './data'
import { msg } from './Library'
import { rid, textToRows } from './scenes'
import { listCharacters, saveCharacter } from './studio'
import { fmtTime, isTamil } from './util'

interface Heroine { name: string; age: number; look: string; background: string; nature: string; wants: string; guard: string }
interface Turn { who: 'me' | 'her'; text: string; delta?: number; why?: string; craft?: string }
interface Play { id: string; at: number; title: string; heroine: Heroine; place: string; situation: string; hero: string; heroSketch?: string; opening: string; turns: Turn[]; affinity: number; ended?: boolean; ending?: string }

const D = () => { const d = getDb(); if (!d) throw new Error('Not connected'); return d }
const plays = () => collection(D(), 'plays')
const save = (p: Play) => { const { id, ...rest } = p; return setDoc(doc(plays(), id), JSON.parse(JSON.stringify(rest))) }
const RULES = `This is Story Play inside Story Desk, a scene-writing practice game for Shan, a Tamil novelist. It is fiction between two invented adult characters.
Keep it warm, witty and emotionally real, and never sexually explicit. She is a full person with her own wants, pride and limits; she warms to kindness, wit, attention, honesty and respect, and cools at pushiness, clichés, flattery without substance or ignoring what she said. She never mentions or resembles any real person, and never a character called Meera.
Write her side as finished novel prose in English: what she does, notices and says, in the scene's place, 80 to 180 words. Show feeling through action and subtext rather than stating it.`

export function PlayPage() {
  const [list, setList] = useState<Play[] | null>(null)
  const [cur, setCur] = useState<Play | null>(null)
  const [linked, setLinked] = useState(claudeLinked())
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState('')
  const [hero, setHero] = useState('')
  const [hint, setHint] = useState('')
  useEffect(() => onLinkChange(() => setLinked(claudeLinked())), [])
  const load = () => getDocs(query(plays(), orderBy('at', 'desc'), limit(30))).then(s => setList(s.docs.map(d => ({ ...(d.data() as Omit<Play, 'id'>), id: d.id }))), e => { setErr(msg(e)); setList([]) })
  useEffect(() => { load() }, [])
  const start = async (surprise = false) => {
    const mine = hero.trim(); const wish = surprise ? '' : hint.trim()
    setErr(''); setBusy('Claude is inventing the story, the hero and her…')
    try {
      const names = (await listCharacters()).map(c => c.name).join(', ')
      const { value } = await askClaude(`${RULES}

Invent a NEW scene: a heroine, ${mine ? `and Shan's hero, who is called ${mine}` : "and a hero for Shan to play, with a name that fits this story's place, era and community (a fresh name each time, not Mugilan or any existing character)"}. ${wish ? `Shan's wish for this one: ${wish}.` : `Surprise him: pick something fresh and unexpected (seed ${Math.random().toString(36).slice(2, 7)}): any city, town or village in Tamil Nadu or elsewhere in India, any walk of life, any season.`}
Her name, look and nature must be clearly different from all of these existing characters: ${names || '(none)'}.
${mine ? '' : 'Give the hero a one-line sketch too: his age (adult), work and what brought him here.'}
She is an adult (between 22 and 34). Give her a real life: work, family situation, something she wants and something that makes her guarded.
The opening is 120 to 200 words of prose that sets the place and the moment they meet, and ends with her own first words to him, in her voice, that invite his reply.
Reply with only JSON: {"hero": string (his name)${mine ? '' : ', "heroSketch": string'}, "heroine": {"name": string, "age": number, "look": string, "background": string, "nature": string, "wants": string, "guard": string}, "place": string, "situation": string (one line), "title": string (a short scene title), "opening": string}`, { json: true })
      const v = value as Partial<Play> & { heroine?: Heroine; heroSketch?: string }
      const H = mine || (typeof v.hero === 'string' && v.hero.trim()) || 'Hero'
      if (!v?.heroine?.name || !v.opening) throw new Error('Claude did not set up the scene. Try again.')
      const p: Play = { id: rid(), at: Date.now(), title: v.title || `${H} and ${v.heroine.name}`, heroine: { ...v.heroine, age: Math.max(22, Number(v.heroine.age) || 25) }, place: v.place || '', situation: v.situation || '', hero: H, heroSketch: mine ? undefined : v.heroSketch, opening: v.opening, turns: [], affinity: 20 }
      await save(p); setCur(p); load()
    } catch (e) { setErr(msg(e)) } finally { setBusy('') }
  }
  if (cur) return <PlayScene p={cur} onChange={p => { setCur(p); save(p).catch(e => setErr(msg(e))) }} onBack={() => { setCur(null); load() }} linked={linked} />
  return (
    <div className="play wrap">
      <nav className="crumbs"><a href="#/">Home</a> <span>›</span> <span>Story Play</span></nav>
      <h1 className="ptitle2">Story Play</h1>
      <p className="muted small">Scene-writing practice as a game. Claude invents a woman and a place; you play your hero and try to win her over, line by line. Her affinity moves with how well your words land, and each turn gets a short note on the craft: dialogue, tension, subtext. Every session saves as a scene you can turn into a story.</p>
      {!linked && <p className="note slim">Claude plays her through your Claude tab. Open Story Desk from the Claude page first.</p>}
      <div className="card playnew">
        <div className="two">
          <label>Hero's name (optional)<input value={hero} onChange={e => setHero(e.target.value)} placeholder="Leave empty and Claude names him for the story" /></label>
          <label>Any wish for her or the place? (optional)<input value={hint} onChange={e => setHint(e.target.value)} placeholder="A temple town at festival time, a librarian…" /></label>
        </div>
        <div className="row tight"><button className="btn primary" disabled={!!busy || !linked} onClick={() => start(true)}>{busy ? 'Setting the scene…' : '✦ Surprise me'}</button>
          <button className="btn" disabled={!!busy || !linked || !hint.trim()} onClick={() => start(false)} title={hint.trim() ? '' : 'Write a wish first'}>Start with my wish</button>{busy && <span className="muted small">{busy}</span>}</div>
        {err && <p className="error">{err}</p>}
      </div>
      <h2 className="sectionh">Your scenes</h2>
      {list === null ? <p className="muted">Loading…</p> : !list.length ? <p className="muted small">No scenes yet.</p> : (
        <ul className="playlist">{list.map(p => <li key={p.id}><button className="bookrow" onClick={() => setCur(p)}>
          <span className="bk-main"><strong>{p.title}</strong><small className="muted">{p.hero} and {p.heroine.name} · {p.place} · {p.turns.filter(t => t.who === 'me').length} turns · {fmtTime(p.at)}</small></span>
          <Meter v={p.affinity} small /></button>
          <button className="icon" title="Delete this scene" onClick={async () => { if (confirm(`Delete "${p.title}"?`)) { await deleteDoc(doc(plays(), p.id)); load() } }}>✕</button></li>)}</ul>
      )}
    </div>
  )
}

function Meter({ v, small }: { v: number; small?: boolean }) {
  const label = v >= 85 ? 'In love' : v >= 65 ? 'Smitten' : v >= 45 ? 'Warming' : v >= 25 ? 'Curious' : 'Guarded'
  return <span className={`meter ${small ? 'small' : ''}`} title={`Affinity ${v} of 100`}><span className="meter-bar"><i style={{ width: `${v}%` }} /></span><span className="meter-l">♥ {v} · {label}</span></span>
}

function PlayScene({ p, onChange, onBack, linked }: { p: Play; onChange: (p: Play) => void; onBack: () => void; linked: boolean }) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [sendTo, setSendTo] = useState<Story[] | null>(null)
  const [done, setDone] = useState('')
  const end = useRef<HTMLDivElement>(null)
  useEffect(() => { end.current?.scrollIntoView({ block: 'end', behavior: 'smooth' }) }, [p.turns.length, busy])
  const h = p.heroine
  const turn = async () => {
    const t = text.trim(); if (!t || busy) return
    setBusy(true); setErr('')
    const turns = [...p.turns, { who: 'me' as const, text: t }]
    onChange({ ...p, turns }); setText('')
    try {
      const story = turns.slice(-16).map(x => `${x.who === 'me' ? p.hero.toUpperCase() : h.name.toUpperCase()}: ${x.text}`).join('\n\n')
      const { value } = await askClaude(`${RULES}

HER: ${h.name}, ${h.age}. Look: ${h.look}. Background: ${h.background}. Nature: ${h.nature}. Wants: ${h.wants}. Guarded about: ${h.guard}.
PLACE: ${p.place}. SITUATION: ${p.situation}.
OPENING: ${p.opening}
AFFINITY NOW: ${p.affinity} of 100.

THE SCENE SO FAR (Shan writes ${p.hero}'s actions and words):
${story}

Now write her response to ${p.hero}'s last move. Then judge that move honestly as a demanding writing coach and as her:
- "delta": how her affinity moves, from -12 to +12. Earned, not given: clichés and pushiness cost points; listening, specificity, humour and vulnerability gain them.
- "why": one short line, in her terms, why it moved.
- "craft": one or two sentences on the craft of his line (dialogue, tension, subtext, specificity), with one concrete tip.
- "end": true only if the scene reaches a natural close (a first date agreed, a parting, a door shut).
Reply with only JSON: {"reply": string, "delta": number, "why": string, "craft": string, "end": boolean}`, { json: true })
      const v = value as { reply?: string; delta?: number; why?: string; craft?: string; end?: boolean }
      if (!v?.reply) throw new Error('Claude did not answer for her. Send it again.')
      const delta = Math.max(-12, Math.min(12, Math.round(Number(v.delta) || 0)))
      const mine = { ...turns[turns.length - 1], delta, why: v.why, craft: v.craft }
      onChange({ ...p, turns: [...turns.slice(0, -1), mine, { who: 'her', text: v.reply }], affinity: Math.max(0, Math.min(100, p.affinity + delta)), ended: !!v.end && !p.ended })
    } catch (e) { setErr(msg(e)); onChange({ ...p, turns: turns.slice(0, -1) }); setText(t) } finally { setBusy(false) }
  }
  /** Puts her, and the hero Claude made, on the Characters page, linked to the story if there is one. */
  const keepCast = async (sid?: string) => {
    const have = await listCharacters()
    const mine = (n: string) => have.find(c => c.name.toLowerCase() === n.toLowerCase() && (c.notes ?? '').includes('Story Play'))
    const hc = mine(h.name)
    await saveCharacter({ ...(hc ?? {}), name: h.name, storyIds: [...new Set([...(hc?.storyIds ?? []), ...(sid ? [sid] : [])])], role: h.background, look: `Age ${h.age}. ${h.look}`, traits: `${h.nature} Wants: ${h.wants} Guarded about: ${h.guard}`, notes: `From Story Play: ${p.title}. ${p.place}.` })
    if (p.heroSketch) { const he = mine(p.hero); await saveCharacter({ ...(he ?? {}), name: p.hero, storyIds: [...new Set([...(he?.storyIds ?? []), ...(sid ? [sid] : [])])], role: p.heroSketch, notes: `From Story Play: ${p.title}. The hero you played.` }) }
  }
  const prose = () => [p.opening, ...p.turns.map(x => x.who === 'me' ? x.text : x.text)].join('\n\n')
  const toStory = async (target?: Story) => {
    try {
      let sid = target?.id
      if (!sid) { const all = await listStories(); sid = await newStory(p.title, 'game', all.length) }
      const parts = await listParts(sid)
      await addPart(sid, p.title, 'chapter', parts.reduce((m, x) => Math.max(m, x.order), -1) + 1, [{ id: rid(), title: p.title, rows: textToRows(prose()) }], `Story Play with ${h.name}: ${p.situation}`)
      await keepCast(sid).catch(() => {})
      setDone(`Saved as a chapter in ${target?.title ?? 'a new story'}, and ${h.name} is on the Characters page.`); setSendTo(null)
      onChange({ ...p, ending: sid })
    } catch (e) { setErr(msg(e)) }
  }
  return (
    <div className="play wrap">
      <nav className="crumbs"><a href="#/">Home</a> <span>›</span> <button className="link" onClick={onBack}>Story Play</button> <span>›</span> <span>{p.title}</span></nav>
      <div className="playhead">
        <div><h1 className="ptitle2">{p.title}</h1><p className="muted small">{p.place} · {p.situation}</p></div>
        <Meter v={p.affinity} />
      </div>
      {p.heroSketch && <p className="small herosk">You play <strong>{p.hero}</strong>: {p.heroSketch}</p>}
      <details className="herocard"><summary><strong>{h.name}</strong>, {h.age} <span className="muted small">· who she is</span></summary>
        <p className="small"><b>Look:</b> {h.look}</p><p className="small"><b>Life:</b> {h.background}</p><p className="small"><b>Nature:</b> {h.nature}</p><p className="small"><b>Wants:</b> {h.wants}</p><p className="small"><b>Guarded about:</b> {h.guard}</p></details>
      <div className="scene">
        <div className="bub her"><span className="who">{h.name}</span><p>{p.opening}</p></div>
        {p.turns.map((t, i) => t.who === 'me'
          ? <div key={i} className="bubwrap"><div className="bub me"><span className="who">{p.hero}</span><p lang={isTamil(t.text) ? 'ta' : undefined}>{t.text}</p></div>
              {t.delta != null && <details className="coach"><summary><span className={t.delta >= 0 ? 'up' : 'down'}>{t.delta >= 0 ? '+' : ''}{t.delta} ♥</span> <span className="muted">{t.why}</span></summary>{t.craft && <div className="craft">✎ {t.craft}</div>}</details>}</div>
          : <div key={i} className="bub her"><span className="who">{h.name}</span><p>{t.text}</p></div>)}
        {busy && <div className="chat-thinking"><span className="chat-thinking-mark" aria-hidden><span /><span /><span /></span>{h.name} is thinking…</div>}
        <div ref={end} />
      </div>
      {err && <p className="error">{err}</p>}
      {p.ended && <p className="note slim">This feels like a natural close. Save it as a story, or keep going.</p>}
      {(
        <div className="playinput">
          <textarea rows={3} value={text} disabled={!linked} onChange={e => setText(e.target.value)} placeholder={`What ${p.hero} does and says…`}
            onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); turn() } }} />
          <div className="row tight"><Mic onText={t => setText(x => (x ? x.trimEnd() + ' ' : '') + t)} /><button className="btn primary" disabled={busy || !text.trim() || !linked} onClick={turn}>Send</button><span className="tiny muted">Enter sends · Shift+Enter for a new line</span>{!linked && <span className="muted small">Link Claude first.</span>}</div>
        </div>
      )}
      <div className="row tight">
        <button className="btn sm" onClick={() => toStory()}>Turn into a new story</button>
        <button className="btn ghost sm" onClick={async () => setSendTo((await listStories()).filter(s => s.kind !== 'note'))}>Add to an existing story</button>
        <button className="btn ghost sm" onClick={async () => { try { await keepCast(); setDone(`${h.name}${p.heroSketch ? ' and ' + p.hero + ' are' : ' is'} on the Characters page.`) } catch (e) { setErr(msg(e)) } }}>Save to Characters</button>
        {done && <span className="ok small">{done}</span>}
      </div>
      {sendTo && <div className="card"><p className="small">Add this scene as a new chapter in:</p><div className="storypick">{sendTo.map(s => <button key={s.id} className="link" onClick={() => toStory(s)}>{s.title}</button>)}</div><button className="btn ghost sm" onClick={() => setSendTo(null)}>Cancel</button></div>}
    </div>
  )
}

/** A small Home card that opens Story Play. */
export function PlayCard() {
  const [last, setLast] = useState<Play | null>(null)
  useEffect(() => { getDocs(query(plays(), orderBy('at', 'desc'), limit(1))).then(s => setLast(s.empty ? null : { ...(s.docs[0].data() as Omit<Play, 'id'>), id: s.docs[0].id }), () => {}) }, [])
  return (
    <section className="card hcard playcard">
      <h2 className="subh2">Story Play</h2>
      <p className="small muted">Practise a scene as a game: win her over with your words, and get a note on the craft after every move.</p>
      {last && <p className="small">Last: <strong>{last.title}</strong> · <Meter v={last.affinity} small /></p>}
      <a className="btn primary sm" href="#/play">{last ? 'Play' : 'Start a scene'}</a>
    </section>
  )
}
