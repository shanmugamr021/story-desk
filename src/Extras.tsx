// Story plan, issues and characters: the pre-production pages around the manuscript.
import { useEffect, useMemo, useRef, useState } from 'react'
import { ArtPanel } from './Art'
import { listStories, logChange, listHistory, savePart, type Change, type Part, type Story } from './data'
import { msg } from './Library'
import { isTamil, fmtTime, diff } from './util'
import { Menu } from './Menu'
import { askClaude, claudeLinked } from './claudeLink'
import { scenesText, textToScenes, type Scene } from './scenes'
import { scenesOf } from './Chapter'
import { applyImport, listBookVersions, parseBooks, planImport, restoreBooks, type BookVersion, type Plan as ImportPlan } from './bookImport'
import { pickDataFile } from './drive'
import { askInChat } from './askBus'
import { fixAsk } from './reset'
import { BookReviews } from './Tools'
import {
  BOOK_STATUSES, deleteBook, listBooks, saveBook, setBookCover, findCover, shrinkCover, coverKey, setCoverKey, type Book,
  clashes, deleteCharacter, deleteIssue, getPlan, ISSUE_KINDS, listCharacters, listIssues, saveCharacter, saveIssue, savePlan,
  getCheck, saveCheck, getCatchUp, saveCatchUp, CATCHUP_ASK, type CatchUp, listPlanVersions, type Fix, type PlanVersion, type CheckItem, type StoryCheck,
  type Character, type Issue, type Plan, listImages, type Img,
} from './studio'
import { CharacterBibleForm, CharacterBibleView } from './BibleForms'
import { StudioImportButton } from './StudioImportButton'

const enc = encodeURIComponent

/** The story plan: premise, characters, themes, the chapter outline. Written by you or with the Story Assistant's Plan mode.
 * "Sync with Claude" reads the whole story and brings back a refreshed plan and pending issues and suggestions to accept or dismiss. */
export function PlanView({ story, parts }: { story: Story; parts: Part[] }) {
  const [plan, setPlan] = useState<Plan | null>(null)
  const [text, setText] = useState('')
  const [err, setErr] = useState('')
  const [saving, setSaving] = useState(false)
  const [check, setCheck] = useState<StoryCheck | null>(null)
  const [busy, setBusy] = useState('')
  const [careful, setCareful] = useState(true)
  useEffect(() => { getPlan(story.id).then(p => { setPlan(p); setText(p.text) }, e => setErr(msg(e))); getCheck(story.id).then(setCheck, () => {}) }, [story.id, story.updatedAt])
  if (!plan) return <p className="muted">{err || 'Loading the plan…'}</p>
  const dirty = text !== plan.text
  const save = async (t = text, prev = plan.text, note?: string) => { setSaving(true); try { await savePlan(story.id, t, prev || undefined, note); setPlan({ text: t, prevText: prev, updatedAt: Date.now() }); setText(t) } catch (e) { setErr(msg(e)) } setSaving(false) }
  const chapters = parts.filter(p => p.kind === 'chapter' && !p.archived)

  const sync = async () => {
    if (dirty && !confirm('Your plan has unsaved changes. Save them first?')) return
    if (dirty) await save()
    setErr(''); setBusy('Claude is reading the whole story… this can take a few minutes.')
    try {
      const issues = await listIssues(story.id)
      let body = chapters.map((p, i) => `\n\n=== CHAPTER ${i + 1} [chapter_id ${p.id}] ${p.title} ===\n${scenesText(scenesOf(p), 'en')}`).join('')
      const cut = body.length > 180000; if (cut) body = body.slice(0, 180000) + '\n…[rest of the story cut for length]'
      const prompt = `You are a senior novel editor helping Shan, a Tamil novelist writing in English and Tamil, turn this story into a timeless masterpiece. Read the whole story below, then do two things.
1. Write an up-to-date STORY PLAN in Markdown: premise, central conflict, characters (one line each, keep names as written), themes, point of view, and a chapter-by-chapter outline that reflects what is actually written now, marking chapters that are missing or need work. Keep anything still valid from his current plan.
2. List the most important ISSUES (concrete problems: plot holes, continuity, character consistency, pacing, language) and SUGGESTIONS (ideas that would make the story stronger: deeper emotion, sharper scenes, stronger themes, richer Tamil texture), each specific and tied to a chapter where it applies. At most 25 items, most important first, with a good mix of both. Do not repeat open issues he already has.
   For every item, keep the problem in "detail" and give one to three different concrete ways to fix or do it in "fixes", each with a short title and a few sentences on exactly what to change.
Be candid and specific; do not flatter.
3. ${CATCHUP_ASK}

STORY: ${story.title}${story.summary ? ` — ${story.summary}` : ''}
CURRENT PLAN:\n${plan.text || '(none yet)'}
OPEN ISSUES HE ALREADY HAS:\n${issues.filter(i => i.status === 'open').map(i => '- ' + i.title).join('\n') || '(none)'}
STORY TEXT (English, or Tamil where no English exists):${body}

Reply with only a JSON object: {"plan": string, "catchup": string, "items": [{"type": "issue" | "suggestion", "title": string, "detail": string, "kind": "plot|continuity|character|pacing|language|research|other", "chapter_id": string?, "fixes": [{"title": string, "how": string}]}]}. Use only chapter_id values given above.`
      const { value } = await askClaude(prompt, { json: true, careful })
      const v = (value ?? {}) as { plan?: unknown; items?: unknown; catchup?: unknown }
      if (typeof v.catchup === 'string' && v.catchup.trim()) await saveCatchUp(story.id, v.catchup.trim())
      const items: CheckItem[] = (Array.isArray(v.items) ? v.items : []).filter((x: any) => x && typeof x.title === 'string').slice(0, 30).map((x: any, i: number) => ({
        id: Date.now().toString(36) + i, type: x.type === 'suggestion' ? 'suggestion' : 'issue', title: String(x.title).trim(), detail: x.detail ? String(x.detail) : undefined,
        kind: ISSUE_KINDS.includes(x.kind) ? x.kind : 'other', chapterId: chapters.some(c => c.id === x.chapter_id) ? x.chapter_id : undefined, state: 'pending', fixes: toFixes(x.fixes),
      }))
      const c: StoryCheck = { at: Date.now(), plan: typeof v.plan === 'string' && v.plan.trim() ? v.plan.trim() : undefined, planState: 'pending', items, note: cut ? 'The story was too long to send whole; Claude read the first part.' : undefined }
      await saveCheck(story.id, c); setCheck(c)
      await logChange(story.id, `Synced the story with Claude: ${items.length} item${items.length === 1 ? '' : 's'} to check${c.plan ? ' and a refreshed plan' : ''}`)
    } catch (e) { setErr(msg(e)) } finally { setBusy('') }
  }
  const setItem = async (it: CheckItem, state: CheckItem['state']) => {
    if (!check) return
    if (state === 'accepted') await saveIssue(story.id, { title: it.title, detail: it.detail, kind: it.type === 'suggestion' ? 'other' : it.kind || 'other', chapterId: it.chapterId, status: 'open', at: Date.now() }, `Accepted from Sync story: ${it.title}`)
    else if (state === 'dismissed') await logChange(story.id, `Dismissed from Sync story: ${it.title}`)
    const c = { ...check, items: check.items.map(x => x.id === it.id ? { ...x, state } : x) }; await saveCheck(story.id, c); setCheck(c)
  }
  const updateItem = async (id: string, patch: Partial<CheckItem>) => {
    setCheck(cur => {
      if (!cur) return cur
      const c = { ...cur, items: cur.items.map(x => x.id === id ? { ...x, ...patch } : x) }
      saveCheck(story.id, c).catch(e => setErr(msg(e))); return c
    })
  }
  const setPlanState = async (state: 'accepted' | 'dismissed') => {
    if (!check) return
    if (state === 'accepted' && check.plan) await save(check.plan, plan.text, 'Used the plan from Sync story')
    else if (state === 'dismissed') await logChange(story.id, 'Kept my plan, dismissed the synced plan')
    const c = { ...check, planState: state }; await saveCheck(story.id, c); setCheck(c)
  }
  const pending = check?.items.filter(i => i.state === 'pending') ?? []
  const chTitle = (id?: string) => chapters.find(c => c.id === id)?.title

  return (
    <div className="planview">
      <h1 className="ptitle2">Story plan</h1>
      <div className="synccard">
        <div><strong>Sync with Claude</strong><p className="muted small">Claude reads the whole story and brings back a refreshed plan, plus issues and suggestions for you to accept or dismiss. Nothing changes until you accept.</p>
          <p className="tiny muted">{check ? `Last synced ${fmtTime(check.at)} · ${pending.length} pending` : 'Not synced yet'}{check?.note ? ` · ${check.note}` : ''}</p></div>
        <div className="row tight">
          <label className="check muted tiny"><input type="checkbox" checked={careful} onChange={e => setCareful(e.target.checked)} /> Careful (best model)</label>
          <button className="btn primary" disabled={!!busy || !claudeLinked()} title={claudeLinked() ? '' : 'Link Claude first: open Story Desk from the Claude translator page'} onClick={sync}>{busy ? 'Syncing…' : 'Sync story'}</button>
        </div>
      </div>
      {!claudeLinked() && import.meta.env.MODE !== 'claude' && <p className="note slim">Claude isn't linked in this tab. Open the Claude translator and press "Open Story Desk linked to Claude", then sync from the tab it opens.</p>}
      {busy && <div className="chat-thinking"><span className="chat-thinking-mark" aria-hidden><span /><span /><span /></span>{busy}</div>}
      {check?.plan && check.planState === 'pending' && (
        <div className="pending-plan">
          <div className="row between"><strong>Claude's refreshed plan</strong><span className="row tight"><button className="btn primary sm" onClick={() => setPlanState('accepted')}>Use this plan</button><button className="btn ghost sm" onClick={() => setPlanState('dismissed')}>Keep mine</button></span></div>
          <p className="muted tiny">Using it keeps your current plan as the previous version.</p>
          <div className="p-body">{check.plan}</div>
        </div>
      )}
      {pending.length > 0 && (
        <div className="pending">
          <h2 className="subh2">Pending from the last sync · {pending.length}</h2>
          {pending.map(it => <PendingCard key={it.id} it={it} story={story} chapters={chapters} careful={careful} chTitle={chTitle(it.chapterId)}
            onState={s => setItem(it, s)} onChange={patch => updateItem(it.id, patch)} />)}
        </div>
      )}
      <h2 className="subh2">Your plan</h2>
      <textarea className="plantext" value={text} onChange={e => setText(e.target.value)} placeholder={'## Premise\n\n## Central conflict\n\n## Characters\n\n## Themes\n\n## Chapter outline\n1. …'} />
      {err && <p className="error">{err}</p>}
      <div className="bar">
        <span>{text.split(/\s+/).filter(Boolean).length.toLocaleString()} words</span>
        <span className="grow" />
        <button className="btn primary" disabled={!dirty || saving} onClick={() => save()}>{saving ? 'Saving…' : 'Save plan'}</button>
      </div>
      <PlanVersions story={story} now={plan.text} stamp={plan.updatedAt} onRestore={v => {
        if (dirty && !confirm('Your plan has unsaved changes. Restoring replaces them. Go on?')) return
        if (confirm(`Restore the plan from ${fmtTime(v.savedAt)}? The plan you have now is kept as a version too.`)) save(v.text, plan.text, `Restored the plan from ${fmtTime(v.savedAt)}`)
      }} />
    </div>
  )
}

const toFixes = (l: unknown): Fix[] => (Array.isArray(l) ? l : []).filter((f: any) => f && typeof f.title === 'string' && typeof f.how === 'string').slice(0, 5)
  .map((f: any, i: number) => ({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6) + i, title: f.title.trim(), how: f.how.trim() }))

