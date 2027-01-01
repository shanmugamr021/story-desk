// One-time move of Story Desk's data from Firestore to the shared database. Nothing is deleted anywhere:
// 1. a full backup file of the Firestore data is saved to your device first;
// 2. every document is copied (documents already in the database are left as they are);
// 3. every document is checked: the same paths, with the same contents, on both sides.
// Firestore is then only read, never written, by this website (the Firebase rules can make it read-only).
/* eslint-disable @typescript-eslint/no-explicit-any */
import { collection, getDocs, getFirestore } from 'firebase-real/firestore'
import { getApps } from 'firebase/app'
import { call } from '../api/firestore'
import { TOP, SUB } from '../sync'

export interface Doc { path: string; data: any }

/** Every document Story Desk keeps, read from Firestore (the same set as a full backup). */
export async function readFirestore(step: (t: string) => void): Promise<Doc[]> {
  const app = getApps()[0]; if (!app) throw new Error('Sign-in is not set up.')
  const db = getFirestore(app)
  const list = async (path: string): Promise<Doc[]> => (await getDocs(collection(db, path))).docs.map((d: any) => ({ path: `${path}/${d.id}`, data: d.data() }))
  const out: Doc[] = []
  for (const c of TOP) { step(`Reading ${c}`); out.push(...await list(c)) }
  const stories = await list('stories'); out.push(...stories)
  for (const s of stories) {
    step(`Reading ${s.data?.title ?? s.path}`)
    for (const c of SUB) {
      const sub = await list(`${s.path}/${c}`); out.push(...sub)
      if (c === 'parts') for (const p of sub) out.push(...await list(`${p.path}/versions`))
    }
  }
  return out
}

// Same fingerprint as the server (sorted keys, JSON, SHA-256, first 24 hex characters).
const canon = (v: any): any => Array.isArray(v) ? v.map(canon) : v && typeof v === 'object'
  ? Object.fromEntries(Object.keys(v).sort().filter(k => v[k] !== undefined).map(k => [k, canon(v[k])])) : v
export async function fingerprint(data: unknown): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(canon(data)))
  const h = await crypto.subtle.digest('SHA-256', bytes)
  return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 24)
}

/** Firestore values that are not plain JSON (timestamps) become what the app reads back. */
const plain = (v: any): any => v && typeof v === 'object'
  ? (typeof v.toMillis === 'function' ? v.toMillis() : Array.isArray(v) ? v.map(plain) : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plain(x)])))
  : v

export interface MoveReport { total: number; written: number; alreadyThere: number; matched: number; missing: string[]; different: string[]; byCollection: Record<string, number> }

export async function copyAndCheck(docs: Doc[], step: (t: string) => void): Promise<MoveReport> {
  const clean = docs.map(d => ({ path: d.path, data: plain(d.data) }))
  let written = 0, alreadyThere = 0
  for (let i = 0; i < clean.length; i += 200) {
    step(`Copying ${Math.min(i + 200, clean.length)} of ${clean.length}`)
    const r = await call('import', { docs: clean.slice(i, i + 200) })
    written += r.written; alreadyThere += r.skipped
  }
  step('Checking every document')
  const there: Record<string, string> = await call('fingerprints')
  const missing: string[] = [], different: string[] = []
  let matched = 0
  for (const d of clean) {
    const fp = there[d.path]
    if (!fp) missing.push(d.path)
    else if (fp !== await fingerprint(JSON.parse(JSON.stringify(d.data)))) different.push(d.path)
    else matched++
  }
  const byCollection: Record<string, number> = {}
  for (const d of clean) { const k = d.path.split('/').filter((_, i) => i % 2 === 0).join('/'); byCollection[k] = (byCollection[k] ?? 0) + 1 }
  return { total: clean.length, written, alreadyThere, matched, missing, different, byCollection }
}
