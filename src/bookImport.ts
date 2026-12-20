// Bring books in from a Bookmory export (CSV) or a JSON list, and keep each import undoable.
// Matching books (same title and author) are updated; new ones are added; covers and notes you set are kept.
import { addDoc, collection, deleteDoc, doc, getDocs, limit, orderBy, query, setDoc } from 'firebase/firestore'
import { getDb } from './data'
import type { Book } from './studio'

type In = Partial<Omit<Book, 'id' | 'at' | 'cover' | 'coverFrom' | 'coverTried'>> & { title: string; author: string }
export const FIELDS = ['status', 'start', 'finished', 'rating', 'pages', 'progress', 'tags', 'lang'] as const
type Field = typeof FIELDS[number]
export interface Plan { adds: In[]; updates: { book: Book; changes: Partial<Record<Field, [unknown, unknown]>> }[]; same: number; source: string }

const D = () => { const d = getDb(); if (!d) throw new Error('Not connected'); return d }
const norm = (s = '') => s.toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
const keyOf = (b: { title: string; author?: string }) => `${norm(b.title)}|${norm(b.author)}`

function csvRows(t: string): string[][] {
  const out: string[][] = []; let row: string[] = [], cell = '', q = false
  for (let i = 0; i < t.length; i++) {
    const c = t[i]
    if (q) { if (c === '"') { if (t[i + 1] === '"') { cell += '"'; i++ } else q = false } else cell += c }
    else if (c === '"') q = true
    else if (c === ',') { row.push(cell); cell = '' }
    else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; row.push(cell); out.push(row); row = []; cell = '' }
    else cell += c
  }
  if (cell || row.length) { row.push(cell); out.push(row) }
  return out.filter(r => r.some(x => x.trim()))
}
const ymd = (s?: string) => { const m = s?.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/); return m ? `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}` : undefined }
const bmStatus = (s: string) => /read it all|finished|completed/i.test(s) ? 'finished' : /^reading|currently/i.test(s) ? 'reading' : /stop|gave up|drop|abandon/i.test(s) ? 'dropped' : 'to read'

