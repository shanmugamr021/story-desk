// Bringing characters and worlds over from AI Director Studio. Accepts what the studio's Export buttons save:
// one character, one world, a whole project (characters, worlds and stories), or a list of any of these.
import { CHARACTER_SECTIONS, WORLD_SECTIONS, isEmpty, newId, type CharacterBible, type Entry, type WorldSections } from './bible'
import type { Character } from './studio'
import type { World } from './worlds'

type Obj = Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any
const str = (v: unknown) => (v == null ? '' : String(v)).trim()
const one = (v: unknown): Obj | undefined => (Array.isArray(v) ? v[0] : v && typeof v === 'object' ? v as Obj : undefined)
const many = (v: unknown): Obj[] => (Array.isArray(v) ? v : v && typeof v === 'object' ? [v as Obj] : [])
const list = (v: unknown): string[] => (Array.isArray(v) ? v.map(str).filter(Boolean) : str(v) ? [str(v)] : [])
const dateOnly = (v: unknown) => { const s = str(v); return /^\d{4}-\d{2}-\d{2}T/.test(s) ? s.slice(0, 10) : s }

export interface StudioStory { title: string; chapters: { title: string; scenes: { title: string; text: string }[] }[] }
export interface StudioBundle { characters: Obj[]; worlds: Obj[]; stories: StudioStory[]; projectName?: string }

/** Sorts a file's contents into characters, worlds and stories. */
export function readStudioFile(data: unknown): StudioBundle {
  const out: StudioBundle = { characters: [], worlds: [], stories: [] }
  const visit = (x: unknown) => {
    if (Array.isArray(x)) { x.forEach(visit); return }
    if (!x || typeof x !== 'object') return
    const o = x as Obj
    const inner = o.data && typeof o.data === 'object' ? o.data : undefined
    if (inner) { for (const v of Object.values(inner)) visit(v); return } // a raw GraphQL answer
    if (Array.isArray(o.characters) || Array.isArray(o.worlds) || Array.isArray(o.stories)) {
      out.projectName ??= str(o.name) || undefined
      ;(o.characters ?? []).forEach((c: Obj) => out.characters.push(c))
      ;(o.worlds ?? []).forEach((w: Obj) => out.worlds.push(w))
      for (const s of o.stories ?? []) out.stories.push({
        title: str(s.title) || 'Untitled',
        chapters: (s.chapters ?? []).map((c: Obj) => ({ title: str(c.title) || 'Chapter', scenes: (c.scenes ?? []).map((sc: Obj) => ({ title: str(sc.title), text: str(sc.content) })).filter((sc: { text: string }) => sc.text) })),
      })
      return
    }
    const worldish = ['settings', 'locations', 'cultures', 'loreSheets', 'importantEvents', 'magicSystems'].some(k => o[k] && typeof o[k] === 'object')
    if (worldish) out.worlds.push(o)
    else if (str(o.name) && ['hometown', 'family', 'appearance', 'currentLife', 'schooling', 'dateOfBirth'].some(k => k in o)) out.characters.push(o)
  }
  visit(data)
  if (!out.characters.length && !out.worlds.length && !out.stories.length) throw new Error('No characters, worlds or stories found. Use a file saved with Export in AI Director Studio.')
  return out
}

/** A studio character's sections as a Story Desk life story, plus the short fields Story Desk shows on cards. */
export function toCharacter(c: Obj): { name: string; born?: string; bible: CharacterBible; look?: string; traits?: string; artPrompt?: string; source: string } {
  const bible: CharacterBible = {}
  for (const s of CHARACTER_SECTIONS) {
    const src = one(c[s.k]); if (!src) continue
    const e: Entry = {}
    for (const f of s.fields) { const v = src[f.k]; if (v == null) continue; e[f.k] = f.kind === 'list' ? list(v) : str(v) }
    for (const r of s.rows ?? []) {
      const rows = (Array.isArray(src[r.k]) ? src[r.k] : []).map((x: Obj) => Object.fromEntries(r.cols.map(col => [col.k, str(x?.[col.k])])))
      if (rows.length) e[r.k] = rows
    }
    if (!isEmpty(e)) bible[s.k] = e
  }
  const a = bible.appearance, life = bible.currentLife
  const look = a ? [a.bodyType, a.complexion || a.skinTone, a.hairColor && `${a.hairColor} hair`, a.eyeColor && `${a.eyeColor} eyes`, ...(a.uniqueTraits as string[] ?? [])].map(str).filter(Boolean).join(', ') : ''
  const traits = life ? list(life.traits).join(', ') : ''
  return { name: str(c.name), born: dateOnly(c.dateOfBirth) || undefined, bible, look: look || undefined, traits: traits || undefined, artPrompt: str(c.imagePrompt) || undefined, source: `ai-director-studio:character:${str(c.id) || str(c.name)}` }
}

/** A studio world as a Story Desk world. Places keep what they are part of, by name. */
export function toWorld(w: Obj): Omit<World, 'id' | 'updatedAt' | 'storyIds' | 'characters'> & { characterNames: { name: string; note?: string; bornInWorld?: string }[] } {
  const sections: WorldSections = {}
  for (const s of WORLD_SECTIONS) {
    const items = many(w[s.k])
    const names = new Map(items.map(i => [str(i.id), str(i.name)]))
    const entries = items.map(i => {
      const e: Entry = { id: newId() }
      for (const f of s.fields) {
        if (f.k === 'partOf') { const pid = str(i.parentId); const p = pid && pid !== str(i.id) ? names.get(pid) : undefined; if (p) e.partOf = p; continue }
        const v = i[f.k]; if (v == null) continue
        e[f.k] = f.kind === 'list' ? list(v) : f.k === 'date' ? dateOnly(v) : str(v)
      }
      return e
    }).filter(e => !isEmpty(e))
    if (entries.length) sections[s.k] = entries
  }
  return {
    name: str(w.name) || 'Untitled world', description: str(w.description) || undefined, status: str(w.status) || undefined, notes: str(w.notes) || undefined,
    artPrompt: str(w.imagePrompt) || undefined, sections, source: `ai-director-studio:world:${str(w.id) || str(w.name)}`,
    characterNames: many(w.characterLinks).map((l: Obj) => ({ name: str(l.character?.name), note: str(l.note) || undefined, bornInWorld: str(l.worldDateOfBirth) || undefined })).filter((l: { name: string }) => l.name),
  }
}

/** Merges an imported character into one already here: fills what is empty, never overwrites what you wrote. */
export function mergeCharacter(have: Character, got: ReturnType<typeof toCharacter>): Character {
  const bible: CharacterBible = { ...(have.bible ?? {}) }
  for (const [k, e] of Object.entries(got.bible)) {
    const mine = bible[k] ?? {}
    const next: Entry = { ...mine }
    for (const [f, v] of Object.entries(e)) if (isEmpty(mine[f])) next[f] = v
    bible[k] = next
  }
  return { ...have, born: have.born || got.born, look: have.look || got.look, traits: have.traits || got.traits, artPrompt: have.artPrompt || got.artPrompt, bible }
}
