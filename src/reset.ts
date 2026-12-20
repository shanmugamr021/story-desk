// Clear a story's draft and timeline, or reset it to an empty chapter skeleton, with one-step undo.
// Nothing is ever deleted: cleared parts move to the story's Archive (with all their versions), the old timeline is
// kept in the story's reset record, and Undo brings both back. Undo archives the skeleton chapters it made instead of
// deleting them, because a Drive sync never deletes and would only bring them back.
import { doc, getDoc, getDocs, collection, setDoc, writeBatch } from 'firebase/firestore'
import { getDb, listParts, logChange, recount, type Part, type PartKind } from './data'
import { getTimeline, type Timeline } from './tools'
import { emptyRow, rid, type Scene } from './scenes'

const D = () => { const d = getDb(); if (!d) throw new Error('Storage is not ready.'); return d }
const clean = <T extends object>(o: T) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7)

export interface ResetRecord {
  id: string; at: number; kind: 'clear' | 'skeleton'; what: string
  archived: string[]; created: string[]; timeline?: Timeline | null; clearedTimeline: boolean
  issues?: { id: string; chapterId?: string }[]
  undone?: boolean; undoneAt?: number
}
interface ResetDoc { list: ResetRecord[]; updatedAt: number }
const ref = (sid: string) => doc(D(), 'stories', sid, 'meta', 'resets')
export async function listResets(sid: string): Promise<ResetRecord[]> {
  const d = await getDoc(ref(sid)); return d.exists() ? ((d.data() as ResetDoc).list ?? []) : []
}
async function saveResets(sid: string, list: ResetRecord[]) { await setDoc(ref(sid), JSON.parse(JSON.stringify({ list: list.slice(0, 12), updatedAt: Date.now() }))) }
/** The newest clear or reset that has not been undone, if any. */
export const lastActive = (l: ResetRecord[]) => l.find(r => !r.undone)

/** Which parts a clear takes away. Chapters and drafts by default; plans, notes and chats only when you tick them. */
export interface ClearChoice { chapter: boolean; draft: boolean; notes: boolean; chat: boolean; timeline: boolean }
export const DEFAULT_CHOICE: ClearChoice = { chapter: true, draft: true, notes: false, chat: false, timeline: true }

async function setArchivedMany(sid: string, ids: string[], archived: boolean) {
  for (let i = 0; i < ids.length; i += 300) {
    const b = writeBatch(D()), now = Date.now()
    for (const id of ids.slice(i, i + 300)) b.set(doc(D(), 'stories', sid, 'parts', id), { archived, updatedAt: now }, { merge: true })
    await b.commit()
  }
}
const emptyTimeline = (): Timeline & { cleared: true } => ({ unit: '', lands: [], eras: [], items: [], cleared: true })

/** Empty copies of chapters: same titles, summaries and scene titles, no text. */
function skeletonOf(src: Part[], start: number): Part[] {
  const now = Date.now()
  return src.map((c, i) => {
    const titles = (c.scenes ?? []).map(s => s.title).filter(Boolean)
    const scenes: Scene[] = (titles.length ? titles : ['Scene 1']).map(t => ({ id: rid(), title: t, rows: [emptyRow()] }))
    return clean({ id: newId() + i, title: c.title, kind: 'chapter' as PartKind, order: start + i, text: '', scenes, summary: c.summary, words: 0, updatedAt: now })
  })
}

/** What a clear or reset would take away, for the confirm dialog. */
export function preview(parts: Part[], c: ClearChoice) {
  const live = parts.filter(p => !p.archived && c[p.kind])
  return { parts: live, words: live.reduce((a, p) => a + (p.words || 0), 0) }
}

/** The chapters a skeleton is built from: the live chapters, or, after a clear, the chapters that clear archived. */
export async function skeletonSource(sid: string, parts: Part[]): Promise<{ chapters: Part[]; from: 'live' | 'cleared' | 'none' }> {
  const live = parts.filter(p => !p.archived && p.kind === 'chapter').sort((a, b) => a.order - b.order)
  if (live.length) return { chapters: live, from: 'live' }
  const r = lastActive(await listResets(sid))
  const back = r ? parts.filter(p => r.archived.includes(p.id) && p.kind === 'chapter').sort((a, b) => a.order - b.order) : []
  return back.length ? { chapters: back, from: 'cleared' } : { chapters: [], from: 'none' }
}

