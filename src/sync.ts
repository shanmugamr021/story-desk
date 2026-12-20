// Keeps the GitHub version and the Claude page of Story Desk in step through your Google Drive.
// Each version saves a full "story-desk-sync" snapshot (gzipped JSON) to Drive and reads the other's newest one.
// Merging is per document: the newer edit wins (by its saved time); nothing is deleted by a sync.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { collection, doc, getDoc, getDocs, setDoc } from 'firebase/firestore'
import { getDb } from './data'

export const TOP = ['books', 'bookVersions', 'characters', 'images', 'todos', 'plays', 'inbox', 'projects', 'contests', 'reviews', 'settings', 'home']
export const SUB = ['parts', 'history', 'chat', 'issues', 'planVersions', 'art', 'meta']
type D = { id: string; data: any; versions?: D[] }
export interface Snapshot { format: 'story-desk-full-backup-1'; exportedAt: number; from?: string; top: Record<string, D[]>; stories: (D & { sub: Record<string, D[]> })[] }
const DB = () => { const d = getDb(); if (!d) throw new Error('Storage is not ready.'); return d }
const list = async (...p: string[]): Promise<D[]> => (await getDocs(collection(DB() as any, ...p))).docs.map((d: any) => ({ id: d.id, data: d.data() }))

export async function snapshot(from: string, onStep?: (t: string) => void): Promise<Snapshot> {
  const out: Snapshot = { format: 'story-desk-full-backup-1', exportedAt: Date.now(), from, top: {}, stories: [] }
  for (const c of TOP) { onStep?.(c); out.top[c] = await list(c) }
  for (const s of await list('stories')) {
    onStep?.(s.data?.title ?? s.id)
    const e = { ...s, sub: {} as Record<string, D[]> }
    for (const c of SUB) e.sub[c] = await list('stories', s.id, c)
    for (const p of e.sub.parts) p.versions = await list('stories', s.id, 'parts', p.id, 'versions')
    out.stories.push(e)
  }
  return out
}
/** Every document of a snapshot by its path. */
export function flatten(o: Snapshot): Map<string, any> {
  const m = new Map<string, any>()
  for (const c of TOP) for (const d of o.top?.[c] ?? []) m.set(`${c}/${d.id}`, d.data)
  for (const s of o.stories ?? []) {
    m.set(`stories/${s.id}`, s.data)
    for (const c of SUB) for (const d of s.sub?.[c] ?? []) {
      m.set(`stories/${s.id}/${c}/${d.id}`, d.data)
      for (const v of d.versions ?? []) m.set(`stories/${s.id}/parts/${d.id}/versions/${v.id}`, v.data)
    }
  }
  return m
}
const stamp = (d: any): number => Number(d?.updatedAt ?? d?.at ?? d?.savedAt ?? d?.importedAt ?? 0) || 0

/** Brings in what the other version changed: a document is written when it is new here, or its saved time is newer. */
export async function mergeIn(remote: Snapshot, local: Snapshot, onStep?: (i: number, n: number) => void) {
  if (remote?.format !== 'story-desk-full-backup-1') throw new Error('That is not a Story Desk sync file.')
  const mine = flatten(local), theirs = flatten(remote)
  const todo = [...theirs].filter(([p, d]) => { if (p === 'settings/sync') return false; const l = mine.get(p); return l === undefined || stamp(d) > stamp(l) })
  let i = 0
  for (const [p, d] of todo) { onStep?.(i++, todo.length); await setDoc(doc(DB() as any, ...p.split('/') as [string]), d) }
  return { added: todo.filter(([p]) => !mine.has(p)).length, updated: todo.filter(([p]) => mine.has(p)).length }
}

export async function gzip(text: string): Promise<Uint8Array> {
  return new Uint8Array(await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer())
}
export async function gunzip(bytes: ArrayBuffer | Uint8Array): Promise<string> {
  const u = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  if (u[0] !== 0x1f || u[1] !== 0x8b) return new TextDecoder().decode(u)
  return new Response(new Blob([u as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip'))).text()
}
export const syncName = (from: string) => `story-desk-sync-${new Date().toISOString().replace(/[:.]/g, '-')}-${from}.json.gz`

export interface SyncState { at: number; from?: string; note?: string }
export async function lastSync(): Promise<SyncState | null> {
  try { const s = await getDoc(doc(DB() as any, 'settings', 'sync')); return s.exists() ? (s.data() as SyncState) : null } catch { return null }
}
export async function saveSyncState(x: SyncState) { await setDoc(doc(DB() as any, 'settings', 'sync'), x as any) }
