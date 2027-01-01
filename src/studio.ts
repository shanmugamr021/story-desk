// Pre-production data kept beside the manuscript: each story's plan, its chat with Claude and its issues,
// plus characters and images, which are shared across all stories so every character stays unique.
import { addDoc, deleteField, collection, deleteDoc, doc, getDoc, getDocs, limit, orderBy, query, setDoc, where } from 'firebase/firestore'
import { getDb as db, logChange } from './data'
import { firebaseConfig } from './config'
import type { CharacterBible } from './bible'

const D = () => { if (!db()) throw new Error('Firebase is not set up yet.'); return db()! }
const clean = <T extends object>(o: T) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T

// The story plan: premise, characters, themes and the chapter outline, written together with Claude.
export interface Plan { text: string; updatedAt: number; prevText?: string }
export async function getPlan(sid: string): Promise<Plan> {
  const d = await getDoc(doc(D(), 'stories', sid, 'meta', 'plan'))
  return d.exists() ? d.data() as Plan : { text: '', updatedAt: 0 }
}
/** Saves the plan, keeping the text it had before so one step back is always possible. */
export async function savePlan(sid: string, text: string, prev?: string, note = 'Plan saved by you') {
  if (prev === text) return
  await setDoc(doc(D(), 'stories', sid, 'meta', 'plan'), clean({ text, prevText: prev, updatedAt: Date.now() }))
  if (prev) await addDoc(collection(D(), 'stories', sid, 'planVersions'), { text: prev, savedAt: Date.now(), note: `Before: ${note.toLowerCase()}` })
  await logChange(sid, note)
}
export interface PlanVersion { id: string; text: string; savedAt: number; note?: string }
export async function listPlanVersions(sid: string): Promise<PlanVersion[]> {
  const s = await getDocs(query(collection(D(), 'stories', sid, 'planVersions'), orderBy('savedAt', 'desc'), limit(100)))
  return s.docs.map(d => ({ ...(d.data() as Omit<PlanVersion, 'id'>), id: d.id }))
}

// Chat with the Story Assistant. Proposals are changes Claude suggests; nothing happens until Apply.
export type Proposal =
  | { type: 'add_chapter'; title: string; summary?: string; after_chapter_id?: string }
  | { type: 'outline_to_chapters'; chapters: { title: string; summary?: string }[] }
  | { type: 'rename_chapter'; chapter_id: string; title: string }
  | { type: 'move_chapter'; chapter_id: string; position: number }
  | { type: 'rewrite_chapter'; chapter_id: string; text: string; why?: string }
  | { type: 'add_scene'; chapter_id: string; title: string; text: string }
  | { type: 'archive_chapter'; chapter_id: string }
  | { type: 'set_plan'; text: string }
  | { type: 'add_issue'; title: string; detail?: string; kind?: string; chapter_id?: string }
  | { type: 'add_character'; name: string; role?: string; look?: string; traits?: string }
  | { type: 'update_character'; character_id: string; name?: string; role?: string; look?: string; traits?: string }
export interface ChatMsg { id: string; role: 'user' | 'assistant'; text: string; at: number; mode?: string; proposals?: Proposal[]; done?: Record<string, 'applied' | 'skipped'> }
const chat = (sid: string) => collection(D(), 'stories', sid, 'chat')
export async function listChat(sid: string): Promise<ChatMsg[]> {
  const s = await getDocs(query(chat(sid), orderBy('at', 'desc'), limit(80)))
  return s.docs.map(d => ({ ...(d.data() as Omit<ChatMsg, 'id'>), id: d.id })).reverse()
}
export async function addChat(sid: string, m: Omit<ChatMsg, 'id'>): Promise<ChatMsg> {
  const r = await addDoc(chat(sid), clean(m)); return { ...m, id: r.id }
}
export async function markProposal(sid: string, mid: string, i: number, state: 'applied' | 'skipped') {
  await setDoc(doc(chat(sid), mid), { done: { [i]: state } }, { merge: true })
}
export async function clearChat(sid: string) { for (const d of (await getDocs(chat(sid))).docs) await deleteDoc(d.ref) }

