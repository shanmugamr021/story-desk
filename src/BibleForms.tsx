// Forms and read views for the writing bible (a character's life story, a world's sections).
import { CHARACTER_SECTIONS, isEmpty, sectionText, type CharacterBible, type Entry, type Field, type Section } from './bible'
import { isTamilPara } from './scenes'

const langOf = (s: string) => (isTamilPara(s) ? 'ta' : undefined)

function FieldInput({ f, value, onChange }: { f: Field; value: unknown; onChange: (v: string | string[]) => void }) {
  if (f.kind === 'list') {
    const text = Array.isArray(value) ? (value as string[]).join('\n') : String(value ?? '')
    return <label>{f.label}<textarea rows={Math.max(2, Math.min(6, text.split('\n').length + 1))} value={text} placeholder={f.hint} lang={langOf(text)}
      onChange={e => onChange(e.target.value.split('\n'))} onBlur={e => onChange(e.target.value.split('\n').map(x => x.trim()).filter(Boolean))} /></label>
  }
  const v = String(value ?? '')
  return f.kind === 'long'
    ? <label>{f.label}<textarea rows={2} value={v} placeholder={f.hint} lang={langOf(v)} onChange={e => onChange(e.target.value)} /></label>
    : <label>{f.label}<input value={v} placeholder={f.hint} lang={langOf(v)} onChange={e => onChange(e.target.value)} /></label>
}

/** One section's fields, plus its row lists (siblings, hair over the years…). */
export function EntryForm({ section, value, onChange }: { section: Section; value: Entry; onChange: (e: Entry) => void }) {
  return (
    <div className="bible-entry">
      <div className="two">{section.fields.map(f => <FieldInput key={f.k} f={f} value={value[f.k]} onChange={v => onChange({ ...value, [f.k]: v })} />)}</div>
      {section.rows?.map(r => {
        const list = (value[r.k] as Record<string, string>[] | undefined) ?? []
        const set = (next: Record<string, string>[]) => onChange({ ...value, [r.k]: next })
        return (
          <fieldset key={r.k} className="bible-rows"><legend>{r.label}</legend>
            {list.map((row, i) => (
              <div key={i} className="row tight bible-row">
                {r.cols.map(c => <input key={c.k} aria-label={c.label} placeholder={c.label} value={row[c.k] ?? ''} lang={langOf(row[c.k] ?? '')}
                  onChange={e => set(list.map((x, j) => (j === i ? { ...x, [c.k]: e.target.value } : x)))} />)}
                <button className="icon" title="Remove" aria-label={`Remove from ${r.label}`} onClick={() => set(list.filter((_, j) => j !== i))}>✕</button>
              </div>))}
            <button className="link small" onClick={() => set([...list, {}])}>+ Add</button>
          </fieldset>)
      })}
    </div>
  )
}

/** A character's life story: one fold per section, with a mark where something is written. */
export function CharacterBibleForm({ bible, onChange }: { bible: CharacterBible; onChange: (b: CharacterBible) => void }) {
  return (
    <fieldset className="bible"><legend>Life story <span className="tiny muted">(open a part to fill it; all optional)</span></legend>
      {CHARACTER_SECTIONS.map(s => (
        <details key={s.k}>
          <summary>{s.title}{!isEmpty(bible[s.k]) && <span className="tiny muted"> · written</span>}</summary>
          <EntryForm section={s} value={bible[s.k] ?? {}} onChange={e => onChange({ ...bible, [s.k]: e })} />
        </details>))}
    </fieldset>
  )
}

/** Read view: only the parts that have something in them. */
export function CharacterBibleView({ bible }: { bible?: CharacterBible }) {
  const parts = CHARACTER_SECTIONS.map(s => [s, sectionText(s, bible?.[s.k])] as const).filter(([, t]) => t)
  if (!parts.length) return null
  return (
    <details className="small"><summary>Life story ({parts.length} part{parts.length === 1 ? '' : 's'})</summary>
      {parts.map(([s, text]) => <div key={s.k}><b>{s.title}</b><p className="pre tiny" lang={langOf(text)}>{text}</p></div>)}
    </details>
  )
}

/** Beside a chapter: the story's world rules and places, so a scene keeps to them (the studio's World Bible panel). */
export function WorldNotes({ worlds }: { worlds: { name: string; sections: Record<string, Entry[]> }[] }) {
  const rows = worlds.flatMap(w => [
    ...(w.sections.settings ?? []).map(e => `${w.name} · ${String(e.name ?? '')}: ${String(e.value ?? e.description ?? '')}`),
    ...(w.sections.magicSystems ?? []).flatMap(e => [...((e.rules as string[]) ?? []).map(r => `${String(e.name ?? '')}: ${r}`), ...((e.limitations as string[]) ?? []).map(r => `${String(e.name ?? '')} limit: ${r}`)]),
  ]).filter(x => x.trim())
  const places = worlds.flatMap(w => (w.sections.locations ?? []).map(e => String(e.name ?? ''))).filter(Boolean)
  if (!rows.length && !places.length) return null
  return (
    <details className="note slim worldnotes"><summary>World notes for this story</summary>
      {rows.length > 0 && <ul className="small">{rows.map((r, i) => <li key={i} lang={langOf(r)}>{r}</li>)}</ul>}
      {places.length > 0 && <p className="small"><b>Places:</b> <span lang={langOf(places.join(' '))}>{places.join(', ')}</span></p>}
    </details>
  )
}