/** One pending item from a sync: the problem, ways to fix it, your own note, and what to do with it. */
function PendingCard({ it, story, chapters, careful, chTitle, onState, onChange }: {
  it: CheckItem; story: Story; chapters: Part[]; careful: boolean; chTitle?: string
  onState: (s: CheckItem['state']) => void; onChange: (patch: Partial<CheckItem>) => void
}) {
  const [note, setNote] = useState(it.myNote ?? '')
  const [busy, setBusy] = useState('')
  const [err, setErr] = useState('')
  const [preview, setPreview] = useState<{ fix: Fix; scenes: Scene[]; old: Scene[]; text: string; oldText: string } | null>(null)
  const ch = chapters.find(c => c.id === it.chapterId)
  const linked = claudeLinked()
  const saveNote = () => { if ((it.myNote ?? '') !== note.trim()) onChange({ myNote: note.trim() || undefined }) }
  const more = async () => {
    saveNote(); setErr(''); setBusy('Claude is thinking of more ways…')
    try {
      const { value } = await askClaude(`You are a senior novel editor helping Shan, a Tamil novelist, with his story "${story.title}".
The ${it.type === 'suggestion' ? 'suggestion' : 'problem'}: ${it.title}
${it.detail ?? ''}
${note.trim() ? `Shan's own idea for it (build on this first and respect it): ${note.trim()}
` : ''}Ways already offered (do not repeat them): ${(it.fixes ?? []).map(f => f.title).join('; ') || 'none'}
${ch ? `The chapter it concerns, "${ch.title}":
${scenesText(scenesOf(ch), 'en').slice(0, 40000)}` : ''}

Give two or three new, concrete ways to fix or do this, each different from the others, each with a short title and a few sentences on exactly what to change. Reply with only JSON: {"fixes": [{"title": string, "how": string}]}`, { json: true, careful })
      const add = toFixes((value as { fixes?: unknown } | undefined)?.fixes)
      if (!add.length) throw new Error('Claude did not send any new ways. Try again.')
      onChange({ fixes: [...(it.fixes ?? []), ...add], myNote: note.trim() || undefined })
    } catch (e) { setErr(msg(e)) } finally { setBusy('') }
  }
  const use = async (fix: Fix) => {
    if (!ch) return
    saveNote(); setErr(''); setBusy(`Claude is rewriting "${ch.title}" with this fix…`)
    try {
      const old = scenesOf(ch), oldText = scenesText(old, 'en')
      const { value } = await askClaude(`You are editing Shan's novel "${story.title}". Rewrite the chapter below to apply this change, and change nothing else: keep his voice, his wording, scene headings ("## ..."), names and every paragraph that the change does not touch exactly as written.
Change to make: ${fix.title}. ${fix.how}
${note.trim() ? `Shan's own note on it: ${note.trim()}
` : ''}The problem it answers: ${it.title}. ${it.detail ?? ''}

CHAPTER "${ch.title}":
${oldText}

Reply with only JSON: {"text": string (the whole chapter, scene headings as "## Title", paragraphs separated by a blank line), "change": string (one line on what you changed)}`, { json: true, careful: true })
      const text = String((value as { text?: unknown } | undefined)?.text ?? '').trim()
      if (!text) throw new Error('Claude did not send the chapter back. Try again.')
      // Keep the Tamil of every paragraph that did not change.
      const ta = new Map<string, string>(); old.forEach(s => s.rows.forEach(r => { if (r.en.trim() && r.ta.trim()) ta.set(r.en.trim(), r.ta) }))
      const scenes = textToScenes(text, ch.title).map(s => ({ ...s, rows: s.rows.map(r => r.en && ta.has(r.en.trim()) ? { ...r, ta: ta.get(r.en.trim())! } : r) }))
      setPreview({ fix, scenes, old, text: scenesText(scenes, 'en'), oldText })
    } catch (e) { setErr(msg(e)) } finally { setBusy('') }
  }
  const apply = async () => {
    if (!preview || !ch) return
    setBusy('Saving…')
    try {
      await savePart(story.id, { ...ch, scenes: preview.scenes }, { ...ch, scenes: preview.old }, `Fix from Sync story: ${preview.fix.title}`)
      onChange({ fixes: (it.fixes ?? []).map(f => f.id === preview.fix.id ? { ...f, used: true } : f), state: 'accepted' })
      setPreview(null)
    } catch (e) { setErr(msg(e)) } finally { setBusy('') }
  }
  const asIssue = async (fix?: Fix) => {
    saveNote()
    await saveIssue(story.id, { title: it.title, detail: [it.detail, fix ? `Fix to use: ${fix.title}. ${fix.how}` : '', note.trim() ? `My note: ${note.trim()}` : ''].filter(Boolean).join('\n\n'), kind: it.type === 'suggestion' ? 'other' : it.kind || 'other', chapterId: it.chapterId, status: 'open', at: Date.now() }, `Accepted from Sync story: ${it.title}`)
    onChange({ state: 'accepted' })
  }
  return (
    <div className={`proposal p-${it.type}`}>
      <div className="p-head"><span className="tag">{it.type === 'suggestion' ? 'suggestion' : it.kind}</span> {it.title}{chTitle && <span className="muted"> · {chTitle}</span>}</div>
      {it.detail && <p className="small">{it.detail}</p>}
      {(it.fixes?.length ?? 0) > 0 && (
        <div className="fixes">
          <div className="tiny muted fixes-h">Ways to fix it</div>
          {it.fixes!.map((f, i) => (
            <div key={f.id} className={`fix ${f.used ? 'used' : ''}`}>
              <div><strong>{i + 1}. {f.title}</strong>{f.used && <span className="tag">used</span>}<p className="small">{f.how}</p></div>
              <div className="row tight">
                {ch && <button className="btn sm" disabled={!!busy || !linked} title={linked ? `Claude rewrites ${ch.title} with this fix; you see the change before it is saved` : 'Link Claude first'} onClick={() => use(f)}>Use this fix</button>}
                <button className="btn ghost sm" disabled={!!busy} onClick={() => asIssue(f)}>Add as issue</button>
              </div>
            </div>
          ))}
        </div>
      )}
      <textarea className="mynote" rows={2} value={note} onChange={e => setNote(e.target.value)} onBlur={saveNote} placeholder="Your own idea for this, if any. Claude builds on it when you ask for more ways." />
      {busy && <div className="chat-thinking"><span className="chat-thinking-mark" aria-hidden><span /><span /><span /></span>{busy}</div>}
      {err && <p className="error">{err}</p>}
      {preview && (
        <div className="fixpreview">
          <div className="row between tight"><strong>"{preview.fix.title}" in {ch?.title}</strong>
            <span className="row tight"><button className="btn primary sm" disabled={!!busy} onClick={apply}>Apply to the chapter</button><button className="btn ghost sm" onClick={() => setPreview(null)}>Discard</button></span></div>
          <p className="tiny muted">Lines marked − go, lines marked + come in. Applying keeps the chapter as it is now under Versions.</p>
          <pre className="diff">{diff(preview.oldText, preview.text).filter(l => l.t !== 'same').map((l, i) => <div key={i} className={l.t}>{l.t === 'add' ? '+ ' : '− '}{l.s}</div>)}</pre>
        </div>
      )}
      <div className="row tight">
        <button className="btn sm" disabled={!!busy || !linked} title={linked ? '' : 'Link Claude first'} onClick={more}>{it.fixes?.length ? 'Ask Claude for more ways' : 'Ask Claude for ways to fix it'}</button>
        <button className="btn ghost sm" onClick={() => askInChat(`About the sync item "${it.title}"${chTitle ? ` in ${chTitle}` : ''}: ${it.detail ?? ''}\n\nMy question: `)}>Ask in chat</button>
        <button className="btn primary sm" disabled={!!busy} onClick={() => asIssue()}>Accept as issue</button>
        <button className="btn ghost sm" disabled={!!busy} onClick={() => onState('dismissed')}>Dismiss</button>
      </div>
    </div>
  )
}