/** Moves the chosen parts to the Archive and clears the timeline; with skeleton, adds empty chapters in their place. */
export async function clearStory(sid: string, choice: ClearChoice, skeleton: boolean): Promise<ResetRecord> {
  const c = skeleton ? { ...choice, chapter: true } : choice
  const parts = await listParts(sid)
  const go = parts.filter(p => !p.archived && c[p.kind])
  const source = skeleton ? (await skeletonSource(sid, parts)).chapters : []
  if (skeleton && !source.length) throw new Error('There are no chapters to copy. Add chapters first, or use the Story Assistant\'s Plan mode to turn the plan into chapters.')
  const rec: ResetRecord = {
    id: newId(), at: Date.now(), kind: skeleton ? 'skeleton' : 'clear',
    what: skeleton ? `Reset to an empty chapter skeleton (${source.length} chapters)` : `Cleared the draft${c.timeline ? ' and timeline' : ''}`,
    archived: go.map(p => p.id), created: [], clearedTimeline: c.timeline,
  }
  if (c.timeline) rec.timeline = await getTimeline(sid)
  // Save the record first, so an interrupted clear can still be undone.
  const list = await listResets(sid)
  await saveResets(sid, [rec, ...list])
  await setArchivedMany(sid, rec.archived, true)
  if (skeleton) {
    const sk = skeletonOf(source, parts.length)
    const b = writeBatch(D())
    for (const p of sk) { const { id, ...rest } = p; b.set(doc(D(), 'stories', sid, 'parts', id), rest) }
    await b.commit()
    rec.created = sk.map(p => p.id)
    // Open issues follow their chapter to its empty copy.
    const iss = await getDocs(collection(D(), 'stories', sid, 'issues'))
    const moved: { id: string; chapterId?: string }[] = []
    for (const d of iss.docs) {
      const x = d.data() as { status?: string; chapterId?: string }
      const k = source.findIndex(s => s.id === x.chapterId)
      if (x.status === 'open' && k >= 0) { moved.push({ id: d.id, chapterId: x.chapterId }); await setDoc(d.ref, { chapterId: sk[k].id }, { merge: true }) }
    }
    rec.issues = moved
    await saveResets(sid, [rec, ...list])
  }
  if (c.timeline && rec.timeline) await setDoc(doc(D(), 'stories', sid, 'meta', 'timeline'), { ...emptyTimeline(), at: Date.now() })
  await recount(sid)
  await logChange(sid, `${rec.what}. ${rec.archived.length} part${rec.archived.length === 1 ? '' : 's'} moved to the Archive; Undo brings them back.`)
  return rec
}

/** Undoes the newest clear or reset: brings its parts back from the Archive, archives the skeleton it made, restores the timeline. */
export async function undoLast(sid: string): Promise<ResetRecord | null> {
  const list = await listResets(sid)
  const rec = lastActive(list)
  if (!rec) return null
  await setArchivedMany(sid, rec.archived, false)
  await setArchivedMany(sid, rec.created, true)
  for (const i of rec.issues ?? []) await setDoc(doc(D(), 'stories', sid, 'issues', i.id), { chapterId: i.chapterId ?? null }, { merge: true })
  if (rec.clearedTimeline && rec.timeline) await setDoc(doc(D(), 'stories', sid, 'meta', 'timeline'), clean({ ...rec.timeline, at: Date.now() }))
  await saveResets(sid, list.map(r => r.id === rec.id ? { ...r, undone: true, undoneAt: Date.now() } : r))
  await recount(sid)
  await logChange(sid, `Undid: ${rec.what}. ${rec.archived.length} part${rec.archived.length === 1 ? '' : 's'} back from the Archive.`)
  return rec
}

/** The words Claude gets when you press Fix with Claude on an issue. */
export const fixAsk = (title: string, detail: string | undefined, chapter?: string) =>
  `Please fix this issue${chapter ? ` in "${chapter}"` : ''}: ${title}${detail ? `\n\nDetails: ${detail}` : ''}\n\nSay briefly how you would fix it, then give it to me as proposal cards I can Apply: rewrite_chapter or add_scene when the fix belongs in a chapter whose text you have, set_plan when it belongs in the plan or the chapter is still empty. If you need me to decide something first, ask me one question.`