// Issues: things to fix, tied to a chapter, open until marked fixed.
export const ISSUE_KINDS = ['to-do', 'fix', 'plot', 'continuity', 'character', 'pacing', 'language', 'research', 'other']
export interface Issue { id: string; title: string; detail?: string; kind: string; chapterId?: string; status: 'open' | 'fixed'; at: number; fixedAt?: number }
const issues = (sid: string) => collection(D(), 'stories', sid, 'issues')
export async function listIssues(sid: string): Promise<Issue[]> {
  const s = await getDocs(issues(sid))
  return s.docs.map(d => ({ ...(d.data() as Omit<Issue, 'id'>), id: d.id })).sort((a, b) => (a.status === b.status ? b.at - a.at : a.status === 'open' ? -1 : 1))
}
export async function saveIssue(sid: string, i: Omit<Issue, 'id'> & { id?: string }, note?: string) {
  if (i.id) await setDoc(doc(issues(sid), i.id), clean({ ...i, id: undefined }))
  else await addDoc(issues(sid), clean(i))
  await logChange(sid, note ?? (i.id ? (i.status === 'fixed' ? `Marked fixed: ${i.title}` : `Reopened: ${i.title}`) : `Added ${i.kind === 'to-do' ? 'to-do' : 'issue'}: ${i.title}`))
}
export async function deleteIssue(sid: string, id: string) {
  const t = (await getDoc(doc(issues(sid), id))).data()?.title
  await deleteDoc(doc(issues(sid), id)); await logChange(sid, `Deleted issue: ${t ?? ''}`)
}

// Characters live across all stories, so a clash of name, look or traits shows up wherever it is.
/** bible: the life story in sections (hometown, family, school…), moved from AI Director Studio; born: date of birth as written. */
export interface Character { id: string; name: string; otherNames?: string; storyIds: string[]; role?: string; look?: string; traits?: string; voice?: string; notes?: string; artPrompt?: string; born?: string; bible?: CharacterBible; updatedAt: number }
const chars = () => collection(D(), 'characters')
export async function listCharacters(): Promise<Character[]> {
  const s = await getDocs(chars())
  return s.docs.map(d => ({ ...(d.data() as Omit<Character, 'id'>), id: d.id })).sort((a, b) => a.name.localeCompare(b.name))
}
export async function saveCharacter(c: Omit<Character, 'id' | 'updatedAt'> & { id?: string }): Promise<string> {
  const data = clean({ ...c, id: undefined, updatedAt: Date.now() })
  if (c.id) { await setDoc(doc(chars(), c.id), data); return c.id }
  return (await addDoc(chars(), data)).id
}
export async function deleteCharacter(id: string) { await deleteDoc(doc(chars(), id)) }

const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N} ]/gu, ' ').replace(/\s+/g, ' ').trim()
const tokens = (s?: string) => new Set(norm(s ?? '').split(' ').filter(w => w.length > 3))
const overlap = (a?: string, b?: string) => { const x = tokens(a), y = tokens(b); if (!x.size || !y.size) return 0; let n = 0; x.forEach(w => { if (y.has(w)) n++ }); return n / Math.min(x.size, y.size) }
/** Characters that are too alike: same or near-same name, or a look or traits that mostly repeat another's. */
export function clashes(list: Character[]): { a: Character; b: Character; why: string }[] {
  const out: { a: Character; b: Character; why: string }[] = []
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    const a = list[i], b = list[j], na = norm(a.name), nb = norm(b.name)
    const names = [na, ...(a.otherNames ?? '').split(',').map(norm)].filter(Boolean), names2 = [nb, ...(b.otherNames ?? '').split(',').map(norm)].filter(Boolean)
    const sameName = names.some(x => names2.includes(x)) || na.split(' ')[0] === nb.split(' ')[0]
    if (sameName) out.push({ a, b, why: 'Same or very close name' })
    else if (overlap(a.look, b.look) >= 0.6) out.push({ a, b, why: 'Their looks are described almost the same way' })
    else if (overlap(a.traits, b.traits) >= 0.6) out.push({ a, b, why: 'Their traits are almost the same' })
  }
  return out
}