/** Every earlier plan, newest first, each with what replaced it. */
function PlanVersions({ story, now, stamp, onRestore }: { story: Story; now: string; stamp?: number; onRestore: (v: PlanVersion) => void }) {
  const [list, setList] = useState<PlanVersion[] | null>(null)
  const [sel, setSel] = useState<PlanVersion | null>(null)
  useEffect(() => { listPlanVersions(story.id).then(setList, () => setList([])) }, [story.id, stamp])
  if (!list) return null
  return (
    <details className="planversions" open={false}>
      <summary className="subh2">Plan versions · {list.length}</summary>
      {!list.length ? <p className="muted small">No earlier plans yet. Each time the plan changes, the one it replaces is kept here.</p> : (
        <div className="versions">
          <ul className="vlist">{list.map(v => <li key={v.id}><button className={sel?.id === v.id ? 'on' : ''} onClick={() => setSel(v)}>{fmtTime(v.savedAt)}<small>{v.text.split(/\s+/).filter(Boolean).length.toLocaleString()} words{v.note ? ` · ${v.note}` : ''}</small></button></li>)}</ul>
          {sel && <div className="vview">
            <div className="row"><button className="btn" onClick={() => navigator.clipboard?.writeText(sel.text)}>Copy</button><button className="btn primary" disabled={sel.text === now} onClick={() => onRestore(sel)}>Restore this plan</button></div>
            <pre className="plain">{sel.text}</pre>
          </div>}
        </div>
      )}
    </details>
  )
}

/** Every change to the story, newest first: saves, Story Assistant changes, syncs, issues, plan changes. */
export function HistoryView({ story, parts }: { story: Story; parts: Part[] }) {
  const [list, setList] = useState<Change[] | null>(null)
  const [err, setErr] = useState('')
  const [q, setQ] = useState('')
  useEffect(() => { listHistory(story.id).then(setList, e => { setErr(msg(e)); setList([]) }) }, [story.id, story.updatedAt])
  if (!list) return <p className="muted">Loading the history…</p>
  const shown = list.filter(c => !q || c.what.toLowerCase().includes(q.toLowerCase()))
  const days = new Map<string, Change[]>()
  for (const c of shown) { const d = new Date(c.at).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }); days.set(d, [...(days.get(d) ?? []), c]) }
  const title = (id?: string) => parts.find(p => p.id === id)
  return (
    <div className="historyview">
      <h1 className="ptitle2">History</h1>
      <p className="muted small">Every change to this story, newest first. Chapter text you replaced is under each chapter's Versions, and earlier plans are under Story plan.</p>
      {err && <p className="error">{err}</p>}
      {list.length > 0 && <input className="search" placeholder="Search the history" value={q} onChange={e => setQ(e.target.value)} />}
      {!list.length && !err && <p className="muted">No changes logged yet. From now on each save, sync and Story Assistant change shows up here.</p>}
      {[...days].map(([d, cs]) => (
        <section key={d} className="hday"><h2 className="subh2">{d}</h2>
          <ul className="hlist">{cs.map(c => { const p = title(c.partId); return (
            <li key={c.id}><span className="tiny muted">{new Date(c.at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}</span>
              <span>{c.what}</span>{p && !p.archived && <a className="tiny" href={`#/s/${enc(story.id)}/${enc(p.id)}`}>open</a>}</li>) })}</ul>
        </section>
      ))}
    </div>
  )
}

