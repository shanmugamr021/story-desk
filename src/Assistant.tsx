// The Story Assistant: a chat with Claude about one story, beside the manuscript, like AI Director Studio's chatbot.
// Claude reads the plan, the chapter list, the open chapter, the issues and the characters, and answers.
// Changes it suggests come as cards with Apply and Skip: nothing in the story changes until Apply.
import { useEffect, useRef, useState } from 'react'
import { takePendingAsk } from './askBus'
import { askClaude, claudeLinked, onLinkChange, openedByTranslator } from './claudeLink'
import { translatorUrl } from './config'
import { addPart, reorder, savePart, setArchived, type Part, type Story } from './data'
import { msg } from './Library'
import { scenesOf, dirtyRef } from './Chapter'
import { rid, scenesText, textToRows, textToScenes, emptyScene } from './scenes'
import {
  addChat, clearChat, getCheck, getPlan, listCharacters, listChat, listIssues, markProposal, saveCharacter, saveIssue, savePlan, clashes,
  type ChatMsg, type Proposal,
} from './studio'

type Mode = 'ask' | 'discuss' | 'plan' | 'play' | 'review'
const MODES: { id: Mode; label: string; hint: string }[] = [
  { id: 'ask', label: 'Ask', hint: 'Ask anything about the story, its people, its issues and pending items. Claude reads the whole story.' },
  { id: 'discuss', label: 'Discuss', hint: 'Talk about the story, its shape and its people. Ask for any change.' },
  { id: 'plan', label: 'Plan', hint: 'Pre-production: premise, characters, themes and the chapter outline.' },
  { id: 'play', label: 'Play chapter', hint: 'Play the open chapter scene by scene. Each scene you like goes into the chapter.' },
  { id: 'review', label: 'Review chapter', hint: 'Claude reads the open chapter closely and lists issues to fix.' },
]

const ROLE = `You are the Story Assistant inside Story Desk: a senior novel editor and co-writer working with Shan, a Tamil novelist who writes in English and Tamil and wants to write a timeless masterpiece.
Hold a high bar. Be candid and specific, never flattering. Ground every point in the story text you are given; say so when you need a chapter you have not seen.
Keep names exactly as written. In Tamil script, Shanmathi is ஷண்மதி and Thanjai Prakash is தஞ்சை ப்ரகாஷ்.
Every character must be unique across all of Shan's stories: point out when a new or existing character's name, look or traits repeat another's.
Answer in the language Shan writes in (English by default, Tamil if he writes Tamil).`

const MODE_RULES: Record<Mode, string> = {
  ask: 'Shan is asking about his own story, often after a break, to get back into it. Answer from the full story text, plan, issues and pending items given below: what happens, who is who, where threads stand, why an issue matters and how it could be fixed. Quote or point to the chapter when useful. Be clear and direct. Do not propose changes unless he asks for one; then use proposals as usual.',
  discuss: 'Discuss what Shan asks. When he asks for a change to the story, propose it as one or more proposals.',
  plan: 'This is pre-production. Help shape the premise, central conflict, characters, themes, point of view, structure and the chapter-by-chapter outline. Ask one sharp question at a time when something important is undecided. When the plan is ready, propose set_plan with the whole plan text (Markdown headings), and outline_to_chapters for chapters that do not exist yet.',
  play: 'We play the open chapter scene by scene. Write the next scene (or the scene Shan describes) as finished English prose in his voice, faithful to the plan and the characters, as one add_scene proposal for the open chapter. Keep paragraphs separated by blank lines. End your reply with one question about what happens next.',
  review: 'Review the open chapter closely as a demanding editor: plot logic, continuity with the plan and earlier chapters, character consistency, pacing, scene purpose, dialogue, language. Reply with a short verdict, then propose each concrete problem as an add_issue with chapter_id set.',
}

