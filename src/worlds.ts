// Worlds: places, cultures, beliefs, events and lore, shared across stories like characters. Moved from AI Director Studio.
import { addDoc, collection, deleteDoc, doc, getDocs, setDoc } from 'firebase/firestore'
import { getDb } from './data'
import type { WorldSections } from './bible'

export interface CharacterLink { characterId: string; role?: string; note?: string; bornInWorld?: string }
export interface World {
  id: string; name: string; description?: string; status?: string; notes?: string; artPrompt?: string
  storyIds: string[]; sections: WorldSections; characters: CharacterLink[]; updatedAt: number
  /** Where an imported world came from, so importing again updates it. */
  source?: string
}

const D = () => { const d = getDb(); if (!d) throw new Error('Firebase is not set up yet.'); return d }
const worlds = () => collection(D(), 'worlds')
const clean = <T extends object>(o: T) => JSON.parse(JSON.stringify(o)) as T

export async function listWorlds(): Promise<World[]> {
  const s = await getDocs(worlds())
  return s.docs.map(d => { const w = d.data() as Partial<Omit<World, 'id'>>; return { ...w, name: w.name ?? '', sections: w.sections ?? {}, characters: w.characters ?? [], storyIds: w.storyIds ?? [], updatedAt: w.updatedAt ?? 0, id: d.id } })
    .sort((a, b) => a.name.localeCompare(b.name))
}
export async function saveWorld(w: Omit<World, 'id' | 'updatedAt'> & { id?: string }): Promise<string> {
  const data = clean({ ...w, id: undefined, updatedAt: Date.now() })
  if (w.id) { await setDoc(doc(worlds(), w.id), data); return w.id }
  return (await addDoc(worlds(), data)).id
}
export async function deleteWorld(id: string) { await deleteDoc(doc(worlds(), id)) }
