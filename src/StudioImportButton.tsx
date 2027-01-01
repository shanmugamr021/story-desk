// "Import from AI Director Studio": one button on the Characters and Worlds pages.
import { useRef, useState } from 'react'
import { addPart, listStories, newStory, type Story } from './data'
import { textToScenes } from './scenes'
import { listCharacters, saveCharacter } from './studio'
import { mergeCharacter, readStudioFile, toCharacter, toWorld, type StudioBundle } from './studioImport'
import { listWorlds, saveWorld } from './worlds'

export async function runStudioImport(b: StudioBundle, o: { storyId?: string; stories: boolean }, step: (t: string) => void) {
  const done = { charactersNew: 0, charactersFilled: 0, worldsNew: 0, worldsFilled: 0, stories: 0, chapters: 0 }
  const link = (ids: string[] = []) => (o.storyId && !ids.includes(o.storyId) ? [...ids, o.storyId] : ids)

  step('Characters')
  const chars = await listCharacters()
  const byName = new Map(chars.map(c => [c.name.trim().toLowerCase(), c]))
  for (const raw of b.characters) {
    const got = toCharacter(raw); if (!got.name) continue
    const have = byName.get(got.name.toLowerCase())
    if (have) {
      const merged = mergeCharacter(have, got)
      await saveCharacter({ ...merged, storyIds: link(merged.storyIds) }); done.charactersFilled++
    } else {
      const { source: _s, ...rest } = got
      const id = await saveCharacter({ ...rest, storyIds: link([]) })
      byName.set(got.name.toLowerCase(), { ...rest, id, storyIds: link([]), updatedAt: Date.now() }); done.charactersNew++
    }
  }

  step('Worlds')
  const worlds = await listWorlds()
  for (const raw of b.worlds) {
    const { characterNames, ...got } = toWorld(raw)
    const characters = characterNames.map(l => ({ characterId: byName.get(l.name.toLowerCase())?.id ?? '', note: l.note, bornInWorld: l.bornInWorld })).filter(l => l.characterId)
    const have = worlds.find(w => w.source === got.source) ?? worlds.find(w => w.name.trim().toLowerCase() === got.name.toLowerCase())
    if (have) {
      const sections = { ...have.sections }
      for (const [k, items] of Object.entries(got.sections)) {
        const names = new Set((sections[k] ?? []).map(e => String(e.name ?? '').toLowerCase()))
        sections[k] = [...(sections[k] ?? []), ...items.filter(e => !names.has(String(e.name ?? '').toLowerCase()))]
      }
      const linked = new Set(have.characters.map(c => c.characterId))
      await saveWorld({ ...have, description: have.description || got.description, notes: have.notes || got.notes, artPrompt: have.artPrompt || got.artPrompt,
        sections, storyIds: link(have.storyIds), characters: [...have.characters, ...characters.filter(c => !linked.has(c.characterId))], source: have.source ?? got.source })
      done.worldsFilled++
    } else {
      await saveWorld({ ...got, storyIds: link([]), characters }); done.worldsNew++
    }
  }

  if (o.stories && b.stories.length) {
    step('Stories')
    let order = (await listStories()).length
    for (const s of b.stories) {
      const chapters = s.chapters.filter(c => c.scenes.length)
      if (!chapters.length) continue
      const sid = await newStory(s.title, 'novel', order++); done.stories++
      for (const [i, c] of chapters.entries()) {
        const text = c.scenes.map(sc => `## ${sc.title || 'Scene'}\n\n${sc.text}`).join('\n\n')
        await addPart(sid, c.title, 'chapter', i, textToScenes(text, c.title)); done.chapters++
      }
    }
  }
  return done
}

export function StudioImportButton({ storyId, onDone }: { storyId?: string; onDone: () => void }) {
  const input = useRef<HTMLInputElement>(null)
  const [bundle, setBundle] = useState<StudioBundle | null>(null)
  const [stories, setStories] = useState(false)
  const [link, setLink] = useState(storyId ?? '')
  const [all, setAll] = useState<Story[]>([])
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)

  const pick = async (f?: File) => {
    if (!f) return
    setNote('')
    try {
      let data: unknown
      try { data = JSON.parse(await f.text()) } catch { throw new Error('That file is not JSON. Use a file saved with Export in AI Director Studio.') }
      setBundle(readStudioFile(data)); listStories().then(setAll, () => {})
    } catch (e) { setNote(e instanceof Error ? e.message : String(e)) }
    if (input.current) input.current.value = ''
  }
  const go = async () => {
    if (!bundle) return
    setBusy(true)
    try {
      const d = await runStudioImport(bundle, { storyId: link || undefined, stories }, t => setNote(`${t}…`))
      setNote(`Brought over ${d.charactersNew} new character${d.charactersNew === 1 ? '' : 's'}${d.charactersFilled ? ` and filled in ${d.charactersFilled} you had` : ''}, ${d.worldsNew} new world${d.worldsNew === 1 ? '' : 's'}${d.worldsFilled ? ` and added to ${d.worldsFilled}` : ''}${d.stories ? `, ${d.stories} stor${d.stories === 1 ? 'y' : 'ies'} with ${d.chapters} chapters` : ''}. Nothing you wrote here was replaced.`)
      setBundle(null); onDone()
    } catch (e) { setNote(e instanceof Error ? e.message : String(e)) }
    setBusy(false)
  }
  return (
    <>
      <button className="btn ghost sm" title="Characters, worlds and stories from AI Director Studio's Export" onClick={() => input.current?.click()}>Import from AI Director Studio</button>
      <input ref={input} type="file" accept="application/json,.json" hidden onChange={e => void pick(e.target.files?.[0])} />
      {bundle && (
        <div className="card charform" role="dialog" aria-label="Import from AI Director Studio">
          <p><strong>Found {bundle.characters.length} character{bundle.characters.length === 1 ? '' : 's'}, {bundle.worlds.length} world{bundle.worlds.length === 1 ? '' : 's'}{bundle.stories.length ? ` and ${bundle.stories.length} stor${bundle.stories.length === 1 ? 'y' : 'ies'}` : ''}{bundle.projectName ? ` in ${bundle.projectName}` : ''}.</strong></p>
          <p className="small muted">A character or world with the same name here is filled in where it is empty; nothing you wrote is replaced.</p>
          <label>Link them to a story<select value={link} onChange={e => setLink(e.target.value)}><option value="">No story</option>{all.map(s => <option key={s.id} value={s.id}>{s.title}</option>)}</select></label>
          {bundle.stories.length > 0 && <label className="check"><input type="checkbox" checked={stories} onChange={e => setStories(e.target.checked)} /> Also add {bundle.stories.length === 1 ? 'its story' : 'its stories'} as new stor{bundle.stories.length === 1 ? 'y' : 'ies'} (skip this if Story Desk already has {bundle.stories.length === 1 ? 'it' : 'them'})</label>}
          <div className="row tight"><button className="btn primary" disabled={busy} onClick={() => void go()}>Import</button><button className="btn ghost" disabled={busy} onClick={() => setBundle(null)}>Cancel</button></div>
        </div>
      )}
      {note && <p className="note slim" role="status">{note}{!busy && <> <button className="link" onClick={() => setNote('')}>Hide</button></>}</p>}
    </>
  )
}