/** Reads a Bookmory CSV export, a Story Desk or Life Quest JSON, or a plain JSON list of books. */
export function parseBooks(text: string): In[] {
  const t = text.replace(/^\uFEFF/, '').trim()
  if (t.startsWith('[') || t.startsWith('{')) {
    const j = JSON.parse(t)
    const list: any[] = Array.isArray(j) ? j : Array.isArray(j.books) ? j.books : Array.isArray(j.records) ? j.records.filter((r: any) => r.kind === 'book') : []
    return list.filter(b => b?.title).map(b => clean({
      title: String(b.title).trim(), author: String(b.author ?? b.authors ?? b.sub ?? '').trim(), status: b.status ? String(b.status).toLowerCase() : undefined,
      start: b.start, finished: b.finished ?? b.date, rating: num(b.rating), pages: num(b.pages ?? b.total), progress: num(b.progress), tags: b.tags, lang: b.lang ?? b.language,
    }))
  }
  const rows = csvRows(t); const h = rows.shift()?.map(x => x.trim()) ?? []
  const col = (r: string[], name: string) => { const i = h.indexOf(name); return i < 0 ? '' : (r[i] ?? '').trim() }
  if (!h.includes('Title')) throw new Error('This file has no Title column. Export from Bookmory as CSV, or use a JSON list of books.')
  // Bookmory keeps several reading logs; the last one with a date is the latest read.
  const logs = [...new Set(h.map(x => x.match(/^Reading log (\d+) - /)?.[1]).filter(Boolean))] as string[]
  return rows.map(r => {
    const status = bmStatus(col(r, 'Read status') || col(r, 'Status'))
    let period = '', rating = ''
    for (const n of logs) { const p = col(r, `Reading log ${n} - Read period`); if (p) { period = p; rating = col(r, `Reading log ${n} - Star ratings`) || rating } }
    const [a, b] = period.split('~').map(x => x.trim())
    const pages = num(col(r, 'Total pages').replace(/[^\d]/g, ''))
    return clean({
      title: col(r, 'Title'), author: col(r, 'Authors') || col(r, 'Author'), status, start: ymd(a), finished: status === 'finished' ? ymd(b) : undefined,
      rating: num(rating), pages, progress: status === 'finished' && pages ? pages : undefined,
      tags: col(r, 'Tags in use').split(/\s+/).map(x => x.replace(/^#/, '')).filter(Boolean).join(', ') || undefined,
      lang: col(r, 'Language') || undefined,
    })
  }).filter(b => b.title)
}
function num(v: unknown) { const n = typeof v === 'number' ? v : parseFloat(String(v ?? '')); return Number.isFinite(n) && n > 0 ? n : undefined }
function clean<T extends object>(o: T): T { for (const k of Object.keys(o) as (keyof T)[]) if (o[k] === undefined || o[k] === '' || o[k] === null) delete o[k]; return o }

export function planImport(have: Book[], incoming: In[], source: string): Plan {
  const byKey = new Map(have.map(b => [keyOf(b), b])), byTitle = new Map<string, Book[]>()
  for (const b of have) byTitle.set(norm(b.title), [...(byTitle.get(norm(b.title)) ?? []), b])
  const plan: Plan = { adds: [], updates: [], same: 0, source }; const seen = new Set<string>()
  for (const n of incoming) {
    const k = keyOf(n); if (seen.has(k)) continue; seen.add(k)
    const t = byTitle.get(norm(n.title))
    const b = byKey.get(k) ?? (t?.length === 1 && (!n.author || !t[0].author) ? t[0] : undefined)
    if (!b) { plan.adds.push(n); continue }
    const changes: Plan['updates'][number]['changes'] = {}
    for (const f of FIELDS) if (n[f] !== undefined && String(n[f]) !== String(b[f] ?? '')) changes[f] = [b[f], n[f]]
    if (Object.keys(changes).length) plan.updates.push({ book: b, changes }); else plan.same++
  }
  return plan
}

const versions = () => collection(D(), 'bookVersions')
export interface BookVersion { id: string; at: number; note: string; count: number; books: string }

/** Saves the list as it is now, then applies the import. Returns the saved version's id. */
export async function applyImport(have: Book[], plan: Plan): Promise<string> {
  const v = await addDoc(versions(), { at: Date.now(), note: `Before importing ${plan.source}: ${plan.adds.length} added, ${plan.updates.length} changed`, count: have.length, books: JSON.stringify(have) })
  for (const u of plan.updates) {
    const patch: Record<string, unknown> = { at: Date.now() }
    for (const [f, [, nv]] of Object.entries(u.changes)) patch[f] = nv
    await setDoc(doc(D(), 'books', u.book.id), patch, { merge: true })
  }
  for (const a of plan.adds) await addDoc(collection(D(), 'books'), { ...a, status: a.status ?? 'to read', at: Date.now(), addedAt: Date.now() })
  return v.id
}
export async function listBookVersions(): Promise<BookVersion[]> {
  const s = await getDocs(query(versions(), orderBy('at', 'desc'), limit(20)))
  return s.docs.map(d => ({ ...(d.data() as Omit<BookVersion, 'id'>), id: d.id }))
}
/** Puts the list back as it was in a saved version. Covers found since then are kept. */
export async function restoreBooks(v: BookVersion, now: Book[]): Promise<void> {
  const old: Book[] = JSON.parse(v.books); const keep = new Map(now.map(b => [b.id, b]))
  await addDoc(versions(), { at: Date.now(), note: `Before going back to the list from ${new Date(v.at).toLocaleString()}`, count: now.length, books: JSON.stringify(now) })
  for (const b of old) {
    const { id, ...rest } = b; const cur = keep.get(id)
    await setDoc(doc(D(), 'books', id), clean({ ...rest, cover: rest.cover ?? cur?.cover, coverFrom: rest.coverFrom ?? cur?.coverFrom, coverTried: rest.coverTried ?? cur?.coverTried } as Record<string, unknown>))
  }
  const ids = new Set(old.map(b => b.id)); for (const b of now) if (!ids.has(b.id)) await deleteDoc(doc(D(), 'books', b.id))
}
