// Moving Story Desk's data in and out of the Claude page: a full backup of every collection, and loading one.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { collection, getDocs, rawWrite, getFirestore } from './firestore'
import { cap } from './runtime'

export const TOP = ['books', 'bookVersions', 'characters', 'worlds', 'images', 'todos', 'plays', 'inbox', 'projects', 'contests', 'reviews', 'settings', 'home']
export const SUB = ['parts', 'history', 'chat', 'issues', 'planVersions', 'art', 'meta']
type D = { id: string; data: any; versions?: D[] }
export interface FullBackup { format: 'story-desk-full-backup-1'; exportedAt: number; top: Record<string, D[]>; stories: (D & { sub: Record<string, D[]> })[] }
const db = getFirestore()
const list = async (...p: string[]): Promise<D[]> => (await getDocs(collection(db, ...p))).docs.map((d: any) => ({ id: d.id, data: d.data() }))

export async function fullExport(onStep?: (t: string) => void): Promise<FullBackup> {
  const out: FullBackup = { format: 'story-desk-full-backup-1', exportedAt: Date.now(), top: {}, stories: [] }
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
export function counts(o: FullBackup) {
  const c: Record<string, number> = { stories: o.stories.length }
  for (const k of TOP) c[k] = o.top[k]?.length ?? 0
  for (const k of SUB) c['story_' + k] = o.stories.reduce((a, s) => a + (s.sub[k]?.length ?? 0), 0)
  c.versions = o.stories.reduce((a, s) => a + (s.sub.parts ?? []).reduce((b, p) => b + (p.versions?.length ?? 0), 0), 0)
  return c
}
/** Writes every document of a backup. Only for an empty Story Desk: documents with the same path are replaced. */
export async function importFull(o: FullBackup, onStep: (done: number, total: number) => void) {
  if (o?.format !== 'story-desk-full-backup-1') throw new Error('This is not a full Story Desk backup.')
  const jobs: [string, any][] = []
  for (const c of TOP) for (const d of o.top[c] ?? []) jobs.push([`${c}/${d.id}`, d.data])
  for (const s of o.stories) {
    jobs.push([`stories/${s.id}`, s.data])
    for (const c of SUB) for (const d of s.sub[c] ?? []) {
      jobs.push([`stories/${s.id}/${c}/${d.id}`, d.data])
      for (const v of d.versions ?? []) jobs.push([`stories/${s.id}/parts/${d.id}/versions/${v.id}`, v.data])
    }
  }
  let i = 0
  for (const [path, data] of jobs) { onStep(i, jobs.length); await rawWrite(path, data, null); i++ }
  onStep(jobs.length, jobs.length)
  return jobs.length
}

/** Saves a backup file to your Google Drive with your Drive connector. */
export const DRIVE = 'Google Drive', STORIES_FOLDER = '1k9NU25lvuZ66eamtTO8oOIyShnuhOza9'
export async function backupToDrive(json: string, title: string): Promise<string> {
  const m: any = await cap('mcp')
  if (!m) throw new Error('Your Drive connector is not available in this view.')
  const base = { title, textContent: json, contentMimeType: 'application/json', disableConversionToGoogleType: true }
  let r: any
  try { r = await m.callTool(DRIVE, 'create_file', { ...base, parentId: STORIES_FOLDER }) }
  catch (e: any) {
    if (e?.code === 'selection_required') throw new Error('Choose which Google Drive account to use when Claude asks, then try again.')
    if (e?.code === 'server_not_connected') throw new Error('Google Drive is not connected to Claude.')
    r = await m.callTool(DRIVE, 'create_file', base)
  }
  const p = r?.payload ?? r
  return String(p?.viewUrl ?? p?.id ?? 'saved')
}
