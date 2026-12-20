// Data layer: stories, their parts (chapters, drafts, notes, chats) and saved versions, in your own Firestore.
import { initializeApp } from 'firebase/app'
import { GoogleAuthProvider, getAuth, onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth'
import {
  collection, deleteDoc, doc, getDoc, getDocs, initializeFirestore, limit, orderBy, persistentLocalCache,
  persistentMultipleTabManager, query, setDoc, writeBatch, type Firestore,
} from 'firebase/firestore'
import { configured, firebaseConfig } from './config'
import { scenesText, scenesWords, type Scene } from './scenes'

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
  order: number; folder?: string; words?: number; parts?: number; see?: string; updatedAt: number; importedAt?: number
}
/** A chapter holds scenes (English and Tamil rows); other parts (drafts, notes, chats) hold plain text. Archived parts are kept out of the way. */
export interface Part { id: string; title: string; kind: PartKind; order: number; text: string; scenes?: Scene[]; archived?: boolean; summary?: string; words: number; updatedAt: number }
export interface Version { id: string; title: string; text: string; scenes?: Scene[]; words: number; savedAt: number; note?: string }
/** Words in a part: its scenes when it has them, else its text. */
export const partWords = (p: Pick<Part, 'text' | 'scenes'>) => p.scenes?.length ? scenesWords(p.scenes) : words(p.text)
/** A part's text, scenes flattened, for compare, export and search. */
export const partText = (p: Pick<Part, 'text' | 'scenes'>, lang: 'en' | 'ta' | 'both' = 'both') => p.scenes?.length ? scenesText(p.scenes, lang) : p.text

export const words = (t: string) => t.split(/\s+/).filter(w => /[\p{L}\p{N}]/u.test(w)).length
export const slug = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 60) || 'x'
/** A copy of an object without the named keys. */
export function omit<T extends object, K extends keyof T>(o: T, ...keys: K[]): Omit<T, K> { const c = { ...o }; for (const k of keys) delete c[k]; return c }
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7)

let db: Firestore | null = null
export const app = configured ? initializeApp(firebaseConfig) : null
export const auth = app ? getAuth(app) : null
if (app) db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) })
const D = () => { if (!db) throw new Error('Firebase is not set up yet.'); return db }
export const getDb = () => db

export const watchUser = (cb: (u: User | null) => void) => auth ? onAuthStateChanged(auth, cb) : (cb(null), () => {})
export const signIn = () => signInWithPopup(auth!, new GoogleAuthProvider())
export const signOutNow = () => signOut(auth!)

const stories = () => collection(D(), 'stories')
const parts = (sid: string) => collection(D(), 'stories', sid, 'parts')
const versions = (sid: string, pid: string) => collection(D(), 'stories', sid, 'parts', pid, 'versions')
const history = (sid: string) => collection(D(), 'stories', sid, 'history')
/** Every change to a story gets a dated line in its History. */
export interface Change { id: string; at: number; what: string; partId?: string }
export async function logChange(sid: string, what: string, partId?: string) { await setDoc(doc(history(sid), newId()), clean({ at: Date.now(), what, partId })) }
export async function listHistory(sid: string): Promise<Change[]> {
  const s = await getDocs(query(history(sid), orderBy('at', 'desc'), limit(300)))
  return s.docs.map(d => ({ ...(d.data() as Omit<Change, 'id'>), id: d.id }))
}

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
/** Moves a part into or out of the story's archive. */
export async function setArchived(sid: string, pid: string, archived: boolean) {
  await setDoc(doc(parts(sid), pid), { archived, updatedAt: Date.now() }, { merge: true }); await totals(sid)
  const t = (await getDoc(doc(parts(sid), pid))).data()?.title; await logChange(sid, `${archived ? 'Moved to the archive' : 'Restored from the archive'}: ${t ?? 'a part'}`, pid)
}
/** Recounts a story's words and parts after a change. */
export async function recount(sid: string) { await totals(sid) }
async function totals(sid: string) {
  const ps = (await listParts(sid)).filter(p => !p.archived)
  const words = ps.reduce((a, p) => a + (p.words || 0), 0)
  await setDoc(doc(stories(), sid), { words, parts: ps.length, updatedAt: Date.now() }, { merge: true })
  // One number a day, so Home can work out your writing pace.
  await setDoc(doc(stories(), sid, 'meta', 'pace'), { days: { [new Date().toLocaleDateString('en-CA')]: words } }, { merge: true }).catch(() => {})
}
export async function getPace(sid: string): Promise<Record<string, number>> {
  const d = await getDoc(doc(stories(), sid, 'meta', 'pace')); return (d.exists() ? d.data().days : null) ?? {}
}
/** Saves a part. The text it had before is kept as a version, so it can be compared or restored. */
export async function savePart(sid: string, p: Part, prev?: Part, note = 'Saved by you') {
  const b = writeBatch(D())
  const same = prev && prev.title === p.title && prev.text === p.text && JSON.stringify(prev.scenes ?? null) === JSON.stringify(p.scenes ?? null)
  if (prev && !same) b.set(doc(versions(sid, p.id), newId()), clean({ title: prev.title, text: prev.text, scenes: prev.scenes, words: prev.words, savedAt: prev.updatedAt || Date.now(), note: `Before: ${note.toLowerCase()}` }))
  if (!same) b.set(doc(history(sid), newId()), { at: Date.now(), what: `${note}: ${p.title}${prev && prev.title !== p.title ? ` (was ${prev.title})` : ''}`, partId: p.id })
  b.set(doc(parts(sid), p.id), clean({ ...omit(p, 'id'), words: partWords(p), updatedAt: Date.now() }))
  await b.commit()
  await totals(sid)
}
export async function addPart(sid: string, title: string, kind: PartKind, order: number, scenes?: Scene[], summary?: string): Promise<Part> {
  const p: Part = clean({ id: newId(), title, kind, order, text: '', scenes, summary, words: 0, updatedAt: Date.now() })
  await setDoc(doc(parts(sid), p.id), omit(p, 'id')); await totals(sid)
  await logChange(sid, `Added ${kind === 'chapter' ? 'the chapter' : 'the part'}: ${title}`, p.id)
  return p
}
export async function deletePart(sid: string, pid: string) {
  const vs = await getDocs(versions(sid, pid))
  for (const v of vs.docs) await deleteDoc(v.ref)
  const t = (await getDoc(doc(parts(sid), pid))).data()?.title
  await deleteDoc(doc(parts(sid), pid)); await totals(sid); await logChange(sid, `Deleted for good: ${t ?? 'a part'}`)
}
export async function reorder(sid: string, list: Part[]) {
  const b = writeBatch(D())
  list.forEach((p, i) => b.set(doc(parts(sid), p.id), { order: i }, { merge: true }))
  await b.commit()
  await logChange(sid, 'Changed the order of chapters')
}
export async function listVersions(sid: string, pid: string): Promise<Version[]> {
  const s = await getDocs(query(versions(sid, pid), orderBy('savedAt', 'desc'), limit(50)))
  return s.docs.map(d => ({ ...(d.data() as Omit<Version, 'id'>), id: d.id }))
}

