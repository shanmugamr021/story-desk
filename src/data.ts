// Data layer: stories, their parts (chapters, drafts, notes, chats) and saved versions, in your own Firestore.
import { initializeApp } from 'firebase/app'
import { GoogleAuthProvider, getAuth, onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth'
import {
  collection, deleteDoc, doc, getDoc, getDocs, initializeFirestore, limit, orderBy, persistentLocalCache,
  persistentMultipleTabManager, query, setDoc, writeBatch, type Firestore,
} from 'firebase/firestore'
import { configured, firebaseConfig } from './config'

export type Kind = 'novel' | 'short' | 'game' | 'idea' | 'note'
export const KINDS: { id: Kind; label: string }[] = [
  { id: 'novel', label: 'Novels' }, { id: 'short', label: 'Short stories' }, { id: 'game', label: 'Games and roleplays' },
  { id: 'idea', label: 'Ideas and sketches' }, { id: 'note', label: 'Writing notes' },
]
export type PartKind = 'chapter' | 'draft' | 'notes' | 'chat'
export const PART_KINDS: { id: PartKind; label: string }[] = [
  { id: 'chapter', label: 'Chapters' }, { id: 'draft', label: 'Drafts' }, { id: 'notes', label: 'Plans and notes' }, { id: 'chat', label: 'Chats' },
]
export const STATUSES = ['idea', 'drafting', 'revising', 'finished', 'submitted', 'published', 'parked']

export interface Story {
  id: string; title: string; kind: Kind; lang?: string; state?: string; summary?: string; status: string
  order: number; folder?: string; words?: number; parts?: number; see?: string; updatedAt: number
}
export interface Part { id: string; title: string; kind: PartKind; order: number; text: string; words: number; updatedAt: number }
export interface Version { id: string; title: string; text: string; words: number; savedAt: number }

export const words = (t: string) => t.split(/\s+/).filter(w => /[\p{L}\p{N}]/u.test(w)).length
export const slug = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 60) || 'x'
/** A copy of an object without the named keys. */
export function omit<T extends object, K extends keyof T>(o: T, ...keys: K[]): Omit<T, K> { const c = { ...o }; for (const k of keys) delete c[k]; return c }
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7)

let db: Firestore | null = null
const app = configured ? initializeApp(firebaseConfig) : null
export const auth = app ? getAuth(app) : null
if (app) db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) })
const D = () => { if (!db) throw new Error('Firebase is not set up yet.'); return db }

export const watchUser = (cb: (u: User | null) => void) => auth ? onAuthStateChanged(auth, cb) : (cb(null), () => {})
export const signIn = () => signInWithPopup(auth!, new GoogleAuthProvider())
export const signOutNow = () => signOut(auth!)

const stories = () => collection(D(), 'stories')
const parts = (sid: string) => collection(D(), 'stories', sid, 'parts')
const versions = (sid: string, pid: string) => collection(D(), 'stories', sid, 'parts', pid, 'versions')

export async function listStories(): Promise<Story[]> {
  const s = await getDocs(stories())
  return s.docs.map(d => ({ ...(d.data() as Omit<Story, 'id'>), id: d.id })).sort((a, b) => a.order - b.order || a.title.localeCompare(b.title))
}
export async function getStory(id: string): Promise<Story | null> {
  const d = await getDoc(doc(stories(), id))
  return d.exists() ? { ...(d.data() as Omit<Story, 'id'>), id: d.id } : null
}
export async function saveStory(s: Story) { await setDoc(doc(stories(), s.id), { ...clean(omit(s, 'id')), updatedAt: Date.now() }) }
/** Firestore refuses undefined values, so leave those fields out. */
const clean = <T extends object>(o: T) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T
export async function newStory(title: string, kind: Kind, order: number): Promise<string> {
  const id = slug(title) + '-' + newId().slice(-4)
  await setDoc(doc(stories(), id), { title, kind, status: 'idea', order, words: 0, parts: 0, updatedAt: Date.now() })
  return id
}
/** Moves a story and all of its parts and versions out of the database. */
export async function deleteStory(id: string) {
  for (const p of await listParts(id)) await deletePart(id, p.id)
  await deleteDoc(doc(stories(), id))
}

