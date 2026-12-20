// Stand-in for firebase/firestore inside the Claude page. Same calls the app already makes, kept in the page's own
// private Claude storage (the db capability). Documents too big for one storage document are split into pieces.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { cap } from './runtime'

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
const isDel = (v: any) => v && typeof v === 'object' && v[DEL] === true

// ---------- the store ----------
let store: Promise<any> | null = null
const S = () => store ??= cap('db').then(d => { if (!d) throw new Error('Claude storage is not available in this view. Open Story Desk in Claude.'); return d })
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
async function retry<T>(f: () => Promise<T>): Promise<T> {
  for (let i = 0; ; i++) {
    try { return await f() } catch (e: any) {
      const c = e?.code
      if (i < 6 && (c === 'resource_exhausted' || c === 'unavailable')) { await sleep(Math.min(8000, 600 * 2 ** i) + Math.random() * 300); continue }
      throw e
    }
  }
}

const PIECE = 60000, LIMIT = 200000
const enc = new TextEncoder()
function hash(s: string) {
  let a = 0x811c9dc5, b = 0x01000193 ^ 0x5bd1e995
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 16777619); b = Math.imul(b ^ c, 2246822519) }
  return (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0')
}
const pieceCache = new Map<string, Promise<string>>()
function piece(id: string, i: number) {
  const k = `${id}-${i}`; let p = pieceCache.get(k)
  if (!p) { p = S().then(d => retry(() => d.doc(`_big/${k}`).get())).then((s: any) => { if (!s.exists) throw new Error('A piece of a saved document is missing.'); return String(s.data().s) }); pieceCache.set(k, p); p.catch(() => pieceCache.delete(k)) }
  return p
}
/** Turns a stored body back into the document the app saved. */
async function unpack(raw: Data | undefined): Promise<Data | undefined> {
  if (!raw) return raw
  if (!raw.__big) return structuredClone(raw)
  const parts: string[] = []
  for (let i = 0; i < raw.__big; i++) parts.push(await piece(raw.__bigId, i))
  return JSON.parse(parts.join(''))
}
const small = (d: Data) => Object.fromEntries(Object.entries(d).filter(([, v]) => typeof v === 'number' || typeof v === 'boolean' || (typeof v === 'string' && v.length < 300)))
async function dropPieces(raw: Data | undefined) {
  if (!raw?.__big) return
  const d = await S()
  for (let i = 0; i < raw.__big; i++) await retry(() => d.doc(`_big/${raw.__bigId}-${i}`).delete()).catch(() => {})
}
/** Writes a whole document, splitting it when it is too big. old: the stored body before, if known (undefined: read it). */
export async function rawWrite(path: string, data: Data, old?: Data | null) {
  const d = await S()
  if (old === undefined) old = (await retry(() => d.doc(path).get()) as any).data?.() ?? null
  const s = JSON.stringify(data)
  if (enc.encode(s).length <= LIMIT) await retry(() => d.doc(path).set(JSON.parse(s)))
  else {
    const id = `${hash(path)}-${Date.now().toString(36)}`, n = Math.ceil(s.length / PIECE)
    for (let i = 0; i < n; i++) { const t = s.slice(i * PIECE, (i + 1) * PIECE); await retry(() => d.doc(`_big/${id}-${i}`).set({ s: t })); pieceCache.set(`${id}-${i}`, Promise.resolve(t)) }
    await retry(() => d.doc(path).set({ ...small(data), __big: n, __bigId: id }))
  }
  if (old?.__big) await dropPieces(old)
}

function snap(ref: DocumentReference, data: Data | undefined) {
  return { id: ref.id, ref, exists: () => data !== undefined, data: () => data === undefined ? undefined : structuredClone(data), get: (f: string) => data?.[f] }
}
export async function getDoc(ref: DocumentReference) {
  const d = await S(); const s: any = await retry(() => d.doc(ref.path).get())
  return snap(ref, s.exists ? await unpack(s.data()) : undefined)
}
export async function getDocs(q: CollectionReference | Query) {
  const d = await S()
  let r: any = d.collection(q.path)
  for (const c of (q as Query).c ?? []) r = c.t === 'where' ? r.where(c.f, c.op, c.v) : c.t === 'orderBy' ? r.orderBy(c.f, c.dir) : r.limit(Math.min(1000, c.n))
  const res: any = await retry(() => r.get())
  const docs = await Promise.all(res.docs.map(async (x: any) => snap({ type: 'document', path: `${q.path}/${x.id}`, id: x.id }, await unpack(x.data()))))
  return { docs, size: docs.length, empty: !docs.length, forEach: (f: (s: any) => void) => docs.forEach(f) }
}

function mergeInto(base: Data, add: Data): Data {
  const out: Data = { ...base }
  for (const [k, v] of Object.entries(add)) {
    if (v === undefined) continue
    if (isDel(v)) delete out[k]
    else if (v && typeof v === 'object' && !Array.isArray(v) && out[k] && typeof out[k] === 'object' && !Array.isArray(out[k])) out[k] = mergeInto(out[k], v)
    else out[k] = stripDel(v)
  }
  return out
}
function stripDel(v: any): any {
  if (Array.isArray(v)) return v.map(stripDel)
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined && !isDel(x)).map(([k, x]) => [k, stripDel(x)]))
  return v
}
// Writes to one document go one at a time.
const locks = new Map<string, Promise<unknown>>()
function locked<T>(path: string, f: () => Promise<T>): Promise<T> {
  const prev = locks.get(path) ?? Promise.resolve()
  const p = prev.catch(() => {}).then(f); locks.set(path, p); p.finally(() => { if (locks.get(path) === p) locks.delete(path) }).catch(() => {})
  return p
}
export function setDoc(ref: DocumentReference, data: Data, opts?: { merge?: boolean }) {
  return locked(ref.path, async () => {
    const d = await S(); const raw = (await retry(() => d.doc(ref.path).get()) as any)
    const old = raw.exists ? raw.data() : null
    const next = opts?.merge ? mergeInto(old ? (await unpack(old))! : {}, data) : stripDel(data)
    await rawWrite(ref.path, next, old)
  })
}
export async function updateDoc(ref: DocumentReference, data: Data) { return setDoc(ref, data, { merge: true }) }
export async function addDoc(col: CollectionReference, data: Data) { const r = doc(col); await setDoc(r, data); return r }
export function deleteDoc(ref: DocumentReference) {
  return locked(ref.path, async () => {
    const d = await S(); const raw = (await retry(() => d.doc(ref.path).get()) as any)
    if (raw.exists) await dropPieces(raw.data())
    await retry(() => d.doc(ref.path).delete())
  })
}
export function writeBatch(_db?: unknown) {
  const ops: (() => Promise<unknown>)[] = []
  const b = {
    set(ref: DocumentReference, data: Data, opts?: { merge?: boolean }) { ops.push(() => setDoc(ref, data, opts)); return b },
    update(ref: DocumentReference, data: Data) { ops.push(() => setDoc(ref, data, { merge: true })); return b },
    delete(ref: DocumentReference) { ops.push(() => deleteDoc(ref)); return b },
    async commit() { for (const o of ops) await o() },
  }
  return b
}
