// Story plan, issues and characters: the pre-production pages around the manuscript.
import { useEffect, useMemo, useState } from 'react'
import { ArtPanel } from './Art'
import { listStories, type Part, type Story } from './data'
import { msg } from './Library'
import {
  clashes, deleteCharacter, deleteIssue, getPlan, ISSUE_KINDS, listCharacters, listIssues, saveCharacter, saveIssue, savePlan,
  type Character, type Issue, type Plan,
} from './studio'

const enc = encodeURIComponent

/** The story plan: premise, characters, themes, the chapter outline. Written by you or with the Story Assistant's Plan mode. */
export function PlanView({ story }: { story: Story }) {
  const [plan, setPlan] = useState<Plan | null>(null)
  const [text, setText] = useState('')
  const [err, setErr] = useState('')
  const [saving, setSaving] = useState(false)
  useEffect(() => { getPlan(story.id).then(p => { setPlan(p); setText(p.text) }, e => setErr(msg(e))) }, [story.id, story.updatedAt])
  if (!plan) return <p className="muted">{err || 'Loading the plan…'}</p>
  const dirty = text !== plan.text
  const save = async (t = text, prev = plan.text) => { setSaving(true); try { await savePlan(story.id, t, prev || undefined); setPlan({ text: t, prevText: prev, updatedAt: Date.now() }); setText(t) } catch (e) { setErr(msg(e)) } setSaving(false) }
  return (
    <div className="planview">
      <h1 className="ptitle2">Story plan</h1>
      <p className="muted small">Premise, characters, themes and the chapter-by-chapter outline. Work it out with the Story Assistant in Plan mode, then let it turn the outline into chapters.</p>
      <textarea className="plantext" value={text} onChange={e => setText(e.target.value)} placeholder={'## Premise\n\n## Central conflict\n\n## Characters\n\n## Themes\n\n## Chapter outline\n1. …'} />
      {err && <p className="error">{err}</p>}
      <div className="bar">
        <span>{text.split(/\s+/).filter(Boolean).length.toLocaleString()} words</span>
        {plan.prevText && <button className="btn ghost sm" onClick={() => { if (confirm('Go back to the previous plan? The current one becomes the previous one.')) save(plan.prevText!, plan.text) }}>Restore previous plan</button>}
        <span className="grow" />
        <button className="btn primary" disabled={!dirty || saving} onClick={() => save()}>{saving ? 'Saving…' : 'Save plan'}</button>
      </div>
    </div>
  )
}

/** Things to fix, tied to chapters, open until marked fixed. */
export function IssuesView({ story, parts }: { story: Story; parts: Part[] }) {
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
  return (
    <div className="issues">
      <h1 className="ptitle2">Issues</h1>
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
export function CharactersPage({ storyId }: { storyId?: string }) {
  const [list, setList] = useState<Character[] | null>(null)
  const [stories, setStories] = useState<Story[]>([])
  const [edit, setEdit] = useState<(Omit<Character, 'id' | 'updatedAt'> & { id?: string }) | null>(null)
  const [art, setArt] = useState<Character | null>(null)
  const [only, setOnly] = useState(storyId ?? '')
  const [err, setErr] = useState('')
  const load = () => listCharacters().then(setList, e => setErr(msg(e)))
  useEffect(() => { load(); listStories().then(setStories, () => {}) }, [])
  const clash = useMemo(() => clashes(list ?? []), [list])
  const title = (id: string) => stories.find(s => s.id === id)?.title ?? id
  const shown = (list ?? []).filter(c => !only || c.storyIds.includes(only))
  const editClash = edit ? clashes([...(list ?? []).filter(c => c.id !== edit.id), { ...edit, id: 'edit', updatedAt: 0 }]).filter(x => x.a.id === 'edit' || x.b.id === 'edit') : []
  const save = async () => {
    if (!edit?.name.trim()) return
    try { await saveCharacter({ ...edit, name: edit.name.trim() }); setEdit(null); load() } catch (e) { setErr(msg(e)) }
  }
  return (
    <div className="characters wrap">
      <nav className="crumbs"><a href="#/">My stories</a> <span>›</span> <span>Characters</span></nav>
      <h1 className="ptitle2">Characters</h1>
      <p className="muted small">Everyone in all your stories, in one place, so no two characters share a name, a look or a nature.</p>
      <div className="row tight">
        <select value={only} onChange={e => setOnly(e.target.value)} aria-label="Story"><option value="">All stories</option>{stories.map(s => <option key={s.id} value={s.id}>{s.title}</option>)}</select>
        <button className="btn primary sm" onClick={() => setEdit({ ...BLANK, storyIds: only ? [only] : [] })}>+ Add a character</button>
      </div>
      {clash.length > 0 && (
        <div className="note clashes"><strong>Too alike:</strong>
          <ul>{clash.map((c, i) => <li key={i}>{c.a.name} and {c.b.name}: {c.why.toLowerCase()}.</li>)}</ul>
        </div>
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
          <fieldset className="storypick"><legend>Stories</legend>
            {stories.map(s => <label key={s.id} className="check"><input type="checkbox" checked={edit.storyIds.includes(s.id)} onChange={e => setEdit({ ...edit, storyIds: e.target.checked ? [...edit.storyIds, s.id] : edit.storyIds.filter(x => x !== s.id) })} /> {s.title}</label>)}
          </fieldset>
          {editClash.length > 0 && <p className="note slim">Close to {editClash.map(x => (x.a.id === 'edit' ? x.b : x.a).name + ' (' + x.why.toLowerCase() + ')').join(', ')}.</p>}
          <div className="row tight"><button className="btn primary" disabled={!edit.name.trim()} onClick={save}>Save</button><button className="btn ghost" onClick={() => setEdit(null)}>Cancel</button>
            {edit.id && <button className="link danger" onClick={async () => { if (confirm(`Delete ${edit.name}?`)) { await deleteCharacter(edit.id!); setEdit(null); load() } }}>Delete</button>}</div>
        </div>
      )}
      {list === null ? <p className="muted">Loading…</p> : !shown.length ? <p className="muted">No characters yet. Add them here, or ask the Story Assistant to suggest them from a story.</p> : (
        <div className="cards">
          {shown.map(c => (
            <article key={c.id} className={`card char ${clash.some(x => x.a.id === c.id || x.b.id === c.id) ? 'warn' : ''}`}>
              <h3>{c.name}</h3>
              {c.role && <p className="small">{c.role}</p>}
              {c.look && <p className="muted small">Look: {c.look}</p>}
              {c.traits && <p className="muted small">Nature: {c.traits}</p>}
              <p className="tiny muted">{c.storyIds.map(title).join(', ') || 'No story yet'}</p>
              <div className="row tight"><button className="btn sm" onClick={() => setEdit({ ...c })}>Edit</button><button className="btn ghost sm" onClick={() => setArt(c)}>🖼 Images</button></div>
            </article>
          ))}
        </div>
      )}
      {art && <ArtPanel target={{ kind: 'character', character: art }} onClose={() => { setArt(null); load() }} />}
    </div>
  )
}
