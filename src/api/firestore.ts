// Stand-in for firebase/firestore in the website when Story Desk keeps its data in the shared database (the studio's
// API, /story/v1/). Same calls the app already makes; Firebase is used only to sign in. Chosen at build time when
// VITE_STORY_API is set (see vite.config.ts); without it the website uses Firestore as before.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { getApps } from 'firebase/app'
import { getAuth } from 'firebase/auth'

type Data = Record<string, any>
export type Firestore = { __db: true; path: '' }
export interface DocumentReference { type: 'document'; path: string; id: string }
export interface CollectionReference { type: 'collection'; path: string; id: string }
type Constraint = { t: 'where'; f: string; op: string; v: unknown } | { t: 'orderBy'; f: string; dir: 'asc' | 'desc' } | { t: 'limit'; n: number }
export interface Query { type: 'query'; path: string; c: Constraint[] }

const DB: Firestore = { __db: true, path: '' }
export const initializeFirestore = (..._a: unknown[]) => DB
export const getFirestore = (..._a: unknown[]) => DB
export const persistentLocalCache = (..._a: unknown[]) => ({})
export const persistentMultipleTabManager = (..._a: unknown[]) => ({})

const join = (base: string, segs: string[]) => [base, ...segs].filter(Boolean).join('/').split('/').filter(Boolean)
const autoId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 10)
export function collection(parent: Firestore | DocumentReference | CollectionReference, ...segs: string[]): CollectionReference {
  const p = join(parent.path, segs); return { type: 'collection', path: p.join('/'), id: p[p.length - 1] }
}
export function doc(parent: Firestore | CollectionReference | DocumentReference, ...segs: string[]): DocumentReference {
  let p = join(parent.path, segs); if (p.length % 2 === 1) p = [...p, autoId()]
  return { type: 'document', path: p.join('/'), id: p[p.length - 1] }
}
export const where = (f: string, op: string, v: unknown): Constraint => ({ t: 'where', f, op, v })
export const orderBy = (f: string, dir: 'asc' | 'desc' = 'asc'): Constraint => ({ t: 'orderBy', f, dir })
export const limit = (n: number): Constraint => ({ t: 'limit', n })
export const query = (q: CollectionReference | Query, ...c: Constraint[]): Query => ({ type: 'query', path: q.path, c: [...((q as Query).c ?? []), ...c] })
const DEL = '__sdDeleteField__'
export const deleteField = () => ({ [DEL]: true })

// ---------- the API ----------
export const API = (import.meta.env.VITE_STORY_API as string | undefined ?? '').replace(/\/$/, '')
async function token(): Promise<string> {
  const app = getApps()[0]; if (!app) throw new Error('Sign-in is not set up.')
  const auth = getAuth(app); await auth.authStateReady()
  const t = await auth.currentUser?.getIdToken(); if (!t) throw new Error('Sign in with Google first.')
  return t
}
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
export async function call(op: string, body?: unknown): Promise<any> {
  for (let i = 0; ; i++) {
    let res: Response
    try {
      res = await fetch(`${API}/story/v1/${op}`, body === undefined
        ? { headers: { authorization: `Bearer ${await token()}` } }
        : { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${await token()}` }, body: JSON.stringify(body) })
    } catch (e) {
      // The free database sleeps when idle; the first call after a break can fail while it wakes.
      if (i < 4) { await sleep(1500 * (i + 1)); continue }
      throw new Error('Could not reach Story Desk\'s database. Check your connection and try again.')
    }
    const out = await res.json().catch(() => ({}))
    if (res.ok) return out
    if ((res.status === 502 || res.status === 503 || res.status === 504) && i < 4) { await sleep(1500 * (i + 1)); continue }
    throw new Error(out.error ?? out.errors?.[0]?.message ?? `Story Desk's database answered ${res.status}.`)
  }
}

function snap(ref: DocumentReference, data: Data | undefined) {
  return { id: ref.id, ref, exists: () => data !== undefined, data: () => data === undefined ? undefined : structuredClone(data), get: (f: string) => data?.[f] }
}
export async function getDoc(ref: DocumentReference) {
  const r = await call('get', { path: ref.path })
  return snap(ref, r.exists ? r.data : undefined)
}
export async function getDocs(q: CollectionReference | Query) {
  const c = (q as Query).c ?? []
  const r = await call('list', {
    parent: q.path,
    where: c.filter(x => x.t === 'where').map(x => ({ f: (x as any).f, op: (x as any).op, v: (x as any).v })),
    orderBy: c.filter(x => x.t === 'orderBy').map(x => ({ f: (x as any).f, dir: (x as any).dir })),
    limit: (c.find(x => x.t === 'limit') as any)?.n,
  })
  const docs = (r.docs as { id: string; data: Data }[]).map(x => snap({ type: 'document', path: `${q.path}/${x.id}`, id: x.id }, x.data))
  return { docs, size: docs.length, empty: !docs.length, forEach: (f: (s: any) => void) => docs.forEach(f) }
}
const clean = (v: any): any => JSON.parse(JSON.stringify(v, (_k, x) => (x === undefined ? undefined : x)))
export async function setDoc(ref: DocumentReference, data: Data, opts?: { merge?: boolean }) { await call('set', { path: ref.path, data: clean(data), merge: !!opts?.merge }) }
export async function updateDoc(ref: DocumentReference, data: Data) { return setDoc(ref, data, { merge: true }) }
export async function addDoc(col: CollectionReference, data: Data) { const r = doc(col); await setDoc(r, data); return r }
export async function deleteDoc(ref: DocumentReference) { await call('delete', { path: ref.path }) }
export async function rawWrite(path: string, data: Data) { await call('set', { path, data: clean(data) }) }
export function writeBatch(_db?: unknown) {
  const ops: any[] = []
  const b = {
    set(ref: DocumentReference, data: Data, opts?: { merge?: boolean }) { ops.push({ op: 'set', path: ref.path, data: clean(data), merge: !!opts?.merge }); return b },
    update(ref: DocumentReference, data: Data) { ops.push({ op: 'set', path: ref.path, data: clean(data), merge: true }); return b },
    delete(ref: DocumentReference) { ops.push({ op: 'delete', path: ref.path }); return b },
    async commit() { for (let i = 0; i < ops.length; i += 400) await call('batch', { ops: ops.slice(i, i + 400) }) },
  }
  return b
}
