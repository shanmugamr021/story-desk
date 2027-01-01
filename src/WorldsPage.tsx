// Worlds: moved from AI Director Studio. Places, people and cultures, beliefs, events, timelines and lore,
// shared across stories like characters, with the characters who live there.
import { useEffect, useMemo, useState } from 'react'
import { WORLD_SECTIONS, isEmpty, newId, sectionText, type Entry } from './bible'
import { EntryForm } from './BibleForms'
import { listStories, type Story } from './data'
import { msg } from './Library'
import { StudioImportButton } from './StudioImportButton'
import { listCharacters, type Character } from './studio'
import { isTamil } from './util'
import { deleteWorld, listWorlds, saveWorld, type World } from './worlds'

type Draft = Omit<World, 'id' | 'updatedAt'> & { id?: string }
const BLANK: Draft = { name: '', storyIds: [], sections: {}, characters: [] }
const lang = (s?: string) => (s && isTamil(s) ? 'ta' : undefined)

function WorldForm({ draft, stories, cast, onChange, onSave, onCancel, onDelete }: {
  draft: Draft; stories: Story[]; cast: Character[]; onChange: (d: Draft) => void; onSave: () => void; onCancel: () => void; onDelete?: () => void
}) {
  const [addWho, setAddWho] = useState('')
  const name = (id: string) => cast.find(c => c.id === id)?.name ?? 'Removed character'
  return (
    <div className="card charform worldform">
      <div className="two">
        <label>Name<input value={draft.name} lang={lang(draft.name)} onChange={e => onChange({ ...draft, name: e.target.value })} autoFocus /></label>
        <label>Status<input value={draft.status ?? ''} onChange={e => onChange({ ...draft, status: e.target.value })} placeholder="Draft, settled…" /></label>
      </div>
      <label>What this world is<textarea rows={3} value={draft.description ?? ''} lang={lang(draft.description)} onChange={e => onChange({ ...draft, description: e.target.value })} /></label>
      <label>Notes<textarea rows={2} value={draft.notes ?? ''} lang={lang(draft.notes)} onChange={e => onChange({ ...draft, notes: e.target.value })} /></label>
      <fieldset className="storypick"><legend>Stories</legend>
        {stories.map(s => <label key={s.id} className="check"><input type="checkbox" checked={draft.storyIds.includes(s.id)} onChange={e => onChange({ ...draft, storyIds: e.target.checked ? [...draft.storyIds, s.id] : draft.storyIds.filter(x => x !== s.id) })} /> {s.title}</label>)}
      </fieldset>
      <fieldset className="bible-rows"><legend>Characters who live here</legend>
        {draft.characters.map((c, i) => (
          <div key={c.characterId} className="row tight bible-row">
            <span className="small">{name(c.characterId)}</span>
            <input aria-label="Their place here" placeholder="Their place here" value={c.role ?? ''} onChange={e => onChange({ ...draft, characters: draft.characters.map((x, j) => (j === i ? { ...x, role: e.target.value } : x)) })} />
            <input aria-label="Note" placeholder="Note" value={c.note ?? ''} onChange={e => onChange({ ...draft, characters: draft.characters.map((x, j) => (j === i ? { ...x, note: e.target.value } : x)) })} />
            <button className="icon" title="Remove" aria-label={`Remove ${name(c.characterId)}`} onClick={() => onChange({ ...draft, characters: draft.characters.filter((_, j) => j !== i) })}>✕</button>
          </div>))}
        <div className="row tight">
          <select aria-label="Add a character" value={addWho} onChange={e => setAddWho(e.target.value)}><option value="">Add a character…</option>
            {cast.filter(c => !draft.characters.some(x => x.characterId === c.id)).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
          <button className="btn sm" disabled={!addWho} onClick={() => { onChange({ ...draft, characters: [...draft.characters, { characterId: addWho }] }); setAddWho('') }}>Add</button>
        </div>
      </fieldset>
      {WORLD_SECTIONS.map(s => {
        const items = draft.sections[s.k] ?? []
        const set = (next: Entry[]) => onChange({ ...draft, sections: { ...draft.sections, [s.k]: next } })
        return (
          <details key={s.k} className="bible">
            <summary>{s.title} <span className="tiny muted">{items.length || ''}</span></summary>
            {items.map((e, i) => (
              <details key={String(e.id ?? i)} className="bible-item" open={!e.name}>
                <summary lang={lang(String(e.name ?? ''))}>{String(e.name || 'New entry')}</summary>
                <EntryForm section={s} value={e} onChange={next => set(items.map((x, j) => (j === i ? next : x)))} />
                <button className="link danger small" onClick={() => set(items.filter((_, j) => j !== i))}>Remove this entry</button>
              </details>))}
            <button className="link small" onClick={() => set([...items, { id: newId() }])}>+ Add to {s.title.toLowerCase()}</button>
          </details>)
      })}
      <div className="row tight"><button className="btn primary" disabled={!draft.name.trim()} onClick={onSave}>Save</button><button className="btn ghost" onClick={onCancel}>Cancel</button>
        {onDelete && <button className="link danger" onClick={onDelete}>Delete</button>}</div>
    </div>
  )
}

export function WorldsPage({ storyId, embedded }: { storyId?: string; embedded?: boolean }) {
  const [list, setList] = useState<World[] | null>(null)
  const [stories, setStories] = useState<Story[]>([])
  const [cast, setCast] = useState<Character[]>([])
  const [edit, setEdit] = useState<Draft | null>(null)
  const [only, setOnly] = useState(storyId ?? '')
  const [err, setErr] = useState('')
  const load = () => Promise.all([listWorlds(), listCharacters()]).then(([w, c]) => { setList(w); setCast(c) }, e => setErr(msg(e)))
  useEffect(() => { load(); listStories().then(setStories, () => {}) }, [])
  const shown = useMemo(() => (list ?? []).filter(w => !only || w.storyIds.includes(only)), [list, only])
  const title = (id: string) => stories.find(s => s.id === id)?.title ?? id
  const save = async () => {
    if (!edit?.name.trim()) return
    const sections = Object.fromEntries(Object.entries(edit.sections).map(([k, v]) => [k, v.filter(e => !isEmpty(e))]).filter(([, v]) => v.length))
    try { await saveWorld({ ...edit, name: edit.name.trim(), sections }); setEdit(null); load() } catch (e) { setErr(msg(e)) }
  }
  const remove = async () => { if (edit?.id && confirm(`Delete ${edit.name}?`)) { await deleteWorld(edit.id); setEdit(null); load() } }
  return (
    <div className={`characters worlds ${embedded ? '' : 'wrap'}`}>
      {!embedded && <nav className="crumbs"><a href="#/stories">My stories</a> <span>›</span> <span>Worlds</span></nav>}
      {embedded
        ? <div className="row between tight"><h2 className="subh2">World <span className="muted small">{shown.length}</span></h2><button className="btn sm" onClick={() => setEdit({ ...BLANK, storyIds: only ? [only] : [] })}>+ Add</button></div>
        : <>
          <h1 className="ptitle2">Worlds</h1>
          {!only && <p className="muted small">Places, peoples, beliefs, events and lore that your stories share.</p>}
          <div className="row tight">
            <select value={only} onChange={e => setOnly(e.target.value)} aria-label="Story"><option value="">All stories</option>{stories.map(s => <option key={s.id} value={s.id}>{s.title}</option>)}</select>
            <button className="btn primary sm" onClick={() => setEdit({ ...BLANK, storyIds: only ? [only] : [] })}>+ Add a world</button>
            <StudioImportButton storyId={only || undefined} onDone={load} />
          </div>
        </>}
      {err && <p className="error">{err}</p>}
      {edit && <WorldForm draft={edit} stories={stories} cast={cast} onChange={setEdit} onSave={save} onCancel={() => setEdit(null)} onDelete={edit.id ? remove : undefined} />}
      {list === null ? <p className="muted">Loading…</p> : !shown.length ? <p className="muted">No worlds yet. Add one here, or import them from AI Director Studio.</p> : (
        <div className="cards">
          {shown.map(w => (
            <article key={w.id} className="card char world">
              <h3 lang={lang(w.name)}>{w.name}</h3>
              {w.status && <p className="tiny muted">{w.status}</p>}
              {w.description && <p className="small" lang={lang(w.description)}>{w.description}</p>}
              {w.characters.length > 0 && <p className="small"><b>Who lives here:</b> {w.characters.map(c => cast.find(x => x.id === c.characterId)?.name).filter(Boolean).join(', ')}</p>}
              {WORLD_SECTIONS.filter(s => (w.sections[s.k] ?? []).length).map(s => (
                <details key={s.k} className="small"><summary>{s.title} ({w.sections[s.k].length})</summary>
                  {w.sections[s.k].map((e, i) => <div key={String(e.id ?? i)}><b lang={lang(String(e.name ?? ''))}>{String(e.name ?? '')}</b><p className="pre tiny" lang={lang(sectionText(s, e))}>{sectionText({ ...s, fields: s.fields.filter(f => f.k !== 'name') }, e)}</p></div>)}
                </details>))}
              {w.storyIds.length > 0 && !only && <p className="tiny muted">In {w.storyIds.map(title).join(', ')}</p>}
              <div className="row tight"><button className="btn sm" onClick={() => setEdit({ ...w })}>Edit</button></div>
            </article>))}
        </div>
      )}
    </div>
  )
}