/** A library file: stories with every part in full. Used to load your library the first time, and as a backup. */
export interface LibraryFile { format: 'story-desk-1'; version?: number; stories: (Omit<Story, 'updatedAt' | 'words' | 'parts' | 'importedAt'> & { parts: Omit<Part, 'updatedAt' | 'words'>[] })[] }

const enc = new TextEncoder()
/** Adds the stories in a library file. Stories you already have (same id) are left as they are, so running it twice is safe. */
/** True when nobody has changed the story since it was loaded from a file, so a newer file may replace it. */
async function untouched(s: Story): Promise<boolean> {
  const ps = await listParts(s.id)
  if (!ps.length) return true
  const base = s.importedAt ?? Math.min(...ps.map(p => p.updatedAt))
  if (s.updatedAt > base + 5000 || ps.some(p => p.updatedAt > base + 5000)) return false
  for (const p of ps) if (!(await getDocs(query(versions(s.id, p.id), limit(1)))).empty) return false
  return true
}
export async function importLibrary(f: LibraryFile, onStep: (done: number, total: number, title: string) => void, refresh = false): Promise<{ added: number; skipped: number; replaced: number; kept: string[] }> {
  if (f?.format !== 'story-desk-1' || !Array.isArray(f.stories)) throw new Error('This is not a Story Desk library file.')
  const have = new Map((await listStories()).map(s => [s.id, s]))
  let added = 0, skipped = 0, replaced = 0
  const kept: string[] = []
  for (const [i, s] of f.stories.entries()) {
    onStep(i, f.stories.length, s.title)
    const old = have.get(s.id)
    if (old) {
      if (!refresh) { skipped++; continue }
      if (!(await untouched(old))) { kept.push(old.title); continue }
      for (const p of await listParts(s.id)) await deletePart(s.id, p.id)
      replaced++
    }
    const now = Date.now()
    let b = writeBatch(D()), n = 0, size = 0, total = 0
    for (const p of s.parts) {
      const w = partWords(p), bytes = enc.encode(p.text).length + (p.scenes ? enc.encode(JSON.stringify(p.scenes)).length : 0); if (!p.archived) total += w
      if (n > 0 && (n >= 400 || size + bytes > 4_000_000)) { await b.commit(); b = writeBatch(D()); n = 0; size = 0 }
      b.set(doc(parts(s.id), p.id), clean({ title: p.title, kind: p.kind, order: p.order, text: p.text, scenes: p.scenes, archived: p.archived, words: w, updatedAt: now })); n++; size += bytes
    }
    b.set(doc(stories(), s.id), { ...clean(omit(s, 'id', 'parts')), words: total, parts: s.parts.filter(p => !p.archived).length, updatedAt: now, importedAt: now })
    await b.commit(); if (!old) added++
  }
  onStep(f.stories.length, f.stories.length, '')
  return { added, skipped, replaced, kept }
}
export async function exportLibrary(): Promise<LibraryFile> {
  const out: LibraryFile = { format: 'story-desk-1', stories: [] }
  for (const s of await listStories()) {
    out.stories.push({ ...omit(s, 'updatedAt', 'words', 'parts', 'importedAt'), parts: (await listParts(s.id)).map(p => omit(p, 'updatedAt', 'words')) } as LibraryFile['stories'][number])
  }
  return out
}