/** Things to fix, tied to chapters, open until marked fixed. */
export function IssuesView({ story, parts, fix }: { story: Story; parts: Part[]; fix?: boolean }) {
  const [skip, setSkip] = useState<string[]>([])
  const [list, setList] = useState<Issue[] | null>(null)
  const [show, setShow] = useState<'open' | 'fixed'>('open')
  const [draft, setDraft] = useState<{ title: string; kind: string; chapterId: string; detail: string }>({ title: '', kind: 'plot', chapterId: '', detail: '' })
  const [err, setErr] = useState('')
  const chapters = parts.filter(p => p.kind === 'chapter' && !p.archived)
  const load = () => listIssues(story.id).then(setList, e => setErr(msg(e)))
  useEffect(() => { load() }, [story.id, story.updatedAt]) // eslint-disable-line react-hooks/exhaustive-deps
  const add = async () => {
    if (!draft.title.trim()) return
    try { await saveIssue(story.id, { title: draft.title.trim(), kind: draft.kind, chapterId: draft.chapterId || undefined, detail: draft.detail.trim() || undefined, status: 'open', at: Date.now() }); setDraft({ ...draft, title: '', detail: '' }); load() } catch (e) { setErr(msg(e)) }
  }
  const set = async (i: Issue, status: Issue['status']) => { await saveIssue(story.id, { ...i, status, fixedAt: status === 'fixed' ? Date.now() : undefined }); load() }
  const shown = (list ?? []).filter(i => i.status === show)
  const nOpen = (list ?? []).filter(i => i.status === 'open').length
  const fixWithClaude = (i: Issue) => { const ch = parts.find(p => p.id === i.chapterId); askInChat(fixAsk(i.title, i.detail, ch?.title)) }
  const openOnes = (list ?? []).filter(i => i.status === 'open')
  const queue = openOnes.filter(i => !skip.includes(i.id))
  const now = queue[0]
  if (fix) {
    const ch = now && parts.find(p => p.id === now.chapterId)
    return (
      <div className="issues fixmode">
        <div className="row between"><h1 className="ptitle2">Fix issues</h1><a className="btn sm ghost" href={`#/s/${enc(story.id)}/_issues`}>Leave fix mode</a></div>
        {err && <p className="error">{err}</p>}
        {list === null ? <p className="muted">Loading…</p> : !openOnes.length ? <p className="muted">No open issues in {story.title}. Nothing to fix.</p> : !now ? (
          <><p className="muted">You skipped the rest. {openOnes.length} still open.</p><button className="btn" onClick={() => setSkip([])}>Go through the skipped ones</button></>
        ) : (
          <div className="card fixcard">
            <p className="muted small">Issue {openOnes.length - queue.length + 1} of {openOnes.length}{skip.length ? ` · ${skip.length} skipped` : ''}</p>
            <div><span className="tag">{now.kind}</span> <strong>{now.title}</strong>{ch && <> · <a href={`#/s/${enc(story.id)}/${enc(ch.id)}`}>{ch.title}</a></>}</div>
            {now.detail && <p className="small">{now.detail}</p>}
            <div className="row tight">
              <button className="btn primary sm" onClick={() => fixWithClaude(now)} title="Puts the issue in the Story Assistant, which suggests the fix as cards you can Apply">✦ Fix with Claude</button>
              <button className="btn sm" onClick={() => set(now, 'fixed')}>Mark fixed</button>
              <button className="btn ghost sm" onClick={() => setSkip([...skip, now.id])}>Skip</button>
            </div>
            <p className="tiny muted">Fix with Claude opens the Story Assistant with this issue. Send it, Apply the fix you like, then Mark fixed to go to the next one.</p>
          </div>
        )}
      </div>
    )
  }
  return (
    <div className="issues">
      <div className="row between"><h1 className="ptitle2">Issues and to-do</h1>{nOpen > 0 && <a className="btn sm" href={`#/s/${enc(story.id)}/_fix`}>Fix one by one</a>}</div>
      <div className="seg">
        <button className={show === 'open' ? 'on' : ''} onClick={() => setShow('open')}>Open {nOpen}</button>
        <button className={show === 'fixed' ? 'on' : ''} onClick={() => setShow('fixed')}>Fixed {(list?.length ?? 0) - nOpen}</button>
      </div>
      {show === 'open' && (
        <div className="issue-new">
          <input value={draft.title} onChange={e => setDraft({ ...draft, title: e.target.value })} placeholder="What needs fixing?" onKeyDown={e => { if (e.key === 'Enter') add() }} />
          <div className="row tight">
            <select value={draft.kind} onChange={e => setDraft({ ...draft, kind: e.target.value })} aria-label="Kind">{ISSUE_KINDS.map(k => <option key={k}>{k}</option>)}</select>
            <select value={draft.chapterId} onChange={e => setDraft({ ...draft, chapterId: e.target.value })} aria-label="Chapter"><option value="">Whole story</option>{chapters.map(c => <option key={c.id} value={c.id}>{c.title}</option>)}</select>
            <button className="btn primary sm" disabled={!draft.title.trim()} onClick={add}>Add issue</button>
          </div>
          <textarea rows={2} value={draft.detail} onChange={e => setDraft({ ...draft, detail: e.target.value })} placeholder="Details (optional)" />
        </div>
      )}
      {err && <p className="error">{err}</p>}
      {list === null ? <p className="muted">Loading…</p> : !shown.length ? <p className="muted">{show === 'open' ? 'No open issues. The Story Assistant\'s Review mode can read a chapter and suggest some.' : 'Nothing fixed yet.'}</p> : (
        <ul className="issue-list">
          {shown.map(i => {
            const ch = parts.find(p => p.id === i.chapterId)
            return (
              <li key={i.id} className={i.status}>
                <div><span className="tag">{i.kind}</span> <strong>{i.title}</strong>{ch && <> · <a href={`#/s/${enc(story.id)}/${enc(ch.id)}`}>{ch.title}</a></>}</div>
                {i.detail && <p className="small">{i.detail}</p>}
                <div className="row tight">
                  {i.status === 'open' ? <button className="btn sm" onClick={() => set(i, 'fixed')}>Mark fixed</button> : <button className="btn ghost sm" onClick={() => set(i, 'open')}>Reopen</button>}
                  {i.status === 'open' && <button className="btn ghost sm" onClick={() => fixWithClaude(i)}>✦ Fix with Claude</button>}
                  <button className="btn ghost sm" onClick={() => askInChat(`About the issue "${i.title}"${ch ? ` in ${ch.title}` : ''}: ${i.detail ?? ''}\n\nMy question: `)}>Ask in chat</button>
                  <button className="link small" onClick={async () => { if (confirm('Delete this issue?')) { await deleteIssue(story.id, i.id); load() } }}>Delete</button>
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

const BLANK: Omit<Character, 'id' | 'updatedAt'> = { name: '', otherNames: '', storyIds: [], role: '', look: '', traits: '', voice: '', notes: '' }

/** Every character across all stories, with clash warnings so each one stays unique. */
export function CharactersPage({ storyId, embedded }: { storyId?: string; embedded?: boolean }) {
  const [list, setList] = useState<Character[] | null>(null)
  const [stories, setStories] = useState<Story[]>([])
  const [edit, setEdit] = useState<(Omit<Character, 'id' | 'updatedAt'> & { id?: string }) | null>(null)
  const [art, setArt] = useState<Character | null>(null)
  const [only, setOnly] = useState(storyId ?? '')
  const [err, setErr] = useState('')
  const load = () => listCharacters().then(setList, e => setErr(msg(e)))
  useEffect(() => { load(); listStories().then(setStories, () => {}) }, [])
  const clash = useMemo(() => clashes(list ?? []), [list])
  const myClash = only ? clash.filter(x => x.a.storyIds.includes(only) || x.b.storyIds.includes(only)) : clash
  const title = (id: string) => stories.find(s => s.id === id)?.title ?? id
  const shown = (list ?? []).filter(c => !only || c.storyIds.includes(only))
  const [pics, setPics] = useState<Img[]>([])
  useEffect(() => { listImages({}).then(l => setPics(l.filter(i => i.characterId).sort((a, b) => b.at - a.at)), () => {}) }, [art])
  // Grouped by each character's first story, in your library's order.
  const groups = useMemo(() => {
    const m = new Map<string, Character[]>()
    for (const c of shown) { const k = only || c.storyIds[0] || ''; m.set(k, [...(m.get(k) ?? []), c]) }
    const order = (id: string) => { const i = stories.findIndex(s => s.id === id); return i < 0 ? 9999 : i }
    return [...m].sort((a, b) => order(a[0]) - order(b[0]))
  }, [shown, stories, only])
  const editClash = edit ? clashes([...(list ?? []).filter(c => c.id !== edit.id), { ...edit, id: 'edit', updatedAt: 0 }]).filter(x => x.a.id === 'edit' || x.b.id === 'edit') : []
  const save = async () => {
    if (!edit?.name.trim()) return
    try { await saveCharacter({ ...edit, name: edit.name.trim() }); setEdit(null); load() } catch (e) { setErr(msg(e)) }
  }
  return (
    <div className={`characters ${embedded ? '' : 'wrap'}`}>
      {!embedded && <nav className="crumbs"><a href="#/stories">My stories</a> <span>›</span> <span>Characters</span></nav>}
      {embedded
        ? <div className="row between tight"><h2 className="subh2">Characters <span className="muted small">{shown.length}</span></h2><button className="btn sm" onClick={() => setEdit({ ...BLANK, storyIds: only ? [only] : [] })}>+ Add</button></div>
        : <>
          <h1 className="ptitle2">Characters</h1>
          {!only && <p className="muted small">Everyone in all your stories, in one place, so no two characters share a name, a look or a nature.</p>}
          <div className="row tight">
            <select value={only} onChange={e => setOnly(e.target.value)} aria-label="Story"><option value="">All stories</option>{stories.map(s => <option key={s.id} value={s.id}>{s.title}</option>)}</select>
            <button className="btn primary sm" onClick={() => setEdit({ ...BLANK, storyIds: only ? [only] : [] })}>+ Add a character</button>
            <StudioImportButton storyId={only || undefined} onDone={load} />
          </div>
        </>}
      {myClash.length > 0 && (
        <details className={`note clashes ${only ? 'slim tiny' : ''}`}><summary>{only ? <span className="muted">{myClash.length} name{myClash.length === 1 ? '' : 's'} here also used in other stories</span> : <><strong>{myClash.length} pairs too alike</strong> <span className="muted small">(names or looks repeated across stories; open to see them)</span></>}</summary>
          <ul>{myClash.map((c, i) => <li key={i}>{c.a.name} and {c.b.name}: {c.why.toLowerCase()}.</li>)}</ul>
        </details>
      )}
      {err && <p className="error">{err}</p>}
      {edit && (
        <div className="card charform">
          <div className="two">
            <label>Name<input value={edit.name} onChange={e => setEdit({ ...edit, name: e.target.value })} autoFocus /></label>
            <label>Other names (comma between)<input value={edit.otherNames ?? ''} onChange={e => setEdit({ ...edit, otherNames: e.target.value })} /></label>
          </div>
          <label>Role in the story<input value={edit.role ?? ''} onChange={e => setEdit({ ...edit, role: e.target.value })} placeholder="The Protector, heir to the boundary duty" /></label>
          <label>Look<textarea rows={2} value={edit.look ?? ''} onChange={e => setEdit({ ...edit, look: e.target.value })} placeholder="Face, build, hair, dress, a mark only they have" /></label>
          <label>Nature and traits<textarea rows={2} value={edit.traits ?? ''} onChange={e => setEdit({ ...edit, traits: e.target.value })} /></label>
          <label>Voice (how they speak)<input value={edit.voice ?? ''} onChange={e => setEdit({ ...edit, voice: e.target.value })} /></label>
          <label>Notes<textarea rows={2} value={edit.notes ?? ''} onChange={e => setEdit({ ...edit, notes: e.target.value })} /></label>
          <label>Image prompt<textarea rows={3} value={edit.artPrompt ?? ''} onChange={e => setEdit({ ...edit, artPrompt: e.target.value })} /></label>
          <label>Born<input value={edit.born ?? ''} onChange={e => setEdit({ ...edit, born: e.target.value })} placeholder="Date, year or season" /></label>
          <CharacterBibleForm bible={edit.bible ?? {}} onChange={bible => setEdit({ ...edit, bible })} />
          <fieldset className="storypick"><legend>Stories</legend>
            {stories.map(s => <label key={s.id} className="check"><input type="checkbox" checked={edit.storyIds.includes(s.id)} onChange={e => setEdit({ ...edit, storyIds: e.target.checked ? [...edit.storyIds, s.id] : edit.storyIds.filter(x => x !== s.id) })} /> {s.title}</label>)}
          </fieldset>
          {editClash.length > 0 && <p className="note slim">Close to {editClash.map(x => (x.a.id === 'edit' ? x.b : x.a).name + ' (' + x.why.toLowerCase() + ')').join(', ')}.</p>}
          <div className="row tight"><button className="btn primary" disabled={!edit.name.trim()} onClick={save}>Save</button><button className="btn ghost" onClick={() => setEdit(null)}>Cancel</button>
            {edit.id && <button className="link danger" onClick={async () => { if (confirm(`Delete ${edit.name}?`)) { await deleteCharacter(edit.id!); setEdit(null); load() } }}>Delete</button>}</div>
        </div>
      )}
      {list === null ? <p className="muted">Loading…</p> : !shown.length ? <p className="muted">No characters yet. Add them here, or ask the Story Assistant to suggest them from a story.</p> : (
        <div className="chargroups">
          {groups.map(([sid, cs]) => (
            <section key={sid} className="chargroup">
              {!only && <h2 className="sectionh">{sid ? <a href={`#/s/${encodeURIComponent(sid)}`} lang={isTamil(title(sid)) ? 'ta' : undefined}>{title(sid)}</a> : 'No story yet'} <span className="muted small">{cs.length}</span></h2>}
              <div className="cards">
                {cs.map(c => { const pic = pics.find(i => i.characterId === c.id); return (
                  <article key={c.id} className={`card char ${clash.some(x => x.a.id === c.id || x.b.id === c.id) ? 'warn' : ''}`}>
                    <div className="char-top">
                      <button className="char-pic" title={pic ? 'Images' : 'Add an image'} onClick={() => setArt(c)}>{pic ? <img src={pic.data} alt={c.name} /> : <span aria-hidden>{[...c.name][0]}</span>}</button>
                      <div><h3 lang={isTamil(c.name) ? 'ta' : undefined}>{c.name}</h3>{c.otherNames && <p className="tiny muted" lang={isTamil(c.otherNames) ? 'ta' : undefined}>Also {c.otherNames}</p>}{c.role && <p className="small">{c.role}</p>}</div>
                    </div>
                    {c.look && <p className="small"><b>Look:</b> {c.look}</p>}
                    {c.traits && <p className="small"><b>Nature:</b> {c.traits}</p>}
                    {c.voice && <p className="small"><b>Voice:</b> {c.voice}</p>}
                    {c.notes && <p className="small muted" lang={isTamil(c.notes) ? 'ta' : undefined}>{c.notes}</p>}
                    {c.born && <p className="tiny muted">Born {c.born}</p>}
                    <CharacterBibleView bible={c.bible} />
                    {c.artPrompt && <details className="small"><summary>Image prompt</summary><p className="pre tiny">{c.artPrompt}</p><button className="link tiny" onClick={() => navigator.clipboard.writeText(c.artPrompt!).catch(() => {})}>Copy prompt</button></details>}
                    {c.storyIds.length > 1 && <p className="tiny muted">Also in {c.storyIds.filter(x => x !== sid).map(title).join(', ')}</p>}
                    <div className="row tight"><button className="btn sm" onClick={() => setEdit({ ...c })}>Edit</button><button className="btn ghost sm" onClick={() => setArt(c)}>🖼 {pic ? 'Images' : 'Image and prompt'}</button></div>
                  </article>) })}
              </div>
            </section>))}
        </div>
      )}
      {art && <ArtPanel target={{ kind: 'character', character: art }} onClose={() => { setArt(null); load() }} />}
    </div>
  )
}

/** Books: everything you have, are reading, or want to read. Moved here from Life Quest's Trackers. */
/** A title as it would be printed on a cover: no "(Tamil Edition)", "Low Priced Edition", prices or alternate titles in brackets. */
export const coverTitle = (s: string) => s.replace(/\([^)]*\)?/g, ' ').replace(/[-–:]\s*(low priced|tamil|paperback|hardcover|kindle)\b.*$/i, '').replace(/\s+/g, ' ').replace(/[\s\-–:,]+$/, '').trim() || s
export const coverAuthor = (s = '') => s.replace(/^by\s+/i, '').replace(/\((author|editor|translator)\)/gi, '').replace(/\s+/g, ' ').replace(/[\s,]+$/, '').trim()
const HUES = [12, 28, 200, 215, 160, 280, 340, 45, 190, 250]
/** The book's cover, or a plain printed-style cover with its title and author. */
export function Cover({ b }: { b: Pick<Book, 'title' | 'author' | 'cover'> }) {
  const [bad, setBad] = useState(false)
  if (b.cover && !bad) return <img className="cover" src={b.cover} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setBad(true)} />
  const h = HUES[[...b.title].reduce((a, c) => a + c.charCodeAt(0), 0) % HUES.length]
  const t = coverTitle(b.title), a = coverAuthor(b.author)
  const size = t.length > 42 ? 'xs' : t.length > 26 ? 'sm' : ''
  return (
    <span className="cover plain" style={{ ['--h' as string]: h }} aria-hidden>
      <span className="pc-rule"><span className={`pc-title ${size}`} lang={isTamil(t) ? 'ta' : undefined}>{t}</span></span>
      {a && <span className="pc-author" lang={isTamil(a) ? 'ta' : undefined}>{a}</span>}
    </span>
  )
}

function CoverField({ book, onChange }: { book: Partial<Book> & { title: string; author: string }; onChange: (c: Partial<Book>) => void }) {
  const [busy, setBusy] = useState('')
  const file = useRef<HTMLInputElement>(null)
  const search = async () => { setBusy('Looking…'); const f = await findCover(book); if (f === 'busy') { setBusy('Google Books is busy just now. Try again in a minute.'); return } setBusy(f ? '' : 'No cover found online. You can upload one.'); if (f) onChange({ ...f, coverTried: Date.now() }) }
  const upload = async (f?: File) => { if (!f) return; try { onChange({ cover: await shrinkCover(f), coverFrom: 'upload' }) } catch (e) { setBusy(msg(e)) } if (file.current) file.current.value = '' }
  return (
    <div className="coverfield">
      <span className="cf-cover"><Cover b={book} /></span>
      <div>
        <span className="muted tiny">Cover{book.coverFrom ? ` · from ${book.coverFrom === 'upload' ? 'your upload' : book.coverFrom === 'google' ? 'Google Books' : 'Open Library'}` : ''}</span>
        <div className="row tight">
          <button className="btn sm" type="button" onClick={() => file.current?.click()}>Upload a cover</button>
          <button className="btn ghost sm" type="button" disabled={!book.title.trim() || busy === 'Looking…'} onClick={search}>Find online</button>
          {book.cover && <button className="btn ghost sm" type="button" onClick={() => onChange({ cover: undefined, coverFrom: undefined })}>Remove</button>}
          <input ref={file} type="file" accept="image/*" hidden onChange={e => upload(e.target.files?.[0])} />
        </div>
        {busy && <p className="tiny muted">{busy}</p>}
      </div>
    </div>
  )
}

const FIELD_NAMES: Record<string, string> = { status: 'status', start: 'started', finished: 'finished', rating: 'rating', pages: 'pages', progress: 'pages read', tags: 'tags' }
/** Import a Bookmory export: preview what changes, apply it, and undo it from the saved list. */
function BookImport({ have, onDone, onClose }: { have: Book[]; onDone: () => void; onClose: () => void }) {
  const [plan, setPlan] = useState<ImportPlan | null>(null)
  const [busy, setBusy] = useState('')
  const [err, setErr] = useState('')
  const [done, setDone] = useState('')
  const [vers, setVers] = useState<BookVersion[] | null>(null)
  const [all, setAll] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  useEffect(() => { listBookVersions().then(setVers, () => setVers([])) }, [done])
  const read = (name: string, text: string) => {
    setErr(''); setDone('')
    try { const inc = parseBooks(text); if (!inc.length) throw new Error('No books found in that file.'); setPlan(planImport(have, inc, name)) } catch (e) { setErr(msg(e)) }
  }
  const fromDrive = async () => { setBusy('Opening Drive…'); try { const f = await pickDataFile('Pick your Bookmory export (CSV) or a books JSON'); if (f) read(f.name, f.text) } catch (e) { setErr(msg(e)) } finally { setBusy('') } }
  const fromPc = async (f?: File) => { if (f) read(f.name, await f.text()); if (file.current) file.current.value = '' }
  const apply = async () => {
    if (!plan) return
    setBusy('Saving…')
    try { await applyImport(have, plan); setDone(`Imported: ${plan.adds.length} added, ${plan.updates.length} changed. The list as it was is saved below.`); setPlan(null); onDone() } catch (e) { setErr(msg(e)) } finally { setBusy('') }
  }
  const restore = async (v: BookVersion) => {
    if (!confirm(`Put the book list back as it was (${v.count} books, ${new Date(v.at).toLocaleString()})? The list you have now is saved first, so this can be undone too.`)) return
    setBusy('Restoring…'); try { await restoreBooks(v, have); setDone('The book list is back as it was.'); onDone() } catch (e) { setErr(msg(e)) } finally { setBusy('') }
  }
  const shown = plan ? (all ? plan.updates : plan.updates.slice(0, 12)) : []
  return (
    <div className="card importcard">
      <div className="row between tight"><strong>Import from Bookmory</strong><button className="icon" onClick={onClose} title="Close">✕</button></div>
      <p className="muted small">In Bookmory, export your books as CSV. Books with the same title and author are updated (status, dates, rating, pages, tags); new books are added. Covers and notes you set here are kept. You see every change before it saves.</p>
      <div className="row tight">
        <button className="btn sm" disabled={!!busy} onClick={fromDrive}>From Google Drive</button>
        <button className="btn sm" disabled={!!busy} onClick={() => file.current?.click()}>From this computer</button>
        <input ref={file} type="file" accept=".csv,.json,text/csv,application/json" hidden onChange={e => fromPc(e.target.files?.[0])} />
        {busy && <span className="muted small">{busy}</span>}
      </div>
      {err && <p className="error">{err}</p>}
      {done && <p className="ok small">{done}</p>}
      {plan && (
        <div className="impplan">
          <p><strong>{plan.source}</strong>: {plan.adds.length} new, {plan.updates.length} changed, {plan.same} the same.</p>
          {plan.adds.length > 0 && <details><summary className="small">New books · {plan.adds.length}</summary><ul className="small">{plan.adds.map((a, i) => <li key={i}>{a.title}{a.author ? ` · ${a.author}` : ''} <span className="muted">({a.status ?? 'to read'})</span></li>)}</ul></details>}
          {plan.updates.length > 0 && <ul className="small changes">{shown.map(u => <li key={u.book.id}><strong>{u.book.title}</strong>: {Object.entries(u.changes).map(([f, [o, n]]) => f === 'tags' ? 'tags updated' : `${FIELD_NAMES[f]} ${o ?? '–'} → ${n}`).join('; ')}</li>)}</ul>}
          {plan.updates.length > 12 && !all && <button className="link" onClick={() => setAll(true)}>Show all {plan.updates.length} changes</button>}
          <div className="row tight"><button className="btn primary sm" disabled={!!busy || (!plan.adds.length && !plan.updates.length)} onClick={apply}>Apply the import</button><button className="btn ghost sm" onClick={() => setPlan(null)}>Cancel</button></div>
        </div>
      )}
      {vers && vers.length > 0 && (
        <details className="small"><summary>Earlier lists · {vers.length}</summary>
          <ul className="hlist">{vers.map(v => <li key={v.id}><span className="tiny muted">{fmtTime(v.at)}</span><span>{v.note} ({v.count} books)</span><button className="link" disabled={!!busy} onClick={() => restore(v)}>Go back to this</button></li>)}</ul>
        </details>
      )}
    </div>
  )
}

export function BooksPage() {
  const [list, setList] = useState<Book[] | null>(null)
  const [status, setStatus] = useState('')
  const [q, setQ] = useState('')
  const [edit, setEdit] = useState<(Omit<Book, 'id' | 'at'> & { id?: string }) | null>(null)
  const [err, setErr] = useState('')
  const [view, setView] = useState<'shelf' | 'list'>(() => localStorage.getItem('sd-books-view') === 'list' ? 'list' : 'shelf')
  const [finding, setFinding] = useState('')
  const [imp, setImp] = useState(false)
  const keep = <T,>(k: string, d: T): T => { try { return { ...d, ...JSON.parse(localStorage.getItem(k) || '{}') } } catch { return d } }
  const [sort, setSortRaw] = useState<{ by: string; dir: 'asc' | 'desc' }>(() => keep('sd-books-sort', { by: 'finished', dir: 'desc' as 'asc' | 'desc' }))
  const [filt, setFiltRaw] = useState<{ author: string; rating: number; lang: string }>(() => keep('sd-books-filter', { author: '', rating: 0, lang: '' }))
  const setSort = (s: typeof sort) => { setSortRaw(s); try { localStorage.setItem('sd-books-sort', JSON.stringify(s)) } catch { /* private mode */ } }
  const setFilt = (f: typeof filt) => { setFiltRaw(f); try { localStorage.setItem('sd-books-filter', JSON.stringify(f)) } catch { /* private mode */ } }
  useEffect(() => { if (!edit) return; const f = (e: KeyboardEvent) => { if (e.key === 'Escape') setEdit(null) }; addEventListener('keydown', f); return () => removeEventListener('keydown', f) }, [edit])
  const load = () => listBooks().then(setList, e => setErr(msg(e)))
  useEffect(() => { load() }, [])
  // Look for missing covers once per book, quietly, one at a time.
  useEffect(() => {
    if (!list) return
    const todo = list.filter(b => !b.cover && !b.coverTried)
    if (!todo.length) return
    let stop = false
    ;(async () => {
      for (let i = 0; i < todo.length && !stop; i++) {
        const b = todo[i]; setFinding(`Finding covers… ${i + 1} of ${todo.length}`)
        const f = await findCover(b)
        if (f === 'busy') { await new Promise(r => setTimeout(r, 1500)); continue } // try this one again next time
        await setBookCover(b.id, { ...(f ?? {}), coverTried: Date.now() }).catch(() => {})
        setList(l => l?.map(x => x.id === b.id ? { ...x, ...(f ?? {}), coverTried: Date.now() } : x) ?? l)
        await new Promise(r => setTimeout(r, 900))
      }
      setFinding('')
    })()
    return () => { stop = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list === null])
  const pickView = (v: 'shelf' | 'list') => { setView(v); try { localStorage.setItem('sd-books-view', v) } catch { /* private mode */ } }
  const all = list ?? []
  const count = (st: string) => all.filter(b => b.status === st).length
  const langOf = (b: Book) => b.lang || (isTamil(b.title) ? 'Tamil' : 'English')
  const authors = useMemo(() => [...new Set(all.map(b => coverAuthor(b.author)).filter(Boolean))].sort((a, b) => a.localeCompare(b)), [all])
  const langs = useMemo(() => [...new Set(all.map(langOf))].sort(), [all])
  const sortFn = (a: Book, b: Book) => {
    const v = (x: Book): string | number => sort.by === 'added' ? (x.addedAt ?? (x.start ? Date.parse(x.start) : x.at)) : sort.by === 'finished' ? (x.finished ?? '') : sort.by === 'title' ? coverTitle(x.title).toLowerCase() : sort.by === 'author' ? coverAuthor(x.author).toLowerCase() : sort.by === 'rating' ? (x.rating ?? 0) : sort.by === 'pages' ? (x.pages ?? 0) : 0
    const A = v(a), B = v(b)
    const empty = (z: string | number) => z === '' || z === 0
    if (empty(A) !== empty(B)) return empty(A) ? 1 : -1 // books without the value go last either way
    const c = typeof A === 'number' && typeof B === 'number' ? A - B : String(A).localeCompare(String(B))
    return (sort.dir === 'asc' ? c : -c) || coverTitle(a.title).localeCompare(coverTitle(b.title))
  }
  const shown = all.filter(b => (!status || b.status === status) && (!q || `${b.title} ${b.author} ${b.tags ?? ''}`.toLowerCase().includes(q.toLowerCase()))
    && (!filt.author || coverAuthor(b.author) === filt.author) && (!filt.rating || (b.rating ?? 0) >= filt.rating) && (!filt.lang || langOf(b) === filt.lang)).sort(sortFn)
  const save = async () => { if (!edit?.title.trim()) return; try { await saveBook({ ...edit, title: edit.title.trim(), at: Date.now() }); setEdit(null); load() } catch (e) { setErr(msg(e)) } }
  const stars = (r?: number) => r ? '★'.repeat(Math.round(r)) + '☆'.repeat(5 - Math.round(r)) : ''
  return (
    <div className="books wrap">
      <nav className="crumbs"><a href="#/stories">My stories</a> <span>›</span> <span>Books</span></nav>
      <div className="row between"><h1 className="ptitle2">Books</h1>
        <div className="figs">{[['in the list', all.length], ['finished', count('finished')], ['reading now', count('reading')]].map(([l, n]) => <div key={l as string} className="fig"><b>{n}</b><span>{l}</span></div>)}</div></div>
      <div className="chips">
        <button aria-pressed={!status} onClick={() => setStatus('')}>All {all.length}</button>
        {BOOK_STATUSES.map(st => <button key={st} aria-pressed={status === st} onClick={() => setStatus(st)}>{st} {count(st)}</button>)}
      </div>
      <div className="row tight booktools"><input value={q} onChange={e => setQ(e.target.value)} placeholder="Search books, authors or tags" />
        <span className="seg"><button aria-pressed={view === 'shelf'} onClick={() => pickView('shelf')}>Shelf</button><button aria-pressed={view === 'list'} onClick={() => pickView('list')}>List</button></span>
        <Menu label="More"><a href="#/reviews">Book reviews</a><button onClick={() => setImp(!imp)}>Import from Bookmory</button></Menu>
        <button className="btn primary" onClick={() => setEdit({ title: '', author: '', status: 'to read' })}>Add book</button></div>
      <div className="row tight bookfilters">
        <label className="inl">Sort<select value={sort.by} onChange={e => setSort({ by: e.target.value, dir: ['title', 'author'].includes(e.target.value) ? 'asc' : 'desc' })}>
          {[['added', 'Date added'], ['finished', 'Date finished'], ['title', 'Title'], ['author', 'Author'], ['rating', 'Rating'], ['pages', 'Pages']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
        <button className="btn ghost sm" title="Change the order" onClick={() => setSort({ ...sort, dir: sort.dir === 'asc' ? 'desc' : 'asc' })}>{sort.dir === 'asc' ? '↑ Ascending' : '↓ Descending'}</button>
        <select aria-label="Author" value={filt.author} onChange={e => setFilt({ ...filt, author: e.target.value })}><option value="">All authors</option>{authors.map(a => <option key={a} value={a}>{a}</option>)}</select>
        <select aria-label="Rating" value={filt.rating} onChange={e => setFilt({ ...filt, rating: Number(e.target.value) })}><option value={0}>Any rating</option>{[3, 4, 4.5, 5].map(r => <option key={r} value={r}>{r === 5 ? '5 stars' : `${r} stars and up`}</option>)}</select>
        <select aria-label="Language" value={filt.lang} onChange={e => setFilt({ ...filt, lang: e.target.value })}><option value="">All languages</option>{langs.map(l => <option key={l} value={l}>{l}</option>)}</select>
        {(filt.author || filt.rating || filt.lang) ? <button className="link small" onClick={() => setFilt({ author: '', rating: 0, lang: '' })}>Clear filters</button> : null}
        <span className="muted small">{shown.length} of {all.length}</span>
      </div>
      {imp && <BookImport have={all} onDone={() => { load() }} onClose={() => setImp(false)} />}
      {finding && <p className="tiny muted">{finding} Covers come from Google Books and Open Library; books with none get a plain cover.</p>}
      <details className="coverkey small"><summary className="muted">Cover lookup key {coverKey() ? '· set in this browser' : '· not set'}</summary>
        <p className="muted tiny">Google Books needs a key from your Story Desk Google Cloud project to find covers. Paste it here; it stays only in this browser.</p>
        <div className="row tight"><input type="password" autoComplete="off" placeholder="Google Books API key" defaultValue={coverKey()} onBlur={e => setCoverKey(e.target.value)} />
          <button className="btn sm" onClick={async () => { await Promise.all(all.filter(b => !b.cover && b.coverTried).map(b => setBookCover(b.id, { coverTried: null as unknown as number }))); load() }}>Look again for missing covers</button></div>
      </details>
      {err && <p className="error">{err}</p>}
      {edit && (
        <div className="modal-back" onMouseDown={e => { if (e.target === e.currentTarget) setEdit(null) }}>
        <div className="card charform modal" role="dialog" aria-modal="true" aria-label={edit.id ? 'Edit book' : 'Add a book'}>
          <div className="row between tight"><strong>{edit.id ? 'Edit book' : 'Add a book'}</strong><button className="icon" title="Close" onClick={() => setEdit(null)}>✕</button></div>
          <div className="two">
            <label>Title<input value={edit.title} onChange={e => setEdit({ ...edit, title: e.target.value })} autoFocus={!edit.id} /></label>
            <label>Author<input value={edit.author} onChange={e => setEdit({ ...edit, author: e.target.value })} /></label>
          </div>
          <div className="two">
            <label>Status<select value={edit.status} onChange={e => setEdit({ ...edit, status: e.target.value, finished: e.target.value === 'finished' && !edit.finished ? new Date().toLocaleDateString('en-CA') : edit.finished })}>{BOOK_STATUSES.map(s => <option key={s}>{s}</option>)}</select></label>
            <label>Rating (0 to 5)<input type="number" min={0} max={5} step={0.5} value={edit.rating ?? ''} onChange={e => setEdit({ ...edit, rating: e.target.value ? Number(e.target.value) : undefined })} /></label>
          </div>
          <div className="two">
            <label>Started<input type="date" value={edit.start ?? ''} onChange={e => setEdit({ ...edit, start: e.target.value || undefined })} /></label>
            <label>Finished<input type="date" value={edit.finished ?? ''} onChange={e => setEdit({ ...edit, finished: e.target.value || undefined })} /></label>
          </div>
          <div className="two">
            <label>Pages<input type="number" min={0} value={edit.pages ?? ''} onChange={e => setEdit({ ...edit, pages: e.target.value ? Number(e.target.value) : undefined })} /></label>
            <label>Pages read<input type="number" min={0} value={edit.progress ?? ''} onChange={e => setEdit({ ...edit, progress: e.target.value ? Number(e.target.value) : undefined })} /></label>
          </div>
          <CoverField book={edit} onChange={c => setEdit({ ...edit, ...c })} />
          <label>Tags<input value={edit.tags ?? ''} onChange={e => setEdit({ ...edit, tags: e.target.value })} /></label>
          <label>Notes<textarea rows={2} value={edit.notes ?? ''} onChange={e => setEdit({ ...edit, notes: e.target.value })} /></label>
          {edit.id && <BookReviews book={edit as Book} books={all} />}
          <div className="row tight"><button className="btn primary" disabled={!edit.title.trim()} onClick={save}>Save</button><button className="btn ghost" onClick={() => setEdit(null)}>Cancel</button>
            {edit.id && <button className="link danger" onClick={async () => { if (confirm(`Delete ${edit.title}?`)) { await deleteBook(edit.id!); setEdit(null); load() } }}>Delete</button>}</div>
        </div>
        </div>
      )}
      {list === null ? <p className="muted">Loading…</p> : !shown.length ? <p className="muted">No books here yet. Load your Life Quest file under Import and backup, or add one.</p> : view === 'shelf' ? (
        <ul className="shelf">
          {shown.map(b => (
            <li key={b.id}>
              <button className="shelfbook" onClick={() => setEdit({ ...b })} title={`${b.title}${b.author ? ' · ' + b.author : ''}`}>
                <Cover b={b} />
                {b.status === 'reading' && b.pages ? <span className="bk-bar"><i style={{ width: `${Math.min(100, Math.round(((b.progress ?? 0) / b.pages) * 100))}%` }} /></span> : null}
                <span className="sb-title" lang={isTamil(b.title) ? 'ta' : undefined}>{b.title}</span>
                <span className="sb-meta">{coverAuthor(b.author)}</span>
                <span className="sb-foot"><span className={`bk-status s-${b.status.replace(' ', '-')}`}>{b.status}</span>{b.rating ? <span className="stars">{stars(b.rating)}</span> : null}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <ul className="booklist">
          {shown.map(b => (
            <li key={b.id}>
              <button className="bookrow" onClick={() => setEdit({ ...b })}>
                <span className="bk-thumb"><Cover b={b} /></span>
                <span className="bk-main grow"><strong lang={isTamil(b.title) ? 'ta' : undefined}>{b.title}</strong>{b.author && <span className="muted"> · {b.author}</span>}
                  <small className="muted">{[b.finished || b.start, stars(b.rating)].filter(Boolean).join(' · ')}</small></span>
                <span className={`bk-status s-${b.status.replace(' ', '-')}`}>{b.status}</span>
              </button>
              {b.status === 'reading' && b.pages ? <div className="bk-bar"><i style={{ width: `${Math.min(100, Math.round(((b.progress ?? 0) / b.pages) * 100))}%` }} /></div> : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** A small card on the story overview: when the story was last synced with Claude and what is waiting. */
/** Catch me up: the story so far, who stands where, open threads, and what changed since your last visit. */
export function CatchUpCard({ story, parts }: { story: Story; parts: Part[] }) {
  const [c, setC] = useState<CatchUp | null | undefined>(undefined)
  const [changes, setChanges] = useState<Change[]>([])
  const [since, setSince] = useState(0)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [open, setOpen] = useState(true)
  useEffect(() => {
    getCatchUp(story.id).then(setC, () => setC(null))
    const k = `sd-visit-${story.id}`; let prev = 0
    try { prev = Number(localStorage.getItem(k)) || 0; localStorage.setItem(k, String(Date.now())) } catch { /* private mode */ }
    setSince(prev)
    if (prev) listHistory(story.id).then(l => setChanges(l.filter(x => x.at > prev)), () => {})
  }, [story.id])
  const chapters = parts.filter(p => p.kind === 'chapter' && !p.archived).sort((a, b) => a.order - b.order)
  const write = async () => {
    setBusy(true); setErr('')
    try {
      const [plan, issues] = await Promise.all([getPlan(story.id), listIssues(story.id)])
      let body = chapters.map((p, i) => `\n\n=== CHAPTER ${i + 1} ${p.title} ===\n${scenesText(scenesOf(p), 'en')}`).join('')
      if (body.length > 180000) body = body.slice(0, 180000) + '\n…[rest cut for length]'
      const { text } = await askClaude(`You help Shan, a Tamil novelist, get back into his own story "${story.title}". ${CATCHUP_ASK}\nReply with only those notes.\n\nSTORY PLAN:\n${plan.text || '(none)'}\nOPEN ISSUES:\n${issues.filter(i => i.status === 'open').map(i => '- ' + i.title).join('\n') || '(none)'}\nSTORY TEXT:${body}`)
      const t = (text ?? '').trim(); if (!t) throw new Error('Claude sent nothing back. Try again.')
      await saveCatchUp(story.id, t); setC({ text: t, at: Date.now() }); setOpen(true)
    } catch (e) { setErr(msg(e)) } finally { setBusy(false) }
  }
  if (c === undefined) return null
  return (
    <div className="catchup">
      <div className="row between tight">
        <button className="link catchup-h" onClick={() => setOpen(!open)} aria-expanded={open}>{open ? '▾' : '▸'} <strong>Catch me up</strong></button>
        <span className="row tight"><span className="tiny muted">{c ? `Written ${fmtTime(c.at)}` : 'Not written yet'}</span>
          <button className="btn sm" disabled={busy || !claudeLinked()} title={claudeLinked() ? 'Claude reads the whole story and writes the catch-up' : 'Link Claude first'} onClick={write}>{busy ? 'Writing…' : c ? 'Refresh' : 'Write it with Claude'}</button>
          <button className="btn ghost sm" onClick={() => askInChat('Catch me up on this story: ')}>Ask in chat</button></span>
      </div>
      {open && <>
        {since > 0 && changes.length > 0 && (
          <div className="since"><span className="tiny muted">Since you were here on {fmtTime(since)}</span>
            <ul className="small">{changes.slice(0, 6).map(x => <li key={x.id}>{x.what}</li>)}</ul>
            {changes.length > 6 && <a className="tiny" href={`#/s/${enc(story.id)}/_history`}>and {changes.length - 6} more in History</a>}</div>
        )}
        {c ? <div className="catchup-body">{c.text}</div> : <p className="muted small">Claude can read the whole story and write a short catch-up: the story so far, where each person stands, open threads and what to do next. Sync story writes it too.</p>}
        {err && <p className="error">{err}</p>}
      </>}
    </div>
  )
}

export function CheckCard({ story }: { story: Story }) {
  const [c, setC] = useState<StoryCheck | null | undefined>(undefined)
  useEffect(() => { getCheck(story.id).then(setC, () => setC(null)) }, [story.id])
  if (c === undefined) return null
  const pending = (c?.items.filter(i => i.state === 'pending').length ?? 0) + (c?.plan && c.planState === 'pending' ? 1 : 0)
  return (
    <div className="synccard">
      <div><strong>Story sync</strong><p className="tiny muted">{c ? `Last synced ${fmtTime(c.at)} · ${pending} waiting for you` : 'Not synced yet. Sync to get a refreshed plan, issues and suggestions.'}</p></div>
      <a className="btn sm" href={`#/s/${enc(story.id)}/_plan`}>{c ? 'Open plan and pending items' : 'Sync on the Story plan page'}</a>
    </div>
  )
}