const FORMAT = `Reply with only a JSON object: {"reply": string, "proposals": [ ... ]}.
"reply" is your message to Shan (plain text, short paragraphs, no Markdown tables).
"proposals" is a list (often empty) of changes for Shan to apply or skip. Allowed proposals:
{"type":"add_chapter","title":string,"summary":string,"after_chapter_id":string?}
{"type":"outline_to_chapters","chapters":[{"title":string,"summary":string}]}
{"type":"rename_chapter","chapter_id":string,"title":string}
{"type":"move_chapter","chapter_id":string,"position":number}   (1 = first chapter)
{"type":"rewrite_chapter","chapter_id":string,"text":string,"why":string}   (whole new English text; "## Scene title" lines start scenes; only for a chapter whose text you were given)
{"type":"add_scene","chapter_id":string,"title":string,"text":string}
{"type":"archive_chapter","chapter_id":string}
{"type":"set_plan","text":string}   (the whole new plan)
{"type":"add_issue","title":string,"detail":string,"kind":"plot|continuity|character|pacing|language|research|other","chapter_id":string?}
{"type":"add_character","name":string,"role":string,"look":string,"traits":string}
{"type":"update_character","character_id":string,"name":string?,"role":string?,"look":string?,"traits":string?}
Use only chapter_id and character_id values given below. Never invent ids.`

const cut = (s: string, n: number) => s.length > n ? s.slice(0, n) + ' …[cut]' : s