export async function listParts(sid: string): Promise<Part[]> {
  const s = await getDocs(parts(sid))
  return s.docs.map(d => ({ ...(d.data() as Omit<Part, 'id'>), id: d.id })).sort((a, b) => a.order - b.order)
}
async function totals(sid: string) {
  const ps = await listParts(sid)
  await setDoc(doc(stories(), sid), { words: ps.reduce((a, p) => a + (p.words || 0), 0), parts: ps.length, updatedAt: Date.now() }, { merge: true })
}
/** Saves a part. The text it had before is kept as a version, so it can be compared or restored. */
export async function savePart(sid: string, p: Part, prev?: Part) {
  const b = writeBatch(D())
  if (prev && (prev.text !== p.text || prev.title !== p.title)) b.set(doc(versions(sid, p.id), newId()), { title: prev.title, text: prev.text, words: prev.words, savedAt: prev.updatedAt || Date.now() })
  b.set(doc(parts(sid), p.id), { ...omit(p, 'id'), words: words(p.text), updatedAt: Date.now() })
  await b.commit()
  await totals(sid)
}
export async function addPart(sid: string, title: string, kind: PartKind, order: number): Promise<Part> {
  const p: Part = { id: newId(), title, kind, order, text: '', words: 0, updatedAt: Date.now() }
  await setDoc(doc(parts(sid), p.id), omit(p, 'id')); await totals(sid)
  return p
}
export async function deletePart(sid: string, pid: string) {
  const vs = await getDocs(versions(sid, pid))
  for (const v of vs.docs) await deleteDoc(v.ref)
  await deleteDoc(doc(parts(sid), pid)); await totals(sid)
}
export async function reorder(sid: string, list: Part[]) {
  const b = writeBatch(D())
  list.forEach((p, i) => b.set(doc(parts(sid), p.id), { order: i }, { merge: true }))
  await b.commit()
}
export async function listVersions(sid: string, pid: string): Promise<Version[]> {
  const s = await getDocs(query(versions(sid, pid), orderBy('savedAt', 'desc'), limit(50)))
  return s.docs.map(d => ({ ...(d.data() as Omit<Version, 'id'>), id: d.id }))
}

/** A library file: stories with every part in full. Used to load your library the first time, and as a backup. */
export interface LibraryFile { format: 'story-desk-1'; stories: (Omit<Story, 'updatedAt' | 'words' | 'parts'> & { parts: Omit<Part, 'updatedAt' | 'words'>[] })[] }

const enc = new TextEncoder()
/** Adds the stories in a library file. Stories you already have (same id) are left as they are, so running it twice is safe. */
export async function importLibrary(f: LibraryFile, onStep: (done: number, total: number, title: string) => void): Promise<{ added: number; skipped: number }> {
  if (f?.format !== 'story-desk-1' || !Array.isArray(f.stories)) throw new Error('This is not a Story Desk library file.')
  const have = new Set((await listStories()).map(s => s.id))
  let added = 0, skipped = 0
  for (const [i, s] of f.stories.entries()) {
    onStep(i, f.stories.length, s.title)
    if (have.has(s.id)) { skipped++; continue }
    const now = Date.now()
    let b = writeBatch(D()), n = 0, size = 0, total = 0
    for (const p of s.parts) {
      const w = words(p.text), bytes = enc.encode(p.text).length; total += w
      if (n > 0 && (n >= 400 || size + bytes > 4_000_000)) { await b.commit(); b = writeBatch(D()); n = 0; size = 0 }
      b.set(doc(parts(s.id), p.id), { title: p.title, kind: p.kind, order: p.order, text: p.text, words: w, updatedAt: now }); n++; size += bytes
    }
    b.set(doc(stories(), s.id), { ...clean(omit(s, 'id', 'parts')), words: total, parts: s.parts.length, updatedAt: now })
    await b.commit(); added++
  }
  onStep(f.stories.length, f.stories.length, '')
  return { added, skipped }
}
export async function exportLibrary(): Promise<LibraryFile> {
  const out: LibraryFile = { format: 'story-desk-1', stories: [] }
  for (const s of await listStories()) {
    out.stories.push({ ...omit(s, 'updatedAt', 'words', 'parts'), parts: (await listParts(s.id)).map(p => omit(p, 'updatedAt', 'words')) })
  }
  return out
}