// Images: your own uploads (made smaller to fit), line drawings Claude draws, and prompts for a photo tool.
export interface Img { id: string; title: string; kind: 'upload' | 'line'; data: string; storyId?: string; chapterId?: string; sceneId?: string; characterId?: string; at: number }
const imgs = () => collection(D(), 'images')
export async function listImages(f: { storyId?: string; sceneId?: string; characterId?: string } = {}): Promise<Img[]> {
  const s = await getDocs(f.storyId ? query(imgs(), where('storyId', '==', f.storyId)) : f.characterId ? query(imgs(), where('characterId', '==', f.characterId)) : imgs())
  return s.docs.map(d => ({ ...(d.data() as Omit<Img, 'id'>), id: d.id }))
    .filter(i => (!f.sceneId || i.sceneId === f.sceneId) && (!f.characterId || i.characterId === f.characterId)).sort((a, b) => b.at - a.at)
}
export async function addImage(i: Omit<Img, 'id'>) { return (await addDoc(imgs(), clean(i))).id }
export async function deleteImage(id: string) { await deleteDoc(doc(imgs(), id)) }

/** Shrinks a picked photo to at most 1400 px a side as a JPEG, small enough to keep in the database. */
export async function shrinkImage(f: File): Promise<string> {
  const bmp = await createImageBitmap(f)
  for (const [side, q] of [[1400, 0.82], [1100, 0.75], [800, 0.7]] as const) {
    const k = Math.min(1, side / Math.max(bmp.width, bmp.height))
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k)
    c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height)
    const url = c.toDataURL('image/jpeg', q)
    if (url.length < 700_000) return url
  }
  throw new Error('That picture is too large even after shrinking. Try a smaller one.')
}
/** Keeps only a plain SVG drawing: no scripts, links, styles or outside images. */
export function safeSvg(s: string): string | null {
  const m = s.match(/<svg[\s\S]*<\/svg>/i); if (!m) return null
  const d = new DOMParser().parseFromString(m[0], 'image/svg+xml')
  const svg = d.documentElement; if (svg.nodeName.toLowerCase() !== 'svg' || d.querySelector('parsererror')) return null
  const ok = new Set(['svg', 'g', 'path', 'line', 'polyline', 'polygon', 'circle', 'ellipse', 'rect', 'text', 'tspan', 'title', 'desc', 'defs'])
  for (const el of [...svg.querySelectorAll('*')]) {
    if (!ok.has(el.nodeName.toLowerCase())) { el.remove(); continue }
    for (const a of [...el.attributes]) if (/^on|href|style/i.test(a.name)) el.removeAttribute(a.name)
  }
  for (const a of [...svg.attributes]) if (/^on|href|style/i.test(a.name)) svg.removeAttribute(a.name)
  if (!svg.getAttribute('xmlns')) svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(svg))
}

// Image prompts for scenes, kept beside the story (never inside its text), ready for an image tool later.
export async function getArt(sid: string, key: string): Promise<string> {
  const d = await getDoc(doc(D(), 'stories', sid, 'art', key)); return d.exists() ? String(d.data().prompt ?? '') : ''
}
export async function saveArt(sid: string, key: string, prompt: string) { await setDoc(doc(D(), 'stories', sid, 'art', key), { prompt, updatedAt: Date.now() }) }

/** The house style for illustration prompts: classic Tamil serial art. */
export const ART_STYLE = 'Black-and-white ink illustration in the style of classic Tamil magazine serial art (1950s to 1970s): confident brush and pen line work, fine cross-hatching and halftone dot shading, expressive faces with large eyes, detailed traditional South Indian dress and jewellery, period architecture in the background, printed-page look, no colour, no text in the image.'

export const ART_STYLES = {
  line: { name: '2D Tamil book line drawing', text: ART_STYLE },
  photo: { name: 'Photo-real', text: 'Photorealistic cinematic still, natural light, shallow depth of field, true-to-life South Indian faces, skin, dress and jewellery, period-accurate setting, 35mm film look, no text in the image.' },
} as const
export type ArtStyle = keyof typeof ART_STYLES