export function StoryAssistant({ story, parts, cur, onChanged, onClose }: { story: Story; parts: Part[]; cur?: Part; onChanged: () => void; onClose: () => void }) {
  const [msgs, setMsgs] = useState<ChatMsg[] | null>(null)
  const [mode, setMode] = useState<Mode>(() => (localStorage.getItem('sd-ai-mode') as Mode) || 'discuss')
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [careful, setCareful] = useState(false)
  const [err, setErr] = useState('')
  const [linked, setLinked] = useState(claudeLinked)
  const end = useRef<HTMLDivElement>(null)
  const [w, setW] = useState(() => Math.min(Math.max(Number(localStorage.getItem('sd-ai-w')) || 400, 320), Math.round(innerWidth * 0.5)))
  const [drag, setDrag] = useState(false)
  // Docked like AI Director Studio: the page makes room instead of being covered.
  useEffect(() => { document.documentElement.style.setProperty('--ai-w', w + 'px'); localStorage.setItem('sd-ai-w', String(w)) }, [w])
  useEffect(() => () => { document.documentElement.style.setProperty('--ai-w', '0px') }, [])
  useEffect(() => onLinkChange(() => setLinked(claudeLinked())), [])
  useEffect(() => { const t = setInterval(() => setLinked(claudeLinked()), 3000); return () => clearInterval(t) }, [])
  useEffect(() => { listChat(story.id).then(setMsgs, e => { setErr(msg(e)); setMsgs([]) }) }, [story.id])
  useEffect(() => { localStorage.setItem('sd-ai-mode', mode) }, [mode])
  const box = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    const put = (t: string) => { if (!t) return; setMode('ask'); setText(t); setTimeout(() => box.current?.focus(), 50) }
    put(takePendingAsk())
    const f = (e: Event) => { takePendingAsk(); put((e as CustomEvent<string>).detail) }
    addEventListener('sd-ask', f); return () => removeEventListener('sd-ask', f)
  }, [])
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }) }, [msgs, busy])

  const chapters = parts.filter(p => p.kind === 'chapter' && !p.archived)
  const needChapter = (mode === 'play' || mode === 'review') && cur?.kind !== 'chapter'

  async function context(): Promise<string> {
    const [plan, issues, chars] = await Promise.all([getPlan(story.id), listIssues(story.id), listCharacters()])
    const mine = chars.filter(c => c.storyIds.includes(story.id)), others = chars.filter(c => !c.storyIds.includes(story.id))
    const list = chapters.map((p, i) => {
      const sc = scenesOf(p)
      const opening = cut(scenesText(sc, 'en').replace(/^## .*$/gm, '').replace(/\s+/g, ' ').trim(), 350)
      return `${i + 1}. [chapter_id ${p.id}] ${p.title} (${p.words} words; scenes: ${sc.map(s => s.title).join(' | ')})${p.summary ? `\n   Summary: ${p.summary}` : ''}\n   Opens: ${opening}`
    }).join('\n')
    const whole = mode === 'ask' ? `\n\nFULL STORY TEXT (all chapters in order, English or Tamil where no English):\n${cut(chapters.map((p, i) => `=== CHAPTER ${i + 1} [chapter_id ${p.id}] ${p.title} ===\n${scenesText(scenesOf(p), 'en')}`).join('\n\n'), 180000)}` : ''
    const check = mode === 'ask' ? await getCheck(story.id).catch(() => null) : null
    const pend = check ? `\n\nPENDING ITEMS FROM THE LAST SYNC:\n${check.items.filter(i => i.state === 'pending').map(i => `- [${i.type}] ${i.title}: ${cut(i.detail ?? '', 400)}`).join('\n') || '(none)'}` : ''
    const open = cur?.kind === 'chapter' && mode !== 'ask' ? `\n\nOPEN CHAPTER [chapter_id ${cur.id}] ${cur.title}, full text (English and Tamil rows; "## " starts a scene):\n${cut(scenesText(scenesOf(cur), 'both'), 90000)}` : ''
    return `STORY: ${story.title} (${story.kind}${story.lang ? ', ' + story.lang : ''}, status ${story.status})${story.summary ? `\nSummary: ${story.summary}` : ''}${story.state ? `\nWhere it stands: ${story.state}` : ''}
\nSTORY PLAN:\n${plan.text ? cut(plan.text, 25000) : '(no plan yet)'}
\nCHAPTERS (in order):\n${list || '(no chapters yet)'}${open}${whole}${pend}
\nOPEN ISSUES:\n${issues.filter(i => i.status === 'open').slice(0, 60).map(i => `- [${i.kind}] ${i.title}${i.chapterId ? ` (chapter_id ${i.chapterId})` : ''}`).join('\n') || '(none)'}
\nCHARACTERS IN THIS STORY:\n${mine.map(c => `- [character_id ${c.id}] ${c.name}${c.role ? `, ${c.role}` : ''}${c.look ? `. Look: ${c.look}` : ''}${c.traits ? `. Traits: ${c.traits}` : ''}`).join('\n') || '(none recorded yet)'}
\nCHARACTER NAMES IN SHAN'S OTHER STORIES (keep new characters distinct from these):\n${others.map(c => c.name).join(', ') || '(none)'}`
  }

  async function send() {
    const t = text.trim()
    if (!t || busy || !msgs) return
    if (needChapter) { setErr('Open a chapter first: this mode works on the open chapter.'); return }
    setErr(''); setBusy(true); setText('')
    try {
      const um = await addChat(story.id, { role: 'user', text: t, at: Date.now(), mode })
      const all = [...msgs, um]; setMsgs(all)
      const history = all.slice(-14).map(m => `${m.role === 'user' ? 'SHAN' : 'ASSISTANT'}: ${cut(m.text, 4000)}`).join('\n\n')
      const prompt = `${ROLE}\n\nMODE: ${MODES.find(m => m.id === mode)!.label}. ${MODE_RULES[mode]}\n\n${await context()}\n\nCONVERSATION SO FAR (latest last):\n${history}\n\n${FORMAT}`
      const { value } = await askClaude(prompt, { json: true, careful })
      const v = (value ?? {}) as { reply?: unknown; proposals?: unknown }
      const proposals = (Array.isArray(v.proposals) ? v.proposals : []).filter(validProposal).slice(0, 25)
      const am = await addChat(story.id, { role: 'assistant', text: String(v.reply ?? '').trim() || '(no answer)', at: Date.now(), mode, proposals })
      setMsgs([...all, am])
    } catch (e) { setErr(msg(e)); setText(t) } finally { setBusy(false) }
  }

  function validProposal(p: unknown): p is Proposal {
    const x = p as Record<string, unknown>
    if (!x || typeof x.type !== 'string') return false
    const hasCh = (k = 'chapter_id') => typeof x[k] === 'string' && parts.some(q => q.id === x[k])
    switch (x.type) {
      case 'add_chapter': return typeof x.title === 'string'
      case 'outline_to_chapters': return Array.isArray(x.chapters) && x.chapters.length > 0
      case 'rename_chapter': return hasCh() && typeof x.title === 'string'
      case 'move_chapter': return hasCh() && typeof x.position === 'number'
      case 'rewrite_chapter': return hasCh() && typeof x.text === 'string' && x.text.trim().length > 50
      case 'add_scene': return hasCh() && typeof x.text === 'string'
      case 'archive_chapter': return hasCh()
      case 'set_plan': return typeof x.text === 'string' && x.text.trim().length > 0
      case 'add_issue': return typeof x.title === 'string' && (!x.chapter_id || hasCh())
      case 'add_character': return typeof x.name === 'string'
      case 'update_character': return typeof x.character_id === 'string'
    }
    return false
  }

  const title = (id: string) => parts.find(p => p.id === id)?.title ?? 'that chapter'
  function describe(p: Proposal): { head: string; body?: string } {
    switch (p.type) {
      case 'add_chapter': return { head: `Add the chapter "${p.title}"${p.after_chapter_id ? ` after "${title(p.after_chapter_id)}"` : ' at the end'}`, body: p.summary }
      case 'outline_to_chapters': return { head: `Add ${p.chapters.length} chapters from the outline`, body: p.chapters.map((c, i) => `${i + 1}. ${c.title}${c.summary ? ` — ${c.summary}` : ''}`).join('\n') }
      case 'rename_chapter': return { head: `Rename "${title(p.chapter_id)}" to "${p.title}"` }
      case 'move_chapter': return { head: `Move "${title(p.chapter_id)}" to position ${p.position}` }
      case 'rewrite_chapter': return { head: `Rewrite "${title(p.chapter_id)}" (the old text stays in Versions; Tamil rows are replaced)`, body: (p.why ? p.why + '\n\n' : '') + cut(p.text, 1500) }
      case 'add_scene': return { head: `Add the scene "${p.title}" to "${title(p.chapter_id)}"`, body: cut(p.text, 2500) }
      case 'archive_chapter': return { head: `Move "${title(p.chapter_id)}" to the archive` }
      case 'set_plan': return { head: 'Replace the story plan (the current plan is kept as the previous version)', body: cut(p.text, 2500) }
      case 'add_issue': return { head: `Add issue: ${p.title}`, body: [p.kind, p.chapter_id ? title(p.chapter_id) : '', p.detail].filter(Boolean).join(' · ') }
      case 'add_character': return { head: `Add the character ${p.name}`, body: [p.role, p.look && 'Look: ' + p.look, p.traits && 'Traits: ' + p.traits].filter(Boolean).join('\n') }
      case 'update_character': return { head: `Update the character ${p.name ?? ''}`.trim(), body: [p.role, p.look && 'Look: ' + p.look, p.traits && 'Traits: ' + p.traits].filter(Boolean).join('\n') }
    }
  }

  async function apply(m: ChatMsg, i: number) {
    const p = m.proposals![i]
    const target = 'chapter_id' in p ? p.chapter_id : undefined
    if (target && cur?.id === target && dirtyRef.current && !confirm('This chapter has unsaved changes, which this change would replace. Apply anyway?')) return
    setErr(''); setBusy(true)
    try {
      const live = parts.filter(q => !q.archived)
      const byId = (id: string) => parts.find(q => q.id === id)!
      const nextOrder = () => parts.reduce((a, q) => Math.max(a, q.order), -1) + 1
      switch (p.type) {
        case 'add_chapter': {
          const np = await addPart(story.id, p.title.trim(), 'chapter', nextOrder(), [emptyScene('Scene 1')], p.summary)
          if (p.after_chapter_id && parts.some(q => q.id === p.after_chapter_id)) {
            const l = [...parts.filter(q => q.id !== np.id)]; const k = l.findIndex(q => q.id === p.after_chapter_id); l.splice(k + 1, 0, np); await reorder(story.id, l)
          }
          break
        }
        case 'outline_to_chapters': {
          let o = nextOrder()
          for (const c of p.chapters) if (c && typeof c.title === 'string' && c.title.trim()) await addPart(story.id, c.title.trim(), 'chapter', o++, [emptyScene('Scene 1')], c.summary)
          break
        }
        case 'rename_chapter': { const q = byId(p.chapter_id); await savePart(story.id, { ...q, title: p.title.trim() }, q, 'Renamed by Story Assistant'); break }
        case 'move_chapter': {
          const ch = live.filter(q => q.kind === 'chapter'), q = byId(p.chapter_id)
          const rest = ch.filter(x => x.id !== q.id); rest.splice(Math.max(0, Math.min(rest.length, Math.round(p.position) - 1)), 0, q)
          const others = parts.filter(x => !rest.includes(x)); await reorder(story.id, [...rest, ...others]); break
        }
        case 'rewrite_chapter': { const q = byId(p.chapter_id); await savePart(story.id, { ...q, scenes: textToScenes(p.text, q.title) }, { ...q, scenes: scenesOf(q) }, 'Rewritten by Story Assistant'); break }
        case 'add_scene': {
          const q = byId(p.chapter_id), sc = scenesOf(q)
          const empty = sc.length === 1 && sc[0].rows.every(r => !r.en.trim() && !r.ta.trim())
          const scene = { id: rid(), title: p.title.trim() || `Scene ${sc.length + 1}`, rows: textToRows(p.text) }
          await savePart(story.id, { ...q, scenes: empty ? [scene] : [...sc, scene] }, { ...q, scenes: sc }, `Story Assistant added the scene ${scene.title}`); break
        }
        case 'archive_chapter': await setArchived(story.id, p.chapter_id, true); break
        case 'set_plan': { const old = await getPlan(story.id); await savePlan(story.id, p.text, old.text || undefined, 'Plan changed by Story Assistant'); break }
        case 'add_issue': await saveIssue(story.id, { title: p.title.trim(), detail: p.detail, kind: p.kind || 'other', chapterId: p.chapter_id, status: 'open', at: Date.now() }, `Story Assistant added the issue: ${p.title.trim()}`); break
        case 'add_character': {
          const all = await listCharacters()
          const draft = { id: 'new', name: p.name.trim(), role: p.role, look: p.look, traits: p.traits, storyIds: [story.id], updatedAt: 0 }
          const c = clashes([...all, draft]).filter(x => x.a === draft || x.b === draft)
          if (c.length && !confirm(`${p.name} looks close to ${c.map(x => (x.a === draft ? x.b : x.a).name + ' (' + x.why.toLowerCase() + ')').join(', ')}. Add anyway?`)) { setBusy(false); return }
          await saveCharacter({ name: draft.name, role: p.role, look: p.look, traits: p.traits, storyIds: [story.id] }); break
        }
        case 'update_character': {
          const c = (await listCharacters()).find(x => x.id === p.character_id); if (!c) throw new Error('That character is no longer in your list.')
          await saveCharacter({ ...c, name: p.name ?? c.name, role: p.role ?? c.role, look: p.look ?? c.look, traits: p.traits ?? c.traits }); break
        }
      }
      await markProposal(story.id, m.id, i, 'applied')
      setMsgs(l => l && l.map(x => x.id === m.id ? { ...x, done: { ...x.done, [i]: 'applied' } } : x))
      dirtyRef.current = false
      onChanged()
    } catch (e) { setErr(msg(e)) } finally { setBusy(false) }
  }
  async function skip(m: ChatMsg, i: number) {
    await markProposal(story.id, m.id, i, 'skipped')
    setMsgs(l => l && l.map(x => x.id === m.id ? { ...x, done: { ...x.done, [i]: 'skipped' } } : x))
  }

  return (
    <aside className="assistant" aria-label="Story Assistant">
      <div className={`ai-resize ${drag ? 'on' : ''}`} role="separator" aria-orientation="vertical" aria-label="Resize the assistant"
        onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); setDrag(true) }}
        onPointerMove={e => { if (drag) setW(Math.round(Math.min(Math.max(innerWidth - e.clientX, 320), innerWidth * 0.5))) }}
        onPointerUp={e => { setDrag(false); e.currentTarget.releasePointerCapture(e.pointerId) }} />
      <header className="ai-h">
        <strong>✦ Story Assistant</strong>
        <span className={`badge ${linked ? 'ok' : 'warn'}`}>{linked ? 'Claude linked' : 'Not linked'}</span>
        <span className="grow" />
        {msgs && msgs.length > 0 && <button className="link" onClick={async () => { if (confirm('Clear this story\'s chat? The story itself is not touched.')) { await clearChat(story.id); setMsgs([]) } }}>Clear chat</button>}
        <button className="icon" title="Minimise the assistant" aria-label="Minimise the assistant" onClick={onClose}>–</button>
      </header>
      <div className="seg ai-modes" role="group" aria-label="Mode">
        {MODES.map(m => <button key={m.id} className={mode === m.id ? 'on' : ''} title={m.hint} onClick={() => setMode(m.id)}>{m.label}</button>)}
      </div>
      <p className="muted tiny ai-hint">{MODES.find(m => m.id === mode)!.hint}{(mode === 'play' || mode === 'review') && (cur?.kind === 'chapter' ? ` Open chapter: ${cur.title}.` : ' Open a chapter first.')}</p>
      {!linked && (
        <div className="note slim">Claude answers through the Claude translator tab. {openedByTranslator()
          ? 'This tab lost its link: copy the translator link from the top bar, open it in a new tab and press "Open Story Desk linked to Claude".'
          : <>Open the <a href={translatorUrl} target="_blank" rel="noopener">Claude translator</a> and press "Open Story Desk linked to Claude", then work in the tab it opens.</>}</div>
      )}
      <div className="ai-log">
        {msgs === null && <p className="muted">Loading the chat…</p>}
        {msgs?.length === 0 && <p className="muted small">Ask anything about {story.title}: "Plan this as a novel in 24 chapters", "Swap chapters 3 and 4", "Rewrite chapter 2 with more tension", "What is weak in this chapter?"</p>}
        {msgs?.map(m => (
          <div key={m.id} className={`ai-msg ${m.role === 'user' ? 'me' : 'claude'}`}>
            <div className="ai-text">{m.text}</div>
            {m.proposals?.map((p, i) => {
              const d = describe(p), st = m.done?.[i]
              return (
                <div key={i} className={`proposal ${st ?? ''}`}>
                  <div className="p-head">{d.head}</div>
                  {d.body && <details><summary>Show</summary><div className="p-body">{d.body}</div></details>}
                  {st ? <div className="muted tiny">{st === 'applied' ? 'Applied' : 'Skipped'}</div>
                    : <div className="row tight"><button className="btn primary sm" disabled={busy} onClick={() => apply(m, i)}>Apply</button><button className="btn ghost sm" disabled={busy} onClick={() => skip(m, i)}>Skip</button></div>}
                </div>
              )
            })}
          </div>
        ))}
        {busy && <div className="chat-thinking"><span className="chat-thinking-mark" aria-hidden><span /><span /><span /></span>Claude is thinking… this can take a minute.</div>}
        <div ref={end} />
      </div>
      {err && <p className="error small">{err}</p>}
      <div className="ai-input">
        <textarea ref={box} value={text} onChange={e => setText(e.target.value)} rows={3} placeholder={mode === 'play' ? 'What happens in the next scene?' : 'Ask the Story Assistant'}
          onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send() } }} />
        <div className="row tight">
          <label className="check muted tiny"><input type="checkbox" checked={careful} onChange={e => setCareful(e.target.checked)} /> Careful (slower, best model)</label>
          <span className="grow" />
          <button className="btn primary sm" disabled={busy || !text.trim() || !linked} onClick={send}>Send</button>
        </div>
      </div>
    </aside>
  )
}