// Books you read: moved here from Life Quest's Trackers.
export const BOOK_STATUSES = ['to read', 'reading', 'finished', 'dropped']
export interface Book { id: string; title: string; author: string; status: string; start?: string; finished?: string; rating?: number; pages?: number; progress?: number; tags?: string; notes?: string; at: number; addedAt?: number; lang?: string; cover?: string; coverFrom?: 'google' | 'openlibrary' | 'upload'; coverTried?: number }
const books = () => collection(D(), 'books')
export async function listBooks(): Promise<Book[]> {
  const s = await getDocs(books())
  return s.docs.map(d => ({ ...(d.data() as Omit<Book, 'id'>), id: d.id }))
}
export async function saveBook(b: Omit<Book, 'id'> & { id?: string }) {
  const data = clean({ ...b, id: undefined, at: Date.now(), addedAt: b.addedAt ?? (b.id ? undefined : Date.now()) })
  if (b.id) await setDoc(doc(books(), b.id), data); else await addDoc(books(), data)
}
export async function deleteBook(id: string) { await deleteDoc(doc(books(), id)) }
/** Your own Google Books key, typed by you in Story Desk and kept only in this browser. */
export const coverKey = () => { try { return localStorage.getItem('sd-books-key') || '' } catch { return '' } }
export const setCoverKey = (k: string) => { try { if (k.trim()) localStorage.setItem('sd-books-key', k.trim()); else localStorage.removeItem('sd-books-key') } catch { /* private mode */ } }
/** Changes only a book's cover; the rest of the book stays as it is. */
export async function setBookCover(id: string, c: { cover?: string | null; coverFrom?: Book['coverFrom'] | null; coverTried?: number }) {
  const data: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(c)) if (v !== undefined) data[k] = v === null ? deleteField() : v
  await setDoc(doc(books(), id), data, { merge: true })
}
/** Looks for a cover by title and author: Google Books first, then Open Library. Many Tamil books have none. */
export async function findCover(b: Pick<Book, 'title' | 'author'>): Promise<{ cover: string; coverFrom: 'google' | 'openlibrary' } | null | 'busy'> {
  const t = b.title.replace(/\(.*?\)|:.*$/g, '').trim(), a = (b.author || '').split(/[,&]/)[0].trim()
  let busy = false
  const q = `https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(`intitle:${t}${a ? ` inauthor:${a}` : ''}`)}&maxResults=3&printType=books`
  const own = coverKey()
  for (const url of [...(own ? [`${q}&key=${encodeURIComponent(own)}`] : []), `${q}&key=${firebaseConfig.apiKey}`, q]) {
    try {
      const r = await fetch(url)
      if (r.status === 429) { busy = true; continue }
      if (!r.ok) continue
      busy = false
      const j = await r.json()
      for (const v of j.items ?? []) {
        const u: string | undefined = v.volumeInfo?.imageLinks?.thumbnail ?? v.volumeInfo?.imageLinks?.smallThumbnail
        if (u) return { cover: u.replace(/^http:/, 'https:').replace('&edge=curl', ''), coverFrom: 'google' }
      }
      break
    } catch { /* try the next way */ }
  }
  try {
    const r = await fetch(`https://openlibrary.org/search.json?title=${encodeURIComponent(t)}${a ? `&author=${encodeURIComponent(a)}` : ''}&limit=3&fields=cover_i`)
    if (r.ok) { const id = (await r.json()).docs?.find((d: { cover_i?: number }) => d.cover_i)?.cover_i; if (id) return { cover: `https://covers.openlibrary.org/b/id/${id}-M.jpg`, coverFrom: 'openlibrary' } }
  } catch { /* none found */ }
  return busy ? 'busy' : null
}
/** Shrinks an uploaded cover to a small JPEG kept in the book itself. */
export async function shrinkCover(f: File): Promise<string> {
  const bmp = await createImageBitmap(f)
  const k = Math.min(1, 480 / Math.max(bmp.width, bmp.height))
  const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k)
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height)
  return c.toDataURL('image/jpeg', 0.8)
}

/** The extra parts of a file moved from Life Quest: characters, to-do and fixes, chapter notes, books.
 * Anything already here (same key) is left as it is, so loading the file twice is safe. */
export interface MoveFile {
  characters?: { key: string; name: string; otherNames?: string; storyIds: string[]; role?: string; traits?: string; notes?: string }[]
  issues?: { key: string; storyId: string; title: string; kind: string; chapterTitle?: string; status: 'open' | 'fixed' }[]
  chapterNotes?: { storyId: string; chapterTitle: string; note: string }[]
  books?: (Omit<Book, 'id' | 'at'> & { key: string; at?: number })[]
}
export async function importExtras(f: MoveFile, onStep: (what: string) => void): Promise<{ characters: number; issues: number; notes: number; books: number }> {
  const out = { characters: 0, issues: 0, notes: 0, books: 0 }
  const exists = async (ref: ReturnType<typeof doc>) => (await getDoc(ref)).exists()
  onStep('characters')
  for (const c of f.characters ?? []) {
    const ref = doc(chars(), c.key); if (await exists(ref)) continue
    await setDoc(ref, clean({ name: c.name, otherNames: c.otherNames, storyIds: c.storyIds ?? [], role: c.role, traits: c.traits, notes: c.notes, updatedAt: Date.now() })); out.characters++
  }
  const partsOf = new Map<string, { id: string; title: string; summary?: string }[]>()
  const chaptersOf = async (sid: string) => {
    if (!partsOf.has(sid)) { const ps = await getDocs(collection(D(), 'stories', sid, 'parts')); partsOf.set(sid, ps.docs.map(d => ({ id: d.id, title: String(d.data().title ?? ''), summary: d.data().summary }))) }
    return partsOf.get(sid)!
  }
  const find = async (sid: string, t?: string) => { if (!t) return undefined; const n = t.toLowerCase().trim(); return (await chaptersOf(sid)).find(p => p.title.toLowerCase().trim() === n || p.title.toLowerCase().startsWith(n) || n.startsWith(p.title.toLowerCase().trim()))?.id }
  onStep('to-do and fixes')
  for (const i of f.issues ?? []) {
    const ref = doc(issues(i.storyId), i.key); if (await exists(ref)) continue
    await setDoc(ref, clean({ title: i.title, kind: i.kind, chapterId: await find(i.storyId, i.chapterTitle), status: i.status, at: Date.now() })); out.issues++
  }
  onStep('chapter notes')
  for (const n of f.chapterNotes ?? []) {
    const pid = await find(n.storyId, n.chapterTitle); if (!pid) continue
    const p = (await chaptersOf(n.storyId)).find(x => x.id === pid)
    if (p?.summary) continue
    await setDoc(doc(D(), 'stories', n.storyId, 'parts', pid), { summary: n.note }, { merge: true }); out.notes++
  }
  onStep('books')
  for (const b of f.books ?? []) {
    const ref = doc(books(), b.key); if (await exists(ref)) continue
    await setDoc(ref, clean({ ...b, key: undefined, at: b.at || Date.now() })); out.books++
  }
  return out
}

// Catch me up: a short story-so-far for coming back after a break, written by Claude on request or with each sync.
export interface CatchUp { text: string; at: number }
export async function getCatchUp(sid: string): Promise<CatchUp | null> { const d = await getDoc(doc(D(), 'stories', sid, 'meta', 'catchup')); return d.exists() ? d.data() as CatchUp : null }
export async function saveCatchUp(sid: string, text: string) { await setDoc(doc(D(), 'stories', sid, 'meta', 'catchup'), { text, at: Date.now() }) }
export const CATCHUP_ASK = `Also write CATCH ME UP notes for Shan, who is coming back to this story after a break and has lost the thread. Plain text, no Markdown symbols, short lines, in this order, each part starting with its label and a colon:
The story so far: six to ten sentences, in order, up to the last written chapter.
People: one line per main character with where they stand now.
Open threads: the questions, promises and conflicts still unresolved.
Where you left off: the last chapter written and what it sets up.
Next step: the one most useful thing to write or fix next.`

// Story check: Claude reads the whole story on demand and suggests a refreshed plan plus issues and ideas.
// Nothing is applied until Shan accepts each item.
export interface Fix { id: string; title: string; how: string; used?: boolean }
export interface CheckItem { id: string; type: 'issue' | 'suggestion'; title: string; detail?: string; kind?: string; chapterId?: string; state: 'pending' | 'accepted' | 'dismissed'; fixes?: Fix[]; myNote?: string }
export interface StoryCheck { at: number; plan?: string; planState?: 'pending' | 'accepted' | 'dismissed'; items: CheckItem[]; note?: string }
export async function getCheck(sid: string): Promise<StoryCheck | null> {
  const d = await getDoc(doc(D(), 'stories', sid, 'meta', 'check')); return d.exists() ? d.data() as StoryCheck : null
}
export async function saveCheck(sid: string, c: StoryCheck) { await setDoc(doc(D(), 'stories', sid, 'meta', 'check'), clean({ ...c, items: c.items.map(i => clean(i)) })) }
